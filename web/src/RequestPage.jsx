import { useState } from 'react';
import { useData } from './api.js';
import { CHANNEL_LABEL, DUE_VERB, LEVEL_LABEL, SOURCE_LABEL, activityText, channelWord, contact, date, duration, senderName, when } from './format.js';
import { filterLink } from './filters.js';
import { RequestSkeleton } from './skeletons.jsx';
import { Icon, Level, Status, Tile } from './ui.jsx';
import { NoteList } from './notes.jsx';
import { Facts } from './PropertyPage.jsx';
import { ChangePriority, MarkDone } from './dialogs.jsx';

const statusValue = (r) => (r.status === 'waiting' ? `waiting:${r.holdReason}` : r.status);

export function RequestPage({ id, me, staff, now, act }) {
  const { data: r, error } = useData(`/requests/${id}`);
  const { data: options } = useData('/options');
  const { data: alerts } = useData('/alerts');
  const [dialog, setDialog] = useState(null);

  if (!r) return error ? <div className="card"><p>{error.message}</p><a className="link" href={filterLink()}>Back to requests</a></div> : <RequestSkeleton />;

  const open = r.status !== 'closed';
  const patch = (body, done) => act('PATCH', `/requests/${r.id}`, body, done);
  const late = alerts?.open.filter((a) => a.request.id === r.id) ?? [];
  const start = () => patch({ status: 'in_progress', ...(r.assignee ? {} : { assigneeId: me.id }) }, 'Work started');
  const changeStatus = (value) => {
    const [status, holdReason] = value.split(':');
    patch(holdReason ? { status, holdReason } : { status }, holdReason ? 'Put on hold' : 'Status changed');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <nav aria-label="Breadcrumb" className="crumbs"><a href={filterLink({ show: open ? 'open' : 'done', who: 'any' })}>{open ? 'Open requests' : 'Done'}</a> <span aria-hidden="true">/</span> <strong className="n">#{r.id}</strong></nav>
          <h1 className="request-title">{r.summary}</h1>
          <div className="chips"><Level level={r.level} /><Status request={r} />{r.reportCount > 1 && <span className="tag">Reported {r.reportCount} times</span>}<span className="muted small">{CHANNEL_LABEL[r.channel]}, {when(r.receivedAt, now)}</span></div>
        </div>
        {open && (
          <div className="actions">
            <button type="button" className="button" onClick={() => setDialog('priority')}>Change priority</button>
            <button type="button" className={`button${r.status === 'new' ? '' : ' primary'}`} onClick={() => setDialog('done')}><Icon name="check" size={15} />Mark as done</button>
          </div>
        )}
      </div>

      {r.duplicateOf && (
        <div className="banner">
          <Icon name="copy" size={18} />
          <p><strong>Possible duplicate of <a href={`#/request/${r.duplicateOf}`}>#{r.duplicateOf}</a>.</strong> {r.property ? 'That request is open for the same kind of problem at this property.' : 'The same person already reported this kind of problem.'}</p>
          <button type="button" className="button primary" onClick={async () => {
            if (await act('POST', `/requests/${r.id}/merge`, {}, `Merged into #${r.duplicateOf}`)) location.hash = `#/request/${r.duplicateOf}`;
          }}>Merge into #{r.duplicateOf}</button>
          <button type="button" className="button" onClick={() => act('POST', `/requests/${r.id}/not-duplicate`, {}, 'Kept as a separate request')}>Not a duplicate</button>
        </div>
      )}
      {late.length > 0 && <div className="banner late-banner"><Icon name="bell" size={18} /><p><strong>Late:</strong> {late.map((a) => a.label.toLowerCase()).join(', ')}. The limit passed {when(late[0].dueAt, now)}.</p></div>}
      {r.mergedInto && <div className="banner"><Icon name="copy" size={18} /><p>This report was merged into <a href={`#/request/${r.mergedInto}`}>request #{r.mergedInto}</a>.</p></div>}

      <div className="grid start">
        <div className="span8 stack">
          <section className="card">
            <div className="card-title-row"><h2>Message from {senderName(r)}</h2><span className="muted small channel"><Icon name={r.channel} size={13} />{contact(r.sender ?? (r.channel === 'email' ? r.tenant?.email : r.tenant?.phone))}</span></div>
            <p className="message">{r.rawText}</p>
            {r.reports.map((m) => (
              <div className="report" key={m.id}><span className="muted small">Also reported {when(m.receivedAt, now)} by {contact(m.from) || 'someone'}, {channelWord(m.channel)}, <a href={`#/request/${m.id}`}>#{m.id}</a></span><p>{m.text}</p></div>
            ))}
          </section>
          {r.resolutionNote && <section className="card"><h2>What was done</h2><p className="message">{r.resolutionNote}</p></section>}
          <FixedBefore jobs={r.knowledge?.fixedBefore ?? []} />
          <Why r={r} now={now} />
          <section className="card">
            <h2>Activity</h2>
            <ol className="timeline">{r.activity.map((a) => <li key={a.id}><span className="n muted">{when(a.createdAt, now)}</span><span>{activityText(a)}</span></li>)}</ol>
          </section>
        </div>

        <div className="span4 stack">
          {open && <DueCard r={r} now={now} />}
          {open && (
            <section className="card controls">
              <h2>Handle it</h2>
              {r.status === 'new' && <button type="button" className="button primary" onClick={start}>Start work</button>}
              <Select label="Status" value={statusValue(r)} onChange={changeStatus}>
                {r.status === 'new' && <option value="new">New</option>}
                <option value="in_progress">In progress</option>
                <option value="waiting:contractor">On hold: waiting for vendor</option>
                <option value="waiting:tenant">On hold: waiting for tenant</option>
                <option value="waiting:other">On hold: other reason</option>
              </Select>
              <Select label="Assignee" value={r.assignee?.id ?? ''} onChange={(v) => patch({ assigneeId: v ? Number(v) : null }, 'Assignee changed')}>
                <option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <Select label="Vendor" value={r.contractor?.id ?? ''} onChange={(v) => patch({ contractorId: v ? Number(v) : null }, 'Vendor changed')}>
                <option value="">None yet</option><VendorOptions vendors={options?.contractors ?? []} here={r.knowledge?.vendorIds ?? []} />
              </Select>
              <Select label="Category" value={r.category} onChange={(v) => patch({ category: v }, 'Category changed')}>
                {(options?.categories ?? [{ key: r.category, label: r.categoryLabel }]).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </Select>
            </section>
          )}
          <section className="card">
            <div className="with-tile"><Tile property={r.property} /><div><h2>{r.property ? <a className="strong" href={`#/property/${r.property.id}`}>{r.property.ref}</a> : 'No property matched'}</h2><span className="muted small">{r.property ? `Property, ${r.property.city}` : 'The sender is not in the tenant list'}</span></div></div>
            {r.property ? (
              <dl className="facts">
                <dt>Address</dt><dd>{r.property.address}</dd>
                <dt>Looked after by</dt><dd>{r.knowledge.main?.name ?? 'Nobody'}{r.knowledge.backup && `, backup ${r.knowledge.backup.name}`}</dd>
                {r.tenant && <><dt>Tenant</dt><dd>{r.tenant.fullName}</dd>{r.tenant.phone && <><dt>Phone</dt><dd className="n">{contact(r.tenant.phone)}</dd></>}{r.tenant.email && <><dt>Email</dt><dd>{r.tenant.email}</dd></>}
                  {r.tenant.flag && <><dt>Flag</dt><dd><span className="pill level-urgent"><i />{r.tenant.flag}</span></dd></>}</>}
              </dl>
            ) : open && (
              <div className="controls"><Select label="Link a property" value="" onChange={(v) => v && patch({ propertyId: Number(v) }, 'Property linked')}>
                <option value="">Choose a property</option>{options?.properties.map((p) => <option key={p.id} value={p.id}>{p.ref}, {p.address}</option>)}
              </Select></div>
            )}
          </section>
          {r.knowledge && <GoodToKnow k={r.knowledge} property={r.property} />}
        </div>
      </div>

      {dialog === 'priority' && <ChangePriority r={r} onClose={() => setDialog(null)} act={act} />}
      {dialog === 'done' && <MarkDone r={r} onClose={() => setDialog(null)} act={act} />}
    </>
  );
}

const Select = ({ label, value, onChange, children }) => (
  <label className="field"><span className="field-label">{label}</span><select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>
);

/** Vendors who already work at this property come first. */
function VendorOptions({ vendors, here }) {
  const option = (c) => <option key={c.id} value={c.id}>{c.name} ({c.cities})</option>;
  const known = vendors.filter((c) => here.includes(c.id)), rest = vendors.filter((c) => !here.includes(c.id));
  return known.length ? <><optgroup label="Attached to this property">{known.map(option)}</optgroup><optgroup label="Other vendors">{rest.map(option)}</optgroup></> : rest.map(option);
}

function FixedBefore({ jobs }) {
  if (!jobs.length) return null;
  return (
    <section className="card">
      <h2>Fixed here before</h2>
      <ul className="notes">{jobs.map((j) => (
        <li key={j.id}><span>
          <span className="note-body">{j.resolutionNote}</span>
          <span className="muted small block">{j.vendor && <a className="link inline" href={`#/vendor/${j.vendor.id}`}>{j.vendor.name}</a>}{j.vendor && ', '}{j.handledBy && `handled by ${j.handledBy.name}, `}{date(j.closedAt)}. <a className="link inline" href={`#/request/${j.id}`}>#{j.id} {j.summary}</a></span>
        </span></li>
      ))}</ul>
    </section>
  );
}

function GoodToKnow({ k, property }) {
  const notes = [...k.notes, ...k.tenantNotes];
  return (
    <section className="card">
      <div className="card-title-row"><h2>Good to know</h2><a className="link" href={`#/property/${property.id}`}>Open property</a></div>
      <Facts of={k} />
      <NoteList notes={notes} />
      {k.invoicing.length > 0 && <><h3 className="sub">Invoicing exceptions</h3><NoteList notes={k.invoicing} /></>}
    </section>
  );
}

function Why({ r, now }) {
  const points = r.reasons.filter((x) => x.points !== null);
  const sentence = {
    safety_rule: `${r.reasons[0]?.text}. Danger words always mean Emergency, whatever AI says.`,
    model: r.levelReason,
    score: 'The keyword score below decided it.',
    staff: r.levelReason,
  }[r.levelSource];
  return (
    <section className="card">
      <div className="card-title-row"><h2>Why it is {LEVEL_LABEL[r.level]}</h2><span className={`tag source-${r.levelSource}`}>Priority set by {SOURCE_LABEL[r.levelSource]}</span></div>
      <p className="why">{sentence}</p>
      {r.triageNote && <p className="muted small">{r.triageNote}.</p>}
      <table className="score">
        <caption>{r.levelSource === 'score' ? 'Keyword score' : 'Keyword score, used only to order requests with the same priority'}</caption>
        <tbody>{points.map((x) => <tr key={x.text}><th scope="row">{x.text}</th><td className="n">+{x.points}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">{r.waitingPoints ? 'Total' : 'Score'}</th><td className="n">{r.totalScore}</td></tr></tfoot>
      </table>
    </section>
  );
}

function DueCard({ r, now }) {
  const total = new Date(r.dueAt) - new Date(r.receivedAt);
  const used = new Date(now) - new Date(r.receivedAt);
  const left = new Date(r.dueAt) - new Date(now);
  return (
    <section className={`due-card${r.overdue ? ' is-late' : ''}`}>
      <h2>{DUE_VERB[r.dueType]} by {when(r.dueAt, now)}</h2>
      <p className="n due-left">{r.overdue ? `${duration(left)} late` : `${duration(left)} left`}</p>
      <span className="progress" role="img" aria-label={`${Math.min(100, Math.round((used / total) * 100))}% of the time used`}><span style={{ width: `${Math.min(100, (used / total) * 100)}%` }} /></span>
      <span className="n due-foot"><span>Received {when(r.receivedAt, now)}</span></span>
    </section>
  );
}
