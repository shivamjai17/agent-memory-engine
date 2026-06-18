import { Router, type Request, type Response } from 'express';
import type { DB } from '../db/database.js';
import type { LLMProvider } from '../services/llm/provider.js';
import { ConversationsRepo } from '../repositories/conversations.repo.js';
import { MessagesRepo } from '../repositories/messages.repo.js';
import { TurnService } from '../services/turn.service.js';
import { createConversationSchema, postMessageSchema } from '../domain/schemas.js';
import { badRequest, notFound, validateBody } from '../middleware/http.js';

// Auth is out of scope: we resolve "current account" as the first seeded account
// and "current user" as the conversation's user (or first user of the account).
function currentAccountId(db: DB): string {
  const row = db.prepare('SELECT id FROM accounts ORDER BY created_at LIMIT 1').get() as
    | { id: string }
    | undefined;
  if (!row) throw badRequest('No account exists. Run the seed script first.');
  return row.id;
}

export function conversationsRouter(db: DB, llm: LLMProvider): Router {
  const router = Router();
  const conversations = new ConversationsRepo(db);
  const messages = new MessagesRepo(db);
  const turn = new TurnService(db, llm);

  // List conversations
  router.get('/', (_req, res) => {
    res.json({ conversations: conversations.list(currentAccountId(db)) });
  });

  // Create a conversation
  router.post('/', validateBody(createConversationSchema), (req: Request, res: Response) => {
    const body = (req as any).valid as { user_id?: string; title?: string };
    const accountId = currentAccountId(db);
    const userId = body.user_id ?? conversations.firstUserForAccount(accountId)?.id;
    if (!userId) throw badRequest('No user available; seed the database first.');
    if (!conversations.getUser(userId)) throw notFound(`User ${userId} not found`);
    const conv = conversations.create(accountId, userId, body.title);
    res.status(201).json({ conversation: conv });
  });

  // Read a conversation with full message history
  router.get('/:id', (req, res) => {
    const conv = conversations.get(req.params.id);
    if (!conv) throw notFound(`Conversation ${req.params.id} not found`);
    res.json({ conversation: conv, messages: messages.listForConversation(conv.id) });
  });

  // Post a user message -> triggers extraction + retrieval + assistant reply
  router.post(
    '/:id/messages',
    validateBody(postMessageSchema),
    async (req: Request, res: Response) => {
      const conv = conversations.get(req.params.id);
      if (!conv) throw notFound(`Conversation ${req.params.id} not found`);
      const body = (req as any).valid as { content: string; metadata?: Record<string, unknown> };
      const result = await turn.handleUserMessage(conv, body.content, body.metadata);
      res.status(201).json({
        user_message: result.userMessage,
        assistant_message: result.assistantMessage,
        extraction: result.extraction,
        retrieval: result.retrieval,
      });
    },
  );

  return router;
}
