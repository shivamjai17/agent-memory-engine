import { nanoid } from 'nanoid';
import type { DB } from '../db/database.js';
import { nowIso } from '../db/database.js';
import type { Account, Conversation, User } from '../domain/types.js';

export class ConversationsRepo {
  constructor(private db: DB) {}

  getAccount(id: string): Account | undefined {
    return this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Account | undefined;
  }

  getUser(id: string): User | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
  }

  firstUserForAccount(accountId: string): User | undefined {
    return this.db
      .prepare('SELECT * FROM users WHERE account_id = ? ORDER BY created_at LIMIT 1')
      .get(accountId) as User | undefined;
  }

  create(accountId: string, userId: string, title?: string): Conversation {
    const now = nowIso();
    const row: Conversation = {
      id: `conv_${nanoid(10)}`,
      account_id: accountId,
      user_id: userId,
      title: title ?? null,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO conversations (id, account_id, user_id, title, created_at, updated_at)
         VALUES (@id, @account_id, @user_id, @title, @created_at, @updated_at)`,
      )
      .run(row);
    return row;
  }

  get(id: string): Conversation | undefined {
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as
      | Conversation
      | undefined;
  }

  list(accountId: string): Conversation[] {
    return this.db
      .prepare('SELECT * FROM conversations WHERE account_id = ? ORDER BY updated_at DESC')
      .all(accountId) as Conversation[];
  }

  touch(id: string): void {
    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), id);
  }
}
