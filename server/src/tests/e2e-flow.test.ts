import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../app.js';
import { openDb, type DB } from '../db/database.js';
import { MockProvider } from '../services/llm/mock.js';
import { detectConflicts } from '../services/conflict.service.js';
import type { Memory } from '../domain/types.js';

let server: Server;
let baseUrl: string;
let db: DB;

beforeAll(async () => {
  db = openDb(':memory:');
  db.prepare('INSERT INTO accounts (id,name,created_at) VALUES (?,?,?)').run('a1', 'A', 'now');
  db.prepare('INSERT INTO users (id,account_id,name,email,created_at) VALUES (?,?,?,?,?)').run(
    'u1', 'a1', 'U', null, 'now',
  );
  const app = createApp(db, new MockProvider());
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(() => {
  server?.close();
});

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'content-type': 'application/json' },
    ...init,
  });
  return { status: res.status, body: await res.json() };
}

describe('end-to-end: message -> candidate -> approve -> retrieve -> personalized reply', () => {
  it('runs the full loop over HTTP', async () => {
    // 1. Create a conversation
    const created = await api('/api/conversations', { method: 'POST', body: '{}' });
    expect(created.status).toBe(201);
    const convId = created.body.conversation.id;

    // 2. Send a message that states a durable preference
    const turn1 = await api(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: 'Please reach me over email, I never check Slack.' }),
    });
    expect(turn1.status).toBe(201);
    expect(turn1.body.extraction.created.length).toBeGreaterThan(0);
    const candidateId = turn1.body.extraction.created[0].id;

    // 3. The candidate is NOT yet used (unapproved)
    expect(turn1.body.retrieval.used_memory_ids).toHaveLength(0);

    // 4. Approve it
    const approved = await api(`/api/memories/${candidateId}/approve`, { method: 'POST' });
    expect(approved.body.memory.status).toBe('approved');

    // 5. New message that should retrieve + use the approved memory
    const turn2 = await api(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: 'Can you send me the onboarding docs?' }),
    });
    expect(turn2.body.retrieval.used_memory_ids).toContain(candidateId);
    expect(turn2.body.assistant_message.content.toLowerCase()).toContain('email');

    // 6. Debug endpoint reflects the latest trace
    const debug = await api(`/api/debug/conversations/${convId}`);
    expect(debug.body.latest_response.retrieval.used_memory_ids).toContain(candidateId);

    // 7. Archived memory is never retrieved again
    await api(`/api/memories/${candidateId}/archive`, { method: 'POST' });
    const turn3 = await api(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: 'And email me the invoice too?' }),
    });
    expect(turn3.body.retrieval.used_memory_ids).not.toContain(candidateId);
  });

  it('returns a consistent 400 error envelope on invalid input', async () => {
    const created = await api('/api/conversations', { method: 'POST', body: '{}' });
    const convId = created.body.conversation.id;
    const bad = await api(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: '' }),
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('bad_request');
  });
});

describe('conflict detection (Bonus A)', () => {
  it('flags prefers email vs prefers Slack', () => {
    const mk = (id: string, text: string): Memory => ({
      id, account_id: 'a1', user_id: 'u1', conversation_id: null, source_message_id: null,
      category: 'preference', canonical_text: text, source_quote: null, confidence: 0.9,
      rationale: null, status: 'approved', superseded_by: null,
      created_at: 'now', updated_at: 'now', last_used_at: null,
    });
    const conflicts = detectConflicts([
      mk('m1', 'User prefers to be contacted via email.'),
      mk('m2', 'User prefers to be contacted via slack.'),
    ]);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].memories.map((m) => m.value).sort()).toEqual(['email', 'slack']);
  });
});
