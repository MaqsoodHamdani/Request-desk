/**
 * Language-model contract. One function:
 *
 *   suggestCategory({ text, categories }) -> Promise<{ category: string, summary: string }>
 *
 * `text` is the request text only: never names, phones or addresses.
 * `categories` is the list of allowed category keys.
 * Throws an Error with `code`: 'not_configured' (no model; triage stays silent),
 * or anything else ('timeout', 'provider_error', 'invalid_response', 'refused'),
 * which triage records as "Ranked by rules only".
 *
 * Adding a provider = one file here and one line below.
 */
import { noneLlm } from './none.js';
import { makeMockLlm } from './mock.js';
import { makeAnthropicLlm } from './anthropic.js';

export function createLlm(config) {
  switch (config.llmProvider) {
    case 'mock': return makeMockLlm({ mode: config.mockLlmMode });
    case 'anthropic': return makeAnthropicLlm({ apiKey: config.anthropicApiKey, timeoutMs: config.llmTimeoutMs });
    default: return noneLlm;
  }
}
