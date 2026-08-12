import { Link } from "react-router-dom";
import { useTranslation } from "../../lib/i18n.jsx";
import { chatKindKey } from "../../lib/recipientIdentity.js";
import SearchableSelect from "../SearchableSelect.jsx";

/**
 * The one control the chosen WhatsApp target type needs.
 *
 * Nine types, nine controls, and they have almost nothing in common: five are
 * a server-searched picker over a different collection, one is a phone widget
 * that owns its own DOM, one is a free-text JID behind a warning, one is a
 * label that loads its chat list, and one is a status update with no control
 * at all. That is a dispatch, and a dispatch is the thing worth having on its
 * own — the card around it is about *platforms*, and reading one meant
 * scrolling past the other.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeRecipient.js").default>} props.recipient
 * @param {object} props.directory picker options, counts and search functions
 */
export default function WhatsAppTargetField({ recipient, directory }) {
  const { t } = useTranslation();
  const {
    targetType,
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
  } = recipient;
  const {
    contacts,
    groups,
    channels,
    localContacts,
    contactGroups,
    labels,
    recipientCounts,
    searchContacts,
    searchGroups,
    searchChannels,
  } = directory;

  if (targetType === "contact") {
    return (
      <div className="form-control">
        <label htmlFor="field-9" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-user text-primary" />
            {t("compose.whatsAppContact")}
          </span>
        </label>
        <SearchableSelect
          id="field-9"
          value={target}
          onChange={chooseTarget}
          placeholder={t("compose.searchContacts")}
          emptyText={t("compose.noContacts")}
          options={contacts}
          onSearch={searchContacts}
          totalCount={recipientCounts.contact}
          selectedLabel={targetName}
        />
      </div>
    );
  }

  if (targetType === "group") {
    return (
      <div className="form-control">
        <label htmlFor="field-8" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-users text-primary" />
            {t("compose.whatsAppGroup")}
          </span>
        </label>
        <SearchableSelect
          id="field-8"
          value={target}
          onChange={chooseTarget}
          placeholder={t("compose.searchGroups")}
          emptyText={t("compose.noGroups")}
          options={groups}
          onSearch={searchGroups}
          totalCount={recipientCounts.group}
          selectedLabel={targetName}
        />
      </div>
    );
  }

  if (targetType === "local_contact") {
    return (
      <div className="form-control">
        <label htmlFor="field-7" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-address-book text-primary" />
            {t("compose.targetLocalContact")}
          </span>
        </label>
        <SearchableSelect
          id="field-7"
          value={target}
          onChange={chooseTarget}
          placeholder={t("compose.searchLocalContacts")}
          emptyText={t("compose.noLocalContacts")}
          options={localContacts.map((contact) => ({
            value: contact.phoneNumber,
            label: contact.name,
            meta: contact.phoneNumber,
          }))}
        />
        <div className="label">
          <Link to="/contacts" className="text-sm link link-primary gap-1">
            <i className="fa-solid fa-gear" />
            {t("compose.manageContacts")}
          </Link>
        </div>
      </div>
    );
  }

  if (targetType === "contact_group") {
    return (
      <div className="form-control">
        <label htmlFor="field-6" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-folder-open text-primary" />
            {t("compose.targetLocalGroup")}
          </span>
        </label>
        <SearchableSelect
          id="field-6"
          value={target}
          onChange={chooseTarget}
          placeholder={t("compose.searchLocalGroups")}
          emptyText={t("compose.noLocalGroups")}
          options={contactGroups.map((group) => ({
            value: `lg_${group.id}`,
            label: group.name,
          }))}
        />
      </div>
    );
  }

  if (targetType === "custom") {
    return (
      <div className="form-control">
        <div className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-phone text-primary" />
            {t("compose.phoneNumber")}
          </span>
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            {/* `intl-tel-input` rewrites the DOM around this input, so the
                widget is built in the ref callback and torn down by the hook
                when the target type changes. */}
            <input
              autoComplete="tel"
              type="tel"
              ref={(el) => {
                phone.nodeRef.current = el;
                if (el) phone.init();
              }}
              className="input  w-full ps-10"
              placeholder={t("compose.phonePlaceholder")}
              value={customNumber}
              onBlur={phone.validate}
              onChange={(event) => {
                phone.setNumber(event.target.value);
                phone.validate();
              }}
            />
          </div>
        </div>
        <div className="label">
          <span className="text-sm opacity-70 text-wrap text-center">
            {t("compose.phoneHint")}
          </span>
          {!isPhoneValid && customNumber && (
            <span className="text-error text-xs">
              {t("compose.invalidFormat")}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (targetType === "channel") {
    return (
      <div className="form-control">
        <label htmlFor="field-5" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-bullhorn text-primary" />
            {t("compose.targetChannel")}
          </span>
        </label>
        <SearchableSelect
          id="field-5"
          value={target}
          onChange={chooseTarget}
          placeholder={t("compose.searchChannels")}
          emptyText={t("compose.noChannels")}
          options={channels}
          onSearch={searchChannels}
          totalCount={recipientCounts.channel}
          selectedLabel={targetName}
        />
        <div role="alert" className="alert alert-info mt-3 text-sm">
          <i className="fa-solid fa-circle-info" />
          <div>
            <span className="font-semibold">{t("compose.channelPosting")}</span>{" "}
            <span>{t("compose.channelPostingHint")}</span>
          </div>
        </div>
      </div>
    );
  }

  if (targetType === "jid") {
    return (
      <div className="form-control">
        <div role="alert" className="alert alert-error mb-3 text-sm">
          <i className="fa-solid fa-skull-crossbones" />
          <div>
            <span className="font-bold">⚠️ {t("compose.developersOnly")}</span>
            <p className="text-xs mt-1">{t("compose.developersOnlyHint")}</p>
          </div>
        </div>
        <div className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-code text-primary" />
            {t("compose.targetJid")}
          </span>
        </div>
        <div className="flex gap-2">
          <input
            autoComplete="off"
            type="text"
            className="input  w-full font-mono flex-1"
            placeholder="e.g. 201000000000@s.whatsapp.net"
            value={customJid}
            onChange={(event) => setCustomJid(event.target.value)}
          />
        </div>
        <div className="label">
          <span className="text-sm opacity-70 text-wrap text-center">
            {t("compose.validFormats")}{" "}
            <code className="text-xs">number@s.whatsapp.net</code>,{" "}
            <code className="text-xs">groupid@g.us</code>,{" "}
            <code className="text-xs">newsletter@newsletter</code>
          </span>
        </div>
      </div>
    );
  }

  if (targetType === "status") {
    return (
      <div className="alert alert-info gap-2">
        <i className="fa-solid fa-circle-info" />
        {t("compose.selectedStatus")}
      </div>
    );
  }

  if (targetType === "label") {
    return (
      <div className="form-control">
        <label htmlFor="field-4" className="label">
          <span className=" font-medium flex items-center gap-2">
            <i className="fa-solid fa-tag text-primary" />
            {t("compose.whatsAppLabel")}
          </span>
        </label>
        <SearchableSelect
          id="field-4"
          value={target}
          onChange={(value) => setTarget(value)}
          placeholder={t("compose.searchLabels")}
          emptyText={t("compose.noLabels")}
          options={(labels || []).map((label) => ({
            value: label.waId,
            label: label.name,
          }))}
        />
        {labelChats.length > 0 && (
          <div className="mt-3">
            <p className="text-xs text-base-content/60 mb-2">
              <i className="fa-solid fa-users text-primary" />{" "}
              {t("compose.labelChatCount", { count: labelChats.length })}
            </p>
            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
              {labelChats.map((c) => (
                <span key={c.jid} className="badge badge-sm badge-ghost">
                  {c.name || t(chatKindKey(c.jid))}
                </span>
              ))}
            </div>
          </div>
        )}
        {target && labelChats.length === 0 && (
          <p className="text-xs text-base-content/50 mt-1">
            <i className="fa-solid fa-spinner fa-spin" />{" "}
            {t("compose.loadingChats")}
          </p>
        )}
        <div role="alert" className="alert alert-info mt-3 text-xs">
          <i className="fa-solid fa-shield-halved" />
          {t("compose.labelCampaignHint")}
        </div>
      </div>
    );
  }

  return null;
}
