import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatRelative } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import {
  loadNotificationSettings,
  showDesktopNotification,
  startPush,
} from "../lib/notifications.js";
import socket from "../lib/socket.js";

const SEVERITY_ICONS = {
  info: "fa-circle-info text-info",
  success: "fa-circle-check text-success",
  warning: "fa-triangle-exclamation text-warning",
  error: "fa-circle-xmark text-error",
};

/** How many the panel shows before "see all" would be the honest answer. */
const PANEL_LIMIT = 12;

/**
 * The bell, its unread counter and the panel behind it.
 *
 * The counter is the fallback the whole notification design rests on: whether
 * or not the operator granted desktop-popup permission, and whether or not
 * push is configured, this number is correct. Permission only adds popups on
 * top.
 */
export default function NotificationBell() {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson(`/notifications?limit=${PANEL_LIMIT}`);
      setItems(data.notifications || []);
      setUnread(data.unread || 0);
    } catch {
      // A failing feed must not break the header it lives in.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live arrivals. `notify:new` is the Redis channel name, which the API
  // re-broadcasts verbatim as the socket event name.
  useEffect(() => {
    const onNotification = (notification) => {
      if (!notification?.id) return;
      setItems((current) =>
        [
          notification,
          ...current.filter((row) => row.id !== notification.id),
        ].slice(0, PANEL_LIMIT),
      );
      setUnread((count) => count + 1);
      showDesktopNotification(notification);
    };
    socket.connect();
    socket.on("notify:new", onNotification);
    return () => socket.off("notify:new", onNotification);
  }, []);

  // Push registration, once, and only if the operator configured Firebase and
  // already granted permission. Never prompts from here.
  useEffect(() => {
    loadNotificationSettings()
      .then((data) => startPush(data?.push))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function markAllRead() {
    setUnread(0);
    setItems((current) =>
      current.map((row) => ({ ...row, readAt: row.readAt ?? "now" })),
    );
    try {
      await api("/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
    } catch {
      load();
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    // Opening the panel is the operator seeing them, so the count clears then
    // rather than needing a second click.
    if (next && unread > 0) void markAllRead();
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        className="btn btn-ghost btn-circle navbar-action"
        onClick={toggle}
        aria-expanded={open}
        aria-label={
          unread > 0
            ? t("notifications.bellWithCount", { count: unread })
            : t("notifications.bell")
        }
        title={t("notifications.bell")}
      >
        <span className="relative inline-flex">
          <i className="fa-regular fa-bell text-lg" />
          {unread > 0 && (
            <span className="badge badge-error badge-xs absolute -end-2 -top-2 min-w-4 px-1 font-semibold">
              {unread > 99 ? "99+" : formatCount(unread)}
            </span>
          )}
        </span>
      </button>

      {open && (
        // On a phone this is a sheet pinned to the viewport, not a dropdown
        // pinned to the bell. `absolute end-0` aligned its trailing edge with
        // the button's, and the button is not the last control in the header —
        // so a 20rem panel started well off the start edge of a 390px screen
        // and the left third of every notification was unreadable. `max-width`
        // could not save it: the panel was the right width in the wrong place.
        // From `sm:` up there is room, and it goes back to being a dropdown.
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+4.5rem)] z-50 rounded-box border border-base-300 bg-base-100 shadow-xl sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:w-80">
          <div className="flex items-center justify-between border-b border-base-200 px-4 py-2">
            <span className="text-sm font-semibold">
              {t("notifications.title")}
            </span>
            <Link
              to="/settings/notifications"
              className="btn btn-ghost btn-xs"
              onClick={() => setOpen(false)}
            >
              <i className="fa-solid fa-gear" />
            </Link>
          </div>

          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-base-content/50">
              <i className="fa-regular fa-bell-slash mb-2 block text-2xl opacity-40" />
              {t("notifications.empty")}
            </div>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((row) => (
                <li key={row.id}>
                  <NotificationRow
                    row={row}
                    onNavigate={() => setOpen(false)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function NotificationRow({ row, onNavigate }) {
  const { t } = useTranslation();
  const body = (
    <div className="flex gap-3 px-4 py-3 hover:bg-base-200/60">
      <i
        className={`fa-solid ${SEVERITY_ICONS[row.severity] || SEVERITY_ICONS.info} mt-0.5`}
      />
      <div className="min-w-0 flex-1">
        {/* Localized from the type, so an Arabic operator gets an Arabic
            headline. The server's own wording is the fallback — and stays the
            text a push notification carries, since a service worker has no
            translator. The specifics (name, number, error) live in the body. */}
        <p className="text-sm font-medium leading-snug">
          {t(`notificationType.${row.type}`, { defaultValue: row.title })}
        </p>
        {row.body && (
          <p className="mt-0.5 line-clamp-2 text-xs text-base-content/60">
            {row.body}
          </p>
        )}
        <p className="mt-1 text-[0.68rem] text-base-content/40">
          {formatRelative(row.createdAt)}
        </p>
      </div>
      {!row.readAt && (
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
          <span className="sr-only">{t("notifications.unread")}</span>
        </span>
      )}
    </div>
  );

  return row.link ? (
    <Link to={row.link} onClick={onNavigate} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}
