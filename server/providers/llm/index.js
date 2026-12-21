/**
 * AI contract. Two functions:
 *
 *   analyse({ text, categories, levels, tenantFlagged, repeatIssue })
 *     -> Promise<{ level: string, category: string, confidence: number }>
 *
 * `text` is the tenant's message. We add no names, phones or addresses to it.
 * `tenantFlagged` and `repeatIssue` are yes/no facts from our records.
 * `confidence` is 0 to 100: how sure AI is of the priority. Below CONFIDENCE_LIMIT a person is asked to check it.
 *
 *   chooseRule({ question, cost, about, today, rules: [{ body, then }] })
 *     -> Promise<{ rule: number|null, confidence: number }>
 *
 * Which of the firm's written rules settles a staff question: its place in `rules`, or null for none. A rule on the
 * right subject that doesn't clearly fit is still named, with a low confidence: then the team lead decides.
 * `about` is the category and summary of the request. Names, phones and emails are taken out before this is called.
 *
 * Both throw an Error with `code`: 'not_configured' (no AI; the app works by its own rules),
 * or anything else ('timeout', 'provider_error', 'invalid_response', 'refused',
 * 'unknown_message'), which triage records as "Ranked by keyword rules" and decisions treat as no AI.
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
