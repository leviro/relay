import { Link, useLocation } from "react-router-dom";

import { api } from "../lib/api.js";

async function logout(event) {
  event.preventDefault();
  await api("/auth/logout");
  window.location.href = "/auth/login";
}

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
      >
        <i className={`fa-solid ${item.icon} icon-md`} />
        <span>{item.label}</span>
      </Link>
    </li>
  ));
}

export default function Sidebar() {
  const { pathname } = useLocation();

  return (
    <aside className="menu bg-base-100 w-64 min-h-full border-r border-base-200">
      <div className="p-4 border-b border-base-200">
        <Link
          to="/"
          className="flex items-center gap-3 text-xl font-bold text-primary hover:opacity-80 transition-opacity"
        >
          <i className="fa-brands fa-whatsapp text-2xl" />
          <span>WA Scheduler</span>
        </Link>
      </div>

      <ul className="menu p-4 gap-1 w-full">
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

      <div className="absolute bottom-0 left-0 right-0 p-4 border-t border-base-200 bg-base-100">
        <a
          href="/auth/logout"
          onClick={logout}
          className="btn btn-outline btn-error btn-sm w-full gap-2"
        >
          <i className="fa-solid fa-right-from-bracket" />
          <span>Logout</span>
        </a>
      </div>
    </aside>
  );
}
