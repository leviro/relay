import { Fragment } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * The nav is a tree, not four flat lists.
 *
 * An entry with `children` renders as a disclosure whose sub-items live under
 * it — Settings owns Backups, because a backup destination is a setting and
 * nothing else in System was related to it. Labels are translation keys
 * resolved at render: a module-level constant evaluated once would freeze the
 * nav in whichever language happened to load first.
 */
const SECTIONS = [
  {
    titleKey: "nav.sectionNavigation",
    items: [
      { key: "nav.dashboard", href: "/", icon: "fa-gauge-high" },
      { key: "nav.connections", href: "/session", icon: "fa-plug" },
      { key: "nav.compose", href: "/compose", icon: "fa-pen-to-square" },
      { key: "nav.queue", href: "/queue", icon: "fa-list-check" },
      { key: "nav.scheduled", href: "/scheduled", icon: "fa-clock" },
    ],
  },
  {
    titleKey: "nav.sectionData",
    items: [
      { key: "nav.contacts", href: "/contacts", icon: "fa-address-book" },
      { key: "nav.templates", href: "/templates", icon: "fa-file-lines" },
      { key: "nav.gallery", href: "/gallery", icon: "fa-images" },
      { key: "nav.calendar", href: "/calendar", icon: "fa-calendar-days" },
      { key: "nav.campaigns", href: "/campaign", icon: "fa-rocket" },
      { key: "nav.telegram", href: "/telegram", icon: "fa-paper-plane" },
      { key: "nav.mirroring", href: "/mirroring", icon: "fa-right-left" },
    ],
  },
  {
    titleKey: "nav.sectionSystem",
    items: [
      { key: "nav.logs", href: "/logs", icon: "fa-scroll" },
      {
        // Both of these are for someone integrating against the app rather
        // than operating it, which is a different job from "system
        // maintenance" — and a job most days involve none of, so the group
        // folds away like Settings does instead of standing as its own
        // section header with two permanently-visible rows under it.
        key: "nav.sectionDeveloper",
        icon: "fa-code",
        children: [
          { key: "nav.apiAccess", href: "/api-access", icon: "fa-key" },
          {
            key: "nav.webhooks",
            href: "/webhooks",
            icon: "fa-tower-broadcast",
          },
        ],
      },
      {
        key: "nav.settings",
        href: "/settings",
        icon: "fa-gear",
        children: [
          { key: "nav.general", href: "/settings", icon: "fa-sliders" },
          {
            key: "nav.notifications",
            href: "/settings/notifications",
            icon: "fa-bell",
          },
          {
            key: "nav.connectionProxy",
            href: "/settings/proxy",
            icon: "fa-network-wired",
          },
          { key: "nav.backups", href: "/backups", icon: "fa-shield-halved" },
        ],
      },
    ],
  },
];

/** Every href a group owns, so the group knows when one of them is open. */
function ownsPath(item, pathname) {
  if (item.href === pathname) return true;
  return (item.children ?? []).some((child) => child.href === pathname);
}

function NavLink({ item, pathname, onNavigate, collapsed, t, nested = false }) {
  const label = t(item.key);
  const active = pathname === item.href;
  return (
    <Link
      to={item.href}
      className={`flex w-full items-center gap-3 lg:min-h-11 ${
        collapsed ? "lg:justify-center lg:px-0" : ""
      }${active ? " menu-active" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
    >
      <i
        className={`fa-solid ${item.icon} shrink-0 ${nested ? "text-xs opacity-70" : ""}`}
      />
      <span className={collapsed ? "lg:sr-only" : ""}>{label}</span>
    </Link>
  );
}

function NavigationItems({ items, pathname, onNavigate, collapsed, t }) {
  return items.map((item) => {
    if (!item.children) {
      return (
        <li key={item.href}>
          <NavLink
            item={item}
            pathname={pathname}
            onNavigate={onNavigate}
            collapsed={collapsed}
            t={t}
          />
        </li>
      );
    }

    // In the collapsed icon rail a disclosure is unusable — there is no room
    // for a summary, and hiding items behind one that cannot be read would
    // make them unreachable. So the group flattens into its own icons instead.
    if (collapsed) {
      return item.children.map((child) => (
        <li key={child.href} className="hidden lg:block">
          <NavLink
            item={child}
            pathname={pathname}
            onNavigate={onNavigate}
            collapsed
            t={t}
          />
        </li>
      ));
    }

    const label = t(item.key);
    return (
      <li key={item.key}>
        {/* `open` rather than `defaultOpen`: navigating to a child from
            elsewhere has to reveal where you landed, not leave the group shut
            with an invisible active item inside it. */}
        <details open={ownsPath(item, pathname)}>
          <summary
            className={`flex items-center gap-3 lg:min-h-11 ${
              ownsPath(item, pathname) ? "font-medium" : ""
            }`}
          >
            <i className={`fa-solid ${item.icon} shrink-0`} />
            <span>{label}</span>
          </summary>
          <ul>
            {item.children.map((child) => (
              <li key={child.href}>
                <NavLink
                  item={child}
                  pathname={pathname}
                  onNavigate={onNavigate}
                  collapsed={false}
                  t={t}
                  nested
                />
              </li>
            ))}
          </ul>
        </details>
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
        {SECTIONS.map((section, index) => (
          <Fragment key={section.titleKey}>
            {index > 0 && <li className="divider h-0.5! bg-[#b6b6b638] my-1" />}
            <li className={`menu-title ${collapsed ? "lg:hidden" : ""}`}>
              <span
                className={`text-xs uppercase tracking-wider opacity-60 ${collapsed ? "lg:sr-only" : ""}`}
              >
                {t(section.titleKey)}
              </span>
            </li>
            <NavigationItems
              items={section.items}
              pathname={pathname}
              onNavigate={onNavigate}
              collapsed={collapsed}
              t={t}
            />
          </Fragment>
        ))}
      </ul>
    </aside>
  );
}
