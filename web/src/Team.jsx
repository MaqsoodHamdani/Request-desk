import { useState } from 'react';
import { useData } from './api.js';
import { date } from './format.js';
import { Bubbles, Dialog, Empty, Field, Icon, NotLoaded } from './ui.jsx';
import { SearchBox } from './SearchBox.jsx';
import { RequestSkeleton } from './skeletons.jsx';

const day = (d) => date(`${d}T12:00:00Z`);
const ROLE = { lead: 'Team lead', coordinator: 'Coordinator', field: 'Field team' };
const SKILL = { maintenance: 'Maintenance', cleaning: 'Cleaning' };

// Filter bubbles: each is a link, so Back steps through them, as on Requests and Properties.
const SHOW = {
  all: { label: 'Everyone', test: (s) => !s.left },
  coordinator: { label: 'Coordinators', test: (s) => s.role === 'coordinator' && !s.left },
  field: { label: 'Field team', test: (s) => s.role === 'field' && !s.left },
  seasonal: { label: 'Seasonal', test: (s) => Boolean(s.endsOn) && !s.left },
  left: { label: 'Left', test: (s) => s.left },
};
const teamLink = ({ show = 'all', q = '' } = {}) => {
  const p = new URLSearchParams([...(show === 'all' ? [] : [['show', show]]), ...(q ? [['q', q]] : [])]);
  return p.size ? `#/team?${p}` : '#/team';
};

/** The team lead's list of everyone: who works when. A last day makes someone seasonal. */
export function Team({ query, act }) {
  const { data, error } = useData('/team');
  const [dialog, setDialog] = useState(null);
  if (!data) return error ? <NotLoaded error={error} /> : <RequestSkeleton what="modes" />;
  const params = new URLSearchParams(query ?? '');
  const show = SHOW[params.get('show')] ? params.get('show') : 'all';
  const q = params.get('q') ?? '';
  const words = q.trim().toLowerCase();
  const narrowed = data.people.filter((s) => !words || [s.name, s.email, s.zoneLabel, SKILL[s.skill]].some((x) => x?.toLowerCase().includes(words)));
  const shown = narrowed.filter(SHOW[show].test);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Team</h1>
          <p className="lead">Everyone in the office and the field team. A last day makes someone seasonal: the day after it, work handed to them goes back and they can no longer sign in. Field staff are planned only between their first and last day.</p>
        </div>
        <button type="button" className="button primary" onClick={() => setDialog({ add: true })}><Icon name="plus" size={15} />Add a person</button>
      </div>
      <section className="card flush" aria-labelledby="team-title">
        <div className="card-head"><h2 id="team-title">{SHOW[show].label} <span className="n muted">{shown.length}</span></h2>{teamLink({ show, q }) !== teamLink() && <a className="link" href={teamLink()}>Reset filters</a>}</div>
        <div className="filters in-card" role="group" aria-label="Filter the team">
          <Bubbles current={show} options={Object.entries(SHOW).map(([key, x]) => ({ key, label: x.label, count: narrowed.filter(x.test).length, href: teamLink({ show: key, q }) }))} />
          <div className="filter-end">
            <SearchBox label="Search the team" placeholder="Name, email or area" hint="Name, email, area or skill" value={q} count={shown.length} onChange={(v) => location.replace(teamLink({ show, q: v }))} />
          </div>
        </div>
        {shown.length ? (
          <div className="table-wrap">
            <table className="requests team-table">
              <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Works</th><th scope="col">First day</th><th scope="col">Last day</th></tr></thead>
              <tbody>{shown.map((s) => (
                <tr key={s.id}>
                  <td><span className="el strong">{s.name}</span><span className="el muted">{s.email}</span></td>
                  <td>{ROLE[s.role]}{s.endsOn && !s.left && <span className="tag">Seasonal</span>}{s.left && <span className="tag">Left</span>}</td>
                  <td>{s.role === 'field' ? <><span className="el">{SKILL[s.skill]}, {s.hoursPerDay}h a day</span><span className="el muted">From {s.zoneLabel}</span></> : <span className="muted">Office</span>}</td>
                  <td>{s.startsOn ? day(s.startsOn) : <span className="muted">Already working</span>}</td>
                  <td><span className="last-day-cell">
                    {s.endsOn ? <span>{day(s.endsOn)}</span> : <span className="muted">{s.role === 'lead' ? 'None' : 'Permanent'}</span>}
                    {s.role !== 'lead' && !s.left && <button type="button" className="button small-button" onClick={() => setDialog({ person: s })}>{s.endsOn ? 'Change' : 'Set last day'}</button>}
                  </span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty title="No matches">{words ? 'Try part of a name, an email or an area.' : 'Nobody here yet.'}</Empty>}
      </section>
      {dialog?.add && <AddPerson zones={data.zones} act={act} onClose={() => setDialog(null)} />}
      {dialog?.person && <SetLastDay s={dialog.person} act={act} onClose={() => setDialog(null)} />}
    </>
  );
}

/** A pop-up, so what the last day does is said before it is saved. */
function SetLastDay({ s, act, onClose }) {
  const [value, setValue] = useState(s.endsOn ?? '');
  const [busy, setBusy] = useState(false);
  async function save(endsOn) {
    setBusy(true);
    if (await act('PATCH', `/staff/${s.id}`, { endsOn }, endsOn ? `${s.name}'s last day is ${day(endsOn)}` : `${s.name} stays on`)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog narrow title={s.endsOn ? 'Change the last day' : 'Set last day'} subtitle={`${s.name}, ${ROLE[s.role].toLowerCase()}`} onClose={onClose} onSubmit={() => save(value)}
      footer={<>
        {s.endsOn && <button type="button" className="button push-left" disabled={busy} onClick={() => save(null)}>Stays on</button>}
        <button type="button" className="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy || !value || value === s.endsOn}>Save</button>
      </>}>
      <div className="stack">
        <Field label="Last day"><input type="date" required value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        <p className="muted small none">{s.role === 'field'
          ? 'After this day they are not planned and can no longer sign in. If they have visits planned after it, change the plan for those first.'
          : 'The day after, properties and requests handed to them go back to whoever handed them over, and they can no longer sign in. Operating modes shows where each goes.'}</p>
      </div>
    </Dialog>
  );
}

function AddPerson({ zones, act, onClose }) {
  const [f, setF] = useState({ name: '', email: '', role: 'coordinator', skill: 'maintenance', homeZone: zones[0]?.key ?? '', hoursPerDay: 8, startsOn: '', endsOn: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: k === 'hoursPerDay' ? Number(e.target.value) : e.target.value });
  const field = f.role === 'field';
  async function save() {
    setBusy(true);
    const body = { ...f, startsOn: field ? f.startsOn || null : null, endsOn: f.endsOn || null };
    if (await act('POST', '/team', body, `${f.name} is on the team. They sign in with the demo password`)) onClose();
    else setBusy(false);
  }
  return (
    <Dialog narrow title="Add a person" subtitle="Give a last day for someone hired for the season." onClose={onClose} onSubmit={save}
      footer={<><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy}>Add</button></>}>
      <div className="stack">
        <Field label="Name"><input required minLength={2} value={f.name} onChange={set('name')} /></Field>
        <Field label="Email" hint="What they type to sign in"><input type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Role"><select value={f.role} onChange={set('role')}><option value="coordinator">Coordinator</option><option value="field">Field team</option></select></Field>
        {field && <>
          <Field label="Does"><select value={f.skill} onChange={set('skill')}>{Object.entries(SKILL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Day starts and ends in"><select value={f.homeZone} onChange={set('homeZone')}>{zones.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}</select></Field>
          <Field label="Hours a day"><select value={f.hoursPerDay} onChange={set('hoursPerDay')}>{[4, 6, 8].map((h) => <option key={h} value={h}>{h}h</option>)}</select></Field>
          <Field label="First day" hint="Empty: from today"><input type="date" value={f.startsOn} onChange={set('startsOn')} /></Field>
        </>}
        <Field label="Last day" hint="Empty: permanent"><input type="date" value={f.endsOn} onChange={set('endsOn')} /></Field>
      </div>
    </Dialog>
  );
}
