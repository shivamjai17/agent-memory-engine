import { nanoid } from 'nanoid';
import type { DB } from './database.js';
import { getDb, nowIso, toJson } from './database.js';
import type { RetrievalTrace } from '../domain/types.js';

const ACCOUNT_ID = 'acc_demo';
const USER_ID = 'usr_dana';

/** Seeds demo data exactly once. Safe to call on every boot. */
export function ensureSeeded(db: DB): void {
  const exists = db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(ACCOUNT_ID);
  if (exists) return;
  seed(db);
}

function seed(db: DB): void {
  const t = (offsetMin: number) => new Date(Date.now() - offsetMin * 60_000).toISOString();

  db.prepare('INSERT INTO accounts (id, name, created_at) VALUES (?, ?, ?)').run(
    ACCOUNT_ID,
    'Northwind Success',
    t(600),
  );
  db.prepare(
    'INSERT INTO users (id, account_id, name, email, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(USER_ID, ACCOUNT_ID, 'Dana Lee', 'dana@northwind.example', t(600));

  const mem = (
    category: string,
    text: string,
    status: string,
    confidence: number,
    convId: string | null,
    srcMsgId: string | null,
    ageMin: number,
  ): string => {
    const id = `mem_${nanoid(10)}`;
    db.prepare(
      `INSERT INTO memories
        (id, account_id, user_id, conversation_id, source_message_id, category,
         canonical_text, source_quote, confidence, rationale, status, superseded_by,
         created_at, updated_at, last_used_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id, ACCOUNT_ID, USER_ID, convId, srcMsgId, category, text, null, confidence,
      'seeded', status, null, t(ageMin), t(ageMin), null,
    );
    db.prepare(
      'INSERT INTO memory_events (id, memory_id, type, detail, conversation_id, created_at) VALUES (?,?,?,?,?,?)',
    ).run(`evt_${nanoid(10)}`, id, 'created', toJson({ seeded: true }), convId, t(ageMin));
    if (status === 'approved') {
      db.prepare(
        'INSERT INTO memory_events (id, memory_id, type, detail, conversation_id, created_at) VALUES (?,?,?,?,?,?)',
      ).run(`evt_${nanoid(10)}`, id, 'approved', null, convId, t(ageMin - 1));
    }
    return id;
  };

  const conv = (title: string, ageMin: number): string => {
    const id = `conv_${nanoid(10)}`;
    db.prepare(
      'INSERT INTO conversations (id, account_id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    ).run(id, ACCOUNT_ID, USER_ID, title, t(ageMin), t(ageMin));
    return id;
  };

  const msg = (
    convId: string,
    role: string,
    content: string,
    ageMin: number,
    metadata?: Record<string, unknown>,
  ): string => {
    const id = `msg_${nanoid(10)}`;
    db.prepare(
      'INSERT INTO messages (id, conversation_id, role, content, metadata, created_at) VALUES (?,?,?,?,?,?)',
    ).run(id, convId, role, content, toJson(metadata ?? null), t(ageMin));
    return id;
  };

  // --- Conversation 1: kickoff (where the durable facts are first stated) ---
  const c1 = conv('Kickoff call recap', 500);
  const u1 = msg(
    c1,
    'user',
    "Hi, I'm Dana from Northwind. Please always reach me over email — I never check Slack.",
    500,
  );
  msg(c1, 'assistant', "Great to meet you, Dana! I'll keep all our communication over email.", 499);
  const emailPref = mem('preference', 'User prefers to be contacted via email.', 'approved', 0.92, c1, u1, 498);
  mem('fact', 'User works at Northwind.', 'approved', 0.88, c1, u1, 498);

  // --- Conversation 2: goals + constraints ---
  const c2 = conv('Project goals', 300);
  const u2 = msg(
    c2,
    'user',
    "We're hoping to launch the analytics dashboard before the end of Q3. Our budget is capped at $10k, can't go over.",
    300,
  );
  msg(c2, 'assistant', 'Got it — targeting a Q3 launch within the $10k budget.', 299);
  mem('goal', 'User wants to launch the analytics dashboard before end of Q3.', 'approved', 0.8, c2, u2, 298);
  mem('constraint', 'Budget is capped at $10k.', 'approved', 0.85, c2, u2, 298);

  // --- Conversation 3: later reuse + a pending candidate for the review inbox ---
  const c3 = conv('Onboarding docs request', 60);
  msg(c3, 'user', 'Can you send me the onboarding docs when they are ready?', 60);
  // Assistant reply that reused the email preference; trace recorded in metadata.
  const trace: RetrievalTrace = {
    query_tokens: ['send', 'onboarding', 'docs', 'ready'],
    used_memory_ids: [emailPref],
    considered: [
      {
        memory_id: emailPref,
        canonical_text: 'User prefers to be contacted via email.',
        category: 'preference',
        score: 0.62,
        relevance: 0.5,
        recency: 0.98,
        used: true,
      },
    ],
    notes: ['Seeded example of memory reuse.'],
  };
  msg(
    c3,
    'assistant',
    "Absolutely — I'll send the onboarding docs over email as soon as they're ready.",
    59,
    { retrieval: trace },
  );
  // A fresh candidate awaiting review (so the inbox is non-empty on first load).
  const u3b = msg(c3, 'user', "By the way, I'd prefer weekly check-ins rather than daily ones.", 58);
  mem('preference', 'User prefers weekly check-ins over daily ones.', 'candidate', 0.74, c3, u3b, 57);

  // Mark the email preference as recently used so recency reflects the reuse.
  db.prepare('UPDATE memories SET last_used_at = ? WHERE id = ?').run(t(59), emailPref);
  db.prepare(
    'INSERT INTO memory_events (id, memory_id, type, detail, conversation_id, created_at) VALUES (?,?,?,?,?,?)',
  ).run(`evt_${nanoid(10)}`, emailPref, 'used', toJson({ seeded: true }), c3, t(59));

  console.log('[seed] demo data created (account=Northwind Success, user=Dana Lee).');
}

// Allow `npm run seed` to (re)initialize.
if (import.meta.url === `file://${process.argv[1]}`) {
  const db = getDb();
  ensureSeeded(db);
  console.log('[seed] done.');
}
