// Default without a key: keyword rules rank everything, and only exact rules answer decisions.
const off = async () => { throw Object.assign(new Error('No AI configured'), { code: 'not_configured' }); };
export const noneLlm = { name: 'none', analyse: off, chooseRule: off };
