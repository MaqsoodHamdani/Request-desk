// Default without a key: keyword rules rank everything.
export const noneLlm = {
  name: 'none',
  async analyse() {
    throw Object.assign(new Error('No AI configured'), { code: 'not_configured' });
  },
};
