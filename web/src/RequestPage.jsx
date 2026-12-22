import { useState } from 'react';
import { useData } from './api.js';
import { CHANNEL_LABEL, DUE_VERB, LEVEL_LABEL, MODE_LABEL, SOURCE_LABEL, activityText, anyOf, awayText, channelWord, contact, date, duration, senderName, staffOption, when } from './format.js';
import { filterLink } from './filters.js';
import { RequestSkeleton } from './skeletons.jsx';
import { Icon, Level, Status, Tile } from './ui.jsx';
import { NoteList } from './notes.jsx';
import { Facts, useText } from './PropertyPage.jsx';
import { AssignTo, ChangePriority, MarkDone, PickProperty } from './dialogs.jsx';
import { AnswerDecision, AskDecision } from './decisionDialogs.jsx';
import { RequestDecisions } from './Decisions.jsx';
import { RequestVisits } from './Field.jsx';
import { euros } from '../../server/domain/decisions.js';

const statusValue = (r) => (r.status === 'waiting' ? `waiting:${r.holdReason}` : r.status);

export function RequestPage({ id, me, staff, now, act }) {
  const { data: r, error } = useData(`/requests/${id}`);
  const { data: options } = useData('/options');
  const { data: alerts } = useData('/alerts');
  const [dialog, setDialog] = useState(null);

  if (!r) return error ? <div className="card"><p>{error.message}</p><a className="link" href={filterLink()}>Back to requests</a></div> : <RequestSkeleton />;

  const open = r.status !== 'closed';
  // A colleague's started or done request is shown read only: the server refuses changes, so no buttons.
  const canEdit = open && r.access === 'change';
  const mine = r.assignee && (r.assignee.id === me.id || me.covers.some((s) => s.id === r.assignee.id));
  const asked = r.decisions.find((d) => d.status === 'waiting');
  const first = asked && 'Answer or withdraw the decision first';
  const patch = (body, done) => act('PATCH', `/requests/${r.id}`, body, done);
  const late = alerts?.open.filter((a) => a.request.id === r.id) ?? [];
  const assigneeAway = staff.find((s) => s.id === r.assignee?.id)?.away;
  const changeStatus = (value) => {
    if (value === 'closed') { setDialog('done'); return; } // done asks what was done, as Mark as done does
    const [status, holdReason] = value.split(':');
    patch(holdReason ? { status, holdReason } : { status }, holdReason ? 'Put on hold' : 'Status changed');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <nav aria-label="Breadcrumb" className="crumbs"><a href={filterLink({ show: open ? 'open' : 'done', who: 'any' })}>{open ? 'Open requests' : 'Done'}</a> <span aria-hidden="true">/</span> <strong className="n">#{r.id}</strong></nav>
          <h1 className="request-title">{r.summary}</h1>
          <div className="chips"><Level level={r.level} /><Status request={r} />{r.needsCheck && <span className="tag warn">Priority needs to be checked</span>}{asked && <span className="tag warn">Waiting for a decision</span>}{r.reportCount > 1 && <span className="tag">Reported {r.reportCount} times</span>}{r.mode !== 'standard' && <span className="tag" title="It keeps this mode's time limits">Arrived in {MODE_LABEL[r.mode]}</span>}<span className="muted small">{CHANNEL_LABEL[r.channel]}, {when(r.receivedAt, now)}</span></div>
        </div>
        {canEdit && (
          <div className="actions">
            <button type="button" className="button" onClick={() => setDialog('priority')}>Change priority</button>
            <button type="button" className={`button${r.status === 'new' || asked ? '' : ' primary'}`} disabled={Boolean(asked)} title={first} onClick={() => setDialog('done')}><Icon name="check" size={15} />Mark as done</button>
          </div>
        )}
      </div>

      {r.access === 'read' && <div className="banner"><Icon name="person" size={18} /><p><strong>Assigned to {r.assignee?.name ?? 'nobody'}, read only.</strong> You can see what is happening here, but only {r.assignee?.name.split(' ')[0] ?? 'they'} or the team lead can change it.</p></div>}
      {r.needsCheck && canEdit && (
        <div className="banner">
          <Icon name="warning" size={18} />
          <p><strong>Priority needs to be checked.</strong> The app chose {LEVEL_LABEL[r.level]} but is not sure. Read the message, then confirm it or change it.</p>
          <button type="button" className="button primary" onClick={() => act('POST', `/requests/${r.id}/checked`, {}, 'Priority confirmed')}>{LEVEL_LABEL[r.level]} is right</button>
          <button type="button" className="button" onClick={() => setDialog('priority')}>Change priority</button>
        </div>
      )}
      {canEdit && !r.property && (
        <div className="banner">
          <Icon name="building" size={18} />
          <p><strong>No property matched.</strong> {r.suggested.length ? `The message names an address: ${r.suggested.map((x) => `${x.ref}, ${x.address}`).join('; ')}. Is this the one?` : `${r.sender ? 'The sender is not in the tenant list. ' : ''}Choose the property so its notes and history show here.`}</p>
          {r.suggested.map((x, i) => <button type="button" key={x.id} className={`button${i ? '' : ' primary'}`} disabled={Boolean(asked)} title={first} onClick={() => setDialog({ pick: x.id })}>Use {x.ref}</button>)}
          <button type="button" className={`button${r.suggested.length ? '' : ' primary'}`} disabled={Boolean(asked)} title={first} onClick={() => setDialog({ pick: null })}>{r.suggested.length ? 'Choose another' : 'Link a property'}</button>
        </div>
      )}
      {r.duplicateOf && canEdit && (
        <div className="banner">
          <Icon name="copy" size={18} />
          <p><strong>Possible duplicate of <a href={`#/request/${r.duplicateOf}`}>#{r.duplicateOf}</a>.</strong> {r.property && r.category !== 'general' ? 'That request is open for the same kind of problem at this property.' : 'The same person has that request open.'}</p>
          <button type="button" className="button primary" disabled={Boolean(asked)} title={first} onClick={async () => {
            if (await act('POST', `/requests/${r.id}/merge`, {}, `Merged into #${r.duplicateOf}`)) location.hash = `#/request/${r.duplicateOf}`;
          }}>Merge into #{r.duplicateOf}</button>
          <button type="button" className="button" onClick={() => act('POST', `/requests/${r.id}/not-duplicate`, {}, 'Kept as a separate request')}>Not a duplicate</button>
        </div>
      )}
      {r.closedBefore && !r.duplicateOf && <div className="banner"><Icon name="clock" size={18} /><p><strong>This may be about <a href={`#/request/${r.closedBefore.id}`}>#{r.closedBefore.id}</a>, {r.closedBefore.summary}.</strong> The same person reported it, and it was marked as done {when(r.closedBefore.closedAt, now)}.</p></div>}
      {asked && <div className="banner"><Icon name="fork" size={18} /><p><strong>{asked.ownerMustAgree ? 'The owner must agree.' : `Waiting for ${anyOf(asked.sentTo)}.`}</strong> {asked.ownerMustAgree && `${anyOf(asked.sentTo)} asks the owner and records the answer below. `}Until there is an answer, the request can't be marked as done, and its property and category can't change.</p></div>}
      {late.length > 0 && <div className="banner late-banner"><Icon name="bell" size={18} /><p><strong>Late:</strong> {late.map((a) => a.label.toLowerCase()).join(', ')}. The limit passed {when(late[0].dueAt, now)}.</p></div>}
      {canEdit && !asked && r.askAgain && <div className="banner"><Icon name="fork" size={18} /><p><strong>{euros(r.approvedCents)} was approved before the property or category changed.</strong> Other rules may apply now. Ask again for the same total to check.</p></div>}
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
          <RequestDecisions decisions={r.decisions} open={canEdit} me={me} now={now} act={act} onAnswer={(d, answer) => setDialog({ d, answer })} />
          {r.resolutionNote && <section className="card"><h2>What was done</h2><p className="message">{r.resolutionNote}</p></section>}
          <FixedBefore jobs={r.knowledge?.fixedBefore ?? []} />
          <div className="same-height">
            <Why r={r} now={now} />
            {r.knowledge && <GoodToKnow k={r.knowledge} property={r.property} />}
          </div>
          <section className="card">
            <h2>Activity</h2>
            <ol className="timeline">{r.activity.map((a) => <li key={a.id}><span className="n muted">{when(a.createdAt, now)}</span><span>{activityText(a)}</span></li>)}</ol>
          </section>
        </div>

        <div className="span4 stack">
          {open && <DueCard r={r} now={now} />}
          {canEdit && (
            <section className="card controls">
              <h2>Handle it</h2>
              {/* Work starts with an owner: until then there is only the button to give it one. */}
              {!r.assignee ? <>
                {me.role === 'lead' ? <button type="button" className="button primary" onClick={() => setDialog('assign')}>Assign</button>
                  : <button type="button" className="button primary" onClick={() => patch({ assigneeId: me.id }, 'Assigned to you')}>Assign to me</button>}
                <p className="muted small none">Nobody has it yet. Once someone does, they can change the status, vendor and category, ask for a decision and send the field team.</p>
              </> : <>
              {r.status === 'new' && mine && <button type="button" className="button primary" onClick={() => patch({ status: 'in_progress' }, 'Work started')}>Start work</button>}
              {/* Only whoever has the request asks: they know the job. */}
              {mine && <button type="button" className="button" disabled={Boolean(asked)} title={first} onClick={() => setDialog('ask')}><Icon name="fork" size={15} />Ask for a decision</button>}
              <Select label="Status" disabled={!r.assignee} title={r.assignee ? undefined : 'Assign it to someone first'} value={statusValue(r)} onChange={changeStatus}>
                {r.status === 'new' && <option value="new">New</option>}
                <option value="in_progress">In progress</option>
                <option value="waiting:contractor">On hold: waiting for vendor</option>
                <option value="waiting:tenant">On hold: waiting for tenant</option>
                <option value="waiting:other">On hold: other reason</option>
                <option value="closed" disabled={Boolean(asked)}>Done</option>
              </Select>
              {me.role === 'lead' && r.assignee && r.assignee.id !== me.id ? (
                // Locked to whoever has it: they may already have sent the field team. Only they give it back.
                <div className="field"><span className="field-label">Assignee</span>
                  <div className="assignee-row"><span className="locked"><Icon name="lock" size={15} />{r.assignee.name}</span></div>
                  <span className="muted small">Locked: {r.assignee.name.split(' ')[0]} is handling it. Only {r.assignee.name.split(' ')[0]} can give it back.</span>
                </div>
              ) : me.role === 'lead' ? (
                <Select label="Assignee" value={r.assignee?.id ?? ''} onChange={(v) => patch({ assigneeId: v ? Number(v) : null }, 'Assignee changed')}>
                  <option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{staffOption(s)}</option>)}
                </Select>
              ) : (
                // Only the team lead hands work to someone else: an employee takes it or gives it back.
                <div className="field"><span className="field-label">Assignee</span>
                  <div className="assignee-row">
                    <span>{r.assignee?.name ?? 'Nobody yet'}</span>
                    {mine && <button type="button" className="button" onClick={() => patch({ assigneeId: null }, 'Given back. Anyone can take it now')}>Give back</button>}
                  </div>
                </div>
              )}
              {assigneeAway && <p className="muted small none">{awayText(assigneeAway)}</p>}
              <Select label="Vendor" value={r.contractor?.id ?? ''} onChange={(v) => patch({ contractorId: v ? Number(v) : null }, 'Vendor changed')}>
                <option value="">None yet</option><VendorOptions vendors={options?.contractors ?? []} here={r.knowledge?.vendorIds ?? []} />
              </Select>
              <Select label="Category" disabled={Boolean(asked)} title={first} value={r.category} onChange={(v) => patch({ category: v }, 'Category changed')}>
                {(options?.categories ?? [{ key: r.category, label: r.categoryLabel }]).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </Select>
              </>}
            </section>
          )}
          <RequestVisits r={r} canEdit={canEdit} act={act} />
          <section className="card">
            <div className="with-tile"><Tile property={r.property} /><div><h2>{r.property ? <a className="strong" href={`#/property/${r.property.id}`}>{r.property.ref}</a> : 'No property matched'}</h2><span className="muted small">{r.property ? `Property, ${r.property.city}` : r.sender ? `${contact(r.sender)} is not in the tenant list` : 'Nobody chose one yet'}</span></div>{canEdit && r.property && <button type="button" className="link push" disabled={Boolean(asked)} title={first} onClick={() => setDialog({ pick: null })}>Change</button>}</div>
            {r.property ? (
              <dl className="facts">
                <dt>Address</dt><dd>{r.property.address}</dd>
                {r.knowledge.use && <><dt>Used as</dt><dd>{useText(r.knowledge.use)}</dd></>}
                <dt>Looked after by</dt><dd>{r.knowledge.main?.name ?? 'Nobody'}{r.knowledge.backup && `, backup ${r.knowledge.backup.name}`}</dd>
                {r.tenant && <><dt>Tenant</dt><dd>{r.tenant.fullName}</dd>{r.tenant.phone && <><dt>Phone</dt><dd className="n">{contact(r.tenant.phone)}</dd></>}{r.tenant.email && <><dt>Email</dt><dd>{r.tenant.email}</dd></>}
                  {r.tenant.flag && <><dt>Flag</dt><dd><span className="pill level-urgent"><i />{r.tenant.flag}</span></dd></>}</>}
                {!r.tenant && r.sender && <><dt>Sender</dt><dd className="n">{contact(r.sender)}{r.rememberedFor === r.property.id && <span className="muted small block">Remembered for this property</span>}</dd></>}
              </dl>
            ) : null}
          </section>
        </div>
      </div>

      {dialog === 'assign' && <AssignTo r={r} me={me} staff={staff} onClose={() => setDialog(null)} act={act} />}
      {dialog === 'priority' && <ChangePriority r={r} onClose={() => setDialog(null)} act={act} />}
      {dialog === 'done' && <MarkDone r={r} onClose={() => setDialog(null)} act={act} />}
      {dialog === 'ask' && <AskDecision r={r} me={me} onClose={() => setDialog(null)} act={act} />}
      {dialog && 'pick' in Object(dialog) && options && <PickProperty r={r} start={dialog.pick} properties={options.properties} onClose={() => setDialog(null)} act={act} />}
      {dialog?.d && <AnswerDecision {...dialog} me={me} onClose={() => setDialog(null)} act={act} />}
    </>
  );
}

const Select = ({ label, value, onChange, children, ...rest }) => (
  <label className="field"><span className="field-label">{label}</span><select value={value} onChange={(e) => onChange(e.target.value)} {...rest}>{children}</select></label>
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
    model: r.levelReason ?? `AI read the message and is ${r.aiConfidence}% sure.`,
    score: 'The keyword score below decided it.',
    staff: r.levelReason,
  }[r.levelSource];
  return (
    <section className="card">
      <div className="card-title-row"><h2>Why it is {LEVEL_LABEL[r.level]}</h2><span className={`tag source-${r.levelSource}`}>{r.checkedBy ? `Checked by ${r.checkedBy.name}` : `Set by ${SOURCE_LABEL[r.levelSource]}`}</span></div>
      <p className="why">{sentence}</p>
      {r.needsCheck && r.levelSource !== 'model' && <p className="muted small">{r.needsCheck}.</p>}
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
