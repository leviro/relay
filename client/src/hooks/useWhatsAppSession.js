import { useEffect, useState } from "react";

import { apiJson } from "../lib/api.js";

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
    let liveSocket = null;
    let cancelSubscription = () => {};

    apiJson("/session/status")
      .then((data) => {
        if (active) setSession((current) => ({ ...current, ...data }));
      })
      .catch(() => {});

    const onSession = (data) => {
      if (data) setSession((current) => ({ ...current, ...data }));
    };

    const subscribe = async () => {
      try {
        const { default: socket } = await import("../lib/socket.js");
        if (!active) return;
        liveSocket = socket;
        socket.connect();
        socket.on("wa:session", onSession);
      } catch {
        // The status request above remains the non-realtime fallback.
      }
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
      liveSocket?.off("wa:session", onSession);
    };
  }, []);

  return session;
}
