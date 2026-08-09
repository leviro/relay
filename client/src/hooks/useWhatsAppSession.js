import { useEffect, useState } from "react";

import { apiJson } from "../lib/api.js";
/**
 * Imported statically, on purpose.
 *
 * This used to be `await import("../lib/socket.js")`, to keep socket.io-client
 * off the critical path. It never did: `NotificationBell` lives in
 * `DashboardLayout`, so every dashboard page imports the same module
 * statically and the bundler puts it in the main chunk regardless — which is
 * exactly what Vite's `INEFFECTIVE_DYNAMIC_IMPORT` warning was saying. The
 * dynamic form bought nothing and cost a promise on every mount.
 *
 * What is still worth deferring is the *connection*, and that is what the idle
 * callback below does — opening a WebSocket while the browser is still
 * painting the first screen is the part that competes with it.
 */
import socket from "../lib/socket.js";

const EMPTY_SESSION = {
  status: "disconnected",
  phoneNumber: null,
  name: null,
  profileImage: null,
};

export default function useWhatsAppSession() {
  const [session, setSession] = useState(EMPTY_SESSION);

  useEffect(() => {
    let active = true;
    let subscribed = false;
    let cancelSubscription = () => {};

    apiJson("/session/status")
      .then((data) => {
        if (active) setSession((current) => ({ ...current, ...data }));
      })
      .catch(() => {});

    const onSession = (data) => {
      if (data) setSession((current) => ({ ...current, ...data }));
    };

    const subscribe = () => {
      if (!active) return;
      subscribed = true;
      socket.connect();
      socket.on("wa:session", onSession);
    };

    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(subscribe, { timeout: 1_000 });
      cancelSubscription = () => window.cancelIdleCallback(idleId);
    } else {
      const timerId = window.setTimeout(subscribe, 0);
      cancelSubscription = () => window.clearTimeout(timerId);
    }

    return () => {
      active = false;
      cancelSubscription();
      // Only if it was actually attached: unmounting before the idle callback
      // ran would otherwise remove a listener this hook never added.
      if (subscribed) socket.off("wa:session", onSession);
    };
  }, []);

  return session;
}
