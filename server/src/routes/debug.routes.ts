import { Router } from 'express';
import type { DB } from '../db/database.js';
import { ConversationsRepo } from '../repositories/conversations.repo.js';
import { MessagesRepo } from '../repositories/messages.repo.js';
import { MemoriesRepo } from '../repositories/memories.repo.js';
import { notFound } from '../middleware/http.js';
import type { RetrievalTrace } from '../domain/types.js';

/**
 * Single inspection endpoint: returns conversation state, the candidate queue,
 * approved memories, and the retrieval trace from the latest assistant response
 * (which memories were considered vs. actually injected). This is the "show your
 * work" surface the brief emphasizes.
 */
export function debugRouter(db: DB): Router {
  const router = Router();
  const conversations = new ConversationsRepo(db);
  const messages = new MessagesRepo(db);
  const memories = new MemoriesRepo(db);

  router.get('/conversations/:id', (req, res) => {
    const conv = conversations.get(req.params.id);
    if (!conv) throw notFound(`Conversation ${req.params.id} not found`);

    const latestAssistant = messages.latestAssistantMessage(conv.id);
    const trace =
      (latestAssistant?.metadata?.retrieval as RetrievalTrace | undefined) ?? null;

    res.json({
      conversation: conv,
      messages: messages.listForConversation(conv.id),
      candidate_memories: memories.list({ user_id: conv.user_id, status: 'candidate' }),
      approved_memories: memories.list({ user_id: conv.user_id, status: 'approved' }),
      latest_response: {
        assistant_message_id: latestAssistant?.id ?? null,
        retrieval: trace,
      },
    });
  });

  return router;
}
