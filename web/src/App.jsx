import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Refresh, api, getStaffId, setStaffId, useData } from './api.js';
import { day, duration, longDay, time } from './format.js';
import { AskFirst, Avatar, Icon, askFirst } from './ui.jsx';
import { Dashboard } from './Dashboard.jsx';
import { Requests } from './Requests.jsx';
import { RequestPage } from './RequestPage.jsx';
import { Properties } from './Properties.jsx';
import { PropertyPage } from './PropertyPage.jsx';
import { Decisions } from './Decisions.jsx';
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

const TITLES = { alerts: 'Alerts', outbox: 'Outbox', requests: 'Requests', request: 'Requests', decisions: 'Decisions', properties: 'Properties', property: 'Properties', vendors: 'Vendors', vendor: 'Vendors' };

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
  return <Refresh.Provider value={value}><Shell refresh={refresh} /></Refresh.Provider>;
}

/** A popover, so it also shows above an open dialog. */
function Toast({ toast }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.hidePopover(); ref.current.showPopover(); }, [toast]);
  return <p ref={ref} popover="manual" className={toast.bad ? 'bad' : ''}>{toast.text}</p>;
}

function Shell({ refresh }) {
  const route = useRoute();
  const [staffId, setStaff] = useState(getStaffId);
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);
  const [small, toggleSide] = useLook('side', 'small');
  const [dark, toggleTheme] = useLook('theme', 'dark');
  const { data: status, error } = useData('/status');
  const { data: staff } = useData('/staff');
  // ponytail: loads done requests too, so every bubble has a count. Page the done ones once there are thousands.
  const { data: queue } = useData('/requests?status=all');
  const me = staff?.find((s) => s.id === staffId) ?? staff?.[0];

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Runs a change, reads everything again and reports the result. `done` may build its text from the answer. Returns false when it failed. */
  const act = useCallback(async (method, path, body, done) => {
    try {
      const answer = await api(method, path, body);
      refresh();
      if (done) setToast({ text: typeof done === 'function' ? done(answer) : done });
      return true;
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
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2.5 28 9.5v13L16 29.5 4 22.5v-13z" fill="#2563EB" /><path d="M10 17c2-2 4-2 6 0s4 2 6 0M10 12.5c2-2 4-2 6 0s4 2 6 0" stroke="#FFF" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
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
        {status?.demoMode && <>
          <p className="nav-head">Demo</p>
          <button type="button" className="nav-item" title="Simulate message" onClick={() => setDialog('simulate')}><Icon name="whatsapp" /><span className="nav-label">Simulate message</span></button>
          <button type="button" className="nav-item" title="Skip ahead 1 hour" onClick={() => skip(1)}><Icon name="forward" /><span className="nav-label">Skip ahead 1 hour</span></button>
          <button type="button" className="nav-item" title="Skip ahead 1 day" onClick={() => skip(24)}><Icon name="forward" /><span className="nav-label">Skip ahead 1 day</span></button>
          <button type="button" className="nav-item" title="Reset demo data" onClick={reset}><Icon name="reset" /><span className="nav-label">Reset demo data</span></button>
        </>}
        {!me ? <div className="acting" aria-hidden="true"><Bone w={36} h={36} r={18} /><Bone w={110} /></div> : (
          <label className="acting" title={`Acting as ${me.name}`}>
            <Avatar name={me.name} size={36} />
            <span>
              <span className="sr">Acting as</span>
              <select value={me.id} onChange={(e) => { setStaffId(e.target.value); setStaff(Number(e.target.value)); refresh(); }}>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <small>{me.away ? `Back ${day(me.away.backAt)}` : me.role === 'lead' ? 'Team lead' : 'Coordinator'}</small>
            </span>
          </label>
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
          <button type="button" className="bell" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'} onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} size={18} /></button>
          <AlertsBell count={status?.openAlerts ?? 0} now={now} act={act} />
          <button type="button" className="button primary" onClick={() => setDialog('new')}><Icon name="plus" size={15} />Log a call or visit</button>
        </header>
        {error && <p className="offline" role="alert">{error.message}</p>}
        <main>
          {!(now && me) ? !error && <PageSkeleton page={route.page} /> : (
            route.page === 'dashboard' ? <Dashboard items={items} me={me} now={now} act={act} onSimulate={() => setDialog('simulate')} />
              : inList ? <Requests filters={readFilters(route.query)} items={items} me={me} staff={staff} now={now} />
              : route.page === 'request' ? <RequestPage key={route.id} id={route.id} me={me} staff={staff} now={now} act={act} />
              : route.page === 'decisions' ? <Decisions ai={status.ai} filters={readDecisionFilters(route.query)} me={me} now={now} act={act} />
              : route.page === 'properties' ? <Properties filters={readPropertyFilters(route.query)} requests={items} me={me} staff={staff} now={now} act={act} />
              : route.page === 'property' ? <PropertyPage key={route.id} id={route.id} me={me} staff={staff} act={act} />
              : route.page === 'vendors' ? <Vendors filters={readVendorFilters(route.query)} />
              : route.page === 'vendor' ? <VendorPage key={route.id} id={route.id} act={act} />
                : route.page === 'alerts' ? <Alerts now={now} filters={readAlertFilters(route.query)} requests={items} act={act} />
                  : route.page === 'outbox' ? <Outbox now={now} status={status} q={new URLSearchParams(route.query).get('q') ?? ''} />
                    : <p>That page does not exist. <a href="#/">Go to the dashboard</a></p>
          )}
        </main>
      </div>

      {dialog === 'new' && <NewRequest onClose={() => setDialog(null)} onSaved={(id) => { setDialog(null); refresh(); location.hash = `#/request/${id}`; }} />}
      {dialog === 'simulate' && <Simulate onClose={() => setDialog(null)} refresh={refresh} ai={status?.ai} />}
      <AskFirst />
      <div className="toasts" role="status" aria-live="polite">{toast && <Toast toast={toast} />}</div>
    </div>
  );
}
