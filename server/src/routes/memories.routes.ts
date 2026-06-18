import { Router, type Request, type Response } from 'express';
import type { DB } from '../db/database.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';
import { MemoryService } from '../services/memory.service.js';
import { detectConflicts } from '../services/conflict.service.js';
import { redactText, REDACTION_CATEGORIES } from '../services/redaction.service.js';
import { editMemorySchema, listMemoriesQuerySchema } from '../domain/schemas.js';
import { badRequest, notFound, validateBody, validateQuery } from '../middleware/http.js';
import { z } from 'zod';

export function memoriesRouter(db: DB): Router {
  const router = Router();
  const memories = new MemoriesRepo(db);
  const service = new MemoryService(db);

  // List memories (filter by status/category/user). Default: candidates first view
  router.get('/', validateQuery(listMemoriesQuerySchema), (req: Request, res: Response) => {
    const q = (req as any).validQuery as { status?: any; user_id?: string; category?: any };
    res.json({ memories: memories.list(q) });
  });

  // Conflicts among approved memories (Bonus A). Placed before /:id to avoid clash.
  router.get('/conflicts', (req: Request, res: Response) => {
    const userId = req.query.user_id as string | undefined;
    if (!userId) throw badRequest('user_id query param required');
    const approved = memories.list({ user_id: userId, status: 'approved' });
    res.json({ conflicts: detectConflicts(approved) });
  });

  // Workspace export (Bonus C): everything for one account, audit included.
  router.get('/export', (req: Request, res: Response) => {
    const accountId = (req.query.account_id as string) ?? currentAccountId(db);
    const rows = db
      .prepare('SELECT * FROM memories WHERE account_id = ? ORDER BY created_at')
      .all(accountId) as Array<{ id: string }>;
    const out = rows.map((m) => ({
      ...m,
      events: db
        .prepare('SELECT * FROM memory_events WHERE memory_id = ? ORDER BY created_at')
        .all(m.id),
    }));
    res.json({ account_id: accountId, exported_at: new Date().toISOString(), memories: out });
  });

  router.get('/:id', (req, res) => {
    const m = memories.get(req.params.id);
    if (!m) throw notFound(`Memory ${req.params.id} not found`);
    res.json({ memory: m, events: service.history(m.id) });
  });

  router.get('/:id/events', (req, res) => {
    res.json({ events: service.history(req.params.id) });
  });

  router.post('/:id/approve', (req, res) => res.json({ memory: service.approve(req.params.id) }));
  router.post('/:id/reject', (req, res) => res.json({ memory: service.reject(req.params.id) }));
  router.post('/:id/archive', (req, res) => res.json({ memory: service.archive(req.params.id) }));

  router.patch('/:id', validateBody(editMemorySchema), (req: Request, res: Response) => {
    const fields = (req as any).valid;
    res.json({ memory: service.edit(req.params.id, fields) });
  });

  // Soft delete by default; ?hard=true performs the privacy hard-delete (Bonus C).
  router.delete('/:id', (req, res) => {
    if (req.query.hard === 'true') {
      service.hardDelete(req.params.id);
      return res.json({ deleted: req.params.id, mode: 'hard' });
    }
    return res.json({ memory: service.softDelete(req.params.id), mode: 'soft' });
  });

  // Mark one memory authoritative over another (Bonus A resolution).
  const supersedeSchema = z.object({ losing_id: z.string().min(1) });
  router.post('/:id/supersede', validateBody(supersedeSchema), (req: Request, res: Response) => {
    const { losing_id } = (req as any).valid as { losing_id: string };
    service.supersede(req.params.id, losing_id);
    res.json({ authoritative: req.params.id, superseded: losing_id });
  });

  // Redaction preview helper (Bonus C): shows how text would be redacted.
  router.post('/redact-preview', (req: Request, res: Response) => {
    const text = String(req.body?.text ?? '');
    res.json({ original: text, redacted: redactText(text), categories: REDACTION_CATEGORIES });
  });

  return router;
}

function currentAccountId(db: DB): string {
  const row = db.prepare('SELECT id FROM accounts ORDER BY created_at LIMIT 1').get() as
    | { id: string }
    | undefined;
  if (!row) throw badRequest('No account exists. Run the seed script first.');
  return row.id;
}
