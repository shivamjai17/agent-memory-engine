import type { DB } from '../db/database.js';
import { ConversationsRepo } from '../repositories/conversations.repo.js';
import { MessagesRepo } from '../repositories/messages.repo.js';
import { ExtractionService, type ExtractionOutcome } from './extraction.service.js';
import { RetrievalService } from './retrieval.service.js';
import { MemoryService } from './memory.service.js';
import type { LLMProvider } from './llm/provider.js';
import type { Conversation, Message, RetrievalTrace } from '../domain/types.js';

export interface TurnResult {
  userMessage: Message;
  assistantMessage: Message;
  extraction: ExtractionOutcome;
  retrieval: RetrievalTrace;
}

/**
 * Orchestrates one turn end-to-end:
 *   persist user msg -> extract candidates -> retrieve approved memories
 *   -> generate reply -> persist assistant msg (with retrieval trace) -> audit usage.
 *
 * Note on extract-before-retrieve ordering: newly extracted candidates are NOT
 * eligible for this turn's retrieval (they're unapproved). This is intentional —
 * the human-in-the-loop review gate is the whole point.
 */
export class TurnService {
  private conversations: ConversationsRepo;
  private messages: MessagesRepo;
  private extraction: ExtractionService;
  private retrieval: RetrievalService;
  private memoryService: MemoryService;

  constructor(
    private db: DB,
    llm: LLMProvider,
  ) {
    this.conversations = new ConversationsRepo(db);
    this.messages = new MessagesRepo(db);
    this.extraction = new ExtractionService(db, llm);
    this.retrieval = new RetrievalService(db);
    this.memoryService = new MemoryService(db);
    this.llm = llm;
  }

  private llm: LLMProvider;

  async handleUserMessage(
    conversation: Conversation,
    content: string,
    metadata?: Record<string, unknown>,
  ): Promise<TurnResult> {
    // 1. Persist the user message.
    const userMessage = this.messages.create(conversation.id, 'user', content, metadata);

    // 2. Extraction pipeline (candidates -> review queue).
    const windowContext = this.messages
      .recentText(conversation.id, 5)
      .slice(0, -1)
      .join('\n');
    const extraction = await this.extraction.run(userMessage, windowContext);

    // 3. Retrieve approved memories relevant to this message.
    const { selected, trace } = this.retrieval.retrieve(conversation.user_id, content);

    // 4. Generate the assistant reply.
    const history = this.messages
      .listForConversation(conversation.id)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-8, -1) // exclude the just-added user message; provider re-adds it
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    let replyText: string;
    try {
      replyText = await this.llm.generate({
        memories: selected.map((m) => ({
          id: m.id,
          category: m.category,
          canonical_text: m.canonical_text,
        })),
        history,
        userMessage: content,
      });
    } catch (err) {
      replyText =
        'Sorry — I hit an error generating a response. Please try again.';
      trace.notes.push(`generation failed: ${(err as Error).message}`);
    }

    // 5. Persist assistant message with the retrieval trace in metadata.
    const assistantMessage = this.messages.create(conversation.id, 'assistant', replyText, {
      retrieval: trace,
    });
    this.conversations.touch(conversation.id);

    // 6. Audit memory usage + bump last_used_at for injected memories.
    for (const m of selected) {
      this.memoryService.recordUsed(m.id, conversation.id, {
        assistant_message_id: assistantMessage.id,
      });
    }

    return { userMessage, assistantMessage, extraction, retrieval: trace };
  }
}
