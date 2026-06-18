import { nanoid } from 'nanoid';
import type { DB } from '../db/database.js';
import { fromJson, nowIso, toJson } from '../db/database.js';
import type { Message, MessageRole } from '../domain/types.js';

interface MessageRow {
  id: string;
  conversation_id: string;
  role: MessageRole;
  content: string;
  metadata: string | null;
  created_at: string;
}

function hydrate(row: MessageRow): Message {
  return { ...row, metadata: fromJson(row.metadata) };
}

export class MessagesRepo {
  constructor(private db: DB) {}

  create(
    conversationId: string,
    role: MessageRole,
    content: string,
    metadata?: Record<string, unknown>,
  ): Message {
    const row: MessageRow = {
      id: `msg_${nanoid(10)}`,
      conversation_id: conversationId,
      role,
      content,
      metadata: toJson(metadata ?? null),
      created_at: nowIso(),
    };
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, metadata, created_at)
         VALUES (@id, @conversation_id, @role, @content, @metadata, @created_at)`,
      )
      .run(row);
    return hydrate(row);
  }

  listForConversation(conversationId: string): Message[] {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversationId) as MessageRow[];
    return rows.map(hydrate);
  }

  /** Last assistant message — used by the debug endpoint to surface the latest trace. */
  latestAssistantMessage(conversationId: string): Message | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM messages WHERE conversation_id = ? AND role = 'assistant'
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(conversationId) as MessageRow | undefined;
    return row ? hydrate(row) : undefined;
  }

  recentText(conversationId: string, limit = 4): string[] {
    const rows = this.db
      .prepare(
        `SELECT content FROM messages WHERE conversation_id = ?
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(conversationId, limit) as Array<{ content: string }>;
    return rows.map((r) => r.content).reverse();
  }
}
