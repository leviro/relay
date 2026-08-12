import { useCallback, useEffect, useState } from "react";
import { api, apiJson } from "../lib/api.js";
import socket from "../lib/socket.js";

/**
 * The state of a contact-validation run, from three sources at once.
 *
 * This is the most subtle thing on the Contacts page and the reason it is a
 * hook rather than four `useState`s in the middle of the CRUD: **the socket is
 * not enough.** A published Socket.IO event only reaches a browser that is
 * connected at the moment it is published, so a reload, a navigation or a
 * silently dropped connection used to lose the whole run — which is what "I
 * have to refresh to see the result" was, and refreshing was the one thing
 * that did not help.
 *
 * So the run is read three ways, and all three are needed:
 *
 * 1. **On mount**, from `GET /contacts/validation-status`, which reports
 *    progress recorded on the BullMQ job itself.
 * 2. **Over the socket**, while the tab is open and connected — this is what
 *    makes the counter move rather than jump.
 * 3. **By polling, but only while a run is active**, as the backstop for a
 *    socket that dropped without saying so. Idle, it costs nothing.
 *
 * @param {object} options
 * @param {() => Promise<void>} options.reloadContacts
 * @param {(id: string, validated: number) => void} options.onContactValidated
 * @param {(message: string, tone: string) => void} options.notify
 * @param {(key: string, values?: object) => string} options.t
 */
export function useContactValidation({
  reloadContacts,
  onContactValidated,
  notify,
  t,
}) {
  const [validating, setValidating] = useState(false);
  const [validatingId, setValidatingId] = useState(null);
  const [progress, setProgress] = useState({
    current: 0,
    total: 0,
    active: false,
  });

  const handleEvent = useCallback(
    ({ event, data } = {}) => {
      if (!event || !data) return;
      if (event === "contact_validated") {
        onContactValidated(data.id, data.validated);
        setValidatingId((current) => (current === data.id ? null : current));
      } else if (event === "validation_started") {
        setProgress({ current: 0, total: data.total, active: true });
      } else if (event === "validation_progress") {
        setProgress((p) => ({ ...p, current: data.current }));
      } else if (event === "validation_complete") {
        setProgress({ current: 0, total: 0, active: false });
        setValidating(false);
        void reloadContacts();
      } else if (event === "validation_error") {
        setProgress({ current: 0, total: 0, active: false });
        setValidating(false);
        notify(data.error || t("contacts.validationFailed"), "error");
      }
    },
    [onContactValidated, reloadContacts, notify, t],
  );

  /** Ask the server what the run is doing, whatever the socket has said. */
  const syncStatus = useCallback(async () => {
    try {
      const status = await apiJson("/contacts/validation-status");
      if (status?.active) {
        setProgress({
          current: status.current ?? 0,
          total: status.total ?? 0,
          active: true,
        });
        setValidating(true);
      } else {
        setProgress((p) =>
          p.active ? { current: 0, total: 0, active: false } : p,
        );
        setValidating(false);
      }
    } catch {
      // A failed poll is not worth a toast; the next one may well work.
    }
  }, []);

  useEffect(() => {
    syncStatus();
  }, [syncStatus]);

  useEffect(() => {
    if (!progress.active) return undefined;
    const timer = window.setInterval(syncStatus, 4000);
    return () => window.clearInterval(timer);
  }, [progress.active, syncStatus]);

  useEffect(() => {
    socket.connect();
    socket.on("wa:contact:validation", handleEvent);
    return () => socket.off("wa:contact:validation", handleEvent);
  }, [handleEvent]);

  /** Queue a validation for specific contacts (a new one, an import). */
  const validateContacts = useCallback(
    async (contactIds) => {
      if (contactIds.length === 0) return;
      setProgress({ current: 0, total: contactIds.length, active: true });
      try {
        const response = await api("/contacts/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contactIds }),
        });
        const data = await response.json();
        if (!data.success) {
          setProgress({ current: 0, total: 0, active: false });
          notify(data.error || t("contacts.validationFailed"), "error");
        }
      } catch {
        setProgress({ current: 0, total: 0, active: false });
        notify(t("contacts.validationFailed"), "error");
      }
    },
    [notify, t],
  );

  return {
    validating,
    setValidating,
    validatingId,
    setValidatingId,
    progress,
    setProgress,
    syncStatus,
    validateContacts,
  };
}

export default useContactValidation;
