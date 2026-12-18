const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const LEVELS = ['emergency', 'urgent', 'normal', 'low'];
export const LEVEL_LABEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };
export const CHANNEL_LABEL = { whatsapp: 'WhatsApp', email: 'Email', phone: 'Phone', in_person: 'In person' };
export const MODE_LABEL = { standard: 'Standard', peak: 'Peak', quiet: 'Quiet' };
export const HOLD_LABEL = { contractor: 'vendor', tenant: 'tenant', other: 'other reason' };
/** For the middle of a sentence: "by WhatsApp", "by email". */
export const channelWord = (c) => (c === 'whatsapp' ? 'WhatsApp' : (CHANNEL_LABEL[c] ?? c).toLowerCase());
/** +351912345678 -> +351 912 345 678. Emails and anything unusual stay as they are. */
export const contact = (s) => String(s ?? '').replace(/^\+(351|34)(\d{3})(\d{3})(\d{3})$/, '+$1 $2 $3 $4');
export const SOURCE_LABEL = { safety_rule: 'Safety rule', model: 'AI', score: 'Keyword rules', staff: 'Staff' };

export const statusLabel = ({ status, holdReason, mergedInto }) => (
  mergedInto ? `Merged into #${mergedInto}`
    : status === 'waiting' ? `On hold: ${HOLD_LABEL[holdReason] ?? 'waiting'}`
      : { new: 'New', in_progress: 'In progress', closed: 'Done' }[status]);

export const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const part = (d, options) => d.toLocaleDateString('en-GB', options);
export const day = (iso) => {
  const d = new Date(iso);
  return `${part(d, { weekday: 'short' })} ${d.getDate()} ${part(d, { month: 'short' })}`;
};
export const longDay = (iso) => `${day(iso)} ${new Date(iso).getFullYear()}`;

/** 15 Dec 2026. For records that may be months old. */
export const date = (iso) => part(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' });

/** Whole calendar days from `now` to `iso`: 0 is today. */
export function dayDiff(iso, now) {
  const a = new Date(iso), b = new Date(now);
  return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / DAY);
}
export const when = (iso, now) => (dayDiff(iso, now) === 0 ? time(iso) : `${day(iso)}, ${time(iso)}`);

export function duration(ms) {
  const abs = Math.abs(ms);
  if (abs < MIN) return 'less than a minute';
  if (abs < HOUR) return `${Math.floor(abs / MIN)} min`;
  if (abs < 48 * HOUR) {
    const h = Math.floor(abs / HOUR), m = Math.floor((abs % HOUR) / MIN);
    return m && h < 10 ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.floor(abs / DAY)} days`;
}
export function ago(iso, now) {
  const ms = new Date(now) - new Date(iso);
  if (ms < MIN) return 'just now';
  return ms < 48 * HOUR ? `${duration(ms)} ago` : day(iso);
}
export function dueText(item, now) {
  if (!item.dueAt) return '';
  if (item.overdue) return `Late by ${duration(new Date(now) - new Date(item.dueAt))}`;
  return dayDiff(item.dueAt, now) === 0 ? `Today ${time(item.dueAt)}` : day(item.dueAt);
}

/** What has to happen before the limit: "Start by 14:00", "to start". */
export const DUE_VERB = { check: 'Check', not_started: 'Start', on_hold: 'Resume', decision: 'Decide', not_finished: 'Finish' };

export const LANGUAGE = { en: 'English', pt: 'Portuguese', es: 'Spanish' };
/** "1 job", "2 jobs" */
/** 90 → "1h 30m" */
export const mins = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const initials = (name) => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const senderName = (r) => r.tenant?.fullName ?? (contact(r.sender) || 'Unknown sender');

/** "1 Emergency, 3 Urgent" */
export const countByLevel = (items) => LEVELS.map((l) => [l, items.filter((i) => i.level === l).length]).filter(([, n]) => n);
export const levelSentence = (items) => countByLevel(items).map(([l, n]) => `${n} ${LEVEL_LABEL[l]}`).join(', ') || 'None';

export function activityText(a) {
  const who = a.actor?.name ?? a.actorName ?? null;
  const by = who ? ` by ${who}` : '';
  const status = (s) => ({ new: 'New', in_progress: 'In progress', waiting: 'On hold', closed: 'Done' }[s] ?? s);
  switch (a.type) {
    case 'created': return `Received by ${channelWord(a.toValue)}${who ? `, logged by ${who}` : ''}`;
    case 'classified': return a.actor || a.actorName ? `Category changed${by}` : `Priority set to ${LEVEL_LABEL[a.toValue] ?? a.toValue}`;
    case 'level_changed': return `Priority changed from ${LEVEL_LABEL[a.fromValue]} to ${LEVEL_LABEL[a.toValue]}${by}. ${a.reason ?? ''}`;
    case 'level_checked': return `Priority ${LEVEL_LABEL[a.toValue]} checked${by}`;
    case 'status_changed': return `${status(a.toValue)}${a.reason ? `: ${HOLD_LABEL[a.reason] ?? a.reason}` : ''}${by}`;
    case 'assigned': return a.toValue && a.toValue === who ? `${who} took this request` : a.toValue ? `Assigned to ${a.toValue}${by}${a.reason ? `. ${a.reason}` : ''}` : `Unassigned${by}`;
    case 'contractor_set': return a.toValue ? `Vendor set to ${a.toValue}${by}` : `Vendor removed${by}`;
    case 'linked': if (a.reason === 'Sender') return a.toValue ? `${contact(a.fromValue)} remembered for ${a.toValue}${by}` : `${contact(a.fromValue)} no longer remembered${by}`;
      return `${a.reason} ${a.toValue ? `set to ${a.toValue}` : 'removed'}${by}`;
    case 'closed': return `Done${by}. ${a.reason ?? ''}`;
    case 'duplicate_flagged': return `Possible duplicate of #${a.toValue}`;
    case 'duplicate_dismissed': return `Marked as not a duplicate of #${a.toValue}${by}`;
    case 'merged': return a.toValue ? `Merged into #${a.toValue}${by}` : `Request #${a.fromValue} merged into this one${by}`;
    case 'replied': return `Reply to ${contact(a.toValue)} by ${a.reason}`;
    case 'decision_asked': return `Decision asked${by}: ${a.toValue}. ${a.reason}`;
    case 'decision_answered': {
      const owner = a.toValue.startsWith('owner_') && OWNER_SAID[a.toValue.slice(6)];
      return `${owner ? `${owner}${by && `, recorded${by}`}` : `${ANSWER_LABEL[a.toValue]}${by}`}: ${a.fromValue}. ${a.reason}`;
    }
    case 'decision_reopened': return `${a.fromValue === 'told' ? 'Answer' : ANSWER_LABEL[a.fromValue]} taken back${by}: ${a.toValue}. The team lead decides`;
    case 'decision_withdrawn': return `Decision withdrawn${by}: ${a.toValue}`;
    case 'visit_planned': return `Field visit added for ${a.toValue}${by}`;
    case 'visit_assigned': return a.fromValue === a.toValue ? `Field visit changed${by}: ${a.reason}`
      : `${a.toValue ? `Field visit given to ${a.toValue}` : 'Field visit waiting for someone'}${a.fromValue ? `, was ${a.fromValue}` : ''}${by}: ${a.reason}`;
    case 'visit_arrived': return `${a.toValue} on site${who ? `, marked by ${who}` : ''}: ${a.reason}`;
    case 'visit_finished': return `${a.toValue} finished the visit${who ? `, marked by ${who}` : ''}: ${a.reason}`;
    default: return a.type;
  }
}

export const ANSWER_LABEL = { waiting: 'Waiting', approved: 'Approved', declined: 'Declined', told: 'Follow the rule', withdrawn: 'Withdrawn' };
const OWNER_SAID = { approved: 'Owner agreed', declined: 'Owner said no' };
/** Who answered a decision. For the owner's answer: what they said, and who wrote it down. */
export const answeredBy = (d) => (d.byOwner ? `${OWNER_SAID[d.status]}, recorded by ${d.answeredBy.name}` : d.answeredBy?.name ?? 'Rule');
/** "Ana Costa or Javier Ruiz (for Carmen López)" */
export const anyOf = (people) => people.map((p) => (p.for ? `${p.name} (for ${p.for})` : p.name)).join(' or ');
/** "Ana Costa" in a list of staff to choose from. */
export const staffOption = (s) => (s.away ? `${s.name} (away)` : s.endsOn ? `${s.name} (until ${date(`${s.endsOn}T12:00:00Z`)})` : s.name);
/** "Away, back on 24 Dec 2026. Javier Ruiz covers." */
export const awayText = ({ backAt, cover }) => `Away, back on ${date(backAt)}. ${cover.name} covers.`;

/** The same rule as on the server: an empty place, your own, or you lead the team. */
export const mayMove = (me, person) => !person || person.id === me.id || me.role === 'lead';

/** One line of a property's log, without the person's name: the page shows that separately. */
export function logText(e) {
  const { fromValue: from, toValue: to, reason: what } = e;
  const about = e.note?.about ? ` (${e.note.about})` : '';
  switch (e.type) {
    case 'note_added': return `Note${about}: ${e.note.body}`;
    case 'note_removed': return `Note removed${about}: ${e.note.body}`;
    case 'property_added': return `Property added: ${to}`;
    case 'vendor_attached': return `Vendor attached: ${to}`;
    case 'vendor_detached': return `Vendor detached: ${from}`;
    case 'people_changed': {
      // The reason may say why after the role: "Main person: Rui Santos's last day has passed".
      const [role, why] = what.split(': ');
      const text = !from ? `${role} set to ${to}` : to ? `${role} changed from ${from} to ${to}` : `${role} removed: ${from}`;
      return why ? `${text}. ${why[0].toUpperCase()}${why.slice(1)}` : text;
    }
    case 'use_changed': return `Use: ${to}, ${what}`;
    case 'fact_changed': return !from ? `${what} recorded: ${to}` : to ? `${what} changed to: ${to}. Before: ${from}` : `${what} cleared. Before: ${from}`;
    case 'classified': return 'Category changed';
    default: return activityText({ ...e, actor: null }).trim() + (e.vendor ? ` (${e.vendor})` : '');
  }
}
