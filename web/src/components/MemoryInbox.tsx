import { useState } from 'react';
import type { Memory, MemoryCategory } from '../types';
import { api } from '../api/client';
import { CategoryChip, Confidence } from './Shared';

const CATEGORIES: MemoryCategory[] = [
  'preference', 'fact', 'goal', 'risk', 'commitment', 'constraint',
];

export function MemoryInbox({
  candidates,
  onChanged,
}: {
  candidates: Memory[];
  onChanged: () => void;
}) {
  if (candidates.length === 0) {
    return (
      <div className="empty">
        <strong>Review queue is clear</strong>
        New memories extracted from conversations land here for approval before they
        can ever be used in a response.
      </div>
    );
  }
  return (
    <div className="list">
      {candidates.map((m) => (
        <CandidateCard key={m.id} memory={m} onChanged={onChanged} />
      ))}
    </div>
  );
}

function CandidateCard({ memory, onChanged }: { memory: Memory; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.canonical_text);
  const [category, setCategory] = useState<MemoryCategory>(memory.category);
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
      setBusy(false);
    }
  }

  const edited = text.trim() !== memory.canonical_text || category !== memory.category;

  async function approveWithEdits() {
    await run(async () => {
      if (edited) await api.edit(memory.id, { canonical_text: text.trim(), category });
      await api.approve(memory.id);
    });
  }

  return (
    <div className="card mem fade-in">
      <div className="spread">
        <div style={{ flex: 1 }}>
          {editing ? (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              aria-label="Memory text"
            />
          ) : (
            <p className="mem-text">{memory.canonical_text}</p>
          )}

          <div className="mem-meta" style={{ marginTop: 8 }}>
            {editing ? (
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                style={{ width: 'auto' }}
                aria-label="Category"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            ) : (
              <CategoryChip category={memory.category} />
            )}
            <Confidence value={memory.confidence} />
            <span className="id">{memory.id}</span>
          </div>

          {memory.source_quote && <p className="quote">“{memory.source_quote}”</p>}
          {memory.rationale && memory.rationale !== 'seeded' && (
            <p className="hint" style={{ marginTop: 8 }}>
              model rationale: {memory.rationale}
            </p>
          )}
        </div>
      </div>

      {error && <div className="banner error" style={{ marginTop: 12 }}>{error}</div>}

      <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn approve" disabled={busy} onClick={approveWithEdits}>
          {edited ? 'Save & approve' : 'Approve'}
        </button>
        <button
          className="btn small"
          disabled={busy}
          onClick={() => setEditing((v) => !v)}
        >
          {editing ? 'Cancel edit' : 'Edit'}
        </button>
        <button
          className="btn ghost-danger small"
          disabled={busy}
          onClick={() => run(() => api.reject(memory.id))}
        >
          Reject
        </button>
      </div>
    </div>
  );
}
