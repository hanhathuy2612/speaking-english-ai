import { type ReactNode, useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { api } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import {
  ChartIcon,
  ChatIcon,
  ClockIcon,
  MapIcon,
  MoreIcon,
  RepeatIcon,
  SlidersIcon,
  TargetIcon,
  UserIcon,
  WaveIcon,
} from './Icons';
import { Sheet } from './Sheet';

/** `tab`: also in the bottom tab bar on phones, under this shorter name; the others are under "Thêm". */
const NAV = [
  { to: '/roadmap', label: 'Lộ trình', tab: 'Lộ trình', icon: <MapIcon /> },
  { to: '/', label: 'Phòng tập', tab: 'Luyện', icon: <ChatIcon size={22} /> },
  { to: '/review', label: 'Ôn tập', tab: 'Ôn tập', icon: <RepeatIcon /> },
  { to: '/sounds', label: 'Phát âm', tab: 'Phát âm', icon: <WaveIcon /> },
  { to: '/fluency', label: 'Nói dài', icon: <ClockIcon /> },
  { to: '/check', label: 'Kiểm tra', icon: <TargetIcon size={22} /> },
  { to: '/history', label: 'Tiến bộ', icon: <ChartIcon /> },
];
const ADMIN = { to: '/admin', label: 'Quản trị', icon: <SlidersIcon /> }; // only for the admin role; active on every /admin page
const ACCOUNT = { to: '/account', label: 'Tài khoản', icon: <UserIcon size={22} /> };

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <i style={{ width: 6 }} />
      <i style={{ width: 11 }} />
      <i style={{ width: 4 }} />
    </span>
  );
}

/**
 * Navigation shared by every page: a rail on the left, on phones a tab bar at the bottom (styles/base.css).
 * `tabs={false}`: no tab bar (the lecture keeps the bottom for its microphone).
 */
export function AppBar({ tabs = true }: { tabs?: boolean }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const nav = user?.role === 'admin' ? [...NAV, ADMIN] : NAV;
  const more = [...nav.filter((n) => !('tab' in n)), ACCOUNT];
  const [due, setDue] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);

  // Review cards due today, shown as a badge (refreshed on every page change).
  useEffect(() => {
    let live = true;
    api<{ due: number }>('/api/review/count')
      .then((d) => live && setDue(d.due))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);

  useEffect(() => setMoreOpen(false), [pathname]);

  const badge = due > 0 && (
    <span className="nav-badge" aria-label={`${due} thẻ đến hạn`}>
      {due}
    </span>
  );
  // NavLink sets aria-current="page" on the active route, which the CSS highlights.
  const link = (n: { to: string; label: string; icon: ReactNode }) => (
    <NavLink key={n.to} to={n.to} end={n.to !== '/admin'} className="nav-link">
      {n.icon}
      <span>{n.label}</span>
      {n.to === '/review' && badge}
    </NavLink>
  );

  return (
    <header>
      <nav className="rail" aria-label="Các trang">
        <Link className="brand" to="/">
          <BrandMark />
          Phòng tập nói
        </Link>
        {nav.map(link)}
        <span className="rail-end" />
        {user && link({ ...ACCOUNT, label: user.name || ACCOUNT.label })}
      </nav>

      {tabs && (
        <nav className="tabbar" aria-label="Các trang chính">
          {NAV.map(
            (n) =>
              n.tab && (
                <NavLink key={n.to} to={n.to} end className="tab">
                  {n.icon}
                  <span>{n.tab}</span>
                  {n.to === '/review' && badge}
                </NavLink>
              ),
          )}
          <button
            className={`tab${more.some((n) => n.to === pathname) || pathname.startsWith('/admin/') ? ' on' : ''}`}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen(true)}
          >
            <MoreIcon />
            <span>Thêm</span>
          </button>
        </nav>
      )}
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Thêm">
        <nav className="more-nav" aria-label="Các trang khác">
          {more.map(link)}
        </nav>
      </Sheet>
    </header>
  );
}
