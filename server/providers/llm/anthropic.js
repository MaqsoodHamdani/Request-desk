// Claude Haiku 5.5 through the Messages API, called with fetch (no SDK, so the
// app keeps zero dependencies). One attempt, 5-second limit, structured JSON output.
// The model receives the request text and the category list, nothing else.

const MODEL = 'claude-haiku-5-5';
const URL = 'https://api.anthropic.com/v1/messages';

const SYSTEM = `You classify maintenance requests sent by tenants to a property management firm in Portugal and Spain. Messages may be in English, Portuguese or Spanish.
Choose the one category that best fits the problem described. Use "general" only if none fits.
Also write a one-line English summary of the problem, at most 90 characters, with no names, phone numbers or addresses.`;

const fail = (code, message) => Object.assign(new Error(message), { code });

/** @param {{apiKey: string, timeoutMs?: number, fetchImpl?: typeof fetch}} opts */
export function makeAnthropicLlm({ apiKey, timeoutMs = 5000, fetchImpl = fetch }) {
  return {
    name: 'anthropic',
    async suggestCategory({ text, categories }) {
      let res;
      try {
        res = await fetchImpl(URL, {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 1024,
            system: SYSTEM,
            messages: [{ role: 'user', content: `Categories: ${categories.join(', ')}\n\nRequest:\n${text}` }],
            output_config: {
              effort: 'low',
              format: {
                type: 'json_schema',
                schema: {
                  type: 'object',
                  properties: {
                    category: { type: 'string', enum: categories },
                    summary: { type: 'string' },
                  },
                  required: ['category', 'summary'],
                  additionalProperties: false,
                },
              },
            },
          }),
        });
      } catch (err) {
        throw err.name === 'TimeoutError' ? fail('timeout', 'Model call timed out') : fail('provider_error', 'Model unreachable');
      }

      if (!res.ok) throw fail('provider_error', `Model returned HTTP ${res.status}`);
      const data = await res.json().catch(() => null);
      if (data?.stop_reason === 'refusal') throw fail('refused', 'Model declined the request');

      const textBlock = data?.content?.find((b) => b.type === 'text');
      let out;
      try {
        out = JSON.parse(textBlock?.text ?? '');
      } catch {
        throw fail('invalid_response', 'Model reply was not JSON');
      }
      if (!categories.includes(out?.category) || typeof out.summary !== 'string') {
        throw fail('invalid_response', 'Model reply did not match the contract');
      }
      return { category: out.category, summary: out.summary };
    },
  };
}
