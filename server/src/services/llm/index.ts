import { loadEnvFile } from 'node:process';
import type { LLMProvider } from './provider.js';
import { AnthropicProvider } from './anthropic.js';
import { MockProvider } from './mock.js';

try {
  loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {
  // Ignore if .env file is missing
}


/**
 * Provider selection (documented in README):
 *   - LLM_PROVIDER=mock        -> always mock
 *   - LLM_PROVIDER=anthropic   -> require a key, throw if missing
 *   - unset (default)          -> use Anthropic if ANTHROPIC_API_KEY is present,
 *                                 otherwise fall back to mock with a warning.
 * This makes the production path real while keeping the repo runnable with zero
 * setup for reviewers (and deterministic for tests).
 */
export function createProvider(): LLMProvider {
  const choice = process.env.LLM_PROVIDER;
  const key = process.env.ANTHROPIC_API_KEY;

  if (choice === 'mock') return new MockProvider();
  if (choice === 'anthropic') {
    if (!key) throw new Error('LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set');
    return new AnthropicProvider(key);
  }
  if (key) return new AnthropicProvider(key);

  console.warn(
    '[llm] ANTHROPIC_API_KEY not set — falling back to deterministic mock provider. ' +
      'Set ANTHROPIC_API_KEY to use the real model.',
  );
  return new MockProvider();
}
