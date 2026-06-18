import { useEffect, useState } from 'react';
import type { Memory, MemoryEvent } from '../types';
import { api } from '../api/client';
import { CategoryChip, Confidence, StatusTag, timeAgo } from './Shared';

export function MemoryProfile({
  approved,
  archived,
  userId,
  onChanged,
}: {
  approved: Memory[];
  archived: Memory[];
  userId: string | null;
  onChanged: () => void;
}) {
  const [conflicts, setConflicts] = useState<
    Array<{ category: string; topic: string; memories: Array<{ id: string; value: string }> }>
  >([]);

  useEffect(() => {
    if (!userId) return;
    api.conflicts(userId).then(setConflicts).catch(() => setConflicts([]));
  }, [userId, approved]);

  if (approved.length === 0 && archived.length === 0) {
    return (
      <div className="empty">
        <strong>No memories yet</strong>
        Approve candidates from the review queue and they’ll appear here as the
        user’s durable profile.
      </div>
    );
  }

  return (
    <div className="stack">
      {conflicts.length > 0 && (
        <div className="card conflict mem">
          <p className="section-label" style={{ color: 'var(--warn)' }}>
            {conflicts.length} potential conflict{conflicts.length > 1 ? 's' : ''} detected
          </p>
          {conflicts.map((c, i) => (
            <p key={i} className="muted" style={{ margin: '4px 0' }}>
              Two <strong>{c.category}</strong> memories disagree on “{c.topic}”:{' '}
              {c.memories.map((m) => m.value).join(' vs ')}. Use “Make authoritative” to resolve.
            </p>
          ))}
        </div>
      )}

      <div className="list">
        {approved.map((m) => (
          <ProfileCard key={m.id} memory={m} onChanged={onChanged} />
        ))}
      </div>

      {archived.length > 0 && (
        <>
          <p className="section-label" style={{ marginTop: 10 }}>Archived</p>
          <div className="list">
            {archived.map((m) => (
              <ProfileCard key={m.id} memory={m} onChanged={onChanged} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ProfileCard({ memory, onChanged }: { memory: Memory; onChanged: () => void }) {
  const [events, setEvents] = useState<MemoryEvent[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.canonical_text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleHistory() {
    setShowHistory((v) => !v);
    if (!events) {
      const res = await api.getMemory(memory.id);
      setEvents(res.events);
    }
  }

  return (
    <div className="card mem fade-in">
      <div className="spread">
        <div style={{ flex: 1 }}>
          {editing ? (
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} />
          ) : (
            <p className="mem-text">{memory.canonical_text}</p>
          )}
          <div className="mem-meta">
            <CategoryChip category={memory.category} />
            <StatusTag status={memory.status} />
            <Confidence value={memory.confidence} />
            <span className="id">{memory.id}</span>
            <span>· {memory.last_used_at ? `used ${timeAgo(memory.last_used_at)}` : 'never used'}</span>
          </div>
        </div>
      </div>

      {error && <div className="banner error" style={{ marginTop: 12 }}>{error}</div>}

      <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
        {editing ? (
          <>
            <button
              className="btn primary small"
              disabled={busy || !text.trim()}
              onClick={() =>
                run(async () => {
                  await api.edit(memory.id, { canonical_text: text.trim() });
                  setEditing(false);
                })
              }
            >
              Save
            </button>
            <button className="btn small" onClick={() => { setEditing(false); setText(memory.canonical_text); }}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn small" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </button>
        )}

        {memory.status === 'approved' && (
          <button className="btn small" disabled={busy} onClick={() => run(() => api.archive(memory.id))}>
            Archive
          </button>
        )}
        {memory.status === 'archived' && (
          <button className="btn small" disabled={busy} onClick={() => run(() => api.approve(memory.id))}>
            Restore
          </button>
        )}
        <button className="btn small" onClick={toggleHistory}>
          {showHistory ? 'Hide history' : 'History'}
        </button>
        <button
          className="btn ghost-danger small"
          disabled={busy}
          onClick={() => run(() => api.remove(memory.id))}
          title="Soft delete (kept for audit, never retrieved)"
        >
          Delete
        </button>
      </div>

      {showHistory && (
        <div style={{ marginTop: 14 }}>
          <div className="divider" />
          <p className="section-label" style={{ marginTop: 12 }}>Audit trail</p>
          {events === null ? (
            <p className="hint">Loading…</p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {events.map((e) => (
                <div key={e.id} className="row" style={{ gap: 10, fontSize: 12.5 }}>
                  <span className="status approved" style={{ minWidth: 72, textAlign: 'center' }}>
                    {e.type}
                  </span>
                  <span className="muted num">{new Date(e.created_at).toLocaleString()}</span>
                  {e.detail && <span className="hint">{JSON.stringify(e.detail)}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
