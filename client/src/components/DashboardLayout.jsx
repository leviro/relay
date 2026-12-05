import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
} from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import useWhatsAppSession from "../hooks/useWhatsAppSession.js";
import { api, apiJson } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import { LocalizedErrorBoundary } from "./ErrorBoundary.jsx";
import LanguageToggle from "./LanguageToggle.jsx";
import MobileBottomNav from "./MobileBottomNav.jsx";
import NotificationBell from "./NotificationBell.jsx";
import PageLoader from "./PageLoader.jsx";
import Sidebar from "./Sidebar.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import WhatsAppAvatar from "./WhatsAppAvatar.jsx";

const DashboardShellContext = createContext(false);
const SIDEBAR_STORAGE_KEY = "leviro-relay-sidebar-collapsed";
const ROUTE_META = {
  "/": { key: "nav.dashboard", icon: "fa-solid fa-gauge-high" },
  "/session": { key: "nav.connections", icon: "fa-solid fa-plug" },
  "/compose": { key: "nav.compose", icon: "fa-solid fa-pen-to-square" },
  "/queue": { key: "nav.queue", icon: "fa-solid fa-list-check" },
  "/scheduled": { key: "nav.scheduled", icon: "fa-solid fa-clock" },
  "/contacts": { key: "nav.contacts", icon: "fa-solid fa-address-book" },
  "/templates": { key: "nav.templates", icon: "fa-solid fa-file-lines" },
  "/templates/quick": { key: "nav.quickSnippets", icon: "fa-solid fa-bolt" },
  "/calendar": { key: "nav.calendar", icon: "fa-solid fa-calendar-days" },
  "/campaign": { key: "nav.campaigns", icon: "fa-solid fa-rocket" },
  "/gallery": { key: "nav.gallery", icon: "fa-solid fa-images" },
  "/telegram": { key: "nav.telegram", icon: "fa-brands fa-telegram" },
  "/api-access": { key: "nav.apiAccess", icon: "fa-solid fa-key" },
  "/backups": { key: "nav.backups", icon: "fa-solid fa-shield-halved" },
  "/logs": { key: "nav.logs", icon: "fa-solid fa-scroll" },
  "/settings": { key: "nav.settings", icon: "fa-solid fa-gear" },
};

function savedSidebarState() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function RouteLoader() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-72 items-center justify-center text-base-content/60">
      <span className="loading loading-spinner loading-lg text-primary" />
      <span className="sr-only">{t("nav.loadingPage")}</span>
    </div>
  );
}

function DashboardShell({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(savedSidebarState);
  const [username, setUsername] = useState(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const whatsAppSession = useWhatsAppSession();
  const { t } = useTranslation();
  const route = ROUTE_META[pathname] || {
    key: "nav.appName",
    icon: "fa-solid fa-link",
  };

  useEffect(() => {
    const bodyClasses = [
      "min-h-dvh",
      "flex",
      "flex-col",
      "bg-base-200",
      "text-base-content",
      "font-sans",
      "antialiased",
      "overflow-x-clip",
    ];
    document.body.classList.add(...bodyClasses);
    return () => {
      document.body.classList.remove(...bodyClasses);
    };
  }, []);

  useEffect(() => {
    apiJson("/auth/me")
      .then((data) => {
        setUsername(data.user.username);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SIDEBAR_STORAGE_KEY,
        String(sidebarCollapsed),
      );
    } catch {
      // The layout still works when storage is unavailable.
    }
  }, [sidebarCollapsed]);

  // Close the mobile drawer whenever the route changes (nav links don't
  // otherwise uncheck the DaisyUI drawer checkbox).
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname intentionally triggers drawer closure
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  async function logout(event) {
    event.preventDefault();
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      navigate("/auth/login", { replace: true });
    }
  }

  return (
    <DashboardShellContext value>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-content focus:shadow-lg"
      >
        {t("nav.skipToContent")}
      </a>
      <PageLoader />
      <div className="drawer min-w-0 lg:drawer-open">
        <input
          id="drawer"
          type="checkbox"
          className="drawer-toggle"
          aria-label={t("nav.toggleDrawer")}
          aria-controls="dashboard-navigation"
          checked={drawerOpen}
          onChange={(event) => setDrawerOpen(event.target.checked)}
        />
        <div
          className={`drawer-content flex min-w-0 flex-col transition-[margin-left] duration-200 lg:min-h-dvh ${sidebarCollapsed ? "lg:ms-20" : "lg:ms-64"}`}
        >
          <header className="safe-area-top sticky top-0 z-40 border-b border-base-200 bg-base-100/95 shadow-sm backdrop-blur">
            <div className="flex min-h-16 items-center gap-2 px-3 sm:px-4 lg:px-6">
              <button
                type="button"
                className="btn btn-ghost btn-square lg:hidden"
                aria-label={t("nav.openMenu")}
                aria-expanded={drawerOpen}
                aria-controls="dashboard-navigation"
                onClick={() => setDrawerOpen(true)}
              >
                <i className="fa-solid fa-bars text-lg" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-square hidden lg:inline-flex"
                aria-label={t(
                  sidebarCollapsed
                    ? "nav.expandSidebar"
                    : "nav.collapseSidebar",
                )}
                aria-pressed={sidebarCollapsed}
                onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
                title={t(
                  sidebarCollapsed
                    ? "nav.expandSidebar"
                    : "nav.collapseSidebar",
                )}
              >
                <i
                  className={`fa-solid ${sidebarCollapsed ? "fa-angles-right" : "fa-angles-left"}`}
                />
              </button>

              {/* No page title here on purpose. Every page already opens with
                  its own heading, and repeating it in a bar that is only
                  ~40 characters wide on a phone cost the account chip its
                  room while telling the operator nothing new. The route is
                  still announced to assistive tech, and the sidebar and the
                  bottom bar still show where you are. */}
              <div className="min-w-0 flex-1">
                <h1 className="sr-only">{t(route.key)}</h1>
              </div>

              <Link
                to="/session"
                className="platform-account hidden min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 sm:flex"
                title={t("nav.openSession")}
              >
                <WhatsAppAvatar
                  image={whatsAppSession.profileImage}
                  name={whatsAppSession.name}
                  connected={whatsAppSession.status === "connected"}
                  className="size-9"
                />
                <span className="hidden min-w-0 xl:block">
                  <span className="block max-w-40 truncate text-sm font-semibold">
                    {whatsAppSession.name || username || t("nav.administrator")}
                  </span>
                  <span
                    className={`block text-[0.68rem] capitalize ${whatsAppSession.status === "connected" ? "text-success" : "text-base-content/50"}`}
                  >
                    {whatsAppSession.status === "connected"
                      ? whatsAppSession.directorySyncing
                        ? t("nav.syncingDirectory")
                        : whatsAppSession.phoneNumber || t("common.connected")
                      : whatsAppSession.status}
                  </span>
                </span>
              </Link>
              <NotificationBell />
              <LanguageToggle compact className="navbar-action" />
              <ThemeToggle compact className="navbar-action" />
              <button
                type="button"
                className="btn btn-ghost btn-circle navbar-action text-error"
                onClick={logout}
                aria-label={t("nav.logoutTitle")}
                title={t("nav.logout")}
              >
                <i className="fa-solid fa-right-from-bracket" />
              </button>
            </div>
          </header>
          <main
            id="main-content"
            className="fade-in mx-auto w-full min-w-0 max-w-7xl px-3 py-4 pb-24 sm:px-4 md:px-6 lg:px-8 lg:pb-8"
          >
            {/* Keyed on the route so navigating away from a broken page
                clears the error rather than pinning the boundary open. */}
            <LocalizedErrorBoundary key={pathname}>
              <Suspense fallback={<RouteLoader />}>
                {children || <Outlet />}
              </Suspense>
            </LocalizedErrorBoundary>
          </main>
          <MobileBottomNav onOpenMenu={() => setDrawerOpen(true)} />
        </div>
        <div id="dashboard-navigation" className="drawer-side z-50">
          <button
            type="button"
            aria-label={t("nav.closeSidebar")}
            className="drawer-overlay border-0 p-0 lg:hidden"
            onClick={() => setDrawerOpen(false)}
          />
          <Sidebar
            collapsed={sidebarCollapsed}
            onNavigate={() => setDrawerOpen(false)}
          />
        </div>
      </div>
    </DashboardShellContext>
  );
}

/**
 * Pages still using the historical `<DashboardLayout>` wrapper become a
 * transparent boundary when rendered inside the router-owned shell. This
 * keeps migration compatibility while ensuring the sidebar, socket state,
 * and auth request remain mounted across client-side navigation.
 */
export default function DashboardLayout({ children }) {
  const insideShell = useContext(DashboardShellContext);
  if (insideShell) return children;
  return <DashboardShell>{children}</DashboardShell>;
}
