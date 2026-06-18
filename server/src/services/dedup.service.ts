// Lightweight, dependency-free near-duplicate detection. We normalize text to a
// token set and compare with Jaccard similarity. This is deliberately simple and
// explainable (see README "Retrieval & dedup limitations"): it catches reworded
// duplicates of the same fact but will miss semantic paraphrases with no shared
// tokens. An embedding-based check is the documented upgrade path.

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'to', 'of', 'and', 'or', 'for', 'on', 'in',
  'with', 'user', 'users', 'prefers', 'prefer', 'their', 'they', 'them', 'be',
  'will', 'over', 'via', 'this', 'that',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%. ]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/\.$/, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

// Deliberately crude suffix stripping (not a real stemmer): collapses obvious
// inflections like contacted/contacting -> contact so reworded duplicates and
// queries align. Only applied to longer tokens to limit over-merging.
function stem(token: string): string {
  if (token.length <= 4) return token;
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 3) {
      return token.slice(0, -suffix.length);
    }
  }
  return token;
}

export function jaccard(a: string, b: string): number {
  const sa = new Set(tokenize(a));
  const sb = new Set(tokenize(b));
  if (sa.size === 0 && sb.size === 0) return 1;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  const union = sa.size + sb.size - inter;
  return union === 0 ? 0 : inter / union;
}

export const DEFAULT_DEDUP_THRESHOLD = 0.6;

export interface DuplicateMatch {
  existingId: string;
  similarity: number;
}

/**
 * Returns the best duplicate match above threshold, if any. Category must match
 * (a "preference" and a "fact" with overlapping words are not duplicates).
 */
export function findDuplicate(
  candidateText: string,
  candidateCategory: string,
  existing: Array<{ id: string; canonical_text: string; category: string }>,
  threshold = DEFAULT_DEDUP_THRESHOLD,
): DuplicateMatch | null {
  let best: DuplicateMatch | null = null;
  for (const e of existing) {
    if (e.category !== candidateCategory) continue;
    const sim = jaccard(candidateText, e.canonical_text);
    if (sim >= threshold && (!best || sim > best.similarity)) {
      best = { existingId: e.id, similarity: sim };
    }
  }
  return best;
}
