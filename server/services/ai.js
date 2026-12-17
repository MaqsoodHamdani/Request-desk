// One way to call AI: a time limit, and a failure becomes a value instead of an error.

/**
 * @template T
 * @param {() => Promise<T>} call
 * @param {(out: T) => boolean} valid
 * @returns {Promise<T | {failure: string} | null>} null = no AI configured
 */
export async function askAi(call, timeoutMs, valid) {
  let timer;
  try {
    const out = await Promise.race([
      call(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'timeout' })), timeoutMs);
      }),
    ]);
    return out && valid(out) ? out : { failure: 'invalid_response' };
  } catch (err) {
    return err?.code === 'not_configured' ? null : { failure: err?.code || 'error' };
  } finally {
    clearTimeout(timer);
  }
}
