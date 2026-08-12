import { useCallback, useEffect, useState } from "react";
import { apiJson } from "../lib/api.js";
import socket from "../lib/socket.js";

const EMPTY_PAGE = {
  campaigns: [],
  total: 0,
  waGroups: [],
  waContacts: [],
  waChannels: [],
  telegramBotConnected: false,
  telegramPersonalConnected: false,
  telegramChats: [],
  telegramUserChats: [],
  templates: [],
};

/**
 * The campaign list, and the four events that change it underneath the page.
 *
 * A campaign is the one thing here that keeps moving while nobody touches it:
 * the worker is sending, and each send updates a count. So the list is read
 * once and then *maintained* — a reload per delivery would be a request per
 * recipient.
 *
 * `progress` is kept beside `campaigns` rather than folded into it because the
 * two answer different questions. The row's counts are the campaign's own
 * state and survive a reload; the percentage is a live reading that only
 * exists while this tab is open, and merging them would make a reloaded page
 * claim 0% for a campaign that is half sent.
 *
 * The event handlers are the reason this is a hook and not a `useEffect` in
 * the page: they are four subscriptions with one teardown, and a missed
 * `socket.off` leaks a handler holding a stale `setData` on every navigation.
 *
 * @param {(state: object) => void} [onSessionLoggedOut] cleared recipients
 */
export function useCampaignList(onSessionLoggedOut) {
  const [data, setData] = useState(EMPTY_PAGE);
  const [progress, setProgress] = useState({});
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const result = await apiJson("/campaign");
      setData({
        campaigns: result.campaigns || [],
        total: result.total || 0,
        waGroups: result.waGroups || [],
        waContacts: result.waContacts || [],
        waChannels: result.waChannels || [],
        telegramBotConnected: Boolean(result.telegramBotConnected),
        telegramPersonalConnected: Boolean(result.telegramPersonalConnected),
        telegramChats: result.telegramChats || [],
        telegramUserChats: result.telegramUserChats || [],
        templates: result.templates || [],
      });
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();

    const onProgress = (event) => {
      setProgress((current) => ({ ...current, [event.campaignId]: event }));
      setData((current) => ({
        ...current,
        campaigns: current.campaigns.map((campaign) =>
          campaign.id === event.campaignId
            ? {
                ...campaign,
                status: event.isDone ? "done" : "running",
                sentCount: event.sentCount,
                failedCount: event.failedCount,
              }
            : campaign,
        ),
      }));
    };
    const onSession = (event) => {
      if (event?.status !== "logged_out") return;
      setData((current) => ({ ...current, waGroups: [], waContacts: [] }));
      onSessionLoggedOut?.();
    };
    const onSync = (event) => {
      if (event?.directoryUpdatedAt) void load();
    };

    socket.connect();
    socket.on("wa:campaign:progress", onProgress);
    // Telegram campaigns (bot or personal) publish the same event shape on
    // their own channel — one handler covers both.
    socket.on("tg:campaign:progress", onProgress);
    socket.on("wa:session", onSession);
    socket.on("wa:sync:progress", onSync);
    return () => {
      socket.off("wa:campaign:progress", onProgress);
      socket.off("tg:campaign:progress", onProgress);
      socket.off("wa:session", onSession);
      socket.off("wa:sync:progress", onSync);
    };
  }, [load, onSessionLoggedOut]);

  return { data, setData, progress, error, setError, load };
}

export default useCampaignList;
