import { Link, useLocation, useNavigate } from "react-router-dom";

import { api } from "../lib/api.js";
import ThemeToggle from "./ThemeToggle.jsx";

const navigation = [
  { label: "Dashboard", href: "/", icon: "fa-gauge-high" },
  { label: "Session", href: "/session", icon: "fa-mobile-screen" },
  { label: "Compose", href: "/compose", icon: "fa-pen-to-square" },
  { label: "Queue", href: "/queue", icon: "fa-list-check" },
  { label: "Scheduled", href: "/scheduled", icon: "fa-clock" },
];

const dataNavigation = [
  { label: "Contacts", href: "/contacts", icon: "fa-address-book" },
  { label: "Templates", href: "/templates", icon: "fa-file-lines" },
  { label: "Calendar", href: "/calendar", icon: "fa-calendar-days" },
  { label: "Campaigns", href: "/campaign", icon: "fa-rocket" },
];

const systemNavigation = [
  { label: "API Access", href: "/api-access", icon: "fa-key" },
  { label: "Logs", href: "/logs", icon: "fa-scroll" },
  { label: "Settings", href: "/settings", icon: "fa-gear" },
];

function NavigationItems({ items, pathname }) {
  return items.map((item) => (
    <li key={item.href}>
      <Link
        to={item.href}
        className={`gap-3${pathname === item.href ? " active" : ""}`}
        aria-current={pathname === item.href ? "page" : undefined}
      >
        <i className={`fa-solid ${item.icon} icon-md`} />
        <span>{item.label}</span>
      </Link>
    </li>
  ));
}

export default function Sidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      navigate("/auth/login", { replace: true });
    }
  }

  return (
    <aside className="flex h-[100dvh] max-h-[100dvh] min-h-full w-[min(18rem,88vw)] flex-col border-r border-base-200 bg-base-100 lg:sticky lg:top-0 lg:w-64">
      <div className="shrink-0 border-b border-base-200 p-4">
        <Link
          to="/"
          className="flex items-center gap-3 text-xl font-bold text-primary hover:opacity-80 transition-opacity"
        >
          <img
            src="/images/pwa-icon.svg"
            alt=""
            className="h-8.5 w-8.5 rounded-lg shadow-sm"
          />
          <span>WA Scheduler</span>
        </Link>
      </div>

      <ul className="menu w-full flex-1 gap-1 overflow-y-auto p-4">
        <li className="menu-title">
          <span className="text-xs uppercase tracking-wider opacity-60">
            Navigation
          </span>
        </li>
        <NavigationItems items={navigation} pathname={pathname} />
        <div className="divider my-2" />
        <li className="menu-title">
          <span className="text-xs uppercase tracking-wider opacity-60">
            Data
          </span>
        </li>
        <NavigationItems items={dataNavigation} pathname={pathname} />
        <div className="divider my-2" />
        <li className="menu-title">
          <span className="text-xs uppercase tracking-wider opacity-60">
            System
          </span>
        </li>
        <NavigationItems items={systemNavigation} pathname={pathname} />
      </ul>

      <div className="safe-area-bottom shrink-0 space-y-1 border-t border-base-200 bg-base-100 p-3">
        <ThemeToggle />
        <button
          type="button"
          onClick={logout}
          className="btn btn-outline btn-error btn-sm w-full gap-2"
        >
          <i className="fa-solid fa-right-from-bracket" />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  );
}
