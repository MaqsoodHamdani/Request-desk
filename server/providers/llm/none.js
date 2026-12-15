// Default: no model. Triage stays rules-only. This is the mode the reviewer runs.
export const noneLlm = {
  name: 'none',
  async suggestCategory() {
    throw Object.assign(new Error('No language model configured'), { code: 'not_configured' });
  },
};
