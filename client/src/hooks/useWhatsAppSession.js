import { useEffect, useState } from "react";

import { apiJson } from "../lib/api.js";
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

    apiJson("/session/status")
      .then((data) => {
        if (active) setSession((current) => ({ ...current, ...data }));
      })
      .catch(() => {});

    const onSession = (data) => {
      if (data) setSession((current) => ({ ...current, ...data }));
    };

    socket.connect();
    socket.on("wa:session", onSession);
    return () => {
      active = false;
      socket.off("wa:session", onSession);
    };
  }, []);

  return session;
}
