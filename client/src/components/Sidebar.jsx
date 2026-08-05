import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "../lib/i18n.jsx";

// Labels are translation keys, resolved at render — a module-level constant
// evaluated once would freeze the nav in whichever language loaded first.
const navigation = [
  { key: "nav.dashboard", href: "/", icon: "fa-gauge-high" },
  { key: "nav.connections", href: "/session", icon: "fa-plug" },
  { key: "nav.compose", href: "/compose", icon: "fa-pen-to-square" },
  { key: "nav.queue", href: "/queue", icon: "fa-list-check" },
  { key: "nav.scheduled", href: "/scheduled", icon: "fa-clock" },
];

const dataNavigation = [
  { key: "nav.contacts", href: "/contacts", icon: "fa-address-book" },
  { key: "nav.templates", href: "/templates", icon: "fa-file-lines" },
  { key: "nav.gallery", href: "/gallery", icon: "fa-images" },
  { key: "nav.calendar", href: "/calendar", icon: "fa-calendar-days" },
  { key: "nav.campaigns", href: "/campaign", icon: "fa-rocket" },
  { key: "nav.telegram", href: "/telegram", icon: "fa-paper-plane" },
];

const systemNavigation = [
  { key: "nav.apiAccess", href: "/api-access", icon: "fa-key" },
  { key: "nav.webhooks", href: "/webhooks", icon: "fa-tower-broadcast" },
  { key: "nav.backups", href: "/backups", icon: "fa-shield-halved" },
  { key: "nav.logs", href: "/logs", icon: "fa-scroll" },
  { key: "nav.settings", href: "/settings", icon: "fa-gear" },
];

function NavigationItems({ items, pathname, onNavigate, collapsed, t }) {
  return items.map((item) => {
    const label = t(item.key);
    return (
      <li key={item.href}>
        <Link
          to={item.href}
          className={`flex w-full items-center gap-3 lg:min-h-11 ${collapsed ? "lg:justify-center lg:px-0" : ""}${pathname === item.href ? " menu-active" : ""}`}
          aria-current={pathname === item.href ? "page" : undefined}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
        >
          <i className={`fa-solid ${item.icon} shrink-0`} />
          <span className={collapsed ? "lg:sr-only" : ""}>{label}</span>
        </Link>
      </li>
    );
  });
}

export default function Sidebar({ onNavigate, collapsed = false }) {
  const { pathname } = useLocation();
  const { t } = useTranslation();

  return (
    <aside
      className={`flex h-[100dvh] max-h-[100dvh] min-h-full w-64 flex-col border-e border-base-200 bg-base-100 transition-[width] duration-200 lg:fixed lg:top-0 lg:start-0 lg:z-30 lg:h-screen ${collapsed ? "lg:w-20" : "lg:w-64"}`}
    >
      <div
        className={`flex h-16 shrink-0 items-center border-b border-base-200 px-4 ${collapsed ? "lg:justify-center lg:px-2" : ""}`}
      >
        <Link
          to="/"
          onClick={onNavigate}
          className={`flex h-full items-center gap-3 text-xl font-bold text-primary transition-opacity hover:opacity-80 ${collapsed ? "lg:justify-center" : ""}`}
          title={collapsed ? t("nav.appName") : undefined}
        >
          <img
            src="/images/pwa-icon.svg"
            alt=""
            className="h-8.5 w-8.5 rounded-lg shadow-sm"
          />
          <span className={collapsed ? "lg:sr-only" : ""}>
            {t("nav.appName")}
          </span>
        </Link>
      </div>

      <ul
        className={`menu flex-nowrap w-full flex-1 gap-1 overflow-y-auto custom-scrollbar ${collapsed ? "lg:px-2 lg:py-4" : "p-4"}`}
      >
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            {t("nav.sectionNavigation")}
          </span>
        </li>
        <NavigationItems
          items={navigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
          t={t}
        />
        <li className="divider h-0.5! bg-[#b6b6b638] my-1" />
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            {t("nav.sectionData")}
          </span>
        </li>
        <NavigationItems
          items={dataNavigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
          t={t}
        />
        <li className="divider h-0.5! bg-[#b6b6b638] my-1" />
        <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
          <span
            className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
          >
            {t("nav.sectionSystem")}
          </span>
        </li>
        <NavigationItems
          items={systemNavigation}
          pathname={pathname}
          onNavigate={onNavigate}
          collapsed={collapsed}
          t={t}
        />
      </ul>
    </aside>
  );
}
