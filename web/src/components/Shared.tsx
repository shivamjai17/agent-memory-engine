import type { Memory, MemoryCategory, MemoryStatus } from '../types';

export function CategoryChip({ category }: { category: MemoryCategory }) {
  return <span className={`chip ${category}`}>{category}</span>;
}

export function StatusTag({ status }: { status: MemoryStatus }) {
  return <span className={`status ${status}`}>{status}</span>;
}

export function Confidence({ value }: { value: number }) {
  return (
    <span className="conf" title={`confidence ${value}`}>
      <span className="conf-bar">
        <span style={{ width: `${Math.round(value * 100)}%` }} />
      </span>{' '}
      {value.toFixed(2)}
    </span>
  );
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function MemoryMeta({ memory }: { memory: Memory }) {
  return (
    <div className="mem-meta">
      <CategoryChip category={memory.category} />
      <StatusTag status={memory.status} />
      <Confidence value={memory.confidence} />
      <span className="id">{memory.id}</span>
      <span>· updated {timeAgo(memory.updated_at)}</span>
    </div>
  );
}
