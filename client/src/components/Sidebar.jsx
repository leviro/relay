import { Link, useLocation } from "react-router-dom";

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
  { label: "Gallery", href: "/gallery", icon: "fa-images" },
  { label: "Calendar", href: "/calendar", icon: "fa-calendar-days" },
  { label: "Campaigns", href: "/campaign", icon: "fa-rocket" },
  { label: "Telegram", href: "/telegram", icon: "fa-paper-plane" },
];

const systemNavigation = [
  { label: "API Access", href: "/api-access", icon: "fa-key" },
  { label: "Logs", href: "/logs", icon: "fa-scroll" },
  { label: "Settings", href: "/settings", icon: "fa-gear" },
];

function NavigationItems({ items, pathname, onNavigate, collapsed }) {
  return items.map((item) => (
    <li key={item.href}>
      <Link
        to={item.href}
        className={`flex w-full items-center gap-3 lg:min-h-11 ${collapsed ? "lg:justify-center lg:px-0" : ""}${pathname === item.href ? " menu-active" : ""}`}
        aria-current={pathname === item.href ? "page" : undefined}
        onClick={onNavigate}
        title={collapsed ? item.label : undefined}
      >
        <i className={`fa-solid ${item.icon} icon-md shrink-0`} />
        <span className={collapsed ? "lg:sr-only" : ""}>{item.label}</span>
      </Link>
    </li>
  ));
}

export default function Sidebar({ onNavigate, collapsed = false }) {
  const { pathname } = useLocation();

  return (
    <aside
      className={`flex h-[100dvh] max-h-[100dvh] min-h-full w-[min(15rem,70vw)] flex-col border-r border-base-200 bg-base-100 transition-[width] duration-200 lg:sticky lg:top-0 ${collapsed ? "lg:w-20" : "lg:w-64"}`}
    >
      <div
        className={`h-16 shrink-0 border-b border-base-200 py-0 pl-6 ${collapsed ? "lg:px-2" : "px-4"}`}
      >
        <Link
          to="/"
          onClick={onNavigate}
          className={`flex h-full items-center gap-3 text-xl font-bold text-primary transition-opacity hover:opacity-80 ${collapsed ? "lg:justify-center" : ""}`}
          title={collapsed ? "WA Scheduler" : undefined}
        >
          <img
            src="/images/pwa-icon.svg"
            alt=""
            className="h-8.5 w-8.5 rounded-lg shadow-sm"
          />
          <span className={collapsed ? "lg:sr-only" : ""}>WA Scheduler</span>
        </Link>
      </div>

      <ul
        className={`menu w-full flex-1 gap-1 overflow-y-auto ${collapsed ? "lg:px-2 lg:py-4" : "p-4"}`}
      >
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            Navigation
          </span>
        </li>
        <NavigationItems
          items={navigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
        />
        <div className="divider my-2" />
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            Data
          </span>
        </li>
        <NavigationItems
          items={dataNavigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
        />
        <div className="divider my-2" />
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            System
          </span>
        </li>
        <NavigationItems
          items={systemNavigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
        />
      </ul>
    </aside>
  );
}
