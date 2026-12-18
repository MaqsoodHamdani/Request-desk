import { useContext, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { date } from './format.js';
import { RequestsSkeleton } from './skeletons.jsx';
import { Dialog, Empty, Field, Icon, NotLoaded, Problem, askFirst } from './ui.jsx';

// Period days are plain dates: read them at noon so no timezone shifts them a day.
const day = (d) => date(`${d}T12:00:00Z`);

export function Modes({ me, act }) {
  const { data, error } = useData('/modes');
  const [planning, setPlanning] = useState(false);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestsSkeleton what="modes" />;
  const lead = me.role === 'lead';
  const { current, switches, periods, modes } = data;

  async function remove(p) {
    const yes = await askFirst({ title: `Remove ${p.label}, ${day(p.startsOn)} to ${day(p.endsOn)}?`, text: 'Requests that arrived during it keep its time limits. New requests use whatever mode is in force.', button: 'Remove period' });
    if (yes) act('DELETE', `/modes/periods/${p.id}`, undefined, `${p.label} period removed`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Operating modes</h1>
          <p className="lead">The firm is busier in some seasons than others. Each request keeps the time limits of the mode it arrived in, so a switch never moves work already open. Emergency and Urgent are the same in every mode.</p>
        </div>
        {lead && <button type="button" className="button primary" onClick={() => setPlanning(true)}><Icon name="plus" size={15} />Plan a period</button>}
      </div>

      <section className="card" aria-labelledby="now-title">
        <h2 id="now-title">Now: {current.label}</h2>
        <p className="muted">{current.until ? `Until ${day(current.until)}, then the next planned mode or Standard.` : 'Standard settings, until a planned period starts.'}</p>
      </section>

      <section className="card" aria-labelledby="switches-title">
        <h2 id="switches-title">Coming switches</h2>
        {switches.length ? switches.map((s) => (
          <div className="mode-switch" key={s.on}>
            <h3>{day(s.on)}: {s.fromLabel} <span aria-hidden="true">→</span><span className="sr">to</span> {s.toLabel}</h3>
            <table className="compare">
              <thead><tr><th scope="col">What changes for new requests</th><th scope="col">{s.fromLabel}</th><th scope="col">{s.toLabel}</th></tr></thead>
              <tbody>{s.changes.map((c) => <tr key={c.setting}><th scope="row">{c.setting}</th><td className="n">{c.before}</td><td className="n strong">{c.after}</td></tr>)}</tbody>
            </table>
          </div>
        )) : <Empty title="No switches planned">The firm stays on {current.label} until a period is planned.</Empty>}
      </section>

      <section className="card flush" aria-labelledby="periods-title">
        <div className="card-head"><h2 id="periods-title">Planned periods</h2></div>
        {periods.length ? (
          <div className="table-wrap">
            <table className="requests">
              <thead><tr><th scope="col">Mode</th><th scope="col">First day</th><th scope="col">Last day</th><th scope="col">Planned by</th>{lead && <th scope="col"><span className="sr">Remove</span></th>}</tr></thead>
              <tbody>{periods.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.label}</strong>{p.current && <span className="tag">Now</span>}</td>
                  <td className="n">{day(p.startsOn)}</td>
                  <td className="n">{day(p.endsOn)}</td>
                  <td>{p.createdBy ?? <span className="muted">Unknown</span>}</td>
                  {lead && <td><button type="button" className="button small-button" onClick={() => remove(p)}>Remove</button></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty title="No periods">Every day runs on the standard settings.</Empty>}
      </section>

      <section className="card flush" aria-labelledby="settings-title">
        <div className="card-head"><h2 id="settings-title">Settings by mode</h2><span className="muted small">Starting values, to tune with the firm</span></div>
        <div className="table-wrap">
          <table className="compare">
            <thead><tr><th scope="col">Setting</th>{modes.map((m) => <th scope="col" key={m.mode}>{m.label}</th>)}</tr></thead>
            <tbody>{modes[0].settings.map((s, i) => (
              <tr key={s.setting}><th scope="row">{s.setting}</th>{modes.map((m) => <td className="n" key={m.mode}>{m.settings[i].value}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      {planning && <PlanPeriod onClose={() => setPlanning(false)} />}
    </>
  );
}

function PlanPeriod({ onClose }) {
  const { refresh } = useContext(Refresh);
  const [form, setForm] = useState({ mode: 'peak', startsOn: '', endsOn: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError(null);
    try {
      await api('POST', '/modes/periods', form);
      refresh();
      onClose();
    } catch (err) { setError(err); setBusy(false); }
  }
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <Dialog title="Plan a period" subtitle="From 00:00 on the first day to the end of the last, in each property's timezone." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Plan period</button></>}>
      <Field label="Mode" error={error?.field === 'mode' && error.message}>
        <select value={form.mode} onChange={set('mode')} autoFocus><option value="peak">Peak</option><option value="quiet">Quiet</option></select>
      </Field>
      <div className="two">
        <Field label="First day" error={error?.field === 'startsOn' && error.message}><input type="date" required value={form.startsOn} onChange={set('startsOn')} /></Field>
        <Field label="Last day" error={error?.field === 'endsOn' && error.message}><input type="date" required value={form.endsOn} onChange={set('endsOn')} /></Field>
      </div>
      {error && !['mode', 'startsOn', 'endsOn'].includes(error.field) && <Problem>{error.message}</Problem>}
    </Dialog>
  );
}
