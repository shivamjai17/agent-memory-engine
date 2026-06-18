// Redaction for sensitive values (Bonus C). Applied as a defensive pass so that
// secrets/PII don't get stored verbatim as memory text. Patterns are conservative
// and ordered most-specific-first. This is detection-by-regex: good for obvious
// secrets, not a substitute for a real DLP system (documented in README).

export const REDACTION_CATEGORIES = [
  'api_key',
  'credit_card',
  'email',
  'phone',
  'ssn',
] as const;

const PATTERNS: Array<{ category: string; re: RegExp; label: string }> = [
  { category: 'api_key', re: /\bsk-[A-Za-z0-9]{16,}\b/g, label: '[REDACTED_API_KEY]' },
  {
    category: 'credit_card',
    re: /\b(?:\d[ -]?){13,16}\b/g,
    label: '[REDACTED_CARD]',
  },
  { category: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/g, label: '[REDACTED_SSN]' },
  {
    category: 'email',
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    label: '[REDACTED_EMAIL]',
  },
  {
    category: 'phone',
    re: /\b(?:\+?\d{1,3}[ -]?)?(?:\(?\d{3}\)?[ -]?)\d{3}[ -]?\d{4}\b/g,
    label: '[REDACTED_PHONE]',
  },
];

export function redactText(text: string): string {
  let out = text;
  for (const p of PATTERNS) out = out.replace(p.re, p.label);
  return out;
}

export function findSensitive(text: string): string[] {
  const found = new Set<string>();
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    if (p.re.test(text)) found.add(p.category);
  }
  return [...found];
}
