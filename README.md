# Agent Memory & Personalization Engine

A memory subsystem for an AI customer-success assistant. It reads conversations,
**extracts durable facts** about a user, holds them as **reviewable candidates**,
runs a **human approval workflow**, then **retrieves approved memories** on later
turns to **personalize** responses — with a **debug/audit layer** that shows exactly
what was remembered, why, and what got used.

The defining design choice: **a memory is never used until a human approves it.**
Extraction proposes, people dispose, and retrieval only ever sees approved memories.

> Stack: Node 22 + TypeScript + Express + `node:sqlite` + Zod on the backend, React +
> Vite on the frontend, real Anthropic provider with a deterministic mock fallback.

---

## Architecture

![Architecture](agent-memory-engine/architecture.png)

Each layer has one job and talks only to the layer below it:

- **Frontend (`web/`)** — a React review console: Conversations, Review queue,
  Memory profile, and a Debug panel. Talks to the API over `/api` with a typed fetch
  client.
- **API (`server/src/routes` + `middleware`)** — thin Express routers. They do HTTP,
  Zod validation, and a consistent error envelope, nothing more. `createApp(db, llm)`
  takes its dependencies as arguments, so tests build a real app over an in-memory DB.
- **Services (`server/src/services`)** — all the logic. `TurnService` orchestrates a
  turn; `Extraction`, `Retrieval`, and `Memory` are the core; `Dedup`, `Conflict`, and
  `Redaction` support them. The `llm/` folder holds the provider interface and its two
  implementations.
- **Repositories (`server/src/repositories`)** — the only code that touches SQL, one
  per table.
- **Storage (`server/src/db`)** — SQLite through Node's built-in `node:sqlite`, behind a
  tiny adapter. The schema is plain, Postgres-portable SQL.

---

## Quick start

Two processes. The backend runs with **no external services and no API key** (it falls
back to a deterministic mock model), so a reviewer can clone and run immediately.

```bash
# 1) API  (Node 22.5+ required — uses the built-in node:sqlite, no native build step)
cd server
npm install
npm start            # seeds demo data, listens on http://localhost:4000

# 2) Web  (separate terminal)
cd web
npm install
npm run dev          # http://localhost:5173  (proxies /api to :4000)
```

Open the web app: send a message in **Conversations**, approve what it extracted in the
**Review queue**, send a related message, and watch it get reused (inspect the **Debug**
tab for the retrieval trace).

**See the whole loop in one command, no browser:**

```bash
cd server && npm run demo
```

**Run the tests** (20 across extraction, dedup, lifecycle, and an end-to-end flow):

```bash
cd server && npm test
```

### Using the real Anthropic model

```bash
cd server
LLM model key is explicitly added in .env
npm start
```

With a key present the engine uses the real model (`claude-sonnet-4-6` by default) via
**forced tool-use** for structured extraction. With no key it logs a notice and uses the
mock. Force either way with `LLM_PROVIDER=mock|anthropic`.

> **Node version.** The store uses Node's built-in `node:sqlite` (Node 22.5+), so there
> is nothing to compile and no native dependency. The original `better-sqlite3` plan was
> dropped for this reason — see "Trade-offs."

---

## Requirements coverage

Mapping each item in the brief to where it lives, so nothing has to be hunted for.

### Part 1A — Backend API & data model

| Requirement | Where |
|---|---|
| Account + end user; schema ready for multi-tenancy | `db/schema.sql` (`accounts`, `users`, account-scoped rows), `db/seed.ts` |
| Conversations: create/list/read + message history (role, content, timestamp, metadata) | `routes/conversations.routes.ts`, `repositories/{conversations,messages}.repo.ts` |
| Candidate memories: type, canonical text, source message id, confidence, rationale, status | `memories` table, `domain/types.ts`, `services/extraction.service.ts` |
| Approved memories: approve / edit / archive / delete / list + created/updated/last_used | `services/memory.service.ts`, `routes/memories.routes.ts` |
| Categories: preference, fact, goal, risk, commitment, constraint | `domain/types.ts` (`MEMORY_CATEGORIES`) |
| Memory events audit trail (created/approved/edited/archived/deleted/used) | `memory_events` table, `repositories/events.repo.ts`, written on every mutation |
| Zod validation + consistent error responses | `domain/schemas.ts`, `middleware/http.ts` |
| Debug endpoint: conversation state, candidates, approved, memories used for latest response | `routes/debug.routes.ts` |

### Part 1B — Memory extraction pipeline

| Requirement | Where |
|---|---|
| Structured extraction over user messages / windows | `services/extraction.service.ts`, `services/llm/anthropic.ts` (forced tool-use) |
| JSON with text, category, confidence, source quote, reason | `domain/schemas.ts` (`extractedMemory`), `prompts/prompts.ts` |
| Validate model output before storing; surface invalid output | Zod re-validation in `extraction.service.ts`; counts returned in the turn result + debug |
| Deduplicate similar memories before creating candidates | `services/dedup.service.ts` |
| No auto-approve — a review queue | candidates persist as `status='candidate'`; only a human transition approves |
| "Forget that" / "do not remember this" handling | `extraction.service.ts` forget-check (archives recent, skips extraction that turn) |

### Part 1C — Retrieval & assistant response

| Requirement | Where |
|---|---|
| Retrieval (keyword / embeddings / hybrid) | `services/retrieval.service.ts` — keyword overlap + recency hybrid |
| Rank by relevance + recency; avoid unrelated injection | scoring + threshold + cap in `retrieval.service.ts` |
| Natural response that uses memories without leaking internals | `prompts/prompts.ts` (`ASSISTANT_SYSTEM`) |
| Metadata: memory IDs considered vs actually used | `RetrievalTrace` returned on every turn and in the debug endpoint |
| Archived/deleted never used | `MemoriesRepo.retrievable()` filters to `status='approved'` only |
| ≥3 seed conversations showing creation + later reuse | `db/seed.ts` (Kickoff, Project goals, Onboarding-docs request) |

### Part 1D — Frontend

| Requirement | Where |
|---|---|
| Conversation view: history, input, loading/error states, responses | `components/ConversationView.tsx` (optimistic send + animated "thinking" indicator) |
| Review inbox: confidence, category, source quote, approve/edit/reject | `components/MemoryInbox.tsx` |
| Approved profile: edit, archive, delete, inspect history | `components/MemoryProfile.tsx` |
| Debug panel: retrieved memories for latest response | `components/DebugPanel.tsx` |
| Clear empty states + validation feedback | empty states in every panel; API errors surfaced inline |

### Part 1E — Tests & quality

| Requirement | Where |
|---|---|
| Unit: extraction output parsing & validation | `tests/extraction.test.ts` |
| Unit: deduplication + deletion/archive behavior | `tests/dedup.test.ts`, `tests/memory-lifecycle.test.ts` |
| Integration / scripted demo: message → candidate → approve → retrieve → response | `tests/e2e-flow.test.ts`, `scripts/demo.ts` |
| Documented limitations | this README ("Trade-offs & known limitations") |

### Bonus extensions implemented

**Extension A — Conflict detection & resolution** and **Extension C — Privacy & data
controls.** (Extension B, the eval harness, was not built — see "Trade-offs.")

| Requirement | Where |
|---|---|
| A: detect conflicts (e.g. email vs Slack) | `services/conflict.service.ts`, `GET /api/memories/conflicts` |
| A: show conflicts in the review UI | banner in `components/MemoryProfile.tsx` |
| A: mark one memory authoritative / supersede | `superseded_by` column + `POST /api/memories/:id/supersede` |
| A: a test for conflict detection | `tests/e2e-flow.test.ts` ("conflict detection (Bonus A)") |
| C: account-level memory export | `GET /api/memories/export` |
| C: hard delete that prevents future retrieval | `DELETE /api/memories/:id?hard=true` (`MemoriesRepo.hardDelete`) |
| C: redaction for secrets/PII | `services/redaction.service.ts`, applied at extraction + `POST /api/memories/redact-preview` |
| C: document where raw history is retained | "Privacy assumptions" below |

---

## Data model — one `memories` table with a status

Rather than separate `candidate_memories` / `approved_memories` tables, there is **one
`memories` table carrying a `status`**. Reasons:

- **Identity is stable across review.** Approving doesn't copy a row and mint a new id;
  the same memory keeps its id from extraction through use, so the audit trail is one
  unbroken thread.
- **The lifecycle is a state machine**, and a status column models it directly.
  `MemoryService` owns the legal transitions and rejects illegal ones (e.g. approving an
  already-approved memory → HTTP 409).
- **Retrieval filters on `status = 'approved'`** — one indexed predicate is the entire
  enforcement of "only approved memories are ever used."

```mermaid
stateDiagram-v2
    [*] --> candidate: extracted
    candidate --> approved: approve
    candidate --> rejected: reject
    candidate --> archived: forget instruction
    approved --> approved: edit
    approved --> archived: archive
    archived --> approved: restore
    approved --> deleted: soft delete
    archived --> deleted: soft delete
    deleted --> [*]: hard delete removes row
    note right of approved
        only memories in the
        approved state are ever
        retrieved or injected
    end note
```

A separate, **append-only `memory_events` table** records every transition (`created`,
`approved`, `edited`, `archived`, `used`, …). That is the audit log behind the History
view; append-only on purpose, so you can always reconstruct how a memory reached its
current state.

Categories: `preference`, `fact`, `goal`, `risk`, `commitment`, `constraint`.

> **Portability.** `schema.sql` is plain SQL and the data layer is isolated behind a tiny
> adapter + repositories, so moving to Postgres is "re-implement `database.ts` and swap
> the driver," not a rewrite.

---

## What happens on a turn

```mermaid
sequenceDiagram
    actor U as User (web)
    participant API as TurnService
    participant X as Extraction
    participant LLM as LLM Provider
    participant R as Retrieval
    participant DB as SQLite
    U->>API: POST /conversations/:id/messages
    API->>DB: persist user message
    API->>X: extract(message)
    X->>LLM: structured extraction (forced tool-use)
    LLM-->>X: candidate JSON
    X->>X: Zod validate · dedup · redact
    X->>DB: insert candidate(s) (status=candidate) + event
    Note over X,R: new candidates are NOT eligible this turn — the review gate is the point
    API->>R: retrieve(userId, message)
    R->>DB: approved memories only
    R-->>API: ranked selection + full trace
    API->>LLM: generate(reply, selected memories)
    LLM-->>API: assistant text
    API->>DB: persist assistant msg + trace, mark memories used
    API-->>U: reply + extraction summary + retrieval trace
```

Extraction runs *before* retrieval, but newly extracted candidates are deliberately
**not** eligible the same turn.

---

## LLM integration

**Extraction is structured, not free-text.** The real provider uses **forced tool-use**:
the model must call an `extract_memories` tool whose schema is the candidate shape, so we
get typed JSON instead of prose to parse. Every candidate is then **re-validated with
Zod** before it can touch the database — the model is never trusted to be well-formed,
and rejected candidates are counted and surfaced in the turn result and debug state.

**The prompts are conservative and checked in** (`prompts/prompts.ts`). The extractor is
told to capture only durable, user-specific facts (not transient chit-chat), to quote the
source span, and to assign a confidence. Generation receives approved memories as a
compact profile block and is told to use them only when relevant.

**Two providers behind one interface** (`services/llm/provider.ts`): the real Anthropic
client and a **deterministic mock**. The mock is ~12 ordered regex rules that mirror the
real schema. It exists so reviewers can run keyless, so tests are reproducible (no network,
no nondeterminism), and so the system degrades gracefully if the API is down. The factory
picks the provider from env and **logs which one it chose**.

> The mock is intentionally naive — one candidate per category per message, simple
> patterns. It demonstrates the pipeline, not extraction quality. Judge extraction with a
> real key.

---

## Retrieval & state

Retrieval runs over **approved memories only** and scores each:

```
score = 0.75 · relevance + 0.25 · recency        (recency = 30-day exp. half-life)
```

`relevance` is keyword overlap between the query and the memory (lightly stemmed). The
selected set (score above a small threshold, capped at 6) is injected into the prompt and
recorded as **"used."**

**The key decision — a profile floor.** Pure keyword overlap fails the brief's own example:
"send me the docs" shares no words with "prefers email," so it would never surface. So
**stable preferences and hard constraints are treated as a standing user profile**: they
get a relevance floor and stay eligible every turn, ranked but never filtered out.
**Episodic categories** (`fact`, `goal`, `risk`, `commitment`) still require a lexical hit.
This mirrors how real assistants carry a small always-on profile alongside topically
retrieved memories — and it's why approving "prefers email" then asking for docs yields
"I'll follow up over email."

**Everything is traced.** The retrieval result carries every considered memory with its
relevance, recency, and final score, the query tokens, and human-readable notes. The Debug
panel renders this verbatim, so selection is never a black box.

**"Used" means "injected," and we say so.** We mark a memory used when it was placed in the
prompt. We can't *prove* the model leaned on it, so we don't overclaim it.

### De-duplication

New candidates are compared against existing candidate + approved memories of the **same
category** via **token Jaccard similarity** (threshold 0.6) over a stopword-filtered,
lightly-stemmed token set (crude suffix stripping so `contacted` ≈ `contact`). Near-dupes
are skipped and reported in the turn summary rather than silently dropped.

---

## Frontend

A restrained "memory operations console," not a marketing page. Four panels mirror the
lifecycle: **Conversations** (chat with optimistic send and an animated "thinking"
indicator while the live model works), **Review queue** (candidate cards with confidence,
category, source quote, and approve / save-and-approve / edit / reject), **Memory profile**
(approved + archived, with edit / archive / restore / delete and an expandable audit
trail, plus the conflict banner), and **Debug** (the considered-vs-used trace table with
every score component). Every panel has an explicit empty state, and API errors surface
inline.

---

## Bonus extensions

- **Extension A — Conflict detection.** `conflict.service.ts` flags approved memories that
  assert competing values for the same topic (e.g. contact via **email** vs **Slack**),
  shown as a banner in the Memory Profile; `superseded_by` + a supersede action resolve it.
- **Extension C — Privacy / redaction.** Secrets and PII (API keys, SSNs, card-shaped
  numbers, emails, phones) are redacted at extraction time before a candidate is stored.
  There's a `redact-preview` endpoint, a workspace **export** endpoint, and **hard delete**
  (irreversible, distinct from the auditable soft delete).

---

## Trade-offs & known limitations

Being explicit, since honest boundaries matter more than pretending there are none:

- **Keyword retrieval has a semantic ceiling.** Overlap + the profile floor handle the
  intended cases, but two differently-worded *episodic* memories about the same thing won't
  match. The upgrade is embeddings + vector search; the `RetrievalService` interface
  wouldn't change, only its internals. (The brief explicitly allows a simple, well-explained
  retrieval.)
- **The mock extractor is shallow** by design — one candidate per category per message.
  Judge extraction quality with a real key.
- **"Used" = "injected,"** not provably influential.
- **Redaction is pattern-based,** not a full DLP system; novel secret formats can slip
  through. A meaningful safety net, not a guarantee.
- **Conflict detection is value-hint-based** (a small map of channel/value synonyms), so it
  catches common contradiction shapes rather than arbitrary semantic conflict.
- **Single-writer SQLite**, fine for this scope; Postgres is the production move.
- **Auth/multitenancy** are modeled (accounts/users exist; rows are account-scoped) but not
  enforced — the API acts as the seeded account, since auth is out of scope per the brief.
- **Bonus B (eval harness) was not built.** With the time budget I chose to go deep on two
  extensions (A and C) that touch the core data model and product surface, rather than
  spread thin across three. The retrieval trace + e2e test already give a foothold for a
  harness.

### Privacy assumptions

Raw conversation history is retained in the `messages` table because extraction needs
context and the audit trail needs provenance. Memory **soft delete** keeps the row for
audit but makes it unretrievable; **hard delete** removes it entirely. PII is redacted from
memory text at write time, but the originating message is stored as sent — a production
system would extend redaction to message storage and add retention policies.

### Assumptions made (per "make a reasonable assumption and document it")

- One seeded workspace + user; the API operates as that account (auth out of scope).
- A user message is the unit of extraction (with recent turns as context), rather than
  re-scanning whole conversations each turn.
- "Forget that" targets recent memories in the current conversation and skips extraction
  for that turn, rather than attempting semantic resolution of *what* to forget.
- Confidence is captured and displayed but does not gate auto-approval — every memory goes
  through human review, which the brief treats as the expected default.

---

## What I'd improve with more time

Embeddings for episodic retrieval; promote extraction confidence into ranking and an
auto-approve threshold for high-confidence/low-risk categories; build Bonus B's eval
harness on top of the existing trace; richer conflict-resolution UI (merge, not just
supersede); enforce the account/user scoping that's already modeled; extend redaction to
stored messages with configurable retention.

---

## Notes for the walkthrough

A quick tour worth recording (or reading off `npm run demo`):

1. **One table, a status, an append-only event log** — why identity stays stable across
   review and how the audit trail falls out of that.
2. **Forced tool-use + Zod revalidation** — the model proposes typed candidates; the app
   trusts nothing unvalidated.
3. **The review gate** — candidates can't be used the turn they're born; approval is the
   bright line, enforced by a single `status = 'approved'` filter.
4. **The profile floor** — the one retrieval decision that makes "send the docs" → "I'll
   email you" work, and why it's principled rather than a hack.
5. **The Debug panel** — considered-vs-used with every score component, plus the conflict
   and redaction bonuses.
6. **Mock vs real provider** — same interface, why the mock exists, where it stops.

---

## Project layout

```
server/
  src/
    domain/         types + Zod schemas (the shared contract)
    db/             node:sqlite adapter, schema.sql, idempotent seed
    repositories/   data access, one per table
    services/
      llm/          provider interface + anthropic + deterministic mock + factory
      extraction.service.ts   message -> candidates
      retrieval.service.ts    approved memories -> ranked selection + trace
      memory.service.ts       status state machine + audit events
      dedup.service.ts        near-duplicate detection
      conflict.service.ts     contradiction detection (bonus A)
      redaction.service.ts    secret/PII redaction (bonus C)
      turn.service.ts         orchestrates one user turn end to end
    routes/         express routers: conversations, memories, debug
    app.ts          createApp(db, llm) — pure factory, no globals
  scripts/demo.ts   scripted end-to-end walkthrough
web/                React + Vite review console
docs/architecture.svg
```
