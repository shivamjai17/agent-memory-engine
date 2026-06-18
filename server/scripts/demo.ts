/**
 * One-command scripted demo of the full memory loop, printed to the console:
 *   extract a candidate -> review it -> approve -> retrieve it on a later turn
 *   -> personalized response -> inspect the audit trail.
 *
 * Runs against a fresh in-memory database and whichever provider is configured
 * (mock by default; real Anthropic if ANTHROPIC_API_KEY is set). No server needed.
 *
 *   npm run demo
 */
import { openDb } from '../src/db/database.js';
import { createProvider } from '../src/services/llm/index.js';
import { ConversationsRepo } from '../src/repositories/conversations.repo.js';
import { TurnService } from '../src/services/turn.service.js';
import { MemoryService } from '../src/services/memory.service.js';
import { MemoriesRepo } from '../src/repositories/memories.repo.js';
import { nowIso } from '../src/db/database.js';

const line = (s = '') => console.log(s);
const h = (s: string) => {
  line();
  line('━'.repeat(64));
  line(`  ${s}`);
  line('━'.repeat(64));
};

async function main() {
  const db = openDb(':memory:');
  // Minimal account/user (the demo doesn't depend on seed data).
  db.prepare('INSERT INTO accounts (id,name,created_at) VALUES (?,?,?)').run('a1', 'Demo Co', nowIso());
  db.prepare('INSERT INTO users (id,account_id,name,email,created_at) VALUES (?,?,?,?,?)').run(
    'u1', 'a1', 'Dana', 'dana@demo.example', nowIso(),
  );

  const provider = createProvider();
  const conversations = new ConversationsRepo(db);
  const turn = new TurnService(db, provider);
  const memoryService = new MemoryService(db);
  const memories = new MemoriesRepo(db);

  line(`Provider: ${provider.name}`);
  const conv = conversations.create('a1', 'u1', 'Demo conversation');

  h('TURN 1 — user states a durable preference');
  const t1 = await turn.handleUserMessage(
    conv,
    'Please reach me over email — I never check Slack.',
  );
  line(`User:      Please reach me over email — I never check Slack.`);
  line(`Assistant: ${t1.assistantMessage.content}`);
  line();
  line(`Extracted ${t1.extraction.created.length} candidate(s) for review:`);
  for (const c of t1.extraction.created) {
    line(`  • [${c.category}] "${c.canonical_text}" (confidence ${c.confidence}) — status=${c.status}`);
  }
  line(`Memories used in this reply: ${t1.retrieval.used_memory_ids.length} (candidates are not eligible yet)`);

  h('REVIEW — a human approves the candidate');
  const candidate = t1.extraction.created[0];
  if (!candidate) {
    line('No candidate was produced; aborting demo.');
    return;
  }
  const approved = memoryService.approve(candidate.id);
  line(`Approved: ${approved.id} -> status=${approved.status}`);

  h('TURN 2 — a later, related request should reuse the approved memory');
  const t2 = await turn.handleUserMessage(conv, 'Can you send me the onboarding docs?');
  line(`User:      Can you send me the onboarding docs?`);
  line(`Assistant: ${t2.assistantMessage.content}`);
  line();
  line('Retrieval trace (what the engine considered):');
  for (const c of t2.retrieval.considered) {
    line(
      `  • ${c.used ? '✓ USED ' : '       '} [${c.category}] "${c.canonical_text}" ` +
        `score=${c.score} (relevance=${c.relevance}, recency=${c.recency})`,
    );
  }

  h('AUDIT — full lifecycle of the memory');
  for (const e of memoryService.history(candidate.id)) {
    line(`  ${e.created_at}  ${e.type}${e.detail ? '  ' + JSON.stringify(e.detail) : ''}`);
  }

  h('FORGET — user retracts; recent memories are archived');
  const t3 = await turn.handleUserMessage(conv, 'Actually, forget that about email.');
  line(`User:      Actually, forget that about email.`);
  line(`Forget triggered: ${t3.extraction.forget?.triggered}; archived ${t3.extraction.forget?.archived.length ?? 0} memory(ies)`);
  line(`Approved memories remaining: ${memories.retrievable('u1').length}`);

  line();
  line('Demo complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
