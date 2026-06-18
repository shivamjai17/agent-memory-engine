import type { DB } from '../db/database.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';
import { EventsRepo } from '../repositories/events.repo.js';
import type { Memory, MemoryCategory, MemoryEvent } from '../domain/types.js';

export class MemoryNotFoundError extends Error {
  constructor(id: string) {
    super(`Memory ${id} not found`);
    this.name = 'MemoryNotFoundError';
  }
}

export class InvalidTransitionError extends Error {
  constructor(from: string, action: string) {
    super(`Cannot ${action} a memory in status "${from}"`);
    this.name = 'InvalidTransitionError';
  }
}

/**
 * Owns all status transitions so that the audit trail can never be bypassed:
 * every mutating method records a memory_event.
 */
export class MemoryService {
  private memories: MemoriesRepo;
  private events: EventsRepo;

  constructor(db: DB) {
    this.memories = new MemoriesRepo(db);
    this.events = new EventsRepo(db);
  }

  private require(id: string): Memory {
    const m = this.memories.get(id);
    if (!m) throw new MemoryNotFoundError(id);
    return m;
  }

  approve(id: string): Memory {
    const m = this.require(id);
    if (m.status !== 'candidate' && m.status !== 'archived') {
      throw new InvalidTransitionError(m.status, 'approve');
    }
    this.memories.updateStatus(id, 'approved');
    this.events.record(id, m.status === 'archived' ? 'restored' : 'approved');
    return this.require(id);
  }

  reject(id: string): Memory {
    const m = this.require(id);
    if (m.status !== 'candidate') throw new InvalidTransitionError(m.status, 'reject');
    this.memories.updateStatus(id, 'rejected');
    this.events.record(id, 'rejected');
    return this.require(id);
  }

  edit(
    id: string,
    fields: Partial<Pick<Memory, 'canonical_text' | 'category' | 'confidence'>>,
  ): Memory {
    const before = this.require(id);
    if (before.status === 'deleted') throw new InvalidTransitionError(before.status, 'edit');
    this.memories.updateFields(id, fields);
    this.events.record(id, 'edited', {
      before: {
        canonical_text: before.canonical_text,
        category: before.category,
        confidence: before.confidence,
      },
      after: fields,
    });
    return this.require(id);
  }

  archive(id: string): Memory {
    const m = this.require(id);
    if (m.status !== 'approved') throw new InvalidTransitionError(m.status, 'archive');
    this.memories.updateStatus(id, 'archived');
    this.events.record(id, 'archived');
    return this.require(id);
  }

  /** Soft delete: row stays for audit, but it can never be retrieved again. */
  softDelete(id: string): Memory {
    const m = this.require(id);
    this.memories.updateStatus(id, 'deleted');
    this.events.record(id, 'deleted', { mode: 'soft' });
    return this.require(id);
  }

  /** Hard delete (privacy path): row + events are removed entirely. */
  hardDelete(id: string): void {
    this.require(id);
    this.memories.hardDelete(id);
  }

  /** Mark a memory authoritative over another (conflict resolution). */
  supersede(authoritativeId: string, losingId: string): void {
    this.require(authoritativeId);
    const losing = this.require(losingId);
    this.memories.setSupersededBy(losingId, authoritativeId);
    if (losing.status === 'approved') {
      this.memories.updateStatus(losingId, 'archived');
      this.events.record(losingId, 'archived', { reason: 'superseded', by: authoritativeId });
    }
    this.events.record(authoritativeId, 'edited', { marked_authoritative_over: losingId });
  }

  recordUsed(id: string, conversationId: string, detail?: Record<string, unknown>): void {
    this.memories.markUsed(id);
    this.events.record(id, 'used', detail, conversationId);
  }

  history(id: string): MemoryEvent[] {
    this.require(id);
    return this.events.listForMemory(id);
  }
}
