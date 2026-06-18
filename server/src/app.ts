import express, { type Express } from 'express';
import cors from 'cors';
import type { DB } from './db/database.js';
import type { LLMProvider } from './services/llm/provider.js';
import { conversationsRouter } from './routes/conversations.routes.js';
import { memoriesRouter } from './routes/memories.routes.js';
import { debugRouter } from './routes/debug.routes.js';
import { errorHandler } from './middleware/http.js';

/**
 * Build an Express app around an injected DB + LLM provider. Keeping this a pure
 * factory (no module-level singletons) is what makes integration tests trivial:
 * a test spins up an in-memory DB + mock provider and gets a real app.
 */
export function createApp(db: DB, llm: LLMProvider): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ ok: true, provider: llm.name }));

  app.use('/api/conversations', conversationsRouter(db, llm));
  app.use('/api/memories', memoriesRouter(db));
  app.use('/api/debug', debugRouter(db));

  app.use(errorHandler);
  return app;
}
