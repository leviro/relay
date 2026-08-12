import { useCallback, useEffect, useMemo, useState } from "react";
import { apiJson } from "../lib/api.js";
import usePhoneNumberInput from "./usePhoneNumberInput.js";

/**
 * The Telegram identity to land on, given what is actually connected.
 *
 * The rule is "keep what you have unless it is unavailable". An operator with
 * both accounts linked who chose the bot stays on the bot; an operator with
 * only one linked is moved onto it, because a form pointing at a disabled tab
 * over an empty chat list reads as broken rather than as unconfigured.
 *
 * It is a function rather than an effect because two callers need it and only
 * one of them is a render: the initial selection when `/compose` answers, and
 * `reset()` after a successful send. `reset()` used to set `"bot"` outright,
 * so on an installation with only the personal account linked every send
 * silently left the form addressed to an account that is not connected — and
 * the effect below does not re-run, because `pageData` has not changed. The
 * only way back was a page reload.
 *
 * @param {"bot"|"personal"} current
 * @param {{telegramConnected?: boolean, telegramPersonalConnected?: boolean}|null} pageData
 * @returns {"bot"|"personal"}
 */
export function preferredTelegramIdentity(current, pageData) {
  if (!pageData) return current;
  const { telegramConnected, telegramPersonalConnected } = pageData;
  if (current === "bot" && !telegramConnected && telegramPersonalConnected)
    return "personal";
  if (current === "personal" && !telegramPersonalConnected && telegramConnected)
    return "bot";
  // Including "neither is connected", where nothing is a better answer than
  // the default and both tabs are disabled anyway.
  return current;
}

/**
 * Everything about **who** a composed message goes to.
 *
 * One domain, not one screenful: the platform choice, the WhatsApp target and
 * the Telegram chat are a single question — "where is this going" — and they
 * constrain each other. Switching Telegram identity has to clear the chat id,
 * because the bot and the personal account address different chat lists and an
 * id from one is meaningless to the other. Switching target type has to tear
 * down the phone widget, because `intl-tel-input` rewrites the DOM around its
 * input and leaks it otherwise. Splitting those apart would put the rules
 * somewhere other than the state they govern.
 *
 * What it deliberately does **not** own: the message, the schedule, and the
 * submit. It exports `capability` for the first of those — the three values a
 * message type has to be compatible with — so the message domain can refuse an
 * impossible combination without reaching back in for the individual pieces.
 *
 * @param {object} params
 * @param {object|null} params.pageData the `/compose` payload, or null while
 *   it is still loading
 */
export default function useComposeRecipient({ pageData }) {
  const [sendPlatforms, setSendPlatforms] = useState("whatsapp");
  const [telegramIdentity, setTelegramIdentity] = useState("bot");
  const [telegramChatId, setTelegramChatId] = useState("");

  const [targetType, setTargetType] = useState("contact");
  const [target, setTarget] = useState("");
  const [targetName, setTargetName] = useState("");
  const [customJid, setCustomJid] = useState("");
  const [labelChats, setLabelChats] = useState([]);

  // `intl-tel-input` is not a controlled component — it rewrites the DOM around
  // the input and has to be built and destroyed by hand. See the hook for why
  // `fullNumber()` is not the field's value.
  const phone = usePhoneNumberInput();
  const {
    number: customNumber,
    isValid: isPhoneValid,
    destroy: destroyPhoneInput,
    reset: resetPhoneInput,
  } = phone;

  // Reset state that belongs to the previous target. Deliberately keyed on
  // targetType alone: the helpers only touch refs and functional setState, and
  // including their (per-render) identities would re-run this on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (targetType !== "custom") destroyPhoneInput();
    if (targetType !== "label") setLabelChats([]);
  }, [targetType]);

  /**
   * The chats a label stands for, cancelled when the label changes.
   *
   * The cancellation is the point. A label send fans out into a campaign, and
   * this chip list is the only thing on screen that says who it will reach —
   * so a list belonging to the previous label, sitting under the currently
   * selected one, is the app stating something false about a send that goes to
   * thousands of people. Two selections in quick succession is all it takes:
   * whichever request answered last used to win, and the slower one is not
   * reliably the first.
   */
  useEffect(() => {
    if (targetType !== "label" || !target) return;
    let cancelled = false;
    setLabelChats([]);
    (async () => {
      try {
        const data = await apiJson(
          `/compose/label-chats?labelId=${encodeURIComponent(target)}`,
        );
        if (!cancelled) setLabelChats(data.chats || []);
      } catch {
        if (!cancelled) setLabelChats([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, targetType]);

  // Land on whichever Telegram identity is actually connected, once the page
  // payload says which that is.
  useEffect(() => {
    if (!pageData) return;
    setTelegramIdentity((current) =>
      preferredTelegramIdentity(current, pageData),
    );
  }, [pageData]);

  const wantsTelegram = sendPlatforms !== "whatsapp";
  const wantsWhatsAppTarget = sendPlatforms !== "telegram";

  // A label send and a local-group send both fan out into a campaign, and a
  // campaign has no recurrence.
  const recurringCampaignTarget =
    targetType === "label" ||
    (targetType === "contact_group" && target.startsWith("lg_"));

  // Everything a message type has to be compatible with, in one object, so the
  // tabs and the effect that clears an invalid selection read the same rules.
  const capability = useMemo(
    () => ({ sendPlatforms, telegramIdentity, targetType }),
    [sendPlatforms, telegramIdentity, targetType],
  );

  const displayTargetName = useMemo(() => {
    if (targetName)
      return targetName.length > 20
        ? `${targetName.slice(0, 20)}…`
        : targetName;
    if (!target) return "—";
    const base = target.split("@")[0];
    return base.length > 20 ? `${base.slice(0, 20)}…` : base;
  }, [target, targetName]);

  /** Pick a target and remember the label the picker showed for it. */
  const chooseTarget = useCallback((value, option) => {
    setTarget(value);
    setTargetName(option?.label || "");
  }, []);

  /** Switch target type, dropping the target that belonged to the old one. */
  const chooseTargetType = useCallback((type) => {
    setTargetType(type);
    setTarget("");
  }, []);

  /** Switch Telegram identity, dropping a chat id the new one cannot address. */
  const chooseTelegramIdentity = useCallback((key) => {
    setTelegramIdentity(key);
    setTelegramChatId("");
  }, []);

  const reset = useCallback(() => {
    setSendPlatforms("whatsapp");
    // The default, *corrected for what is connected* — not `"bot"` outright.
    // Every other field here goes back to its default because the default is
    // always valid; this one's is not, and a form left addressed to an
    // unconnected account after a successful send is unusable until a reload.
    setTelegramIdentity(preferredTelegramIdentity("bot", pageData));
    setTelegramChatId("");
    setTargetType("contact");
    setTarget("");
    setTargetName("");
    resetPhoneInput();
    setCustomJid("");
    setLabelChats([]);
  }, [resetPhoneInput, pageData]);

  return {
    sendPlatforms,
    setSendPlatforms,
    telegramIdentity,
    chooseTelegramIdentity,
    telegramChatId,
    setTelegramChatId,
    targetType,
    chooseTargetType,
    target,
    chooseTarget,
    setTarget,
    targetName,
    customJid,
    setCustomJid,
    labelChats,
    phone,
    customNumber,
    isPhoneValid,
    wantsTelegram,
    wantsWhatsAppTarget,
    recurringCampaignTarget,
    capability,
    displayTargetName,
    reset,
  };
}
