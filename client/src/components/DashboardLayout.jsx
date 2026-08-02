import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
} from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api, apiJson } from "../lib/api.js";
import Footer from "./Footer.jsx";
import MobileBottomNav from "./MobileBottomNav.jsx";
import PageLoader from "./PageLoader.jsx";
import Sidebar from "./Sidebar.jsx";
import ThemeToggle from "./ThemeToggle.jsx";

const DashboardShellContext = createContext(false);

function RouteLoader() {
  return (
    <div className="flex min-h-72 items-center justify-center text-base-content/60">
      <span className="loading loading-spinner loading-lg text-primary" />
      <span className="sr-only">Loading page</span>
    </div>
  );
}

function DashboardShell({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [username, setUsername] = useState(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const bodyClasses = [
      "min-h-screen",
      "flex",
      "flex-col",
      "bg-base-200",
      "text-base-content",
      "font-sans",
      "antialiased",
      "overflow-x-hidden",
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
      setUserMenuOpen(false);
      navigate("/auth/login", { replace: true });
    }
  }

  return (
    <DashboardShellContext.Provider value>
      <PageLoader />
      <div className="drawer min-w-0 lg:drawer-open">
        <input
          id="drawer"
          type="checkbox"
          className="drawer-toggle"
          checked={drawerOpen}
          onChange={(event) => setDrawerOpen(event.target.checked)}
        />
        <div className="drawer-content flex min-h-screen min-w-0 flex-col">
          <header className="safe-area-top sticky top-0 z-40 border-b border-base-200 bg-base-100/95 shadow-sm backdrop-blur lg:hidden">
            <div className="flex min-h-14 items-center justify-between px-3 sm:px-4">
              <button
                type="button"
                className="btn btn-ghost btn-square"
                aria-label="Open menu"
                aria-expanded={drawerOpen}
                aria-controls="dashboard-navigation"
                onClick={() => setDrawerOpen(true)}
              >
                <i className="fa-solid fa-bars text-xl" />
              </button>
              <Link
                to="/"
                className="flex items-center gap-2 text-primary font-bold"
              >
                <img
                  src="/images/pwa-icon.svg"
                  alt=""
                  className="h-7 w-7 rounded-lg"
                />
                <span className="text-sm">WA Scheduler</span>
              </Link>
              <div className="flex items-center gap-1">
                <ThemeToggle compact />
                <div
                  className={`dropdown dropdown-end${userMenuOpen ? " dropdown-open" : ""}`}
                >
                  <button
                    type="button"
                    className="btn btn-ghost btn-circle avatar"
                    onClick={() => setUserMenuOpen((open) => !open)}
                    aria-label="Open account menu"
                    aria-expanded={userMenuOpen}
                  >
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                      <i className="fa-solid fa-user text-primary" />
                    </div>
                  </button>
                  <ul className="dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-52 border border-base-200">
                    <li className="menu-title">
                      <span className="text-xs opacity-60">Signed in as</span>
                    </li>
                    <li>
                      <span className="font-medium text-sm">
                        <i className="fa-solid fa-user-circle text-primary" />{" "}
                        {username || "..."}
                      </span>
                    </li>
                    <div className="divider my-1" />
                    <li>
                      <Link
                        to="/settings"
                        className="gap-2"
                        onClick={() => setUserMenuOpen(false)}
                      >
                        <i className="fa-solid fa-gear" />
                        Settings
                      </Link>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={logout}
                        className="gap-2 text-error"
                      >
                        <i className="fa-solid fa-right-from-bracket" />
                        Logout
                      </button>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </header>
          <main className="fade-in mx-auto min-h-full w-full min-w-0 max-w-7xl flex-1 px-3 py-4 sm:px-4 md:px-6 lg:px-8">
            <Suspense fallback={<RouteLoader />}>
              {children || <Outlet />}
            </Suspense>
          </main>
          <Footer />
          <MobileBottomNav onOpenMenu={() => setDrawerOpen(true)} />
        </div>
        <div id="dashboard-navigation" className="drawer-side z-50">
          <label
            htmlFor="drawer"
            aria-label="close sidebar"
            className="drawer-overlay"
          />
          <Sidebar />
        </div>
      </div>
    </DashboardShellContext.Provider>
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
