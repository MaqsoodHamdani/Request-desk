import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Refresh, api, useData } from './api.js';
import { date, day, duration, longDay, time } from './format.js';
import { AskFirst, Avatar, Icon, Logo, askFirst } from './ui.jsx';
import { Login } from './Login.jsx';
import { Dashboard } from './Dashboard.jsx';
import { Requests } from './Requests.jsx';
import { RequestPage } from './RequestPage.jsx';
import { Properties } from './Properties.jsx';
import { PropertyPage } from './PropertyPage.jsx';
import { Decisions } from './Decisions.jsx';
import { Modes } from './Modes.jsx';
import { Team } from './Team.jsx';
import { FieldTeam } from './Field.jsx';
import { FieldPortal } from './FieldPortal.jsx';
import { VendorPage, Vendors } from './Vendors.jsx';
import { Alerts, AlertsBell, Outbox } from './Lists.jsx';
import { Bone, PageSkeleton } from './skeletons.jsx';
import { NewRequest, Simulate } from './dialogs.jsx';
import { isMine, readAlertFilters, readDecisionFilters, readFilters, readPropertyFilters, readVendorFilters } from './filters.js';

function useRoute() {
  const read = () => {
    const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
    const [page, id] = path.split('/');
    return { page: page || 'dashboard', id, query };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    let path = location.hash.split('?')[0];
    // A new page starts at the top. Filtering or searching the same page stays where it is.
    const onChange = () => { const now = location.hash.split('?')[0]; setRoute(read()); if (now !== path) window.scrollTo(0, 0); path = now; };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

const TITLES = { alerts: 'Alerts', outbox: 'Outbox', requests: 'Requests', request: 'Requests', decisions: 'Decisions', properties: 'Properties', property: 'Properties', vendors: 'Vendors', vendor: 'Vendors', modes: 'Operating modes', field: 'Field team', team: 'Team' };

function NavLink({ to, icon, current, count, hot, children }) {
  return (
    <a href={`#/${to}`} className="nav-item" title={children} aria-current={current ? 'page' : undefined}>
      <Icon name={icon} /><span className="nav-label">{children}</span>
      {count !== undefined && <span className={`n nav-count${hot && count ? ' hot' : ''}`}>{count}</span>}
    </a>
  );
}

/** A look chosen in this browser. It lives as data-<name> on <html>, where the styles read it. index.html restores it. */
function useLook(name, value) {
  const { dataset } = document.documentElement;
  const [on, setOn] = useState(dataset[name] === value);
  const toggle = () => {
    if (on) delete dataset[name]; else dataset[name] = value;
    try { if (on) localStorage.removeItem(`request-desk-${name}`); else localStorage.setItem(`request-desk-${name}`, value); } catch { /* private window: lasts until the page closes */ }
    setOn(!on);
  };
  return [on, toggle];
}

export function App() {
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const value = useMemo(() => ({ tick, refresh }), [tick, refresh]);
  useEffect(() => {
    // Every second: did anything change, in this tab, another one or from outside? Then read everything again.
    let seen = null, asking = false;
    const look = async () => {
      if (asking) return;
      asking = true;
      const now = await api('GET', '/changes').catch(() => null);
      asking = false;
      if (!now) return;
      // The app was restarted with a new version: this page is the old one. Wait while someone is writing.
      if (seen && now.build !== seen.build && !document.querySelector('dialog[open], textarea')) { location.reload(); return; }
      if (seen && now.rev !== seen.rev) refresh();
      seen = { rev: now.rev, build: seen?.build ?? now.build };
    };
    const onShow = () => { if (!document.hidden) refresh(); };
    const changes = setInterval(look, 1000);
    const clock = setInterval(onShow, 10_000); // times and limits move on even when nothing changes
    document.addEventListener('visibilitychange', onShow);
    look();
    return () => { clearInterval(changes); clearInterval(clock); document.removeEventListener('visibilitychange', onShow); };
  }, [refresh]);
  // Who is signed in. undefined: still asking; null: nobody, so the sign-in page shows.
  const [who, setWho] = useState(undefined);
  useEffect(() => {
    api('GET', '/me').then(setWho, () => setWho(null));
    const out = () => setWho(null);
    // Another tab may have signed in as someone else: the browser keeps one sign-in for the site.
    const recheck = () => api('GET', '/me').then((p) => setWho((w) => (w?.id === p.id ? w : p)), () => {});
    window.addEventListener('signed-out', out);
    window.addEventListener('focus', recheck);
    return () => { window.removeEventListener('signed-out', out); window.removeEventListener('focus', recheck); };
  }, []);
  if (who === undefined) return null;
  if (!who) return <Login onIn={setWho} />;
  // A new key for each person: nothing the last one loaded stays on screen. The field team has its own page.
  if (who.role === 'field') return <Refresh.Provider value={value}><FieldPortal key={who.id} who={who} onOut={() => setWho(null)} /></Refresh.Provider>;
  return <Refresh.Provider value={value}><Shell key={who.id} who={who} refresh={refresh} onOut={() => setWho(null)} /></Refresh.Provider>;
}

/** A popover, so it also shows above an open dialog. */
function Toast({ toast }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.hidePopover(); ref.current.showPopover(); }, [toast]);
  return <p ref={ref} popover="manual" className={toast.bad ? 'bad' : ''}>{toast.text}</p>;
}

function Shell({ who, refresh, onOut }) {
  const route = useRoute();
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);
  const [small, toggleSide] = useLook('side', 'small');
  const [dark, toggleTheme] = useLook('theme', 'dark');
  const { data: status, error } = useData('/status');
  const { data: staff } = useData('/staff');
  // ponytail: loads done requests too, so every bubble has a count. Page the done ones once there are thousands.
  const { data: queue } = useData('/requests?status=all');
  const me = staff?.find((s) => s.id === who.id); // with away and covers

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Runs a change, reads everything again and reports the result. `done` may build its text from the answer. Returns the answer, or false when it failed. */
  const act = useCallback(async (method, path, body, done) => {
    try {
      const answer = await api(method, path, body);
      refresh();
      if (done) setToast({ text: typeof done === 'function' ? done(answer) : done });
      return answer ?? true;
    } catch (err) {
      refresh();
      setToast({ text: err.message, bad: true });
      return false;
    }
  }, [refresh]);

  const skip = (hours) => act('POST', '/demo/skip', { hours }, `Skipped ahead ${hours === 1 ? '1 hour' : '1 day'}. New alerts are in Alerts, their emails in Outbox.`);
  const reset = async () => {
    if (await askFirst({ title: 'Reset the demo?', text: 'Everything you changed is replaced by the sample data.', button: 'Reset' })) {
      act('POST', '/demo/reset', {}, 'Sample data restored').then((ok) => { if (ok) location.hash = '#/'; });
    }
  };

  // Someone away keeps their requests. Everywhere they are listed, the cover is named too.
  const items = useMemo(() => {
    const cover = new Map(staff?.filter((s) => s.away).map((s) => [s.id, s.away.cover]));
    return queue?.items.map((r) => (cover.has(r.assignee?.id) ? { ...r, assignee: { ...r.assignee, coveredBy: cover.get(r.assignee.id) } } : r));
  }, [queue, staff]);
  const now = status?.now;
  const title = TITLES[route.page] ?? 'Dashboard';
  const inList = route.page === 'requests';
  const mine = items?.filter((i) => i.status !== 'closed' && isMine(i, me?.id)).length;

  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="side-top">
        <a href="#/" className="brand">
          <Logo />
          <span><strong>Atlântico</strong><small>Request desk</small></span>
        </a>
        <button type="button" className="quiet plain" aria-expanded={!small} aria-label="Menu names" title={small ? 'Show menu names' : 'Show only icons'} onClick={toggleSide}><Icon name="sidebar" size={18} /></button>
        </div>
        <p className="nav-head">Work</p>
        <NavLink to="" icon="grid" current={route.page === 'dashboard'}>Dashboard</NavLink>
        <NavLink to="requests" icon="inbox" current={inList || route.page === 'request'} count={mine}>Requests</NavLink>
        <NavLink to="decisions" icon="fork" current={route.page === 'decisions'} count={status?.decisionsForMe} hot>Decisions</NavLink>
        <NavLink to="properties" icon="building" current={['properties', 'property'].includes(route.page)}>Properties</NavLink>
        <NavLink to="vendors" icon="wrench" current={['vendors', 'vendor'].includes(route.page)}>Vendors</NavLink>
        <NavLink to="alerts" icon="bell" current={route.page === 'alerts'} count={status?.openAlerts} hot>Alerts</NavLink>
        <NavLink to="outbox" icon="send" current={route.page === 'outbox'}>Outbox</NavLink>
        {me && <NavLink to="field" icon="route" current={route.page === 'field'}>Field team</NavLink>}
        {me?.role === 'lead' && <NavLink to="modes" icon="calendar" current={route.page === 'modes'}>Operating modes</NavLink>}
        {me?.role === 'lead' && <NavLink to="team" icon="person" current={route.page === 'team'}>Team</NavLink>}
        {status?.demoMode && <>
          <p className="nav-head">Demo</p>
          <button type="button" className="nav-item" title="Simulate message" onClick={() => setDialog('simulate')}><Icon name="whatsapp" /><span className="nav-label">Simulate message</span></button>
          <button type="button" className="nav-item" title="Skip ahead 1 hour" onClick={() => skip(1)}><Icon name="forward" /><span className="nav-label">Skip ahead 1 hour</span></button>
          <button type="button" className="nav-item" title="Skip ahead 1 day" onClick={() => skip(24)}><Icon name="forward" /><span className="nav-label">Skip ahead 1 day</span></button>
          <button type="button" className="nav-item" title="Reset demo data" onClick={reset}><Icon name="reset" /><span className="nav-label">Reset demo data</span></button>
        </>}
        {!me ? <div className="acting" aria-hidden="true"><Bone w={36} h={36} r={18} /><Bone w={110} /></div> : (
          <div className="acting" title={`Signed in as ${me.name}`}>
            <Avatar name={me.name} size={36} />
            <span>
              <span className="sr">Signed in as</span>
              <strong className="el">{me.name}</strong>
              <small>{me.away ? `Back ${day(me.away.backAt)}` : me.role === 'lead' ? 'Team lead' : 'Coordinator'}</small>
            </span>
            <button type="button" className="quiet plain sign-out" aria-label="Sign out" title="Sign out" onClick={async () => { await api('POST', '/logout').catch(() => {}); onOut(); }}><Icon name="logout" size={18} /></button>
          </div>
        )}
      </nav>

      <div className="main">
        <header className="top">
          <p className="top-title">{title}</p>
          {!now ? <span className="push"><Bone w={190} h={38} r={10} /></span> : (
            <span className={`n date${status.skippedMs ? ' ahead' : ''}`}>
              <Icon name="calendar" size={16} />{longDay(now)}, {time(now)}
              {status.skippedMs > 0 && <b>{duration(status.skippedMs)} ahead</b>}
            </span>
          )}
          {status?.mode && (
            <a className="n date mode" href="#/modes" title="Operating mode for new requests">
              <span><span className="muted">Mode:</span> {status.mode.label}</span>{status.mode.until && <span className="muted">until {date(`${status.mode.until}T12:00:00Z`)}</span>}
            </a>
          )}
          <button type="button" className="bell" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'} onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} size={18} /></button>
          <AlertsBell count={status?.openAlerts ?? 0} now={now} act={act} />
          <button type="button" className="button primary" onClick={() => setDialog('new')}><Icon name="plus" size={15} />Log a call or visit</button>
        </header>
        {error && <p className="offline" role="alert">{error.message}</p>}
        <main>
          {!(now && me) ? !error && <PageSkeleton page={route.page} /> : (
            route.page === 'dashboard' ? <Dashboard items={items} me={me} staff={staff} now={now} act={act} onSimulate={() => setDialog('simulate')} />
              : inList ? <Requests filters={readFilters(route.query)} items={items} me={me} staff={staff} now={now} />
              : route.page === 'request' ? <RequestPage key={route.id} id={route.id} me={me} staff={staff} now={now} act={act} />
              : route.page === 'decisions' ? <Decisions ai={status.ai} filters={readDecisionFilters(route.query)} me={me} now={now} act={act} />
              : route.page === 'properties' ? <Properties filters={readPropertyFilters(route.query)} me={me} staff={staff} now={now} act={act} />
              : route.page === 'property' ? <PropertyPage key={route.id} id={route.id} me={me} staff={staff} act={act} />
              : route.page === 'vendors' ? <Vendors filters={readVendorFilters(route.query)} />
              : route.page === 'vendor' ? <VendorPage key={route.id} id={route.id} act={act} />
              : route.page === 'modes' ? <Modes me={me} act={act} />
              : route.page === 'field' ? <FieldTeam act={act} />
              : route.page === 'team' ? <Team query={route.query} act={act} />
                : route.page === 'alerts' ? <Alerts now={now} filters={readAlertFilters(route.query)} requests={items} act={act} />
                  : route.page === 'outbox' ? <Outbox now={now} status={status} q={new URLSearchParams(route.query).get('q') ?? ''} />
                    : <p>That page does not exist. <a href="#/">Go to the dashboard</a></p>
          )}
        </main>
      </div>

      {dialog === 'new' && <NewRequest onClose={() => setDialog(null)} onSaved={(r) => {
        setDialog(null); refresh();
        // Saved for a colleague who is away while someone else covers: it is theirs to see, not ours.
        if (r.hidden) setToast({ text: `Saved as request #${r.id}. It went to ${r.assignee.name}, who looks after this property.` });
        else location.hash = `#/request/${r.id}`;
      }} />}
      {dialog === 'simulate' && <Simulate onClose={() => setDialog(null)} refresh={refresh} ai={status?.ai} />}
      <AskFirst />
      <div className="toasts" role="status" aria-live="polite">{toast && <Toast toast={toast} />}</div>
    </div>
  );
}
