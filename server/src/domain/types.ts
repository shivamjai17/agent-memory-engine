// Central domain types. Kept framework-agnostic so the persistence layer,
// services, and routes all speak the same vocabulary.

export const MEMORY_CATEGORIES = [
  'preference',
  'fact',
  'goal',
  'risk',
  'commitment',
  'constraint',
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

// A memory's full lifecycle lives on a single row via `status`. We intentionally
// did NOT split "candidate" and "approved" into separate tables — see README
// ("Why one memories table"). The status machine is:
//   candidate --approve--> approved --archive--> archived
//   candidate --reject---> rejected
//   approved  --archive--> archived --restore--> approved
//   any       --delete---> deleted   (soft delete; hard delete is a separate path)
export const MEMORY_STATUSES = [
  'candidate',
  'approved',
  'archived',
  'rejected',
  'deleted',
] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

// Statuses that are eligible to be retrieved and injected into a prompt.
export const RETRIEVABLE_STATUSES: MemoryStatus[] = ['approved'];

export const MEMORY_EVENT_TYPES = [
  'created',
  'approved',
  'edited',
  'archived',
  'rejected',
  'deleted',
  'restored',
  'used',
] as const;
export type MemoryEventType = (typeof MEMORY_EVENT_TYPES)[number];

export type MessageRole = 'user' | 'assistant' | 'system';

export interface Account {
  id: string;
  name: string;
  created_at: string;
}

export interface User {
  id: string;
  account_id: string;
  name: string;
  email: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  account_id: string;
  user_id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: MessageRole;
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface Memory {
  id: string;
  account_id: string;
  user_id: string;
  conversation_id: string | null;
  source_message_id: string | null;
  category: MemoryCategory;
  canonical_text: string;
  source_quote: string | null;
  confidence: number;
  rationale: string | null;
  status: MemoryStatus;
  superseded_by: string | null;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface MemoryEvent {
  id: string;
  memory_id: string;
  type: MemoryEventType;
  detail: Record<string, unknown> | null;
  conversation_id: string | null;
  created_at: string;
}

// Per-turn retrieval trace, stored on the assistant message metadata so the
// debug endpoint can show exactly what happened on the latest response.
export interface RetrievalTrace {
  considered: Array<{
    memory_id: string;
    canonical_text: string;
    category: MemoryCategory;
    score: number;
    relevance: number;
    recency: number;
    used: boolean;
  }>;
  used_memory_ids: string[];
  query_tokens: string[];
  notes: string[];
}
