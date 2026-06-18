import type {
  Conversation,
  DebugView,
  Memory,
  MemoryEvent,
  MemoryStatus,
  TurnResponse,
} from '../types';

// All requests go through /api (Vite proxies to the server in dev). Errors come
// back in a consistent { error: { code, message, details } } envelope; we unwrap
// them into a thrown ApiError so the UI can show a real message.

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'content-type': 'application/json' },
    ...init,
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = body?.error ?? { code: 'unknown', message: res.statusText };
    throw new ApiError(err.code, err.message, err.details);
  }
  return body as T;
}

export const api = {
  listConversations: () =>
    request<{ conversations: Conversation[] }>('/conversations').then((r) => r.conversations),

  createConversation: (title?: string) =>
    request<{ conversation: Conversation }>('/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }).then((r) => r.conversation),

  getConversation: (id: string) =>
    request<{ conversation: Conversation; messages: import('../types').Message[] }>(
      `/conversations/${id}`,
    ),

  sendMessage: (conversationId: string, content: string) =>
    request<TurnResponse>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  listMemories: (params: { status?: MemoryStatus; user_id?: string } = {}) => {
    const q = new URLSearchParams(params as Record<string, string>).toString();
    return request<{ memories: Memory[] }>(`/memories${q ? `?${q}` : ''}`).then((r) => r.memories);
  },

  getMemory: (id: string) =>
    request<{ memory: Memory; events: MemoryEvent[] }>(`/memories/${id}`),

  approve: (id: string) =>
    request<{ memory: Memory }>(`/memories/${id}/approve`, { method: 'POST' }).then((r) => r.memory),
  reject: (id: string) =>
    request<{ memory: Memory }>(`/memories/${id}/reject`, { method: 'POST' }).then((r) => r.memory),
  archive: (id: string) =>
    request<{ memory: Memory }>(`/memories/${id}/archive`, { method: 'POST' }).then((r) => r.memory),
  edit: (id: string, fields: Partial<Pick<Memory, 'canonical_text' | 'category' | 'confidence'>>) =>
    request<{ memory: Memory }>(`/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
    }).then((r) => r.memory),
  remove: (id: string, hard = false) =>
    request<{ mode: string }>(`/memories/${id}${hard ? '?hard=true' : ''}`, { method: 'DELETE' }),

  conflicts: (userId: string) =>
    request<{ conflicts: Array<{ category: string; topic: string; memories: any[] }> }>(
      `/memories/conflicts?user_id=${userId}`,
    ).then((r) => r.conflicts),

  debug: (conversationId: string) => request<DebugView>(`/debug/conversations/${conversationId}`),
};
