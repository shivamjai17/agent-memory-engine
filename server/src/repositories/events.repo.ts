import { nanoid } from 'nanoid';
import type { DB } from '../db/database.js';
import { fromJson, nowIso, toJson } from '../db/database.js';
import type { MemoryEvent, MemoryEventType } from '../domain/types.js';

interface EventRow {
  id: string;
  memory_id: string;
  type: MemoryEventType;
  detail: string | null;
  conversation_id: string | null;
  created_at: string;
}

function hydrate(row: EventRow): MemoryEvent {
  return { ...row, detail: fromJson(row.detail) };
}

export class EventsRepo {
  constructor(private db: DB) {}

  record(
    memoryId: string,
    type: MemoryEventType,
    detail?: Record<string, unknown>,
    conversationId?: string,
  ): MemoryEvent {
    const row: EventRow = {
      id: `evt_${nanoid(10)}`,
      memory_id: memoryId,
      type,
      detail: toJson(detail ?? null),
      conversation_id: conversationId ?? null,
      created_at: nowIso(),
    };
    this.db
      .prepare(
        `INSERT INTO memory_events (id, memory_id, type, detail, conversation_id, created_at)
         VALUES (@id, @memory_id, @type, @detail, @conversation_id, @created_at)`,
      )
      .run(row);
    return hydrate(row);
  }

  listForMemory(memoryId: string): MemoryEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM memory_events WHERE memory_id = ? ORDER BY created_at ASC')
      .all(memoryId) as EventRow[];
    return rows.map(hydrate);
  }
}
