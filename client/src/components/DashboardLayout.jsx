import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../lib/api.js";
import Footer from "./Footer.jsx";
import PageLoader from "./PageLoader.jsx";
import Sidebar from "./Sidebar.jsx";

async function logout(event) {
  event.preventDefault();
  await api("/auth/logout");
  window.location.href = "/auth/login";
}

export default function DashboardLayout({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [username, setUsername] = useState(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const bodyClasses = [
      "min-h-screen",
      "flex",
      "flex-col",
      "bg-base-200",
      "text-base-content",
      "font-sans",
      "antialiased",
    ];
    document.documentElement.dataset.theme = "emerald";
    document.body.classList.add(...bodyClasses);
    return () => {
      document.body.classList.remove(...bodyClasses);
      document.documentElement.dataset.theme = "light";
    };
  }, []);

  useEffect(() => {
    api("/auth/me")
      .then((response) => response.json())
      .then((data) => {
        if (data.success) setUsername(data.data.user.username);
      })
      .catch(() => {});
  }, []);

  // Close the mobile drawer whenever the route changes (nav links don't
  // otherwise uncheck the DaisyUI drawer checkbox).
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <>
      <PageLoader />
      <div className="drawer lg:drawer-open">
        <input
          id="drawer"
          type="checkbox"
          className="drawer-toggle"
          checked={drawerOpen}
          onChange={(event) => setDrawerOpen(event.target.checked)}
        />
        <div className="drawer-content flex flex-col min-h-screen">
          <header className="sticky top-0 z-40 lg:hidden bg-base-100 border-b border-base-200 shadow-sm">
            <div className="flex items-center justify-between px-4 h-14">
              <label
                htmlFor="drawer"
                className="btn btn-ghost btn-square"
                aria-label="Open menu"
              >
                <i className="fa-solid fa-bars text-xl" />
              </label>
              <Link
                to="/"
                className="flex items-center gap-2 text-primary font-bold"
              >
                <i className="fa-brands fa-whatsapp text-xl" />
                <span className="text-sm">WA Scheduler</span>
              </Link>
              <div
                className={`dropdown dropdown-end${userMenuOpen ? " dropdown-open" : ""}`}
              >
                <button
                  type="button"
                  className="btn btn-ghost btn-circle avatar"
                  onClick={() => setUserMenuOpen((open) => !open)}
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
                    <a
                      href="/auth/logout"
                      onClick={logout}
                      className="gap-2 text-error"
                    >
                      <i className="fa-solid fa-right-from-bracket" />
                      Logout
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </header>
          <main className="flex-1 min-h-full mx-auto w-full max-w-7xl px-3 sm:px-4 md:px-6 lg:px-8 py-4 fade-in">
            {children}
          </main>
          <Footer />
        </div>
        <div className="drawer-side z-50">
          <label
            htmlFor="drawer"
            aria-label="close sidebar"
            className="drawer-overlay"
          />
          <Sidebar />
        </div>
      </div>
    </>
  );
}
