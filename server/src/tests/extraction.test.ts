import { describe, expect, it, beforeEach } from 'vitest';
import { openDb, type DB } from '../db/database.js';
import { extractionResultSchema } from '../domain/schemas.js';
import { ExtractionService } from '../services/extraction.service.js';
import { MockProvider } from '../services/llm/mock.js';
import type { LLMProvider } from '../services/llm/provider.js';
import { MessagesRepo } from '../repositories/messages.repo.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';

function freshDb(): DB {
  const db = openDb(':memory:');
  db.prepare('INSERT INTO accounts (id,name,created_at) VALUES (?,?,?)').run('a1', 'Acct', 'now');
  db.prepare('INSERT INTO users (id,account_id,name,email,created_at) VALUES (?,?,?,?,?)').run(
    'u1', 'a1', 'User', null, 'now',
  );
  db.prepare(
    'INSERT INTO conversations (id,account_id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?,?)',
  ).run('c1', 'a1', 'u1', null, 'now', 'now');
  return db;
}

describe('extraction output validation (Zod boundary)', () => {
  it('rejects malformed model output', () => {
    const bad = { candidates: [{ category: 'unknown', confidence: 5 }] };
    expect(extractionResultSchema.safeParse(bad).success).toBe(false);
  });

  it('accepts a well-formed candidate', () => {
    const good = {
      candidates: [
        {
          remember: true,
          category: 'preference',
          canonical_text: 'User prefers email.',
          source_quote: 'reach me over email',
          confidence: 0.9,
          reason: 'explicit preference',
        },
      ],
    };
    expect(extractionResultSchema.safeParse(good).success).toBe(true);
  });
});

describe('ExtractionService pipeline', () => {
  let db: DB;
  let service: ExtractionService;
  let messages: MessagesRepo;
  let memories: MemoriesRepo;

  beforeEach(() => {
    db = freshDb();
    service = new ExtractionService(db, new MockProvider());
    messages = new MessagesRepo(db);
    memories = new MemoriesRepo(db);
  });

  it('creates a candidate (not auto-approved) from a clear preference', async () => {
    const m = messages.create('c1', 'user', 'Please reach me over email, I never check Slack.');
    const outcome = await service.run(m, '');
    expect(outcome.created.length).toBeGreaterThan(0);
    expect(outcome.created.every((c) => c.status === 'candidate')).toBe(true);
  });

  it('deduplicates a repeated fact across two messages', async () => {
    const m1 = messages.create('c1', 'user', 'Please reach me over email.');
    await service.run(m1, '');
    const m2 = messages.create('c1', 'user', 'Reach me over email please.');
    const outcome = await service.run(m2, '');
    expect(outcome.skippedDuplicates.length).toBeGreaterThan(0);
  });

  it('handles a "forget that" instruction by archiving/rejecting recent memories', async () => {
    const m1 = messages.create('c1', 'user', 'Please reach me over email.');
    const first = await service.run(m1, '');
    expect(first.created.length).toBeGreaterThan(0);

    const m2 = messages.create('c1', 'user', 'Actually, forget that.');
    const outcome = await service.run(m2, '');
    expect(outcome.forget?.triggered).toBe(true);
    expect(outcome.forget?.archived.length).toBeGreaterThan(0);
    // The candidate should no longer be in the active set.
    expect(memories.activeForDedup('u1').length).toBe(0);
  });

  it('never throws on provider failure; surfaces it as a validation error', async () => {
    const flaky: LLMProvider = {
      name: 'flaky',
      async extract() {
        throw new Error('boom');
      },
      async generate() {
        return '';
      },
    };
    const svc = new ExtractionService(db, flaky);
    const m = messages.create('c1', 'user', 'reach me over email');
    const outcome = await svc.run(m, '');
    expect(outcome.created).toEqual([]);
    expect(outcome.validationErrors.length).toBeGreaterThan(0);
  });
});
