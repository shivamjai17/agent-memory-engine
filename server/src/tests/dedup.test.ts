import { describe, expect, it } from 'vitest';
import { findDuplicate, jaccard, tokenize } from '../services/dedup.service.js';

describe('tokenize', () => {
  it('drops stopwords and short tokens', () => {
    expect(tokenize('User prefers email over the phone')).toEqual(['email', 'phone']);
  });
});

describe('jaccard', () => {
  it('is 1 for identical normalized text', () => {
    expect(jaccard('Prefers email', 'prefers EMAIL')).toBe(1);
  });
  it('is low for unrelated text', () => {
    expect(jaccard('Budget is capped at $10k', 'User prefers email')).toBeLessThan(0.2);
  });
});

describe('findDuplicate', () => {
  const existing = [
    { id: 'm1', canonical_text: 'User prefers to be contacted via email.', category: 'preference' },
    { id: 'm2', canonical_text: 'Budget is capped at $10k.', category: 'constraint' },
  ];

  it('flags a reworded duplicate of the same category', () => {
    const dup = findDuplicate('User prefers contact via email', 'preference', existing);
    expect(dup?.existingId).toBe('m1');
  });

  it('does not flag same words in a different category', () => {
    const dup = findDuplicate('Budget capped at $10k for email tooling', 'preference', existing);
    expect(dup).toBeNull();
  });

  it('returns null when nothing is similar enough', () => {
    const dup = findDuplicate('User works at Northwind', 'fact', existing);
    expect(dup).toBeNull();
  });
});
