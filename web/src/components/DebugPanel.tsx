import { useEffect, useState } from 'react';
import type { Conversation, DebugView } from '../types';
import { api } from '../api/client';
import { CategoryChip } from './Shared';

export function DebugPanel({
  conversations,
  selectedId,
  onSelect,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [data, setData] = useState<DebugView | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selectedId) {
      setData(null);
      return;
    }
    setLoading(true);
    api.debug(selectedId).then((d) => {
      setData(d);
      setLoading(false);
    });
  }, [selectedId]);

  const trace = data?.latest_response.retrieval ?? null;

  return (
    <div className="stack">
      <select
        value={selectedId ?? ''}
        onChange={(e) => onSelect(e.target.value)}
        style={{ width: 'auto', minWidth: 240 }}
        aria-label="Select conversation to inspect"
      >
        <option value="" disabled>Select a conversation…</option>
        {conversations.map((c) => (
          <option key={c.id} value={c.id}>{c.title ?? c.id}</option>
        ))}
      </select>

      {!selectedId && (
        <div className="empty">
          <strong>Inspect a conversation</strong>
          See exactly which memories the engine considered and injected for the
          most recent assistant response.
        </div>
      )}

      {loading && <p className="hint">Loading trace…</p>}

      {data && (
        <>
          <div className="row" style={{ gap: 18 }}>
            <Stat label="Candidates" value={data.candidate_memories.length} />
            <Stat label="Approved" value={data.approved_memories.length} />
            <Stat label="Messages" value={data.messages.length} />
          </div>

          <div className="card mem">
            <p className="section-label">Latest response · retrieval trace</p>
            {!trace ? (
              <p className="hint">No assistant response recorded yet for this conversation.</p>
            ) : (
              <>
                <div style={{ marginBottom: 12 }}>
                  <span className="hint">query tokens: </span>
                  {trace.query_tokens.length ? (
                    trace.query_tokens.map((t) => <span key={t} className="token">{t}</span>)
                  ) : (
                    <span className="hint">none</span>
                  )}
                </div>

                {trace.considered.length === 0 ? (
                  <p className="hint">No approved memories were in the pool.</p>
                ) : (
                  <table className="trace-table">
                    <thead>
                      <tr>
                        <th>Memory</th>
                        <th>Category</th>
                        <th>Relevance</th>
                        <th>Recency</th>
                        <th>Score</th>
                        <th>Injected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trace.considered.map((c) => (
                        <tr key={c.memory_id} className={c.used ? 'used' : ''}>
                          <td>{c.canonical_text}</td>
                          <td><CategoryChip category={c.category} /></td>
                          <td className="num">{c.relevance.toFixed(2)}</td>
                          <td className="num">{c.recency.toFixed(2)}</td>
                          <td className="num">{c.score.toFixed(2)}</td>
                          <td>{c.used ? '✓' : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {trace.notes.length > 0 && (
                  <div className="banner info" style={{ marginTop: 12 }}>
                    {trace.notes.join(' ')}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>
      <div className="section-label" style={{ margin: 0 }}>{label}</div>
    </div>
  );
}
