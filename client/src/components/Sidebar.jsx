import { Link, useLocation } from "react-router-dom";

const navigation = [
  { label: "Dashboard", href: "/", icon: "fa-gauge-high" },
  { label: "Connections", href: "/session", icon: "fa-plug" },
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
  { label: "Backups", href: "/backups", icon: "fa-shield-halved" },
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
        <i className={`fa-solid ${item.icon} shrink-0`} />
        <span className={collapsed ? "lg:sr-only" : ""}>{item.label}</span>
      </Link>
    </li>
  ));
}

export default function Sidebar({ onNavigate, collapsed = false }) {
  const { pathname } = useLocation();

  return (
    <aside
      className={`flex h-[100dvh] max-h-[100dvh] min-h-full w-64 flex-col border-r border-base-200 bg-base-100 transition-[width] duration-200 lg:fixed lg:top-0 lg:left-0 lg:z-30 lg:h-screen ${collapsed ? "lg:w-20" : "lg:w-64"}`}
    >
      <div
        className={`flex h-16 shrink-0 items-center border-b border-base-200 px-4 ${collapsed ? "lg:justify-center lg:px-2" : ""}`}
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
        className={`menu flex-nowrap w-full flex-1 gap-1 overflow-y-auto custom-scrollbar ${collapsed ? "lg:px-2 lg:py-4" : "p-4"}`}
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
        <li className="divider h-0.5! bg-[#b6b6b638] my-1" />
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
        <li className="divider h-0.5! bg-[#b6b6b638] my-1" />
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
