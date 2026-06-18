import type { AssistantRequest, ExtractionRequest, LLMProvider } from './provider.js';
import type { MemoryCategory } from '../../domain/types.js';

interface RawCandidate {
  remember: boolean;
  category: MemoryCategory;
  canonical_text: string;
  source_quote: string;
  confidence: number;
  reason: string;
}

type Rule = {
  re: RegExp;
  category: MemoryCategory;
  confidence: number;
  build: (m: RegExpMatchArray) => string;
};

// Heuristic rules. This is intentionally a STUB: it is deterministic (great for
// tests and keyless demos) but naive (no real language understanding). The
// Anthropic provider is the production path. Rules are ordered; first matches win
// per category to avoid duplicate candidates from one message.
const RULES: Rule[] = [
  {
    re: /\bmy name is ([A-Z][a-z]+)/i,
    category: 'fact',
    confidence: 0.92,
    build: (m) => `User's name is ${cap(m[1])}.`,
  },
  {
    re: /\bI'?m ([A-Z][a-z]+)(?:\s+(?:from|at|with)\s+([A-Z][\w&.]+))?/,
    category: 'fact',
    confidence: 0.85,
    build: (m) =>
      m[2] ? `User ${cap(m[1])} works at ${m[2]}.` : `User's name is ${cap(m[1])}.`,
  },
  {
    re: /\bwork(?:s|ing)?\s+(?:at|for)\s+([A-Z][\w&.]+)/,
    category: 'fact',
    confidence: 0.8,
    build: (m) => `User works at ${m[1]}.`,
  },
  {
    re: /\breach me (?:over|on|via|by|through)\s+(\w+)/i,
    category: 'preference',
    confidence: 0.9,
    build: (m) => `User prefers to be contacted via ${m[1].toLowerCase()}.`,
  },
  {
    re: /\bnever check (\w+)/i,
    category: 'preference',
    confidence: 0.7,
    build: (m) => `User rarely checks ${m[1].toLowerCase()}.`,
  },
  {
    re: /\bprefer(?:s|red)?\s+(.+?)(?:[.,]|$)/i,
    category: 'preference',
    confidence: 0.78,
    build: (m) => `User prefers ${trim(m[1])}.`,
  },
  {
    re: /\b(?:hoping|want|wants|plan|planning|aim|aiming|looking)\s+to\s+(.+?)(?:[.,]|$)/i,
    category: 'goal',
    confidence: 0.75,
    build: (m) => `User wants to ${trim(m[1])}.`,
  },
  {
    re: /\bgo live(?:\s+with)?\s+(.+?)(?:[.,]|$)/i,
    category: 'goal',
    confidence: 0.72,
    build: (m) => `User wants to go live with ${trim(m[1])}.`,
  },
  {
    re: /\b(?:budget.*?(?:capped|cap(?:ped)?)|capped)\s+at\s+(\$?[\d,. k]+)/i,
    category: 'constraint',
    confidence: 0.85,
    build: (m) => `Budget is capped at ${trim(m[1])}.`,
  },
  {
    re: /\bcan'?t\s+(?:go\s+)?(?:over|exceed)\s+(.+?)(?:[.,]|$)/i,
    category: 'constraint',
    confidence: 0.7,
    build: (m) => `Hard limit: cannot exceed ${trim(m[1])}.`,
  },
  {
    re: /\b(?:worried|concerned|concern(?:ed)?|afraid)\s+(?:about\s+)?(.+?)(?:[.,]|$)/i,
    category: 'risk',
    confidence: 0.68,
    build: (m) => `User is concerned about ${trim(m[1])}.`,
  },
  {
    re: /\b(?:we'?ll|i'?ll|we will|i will|we can)\s+(send|deliver|share|provide|get)\s+(.+?)(?:[.,]|$)/i,
    category: 'commitment',
    confidence: 0.66,
    build: (m) => `Commitment: ${trim(`${m[1]} ${m[2]}`)}.`,
  },
];

export class MockProvider implements LLMProvider {
  readonly name = 'mock';

  async extract(req: ExtractionRequest): Promise<unknown> {
    const candidates: RawCandidate[] = [];
    const seenCategories = new Set<MemoryCategory>();
    for (const rule of RULES) {
      const m = req.message.match(rule.re);
      if (!m) continue;
      if (seenCategories.has(rule.category)) continue;
      const text = rule.build(m).replace(/\s+/g, ' ').trim();
      if (text.length < 3) continue;
      seenCategories.add(rule.category);
      candidates.push({
        remember: rule.confidence >= 0.5,
        category: rule.category,
        canonical_text: text,
        source_quote: m[0].trim().slice(0, 200),
        confidence: rule.confidence,
        reason: `Matched ${rule.category} pattern in user message.`,
      });
    }
    return { candidates };
  }

  async generate(req: AssistantRequest): Promise<string> {
    const parts: string[] = [];
    const lower = req.userMessage.toLowerCase();

    if (/\b(hi|hello|hey)\b/.test(lower)) parts.push('Hi there!');

    // Weave in selected memories naturally rather than listing them.
    const contact = req.memories.find((m) => /contacted via|checks/.test(m.canonical_text));
    const constraint = req.memories.find((m) => m.category === 'constraint');
    const goal = req.memories.find((m) => m.category === 'goal');

    if (/\b(send|share|email|doc|onboard|follow up|reach)\b/.test(lower) && contact) {
      const via = /via (\w+)/.exec(contact.canonical_text)?.[1] ?? 'your preferred channel';
      parts.push(`I'll make sure to follow up over ${via}.`);
    }
    if (goal && /\b(timeline|launch|live|when|plan|status)\b/.test(lower)) {
      parts.push(`Keeping your goal in mind — ${lowerFirst(goal.canonical_text)}`);
    }
    if (constraint && /\b(cost|price|quote|budget|spend|plan)\b/.test(lower)) {
      parts.push(`I'll keep the ${lowerFirst(constraint.canonical_text)} in view as we scope this.`);
    }

    if (!parts.length) {
      parts.push(
        req.memories.length
          ? "Happy to help — I've got your earlier context on hand."
          : 'Happy to help! Could you tell me a bit more about what you need?',
      );
    }
    return parts.join(' ');
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1).replace(/\.$/, '') + '.';
}
function trim(s: string): string {
  return s.trim().replace(/[.,;]+$/, '');
}
