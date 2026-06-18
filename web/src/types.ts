// Mirrors the server's domain shapes (the API is the contract). Kept minimal —
// only what the UI reads.

export type MemoryCategory =
  | 'preference'
  | 'fact'
  | 'goal'
  | 'risk'
  | 'commitment'
  | 'constraint';

export type MemoryStatus = 'candidate' | 'approved' | 'archived' | 'rejected' | 'deleted';

export interface Memory {
  id: string;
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
  type: string;
  detail: Record<string, unknown> | null;
  conversation_id: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  user_id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

export interface RetrievalConsidered {
  memory_id: string;
  canonical_text: string;
  category: MemoryCategory;
  score: number;
  relevance: number;
  recency: number;
  used: boolean;
}

export interface RetrievalTrace {
  considered: RetrievalConsidered[];
  used_memory_ids: string[];
  query_tokens: string[];
  notes: string[];
}

export interface TurnResponse {
  user_message: Message;
  assistant_message: Message;
  extraction: {
    created: Memory[];
    skippedDuplicates: Array<{ text: string; matchedId: string; similarity: number }>;
    filteredLowValue: Array<{ text: string; reason: string }>;
    validationErrors: Array<{ path: string; message: string }>;
    forget: { triggered: boolean; archived: string[] } | null;
    rawCandidateCount: number;
  };
  retrieval: RetrievalTrace;
}

export interface DebugView {
  conversation: Conversation;
  messages: Message[];
  candidate_memories: Memory[];
  approved_memories: Memory[];
  latest_response: {
    assistant_message_id: string | null;
    retrieval: RetrievalTrace | null;
  };
}
