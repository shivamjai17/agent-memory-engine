import { describe, expect, it, beforeEach } from 'vitest';
import { openDb, type DB } from '../db/database.js';
import { MemoryService, InvalidTransitionError } from '../services/memory.service.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';
import { RetrievalService } from '../services/retrieval.service.js';

function seedMemory(db: DB, status: string) {
  const repo = new MemoriesRepo(db);
  return repo.create({
    account_id: 'a1',
    user_id: 'u1',
    conversation_id: null,
    source_message_id: null,
    category: 'preference',
    canonical_text: 'User prefers email contact channel.',
    source_quote: null,
    confidence: 0.9,
    rationale: null,
    status: status as any,
  });
}

function base(): DB {
  const db = openDb(':memory:');
  db.prepare('INSERT INTO accounts (id,name,created_at) VALUES (?,?,?)').run('a1', 'A', 'now');
  db.prepare('INSERT INTO users (id,account_id,name,email,created_at) VALUES (?,?,?,?,?)').run(
    'u1', 'a1', 'U', null, 'now',
  );
  return db;
}

describe('memory lifecycle', () => {
  let db: DB;
  let svc: MemoryService;
  beforeEach(() => {
    db = base();
    svc = new MemoryService(db);
  });

  it('approve transitions candidate -> approved and audits it', () => {
    const m = seedMemory(db, 'candidate');
    const approved = svc.approve(m.id);
    expect(approved.status).toBe('approved');
    const events = svc.history(m.id).map((e) => e.type);
    expect(events).toContain('approved');
  });

  it('rejects an invalid transition (approve an already-approved memory)', () => {
    const m = seedMemory(db, 'approved');
    expect(() => svc.approve(m.id)).toThrow(InvalidTransitionError);
  });

  it('edit records before/after in the audit trail', () => {
    const m = seedMemory(db, 'candidate');
    svc.edit(m.id, { canonical_text: 'User prefers Slack.' });
    const edit = svc.history(m.id).find((e) => e.type === 'edited');
    expect(edit?.detail).toMatchObject({ after: { canonical_text: 'User prefers Slack.' } });
  });

  it('archived and deleted memories are never retrievable', () => {
    const approved = seedMemory(db, 'approved');
    const retrieval = new RetrievalService(db);
    // sanity: retrievable before archive
    expect(retrieval.retrieve('u1', 'email contact').trace.considered.length).toBe(1);

    svc.archive(approved.id);
    expect(retrieval.retrieve('u1', 'email contact').selected).toHaveLength(0);

    const approved2 = seedMemory(db, 'approved');
    svc.softDelete(approved2.id);
    const after = retrieval.retrieve('u1', 'email contact');
    expect(after.selected.find((m) => m.id === approved2.id)).toBeUndefined();
  });

  it('hard delete removes the row and its events entirely', () => {
    const m = seedMemory(db, 'approved');
    svc.recordUsed(m.id, 'c1');
    svc.hardDelete(m.id);
    const repo = new MemoriesRepo(db);
    expect(repo.get(m.id)).toBeUndefined();
    const events = db
      .prepare('SELECT count(*) c FROM memory_events WHERE memory_id = ?')
      .get(m.id) as { c: number };
    expect(events.c).toBe(0);
  });
});
