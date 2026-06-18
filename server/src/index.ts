import { createApp } from './app.js';
import { getDb } from './db/database.js';
import { createProvider } from './services/llm/index.js';
import { ensureSeeded } from './db/seed.js';

const db = getDb();
ensureSeeded(db); // idempotent: seeds demo data on first run only
const provider = createProvider();
const app = createApp(db, provider);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`[server] listening on http://localhost:${port} (llm: ${provider.name})`);
  console.log('[server] try: GET /api/conversations');
});
