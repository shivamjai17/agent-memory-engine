import { MemoriesRepo } from '../repositories/memories.repo.js';
import type { DB } from '../db/database.js';
import { tokenize } from './dedup.service.js';
import type { Memory, RetrievalTrace } from '../domain/types.js';

const RELEVANCE_WEIGHT = 0.75;
const RECENCY_WEIGHT = 0.25;
const SCORE_THRESHOLD = 0.08; // below this we consider a memory unrelated
const MAX_INJECTED = 6; // cap memories passed to the assistant
const RECENCY_HALFLIFE_DAYS = 30;

// "Profile" memories (stable preferences + hard constraints) act as a standing
// user profile: they are eligible for injection on every turn even without a
// lexical match, because they shape how to respond regardless of topic (e.g.
// "prefers email" matters when asked to send docs, though no words overlap).
// Episodic categories (fact/goal/risk/commitment) require a relevance hit.
// This split is the core retrieval design decision — see README.
const PROFILE_CATEGORIES = new Set(['preference', 'constraint']);
const PROFILE_BASELINE = 0.2;

export interface RetrievalResult {
  selected: Memory[]; // injected into the prompt (== "used")
  trace: RetrievalTrace;
}

/**
 * Hybrid keyword + recency retrieval with a profile-category floor. Every score
 * component is returned in the trace so the debug panel can explain selection.
 * Embeddings are the documented upgrade (README) — the interface wouldn't change.
 */
export class RetrievalService {
  private memories: MemoriesRepo;
  constructor(db: DB) {
    this.memories = new MemoriesRepo(db);
  }

  retrieve(userId: string, queryText: string): RetrievalResult {
    const pool = this.memories.retrievable(userId); // approved only
    const queryTokens = unique(tokenize(queryText));
    const qSet = new Set(queryTokens);
    const now = Date.now();

    const scored = pool.map((m) => {
      const isProfile = PROFILE_CATEGORIES.has(m.category);
      const lexical = keywordOverlap(qSet, m);
      const relevance = isProfile ? Math.max(lexical, PROFILE_BASELINE) : lexical;
      const recency = recencyScore(m, now);
      const score = RELEVANCE_WEIGHT * relevance + RECENCY_WEIGHT * recency;
      // Episodic memories must earn a lexical hit; profile memories are always eligible.
      const eligible = isProfile || lexical > 0;
      return { memory: m, relevance, recency, score, eligible };
    });

    scored.sort((a, b) => b.score - a.score);

    const selected = scored
      .filter((s) => s.eligible && s.score >= SCORE_THRESHOLD)
      .slice(0, MAX_INJECTED);
    const selectedIds = new Set(selected.map((s) => s.memory.id));

    const trace: RetrievalTrace = {
      query_tokens: queryTokens,
      used_memory_ids: selected.map((s) => s.memory.id),
      considered: scored.map((s) => ({
        memory_id: s.memory.id,
        canonical_text: s.memory.canonical_text,
        category: s.memory.category,
        score: round(s.score),
        relevance: round(s.relevance),
        recency: round(s.recency),
        used: selectedIds.has(s.memory.id),
      })),
      notes: [],
    };
    if (pool.length === 0) trace.notes.push('No approved memories for this user yet.');
    else if (selected.length === 0)
      trace.notes.push('Approved memories exist but none matched the query above threshold.');

    return { selected: selected.map((s) => s.memory), trace };
  }
}

function keywordOverlap(querySet: Set<string>, m: Memory): number {
  if (querySet.size === 0) return 0;
  const memTokens = new Set([...tokenize(m.canonical_text), m.category]);
  let hits = 0;
  for (const t of querySet) if (memTokens.has(t)) hits++;
  // Normalize by query size so short, focused queries aren't penalized.
  return hits / querySet.size;
}

function recencyScore(m: Memory, now: number): number {
  const ref = new Date(m.last_used_at ?? m.updated_at).getTime();
  const ageDays = Math.max(0, (now - ref) / (1000 * 60 * 60 * 24));
  return Math.pow(0.5, ageDays / RECENCY_HALFLIFE_DAYS); // 1.0 fresh -> decays
}

function unique<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}
function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
