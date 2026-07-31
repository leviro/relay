import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import ApiAccess from "./pages/ApiAccess.jsx";
import Calendar from "./pages/Calendar.jsx";
import Campaign from "./pages/Campaign.jsx";
import Compose from "./pages/Compose.jsx";
import Contacts from "./pages/Contacts.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Login from "./pages/Login.jsx";
import Logs from "./pages/Logs.jsx";
import NotFound from "./pages/NotFound.jsx";
import Queue from "./pages/Queue.jsx";
import Scheduled from "./pages/Scheduled.jsx";
import Session from "./pages/Session.jsx";
import Settings from "./pages/Settings.jsx";
import Templates from "./pages/Templates.jsx";
import TemplatesV2 from "./pages/TemplatesV2.jsx";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/auth/login" element={<Login />} />
        <Route path="/" element={<Dashboard />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/templates" element={<Templates />} />
        <Route path="/api-access" element={<ApiAccess />} />
        <Route path="/session" element={<Session />} />
        <Route path="/queue" element={<Queue />} />
        <Route path="/logs" element={<Logs />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/campaign" element={<Campaign />} />
        <Route path="/templates-v2" element={<TemplatesV2 />} />
        <Route path="/audit" element={<Navigate to="/logs" replace />} />
        <Route path="/scheduled" element={<Scheduled />} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/compose" element={<Compose />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
