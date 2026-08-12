import { useCallback, useEffect, useState } from "react";
import { apiJson } from "../lib/api.js";
import { normalizeChannels } from "../lib/contactIdentity.js";
import socket from "../lib/socket.js";

/**
 * The three lists the page renders, and keeping them current.
 *
 * Contacts and groups arrive together from `/contacts` because the sidebar's
 * member counts come from the same query; channels are separate and lazy,
 * because they are WhatsApp's own directory and an operator who never opens
 * that tab should not pay for the fetch.
 *
 * The socket half is the reason this is a hook rather than two `useState`s in
 * the page. Two events matter and they are not interchangeable:
 *
 * - **`wa:session` with `logged_out`** empties the channel list. Leaving it
 *   populated would offer a directory belonging to an account that is no longer
 *   connected, and clicking a row would open details for a channel this
 *   installation can no longer post to.
 * - **`wa:sync:progress` with a `directoryUpdatedAt`** re-reads it. A
 *   background sync is the only thing that changes channels, and without this
 *   the tab shows whatever was true when it was first opened until a reload.
 *
 * @param {(key: string, values?: object) => string} t
 * @param {(message: string, tone: string) => void} notify
 */
export default function useContactDirectory({ t, notify }) {
  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [channels, setChannels] = useState([]);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [error, setError] = useState(null);

  const loadContacts = useCallback(async () => {
    try {
      const data = await apiJson("/contacts");
      setContacts(data.contacts || []);
      setGroups(data.groups || []);
    } catch (err) {
      setError(err.message || t("contacts.loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  /**
   * Fetch the channel directory once.
   *
   * @param {{onLoggedOut?: () => void}} [handlers] what to close when the
   *   account signs out while the details dialog is open
   */
  const fetchChannels = useCallback(async () => {
    if (channels.length > 0) return;
    setLoadingChannels(true);
    try {
      const data = await apiJson("/contacts/channels");
      setChannels(normalizeChannels(data.channels || []));
    } catch {
      notify(t("contacts.channelsLoadFailed"), "error");
    } finally {
      setLoadingChannels(false);
    }
  }, [channels.length, notify, t]);

  const [loggedOutAt, setLoggedOutAt] = useState(null);

  useEffect(() => {
    socket.connect();
    const onSession = (data) => {
      if (data?.status !== "logged_out") return;
      setChannels([]);
      // A timestamp rather than a boolean: the page closes its channel dialog
      // when this changes, and a boolean that was already true would not fire
      // on a second sign-out.
      setLoggedOutAt(Date.now());
    };
    const onSync = (data) => {
      if (!data?.directoryUpdatedAt) return;
      apiJson("/contacts/channels")
        .then((result) => setChannels(normalizeChannels(result.channels || [])))
        .catch(() => {});
    };
    socket.on("wa:session", onSession);
    socket.on("wa:sync:progress", onSync);
    return () => {
      socket.off("wa:session", onSession);
      socket.off("wa:sync:progress", onSync);
    };
  }, []);

  return {
    contacts,
    setContacts,
    groups,
    setGroups,
    channels,
    loadingChannels,
    fetchChannels,
    loadContacts,
    loggedOutAt,
    error,
    setError,
  };
}
