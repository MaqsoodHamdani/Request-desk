import { useState } from 'react';
import { api } from './api.js';
import { Field, Logo, Problem } from './ui.jsx';

/** Shown while nobody is signed in. The address stays, so after signing in the same page opens. */
export function Login({ onIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      onIn(await api('POST', '/login', { email, password }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand"><Logo /><span><strong>Atlântico</strong><small>Request desk</small></span></div>
        <h1>Sign in</h1>
        <Field label="Email">
          <input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Problem>{error}</Problem>}
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {/* The sample accounts, so a reviewer can try both roles without asking anyone. */}
        <section className="demo-accounts" aria-labelledby="demo-title">
          <h2 id="demo-title">Demo accounts</h2>
          <dl>
            <dt>Team lead</dt><dd><code>carmen@desk.test</code></dd>
            <dt>Employees</dt><dd><code>ana@desk.test</code>, <code>javier@desk.test</code></dd>
            <dt>Field team</dt><dd><code>marco@field.test</code>, <code>nuno@field.test</code></dd>
            <dt>Password</dt><dd><code>demo</code></dd>
          </dl>
        </section>
      </form>
    </main>
  );
}
