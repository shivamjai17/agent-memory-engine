import type { Memory } from '../domain/types.js';
import { tokenize } from './dedup.service.js';

// Conflict detection (Bonus A). Heuristic and deliberately scoped: we flag two
// approved memories of the SAME category that share a topic but assert different
// values. Classic case: "prefers email" vs "prefers Slack".
//
// Strategy: within a category, group memories by a "topic key" (the shared
// non-trivial tokens). If two memories share a topic but differ on a "value"
// token (e.g. a channel name), they likely conflict. This is intentionally
// conservative to limit false positives; semantic conflict detection via the LLM
// is the documented upgrade path.

const VALUE_HINTS: Record<string, string[]> = {
  // topic token -> mutually-exclusive value tokens
  contacted: ['email', 'slack', 'phone', 'call', 'sms', 'text'],
  contact: ['email', 'slack', 'phone', 'call', 'sms', 'text'],
};

export interface Conflict {
  category: string;
  topic: string;
  memories: Array<{ id: string; canonical_text: string; value: string }>;
}

export function detectConflicts(approved: Memory[]): Conflict[] {
  const conflicts: Conflict[] = [];
  const byCategory = new Map<string, Memory[]>();
  for (const m of approved) {
    const list = byCategory.get(m.category) ?? [];
    list.push(m);
    byCategory.set(m.category, list);
  }

  for (const [category, group] of byCategory) {
    // Compare each pair within the category.
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        const ta = new Set(tokenize(a.canonical_text));
        const tb = new Set(tokenize(b.canonical_text));
        const shared = [...ta].filter((t) => tb.has(t));
        if (shared.length === 0) continue;

        // Find a value-bearing topic that both touch but answer differently.
        for (const topic of shared) {
          const hints = VALUE_HINTS[topic];
          if (!hints) continue;
          const va = hints.find((h) => ta.has(h));
          const vb = hints.find((h) => tb.has(h));
          if (va && vb && va !== vb) {
            conflicts.push({
              category,
              topic,
              memories: [
                { id: a.id, canonical_text: a.canonical_text, value: va },
                { id: b.id, canonical_text: b.canonical_text, value: vb },
              ],
            });
          }
        }
      }
    }
  }
  return conflicts;
}
