import { nanoid } from 'nanoid';
import type { DB } from '../db/database.js';
import { nowIso } from '../db/database.js';
import type { Memory, MemoryCategory, MemoryStatus } from '../domain/types.js';

export interface NewMemoryInput {
  account_id: string;
  user_id: string;
  conversation_id: string | null;
  source_message_id: string | null;
  category: MemoryCategory;
  canonical_text: string;
  source_quote: string | null;
  confidence: number;
  rationale: string | null;
  status?: MemoryStatus;
}

export class MemoriesRepo {
  constructor(private db: DB) {}

  create(input: NewMemoryInput): Memory {
    const now = nowIso();
    const row: Memory = {
      id: `mem_${nanoid(10)}`,
      account_id: input.account_id,
      user_id: input.user_id,
      conversation_id: input.conversation_id,
      source_message_id: input.source_message_id,
      category: input.category,
      canonical_text: input.canonical_text,
      source_quote: input.source_quote,
      confidence: input.confidence,
      rationale: input.rationale,
      status: input.status ?? 'candidate',
      superseded_by: null,
      created_at: now,
      updated_at: now,
      last_used_at: null,
    };
    this.db
      .prepare(
        `INSERT INTO memories
          (id, account_id, user_id, conversation_id, source_message_id, category,
           canonical_text, source_quote, confidence, rationale, status, superseded_by,
           created_at, updated_at, last_used_at)
         VALUES
          (@id, @account_id, @user_id, @conversation_id, @source_message_id, @category,
           @canonical_text, @source_quote, @confidence, @rationale, @status, @superseded_by,
           @created_at, @updated_at, @last_used_at)`,
      )
      .run(row);
    return row;
  }

  get(id: string): Memory | undefined {
    return this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as Memory | undefined;
  }

  list(filter: { user_id?: string; status?: MemoryStatus; category?: MemoryCategory }): Memory[] {
    const clauses: string[] = [];
    const params: Record<string, unknown> = {};
    if (filter.user_id) {
      clauses.push('user_id = @user_id');
      params.user_id = filter.user_id;
    }
    if (filter.status) {
      clauses.push('status = @status');
      params.status = filter.status;
    }
    if (filter.category) {
      clauses.push('category = @category');
      params.category = filter.category;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM memories ${where} ORDER BY updated_at DESC`)
      .all(params) as Memory[];
  }

  /** Approved, retrievable memories for a user. Excludes archived/deleted/rejected/candidate. */
  retrievable(userId: string): Memory[] {
    return this.db
      .prepare(`SELECT * FROM memories WHERE user_id = ? AND status = 'approved'`)
      .all(userId) as Memory[];
  }

  /** Candidate + approved memories, used for dedup checks against incoming candidates. */
  activeForDedup(userId: string): Memory[] {
    return this.db
      .prepare(
        `SELECT * FROM memories WHERE user_id = ? AND status IN ('candidate','approved')`,
      )
      .all(userId) as Memory[];
  }

  updateStatus(id: string, status: MemoryStatus): void {
    this.db
      .prepare('UPDATE memories SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, nowIso(), id);
  }

  updateFields(
    id: string,
    fields: Partial<Pick<Memory, 'canonical_text' | 'category' | 'confidence'>>,
  ): void {
    const sets: string[] = [];
    const params: Record<string, unknown> = { id, updated_at: nowIso() };
    for (const key of ['canonical_text', 'category', 'confidence'] as const) {
      if (fields[key] !== undefined) {
        sets.push(`${key} = @${key}`);
        params[key] = fields[key];
      }
    }
    if (!sets.length) return;
    this.db
      .prepare(`UPDATE memories SET ${sets.join(', ')}, updated_at = @updated_at WHERE id = @id`)
      .run(params);
  }

  markUsed(id: string): void {
    this.db.prepare('UPDATE memories SET last_used_at = ? WHERE id = ?').run(nowIso(), id);
  }

  setSupersededBy(id: string, supersededBy: string | null): void {
    this.db
      .prepare('UPDATE memories SET superseded_by = ?, updated_at = ? WHERE id = ?')
      .run(supersededBy, nowIso(), id);
  }

  /** Hard delete: removes the row and its events. Used by the privacy hard-delete path. */
  hardDelete(id: string): void {
    const tx = this.db.transaction((memoryId: string) => {
      this.db.prepare('DELETE FROM memory_events WHERE memory_id = ?').run(memoryId);
      this.db.prepare('DELETE FROM memories WHERE id = ?').run(memoryId);
    });
    tx(id);
  }
}
