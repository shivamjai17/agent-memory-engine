import { useEffect, useRef, useState } from 'react';
import type { Conversation, Message, TurnResponse } from '../types';
import { api } from '../api/client';

export function ConversationView({
  conversations,
  selectedId,
  onSelect,
  onNewConversation,
  onTurn,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNewConversation: () => void;
  onTurn: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastTurn, setLastTurn] = useState<TurnResponse | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    api.getConversation(selectedId).then((r) => setMessages(r.messages));
    setLastTurn(null);
  }, [selectedId]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [messages, busy]);

  async function send() {
    const content = input.trim();
    if (!content || !selectedId || busy) return;

    // Show the user's message immediately and clear the box, like a real chat —
    // the assistant turn can take a few seconds against the live model, so we
    // don't make the user wait to see what they just said.
    const optimisticId = `tmp_${Date.now()}`;
    const optimisticUser: Message = {
      id: optimisticId,
      conversation_id: selectedId,
      role: 'user',
      content,
      metadata: null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    setInput('');
    setError(null);
    setBusy(true); // drives the "thinking" indicator below

    try {
      const turn = await api.sendMessage(selectedId, content);
      // Swap the optimistic message for the server's canonical one, then append the reply.
      setMessages((prev) =>
        prev
          .map((m) => (m.id === optimisticId ? turn.user_message : m))
          .concat(turn.assistant_message),
      );
      setLastTurn(turn);
      onTurn(); // refresh inbox / profile counts
    } catch (e) {
      // Roll the optimistic message back and restore the input so the user can retry.
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInput(content);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <select
          value={selectedId ?? ''}
          onChange={(e) => onSelect(e.target.value)}
          style={{ width: 'auto', minWidth: 240 }}
          aria-label="Select conversation"
        >
          <option value="" disabled>Select a conversation…</option>
          {conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title ?? c.id}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={onNewConversation}>+ New conversation</button>
      </div>

      {!selectedId ? (
        <div className="empty">
          <strong>Pick a conversation to begin</strong>
          Send a message and watch the engine extract candidate memories and (once
          approved) reuse them in later replies.
        </div>
      ) : (
        <>
          <div className="card" style={{ padding: 16 }}>
            <div className="thread" ref={threadRef} style={{ maxHeight: 380, overflowY: 'auto' }}>
              {messages.length === 0 && <p className="hint">No messages yet — say hello.</p>}
              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.role}`}>
                  <div className="who">{m.role}</div>
                  {m.content}
                </div>
              ))}
              {busy && (
                <div className="msg assistant thinking fade-in" aria-live="polite">
                  <div className="who">assistant</div>
                  <span className="thinking-dots" role="status" aria-label="Assistant is thinking">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              )}
            </div>

            {error && <div className="banner error" style={{ marginTop: 12 }}>{error}</div>}

            <div className="composer">
              <input
                type="text"
                placeholder="Message as the user…  (try: “please reach me over email”)"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && send()}
                disabled={busy}
              />
              <button className="btn primary" onClick={send} disabled={busy || !input.trim()}>
                Send
              </button>
            </div>
          </div>

          {lastTurn && <TurnSummary turn={lastTurn} />}
        </>
      )}
    </div>
  );
}

function TurnSummary({ turn }: { turn: TurnResponse }) {
  const { extraction, retrieval } = turn;
  return (
    <div className="card mem fade-in" style={{ background: 'var(--surface-2)' }}>
      <p className="section-label">What happened this turn</p>
      <div className="stack" style={{ gap: 6 }}>
        <Line
          label="Extracted"
          value={
            extraction.forget?.triggered
              ? `forget instruction — archived ${extraction.forget.archived.length} memory(ies), no extraction`
              : `${extraction.created.length} new candidate(s) for review` +
                (extraction.skippedDuplicates.length
                  ? `, ${extraction.skippedDuplicates.length} duplicate(s) skipped`
                  : '') +
                (extraction.filteredLowValue.length
                  ? `, ${extraction.filteredLowValue.length} low-value filtered`
                  : '')
          }
        />
        <Line
          label="Retrieved"
          value={
            retrieval.used_memory_ids.length
              ? `${retrieval.used_memory_ids.length} approved memory(ies) injected into the reply`
              : 'no approved memories matched this message'
          }
        />
        {extraction.validationErrors.length > 0 && (
          <Line label="Validation" value={`${extraction.validationErrors.length} candidate(s) rejected by schema`} />
        )}
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        New candidates are never used in the same turn — they wait for human approval. See the Debug tab for the full trace.
      </p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ gap: 10, alignItems: 'baseline' }}>
      <span className="section-label" style={{ margin: 0, minWidth: 78 }}>{label}</span>
      <span>{value}</span>
    </div>
  );
}
