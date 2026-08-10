import { lazy, useEffect } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from "react-router-dom";
import { AppDialogProvider } from "./components/AppDialog.jsx";
import DashboardLayout from "./components/DashboardLayout.jsx";
import { LocalizedErrorBoundary } from "./components/ErrorBoundary.jsx";
import { PasswordGateProvider } from "./components/PasswordGate.jsx";
import PwaManager from "./components/PwaManager.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import Login from "./pages/Login.jsx";
import NotFound from "./pages/NotFound.jsx";

const ApiAccess = lazy(() => import("./pages/ApiAccess.jsx"));
const Backups = lazy(() => import("./pages/Backups.jsx"));
const Calendar = lazy(() => import("./pages/Calendar.jsx"));
const Campaign = lazy(() => import("./pages/Campaign.jsx"));
const Compose = lazy(() => import("./pages/Compose.jsx"));
const ConnectionProxy = lazy(() => import("./pages/ConnectionProxy.jsx"));
const Contacts = lazy(() => import("./pages/Contacts.jsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Gallery = lazy(() => import("./pages/Gallery.jsx"));
const Mirroring = lazy(() => import("./pages/Mirroring.jsx"));
const Notifications = lazy(() => import("./pages/Notifications.jsx"));
const Logs = lazy(() => import("./pages/Logs.jsx"));
const Queue = lazy(() => import("./pages/Queue.jsx"));
const Scheduled = lazy(() => import("./pages/Scheduled.jsx"));
const Session = lazy(() => import("./pages/Session.jsx"));
const Share = lazy(() => import("./pages/Share.jsx"));
const Settings = lazy(() => import("./pages/Settings.jsx"));
const Telegram = lazy(() => import("./pages/Telegram.jsx"));
const Webhooks = lazy(() => import("./pages/Webhooks.jsx"));
// The versioned template manager (edit history, restore, campaign pinning) is
// the one the nav points at; `QuickTemplates` is the older snippet list that
// Compose's insert dropdown reads from.
const Templates = lazy(() => import("./pages/TemplatesV2.jsx"));
const QuickTemplates = lazy(() => import("./pages/Templates.jsx"));

function AuthRedirectBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    const redirect = () => {
      // Where the session expired is carried across the login, so signing in
      // returns to it. This matters most for a share: the OS handed the app a
      // file, and being dropped on the dashboard afterwards would look exactly
      // like the file having been thrown away.
      //
      // Read from `window.location` rather than a router hook so the listener
      // is registered once instead of on every navigation.
      const here = `${window.location.pathname}${window.location.search}`;
      const alreadyThere = window.location.pathname === "/auth/login";
      const next =
        alreadyThere || here === "/"
          ? "/auth/login"
          : `/auth/login?next=${encodeURIComponent(here)}`;
      navigate(next, { replace: true });
    };
    window.addEventListener("wa:auth-required", redirect);
    return () => window.removeEventListener("wa:auth-required", redirect);
  }, [navigate]);

  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      {/* One toast stack for the whole app, above the router so a toast raised
          by an action that navigates ("Backup started") outlives the page that
          raised it. */}
      <ToastProvider>
        <AppDialogProvider>
          <PasswordGateProvider>
            <AuthRedirectBridge />
            <PwaManager />
            <Routes>
              <Route
                path="/auth/login"
                element={
                  <LocalizedErrorBoundary>
                    <Login />
                  </LocalizedErrorBoundary>
                }
              />
              <Route element={<DashboardLayout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/calendar" element={<Calendar />} />
                <Route path="/templates" element={<Templates />} />
                <Route path="/templates/quick" element={<QuickTemplates />} />
                <Route path="/api-access" element={<ApiAccess />} />
                <Route path="/backups" element={<Backups />} />
                <Route path="/settings/proxy" element={<ConnectionProxy />} />
                <Route
                  path="/settings/notifications"
                  element={<Notifications />}
                />
                <Route path="/webhooks" element={<Webhooks />} />
                <Route path="/session" element={<Session />} />
                <Route path="/queue" element={<Queue />} />
                <Route path="/logs" element={<Logs />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/campaign" element={<Campaign />} />
                {/* The same page, opened on one campaign's details. Every row
                    that stands for a campaign links here — the queue, the
                    scheduled list, the dashboard — and without this route they
                    all landed on the 404 page. */}
                <Route path="/campaign/:campaignId" element={<Campaign />} />
                <Route
                  path="/templates-v2"
                  element={<Navigate to="/templates" replace />}
                />
                <Route
                  path="/audit"
                  element={<Navigate to="/logs" replace />}
                />
                <Route path="/scheduled" element={<Scheduled />} />
                <Route path="/contacts" element={<Contacts />} />
                <Route path="/gallery" element={<Gallery />} />
                <Route path="/telegram" element={<Telegram />} />
                <Route path="/mirroring" element={<Mirroring />} />
                <Route
                  path="/links"
                  element={<Navigate to="/mirroring" replace />}
                />
                <Route path="/compose" element={<Compose />} />
                {/* Where the OS's share lands, after the service worker has
                    parked the payload. */}
                <Route path="/share" element={<Share />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </PasswordGateProvider>
        </AppDialogProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
