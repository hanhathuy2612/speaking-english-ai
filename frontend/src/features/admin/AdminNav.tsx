import { NavLink } from 'react-router';
import '../../styles/admin.css';

/** Tabs between the admin pages (docs/features/accounts.md, docs/features/content-admin.md). */
export function AdminNav() {
  return (
    <nav className="admin-nav" aria-label="Quản trị">
      <NavLink to="/admin/users" className="nav-link">
        Người dùng
      </NavLink>
      <NavLink to="/admin/content" className="nav-link">
        Nội dung bài học
      </NavLink>
    </nav>
  );
}
