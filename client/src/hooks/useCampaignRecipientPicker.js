import { useCallback, useState } from "react";
import { useDirectoryPage } from "../lib/useDirectoryPage.js";

/** The tab a platform opens on: WhatsApp has groups, Telegram has chats. */
const defaultTab = (platform) => (platform === "telegram" ? "chats" : "groups");

/**
 * Which directory the campaign builder's picker is showing.
 *
 * The platform and the tabs choose the directory; the search box narrows it —
 * **on the server**, where the index is. This used to be every contact, group,
 * channel and Telegram chat the account had, loaded with the page and filtered
 * in the component, which is a payload that grows with how successful the
 * account is and is discarded the moment one row is picked.
 *
 * @param {object} options
 * @param {string} options.platform `"whatsapp"` or `"telegram"`
 * @param {string} options.telegramIdentity `"bot"`, `"personal"` or `""`
 */
export function useCampaignRecipientPicker({ platform, telegramIdentity }) {
  // The picker only queries while it is on screen — there is no reason to read
  // a directory nobody is looking at.
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(defaultTab(platform));
  const [search, setSearch] = useState("");
  const [custom, setCustom] = useState("");

  const kind =
    platform === "telegram"
      ? telegramIdentity === "personal"
        ? "telegram_user_chat"
        : "telegram_chat"
      : tab === "groups"
        ? "group"
        : tab === "channels"
          ? "channel"
          : "contact";
  // Both the bot directory and the personal dialog list spell a broadcast
  // channel "channel", so one narrowing covers either source.
  const subKind =
    platform === "telegram"
      ? tab === "channels"
        ? "channel"
        : "chat"
      : undefined;
  // A Telegram picker with no identity chosen has no directory to read: the
  // bot and the personal account see different chats.
  const enabled =
    open && (platform !== "telegram" || Boolean(telegramIdentity));

  const { items: page, loading } = useDirectoryPage(kind, search, {
    enabled,
    subKind,
  });

  // The rest of the builder speaks `{jid, name}`; the server speaks picker
  // options. One mapping here rather than four shapes downstream.
  const items = page.map((option) => ({
    jid: option.value,
    name: option.label,
    phoneNumber: option.meta,
  }));

  /** Start from nothing, on the tab the platform opens with. */
  const reset = useCallback((forPlatform) => {
    setTab(defaultTab(forPlatform));
    setSearch("");
    setCustom("");
  }, []);

  return {
    open,
    setOpen,
    tab,
    setTab,
    search,
    setSearch,
    custom,
    setCustom,
    items,
    loading,
    reset,
  };
}

export default useCampaignRecipientPicker;
