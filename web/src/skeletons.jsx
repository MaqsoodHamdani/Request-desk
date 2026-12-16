// Grey shapes shown while a page loads, in the same places as the real content, so nothing jumps.
// They fade in after a moment (see .skeleton), so a fast load never flashes them.
export const Bone = ({ w = '100%', h = 12, r = 6 }) => <span className="bone" style={{ width: w, height: h, borderRadius: r }} />;
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

const Loading = ({ what, children }) => (
  <div className="skeleton" role="status"><span className="sr">Loading {what}…</span><div className="skeleton-body" aria-hidden="true">{children}</div></div>
);
const Heading = () => <div className="bones"><Bone w={240} h={26} /><Bone w={320} h={14} /></div>;
const Bubbles = ({ n }) => <div className="filters">{times(n, (i) => <Bone key={i} w={92} h={36} r={999} />)}</div>;

/** Rows with a square, two lines and something on the right. */
const Rows = ({ rows }) => times(rows, (i) => (
  <div className="bone-row" key={i}><Bone w={36} h={36} r={10} /><div className="bones"><Bone w={`${70 - (i % 3) * 12}%`} /><Bone w={`${45 - (i % 2) * 10}%`} h={10} /></div><Bone w={64} h={24} /></div>
));
export const RowsSkeleton = ({ rows, what = 'activity' }) => <Loading what={what}><div><Rows rows={rows} /></div></Loading>;

const Panel = ({ className = '', rows }) => <div className={`card flush ${className}`}><div className="card-head"><Bone w={150} h={16} /></div><Rows rows={rows} /></div>;

export const DashboardSkeleton = () => (
  <Loading what="dashboard">
    <Heading />
    <div className="card flush numbers">{times(4, (i) => <div key={i}><Bone w={70} /><Bone w={44} h={30} /><Bone w="80%" /></div>)}</div>
    <div className="grid">
      <div className="card span8 bones tall"><Bone w={150} h={16} /><Bone w="80%" h={22} /><Bone w="55%" /><Bone w="60%" /><Bone w="40%" /><Bone w={220} h={38} r={10} /></div>
      <Panel className="span4" rows={5} />
      <Panel className="span8" rows={5} />
      <div className="card span4 bones tall"><Bone w={100} h={16} /><Bone w={150} h={24} /><span className="fill"><Bone h="100%" r={10} /></span></div>
      <Panel className="span12" rows={5} />
    </div>
  </Loading>
);

export const RequestsSkeleton = ({ what = 'requests' }) => (
  <Loading what={what}><Heading /><div className="card flush"><div className="card-head"><Bone w={180} h={16} /></div><div className="in-card filters"><Bubbles n={6} /><span className="push"><Bone w={240} h={36} r={999} /></span></div><Rows rows={7} /></div></Loading>
);

export const ListSkeleton = ({ what, bubbles = 0 }) => <Loading what={what}><Heading />{bubbles > 0 && <Bubbles n={bubbles} />}<Panel rows={6} /></Loading>;

export const RequestSkeleton = ({ what = 'request' }) => (
  <Loading what={what}>
    <div className="bones"><Bone w={160} /><Bone w="60%" h={26} /><Bone w={280} h={24} /></div>
    <div className="grid start">
      <div className="span8 stack"><div className="card bones"><Bone w={200} h={16} /><Bone /><Bone w="85%" /></div><div className="card bones"><Bone w={160} h={16} /><Bone w="70%" /><Bone /><Bone /><Bone /></div><Panel rows={3} /></div>
      <div className="span4 stack"><div className="card bones"><Bone w={150} h={16} /><Bone w={120} h={28} /><Bone h={8} /></div><div className="card bones">{times(5, (i) => <Bone key={i} h={38} r={10} />)}</div></div>
    </div>
  </Loading>
);

export const ChoicesSkeleton = ({ n }) => <div className="samples skeleton">{times(n, (i) => <Bone key={i} h={58} r={10} />)}</div>;
/** The page that is about to appear, before the app knows the time or who is using it. */
export const PageSkeleton = ({ page }) => (
  page === 'dashboard' ? <DashboardSkeleton /> : ['requests', 'decisions', 'properties', 'vendors'].includes(page) ? <RequestsSkeleton what={page} />
    : ['request', 'property', 'vendor'].includes(page) ? <RequestSkeleton what={page} />
    : <ListSkeleton what="page" bubbles={page === 'alerts' ? 6 : 0} />);
