import { useState } from 'react';
import { api } from './api.js';
import { Field, Logo, Problem } from './ui.jsx';

// The sample accounts, shown so a reviewer can try both roles without asking anyone.
const DEMO = [
  ['carmen@desk.test', 'Carmen López', 'Team lead: sees and assigns everything'],
  ['ana@desk.test', 'Ana Costa', 'Coordinator: sees her own and unassigned work'],
  ['javier@desk.test', 'Javier Ruiz', 'Coordinator'],
];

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
        <section className="demo-accounts" aria-labelledby="demo-title">
          <h2 id="demo-title">Demo accounts</h2>
          <p className="muted small">Every account uses the password <code>demo</code>. Choose one to fill it in.</p>
          <ul>
            {DEMO.map(([address, name, role]) => (
              <li key={address}>
                <button type="button" className="demo-account" onClick={() => { setEmail(address); setPassword('demo'); setError(null); }}>
                  <strong>{name}</strong><span className="muted small">{address}. {role}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </form>
    </main>
  );
}
