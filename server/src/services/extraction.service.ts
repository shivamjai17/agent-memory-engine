import type { DB } from '../db/database.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';
import { EventsRepo } from '../repositories/events.repo.js';
import type { LLMProvider } from './llm/provider.js';
import { extractionResultSchema, formatZodIssues } from '../domain/schemas.js';
import { findDuplicate } from './dedup.service.js';
import { redactText } from './redaction.service.js';
import type { Memory, Message } from '../domain/types.js';

export interface ExtractionOutcome {
  created: Memory[];
  skippedDuplicates: Array<{ text: string; matchedId: string; similarity: number }>;
  filteredLowValue: Array<{ text: string; reason: string }>;
  validationErrors: Array<{ path: string; message: string }>;
  forget: { triggered: boolean; archived: string[] } | null;
  rawCandidateCount: number;
}

// Phrases that mean "don't store this / forget that". Conservative on purpose.
const FORGET_RE =
  /\b(?:forget (?:that|what i said|this)|don'?t remember (?:that|this)|do not remember (?:that|this)|scratch that|never mind that)\b/i;

export class ExtractionService {
  private memories: MemoriesRepo;
  private events: EventsRepo;

  constructor(
    private db: DB,
    private llm: LLMProvider,
  ) {
    this.memories = new MemoriesRepo(db);
    this.events = new EventsRepo(db);
  }

  /**
   * Runs the full extraction pipeline for one user message:
   * forget-check -> LLM extract -> Zod validate -> filter -> dedup -> persist.
   * Never throws on bad model output; everything is surfaced in the outcome.
   */
  async run(message: Message, windowContext: string): Promise<ExtractionOutcome> {
    const outcome: ExtractionOutcome = {
      created: [],
      skippedDuplicates: [],
      filteredLowValue: [],
      validationErrors: [],
      forget: null,
      rawCandidateCount: 0,
    };

    // 1. Handle explicit "forget" instructions before extracting anything.
    if (FORGET_RE.test(message.content)) {
      outcome.forget = this.handleForget(message);
      // We still skip extraction on a forget turn: the user is retracting, not
      // adding. Documented trade-off in README.
      return outcome;
    }

    // 2. Call the model. Network/parse failures must not break the turn.
    let raw: unknown;
    try {
      raw = await this.llm.extract({ message: message.content, windowContext });
    } catch (err) {
      outcome.validationErrors.push({
        path: '(llm)',
        message: `extraction call failed: ${(err as Error).message}`,
      });
      return outcome;
    }

    // 3. Validate the envelope.
    const parsed = extractionResultSchema.safeParse(raw);
    if (!parsed.success) {
      outcome.validationErrors.push(...formatZodIssues(parsed.error));
      return outcome;
    }
    outcome.rawCandidateCount = parsed.data.candidates.length;

    const existing = this.memories
      .activeForDedup(this.userOf(message))
      .map((m) => ({ id: m.id, canonical_text: m.canonical_text, category: m.category }));

    for (const cand of parsed.data.candidates) {
      // 4. Drop low-value candidates the model flagged itself.
      if (!cand.remember) {
        outcome.filteredLowValue.push({ text: cand.canonical_text, reason: 'model: remember=false' });
        continue;
      }
      if (cand.confidence < 0.4) {
        outcome.filteredLowValue.push({
          text: cand.canonical_text,
          reason: `confidence ${cand.confidence} below floor`,
        });
        continue;
      }

      // 5. Dedup against existing candidate + approved memories.
      const dup = findDuplicate(cand.canonical_text, cand.category, existing);
      if (dup) {
        outcome.skippedDuplicates.push({
          text: cand.canonical_text,
          matchedId: dup.existingId,
          similarity: Number(dup.similarity.toFixed(2)),
        });
        continue;
      }

      // 6. Persist as a candidate (NOT auto-approved) and audit it.
      // Redact obvious secrets/PII before they ever land in storage.
      const safeText = redactText(cand.canonical_text);
      const safeQuote = redactText(cand.source_quote);
      const created = this.memories.create({
        account_id: this.accountOf(message),
        user_id: this.userOf(message),
        conversation_id: message.conversation_id,
        source_message_id: message.id,
        category: cand.category,
        canonical_text: safeText,
        source_quote: safeQuote,
        confidence: cand.confidence,
        rationale: cand.reason,
        status: 'candidate',
      });
      this.events.record(created.id, 'created', { confidence: cand.confidence }, message.conversation_id ?? undefined);
      outcome.created.push(created);
      existing.push({ id: created.id, canonical_text: created.canonical_text, category: created.category });
    }

    return outcome;
  }

  // The conversation/user/account context is resolved by the caller and stamped
  // onto the message row's conversation; we look them up via the conversation.
  private accountOf(message: Message): string {
    const row = this.db
      .prepare(
        `SELECT c.account_id as account_id FROM conversations c WHERE c.id = ?`,
      )
      .get(message.conversation_id) as { account_id: string } | undefined;
    return row!.account_id;
  }

  private userOf(message: Message): string {
    const row = this.db
      .prepare(`SELECT user_id FROM conversations WHERE id = ?`)
      .get(message.conversation_id) as { user_id: string } | undefined;
    return row!.user_id;
  }

  /** Archive the most recent memories tied to this conversation. */
  private handleForget(message: Message): { triggered: boolean; archived: string[] } {
    const recent = this.db
      .prepare(
        `SELECT id, status FROM memories
         WHERE conversation_id = ? AND status IN ('candidate','approved')
         ORDER BY created_at DESC LIMIT 3`,
      )
      .all(message.conversation_id) as Array<{ id: string; status: string }>;
    const archived: string[] = [];
    for (const r of recent) {
      const newStatus = r.status === 'approved' ? 'archived' : 'rejected';
      this.memories.updateStatus(r.id, newStatus as Memory['status']);
      this.events.record(r.id, newStatus === 'archived' ? 'archived' : 'rejected', {
        reason: 'user requested forget',
      }, message.conversation_id ?? undefined);
      archived.push(r.id);
    }
    return { triggered: true, archived };
  }
}
