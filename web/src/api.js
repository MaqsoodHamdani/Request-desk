import { createContext, useContext, useEffect, useRef, useState } from 'react';

/** Calls the API. Throws an Error with a message to show as written, and `field` when one input is wrong. */
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json' }, // the session cookie goes by itself
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error("Can't reach the server. Check that it is still running."), { offline: true });
  }
  const data = await res.json().catch(() => null);
  // Signed out, or the session ended: the app shows the sign-in page. Signing in itself shows its own message.
  if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message ?? 'Something went wrong. Try again.'), { status: res.status, field: data?.error?.field });
  }
  return data;
}

/** `tick` changes after every save, here or elsewhere, and every 10 seconds, which makes useData read again. */
export const Refresh = createContext({ tick: 0, refresh() {} });

export function useData(path) {
  const { tick } = useContext(Refresh);
  const [state, setState] = useState({ path: null, data: null, error: null });
  // An answer slower than the refresh is still used, unless a newer one is already shown or the path changed.
  const run = useRef({ path: null, sent: 0, shown: 0 });
  useEffect(() => {
    const now = run.current;
    now.path = path;
    if (!path) return;
    const n = ++now.sent;
    const newest = () => now.path === path && n > now.shown && Boolean(now.shown = n);
    api('GET', path).then(
      (data) => newest() && setState({ path, data, error: null }),
      (error) => newest() && setState((s) => ({ path, data: s.path === path ? s.data : null, error })),
    );
  }, [path, tick]);
  return state.path === path ? state : { data: null, error: null };
}
