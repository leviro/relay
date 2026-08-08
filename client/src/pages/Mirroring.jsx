import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * Mirroring rules ("Channel links" in an earlier life), on their own page.
 *
 * The relationship is genuinely many-to-many: one WhatsApp group can feed
 * several Telegram channels, and one Telegram channel can collect several
 * WhatsApp groups. The old form created a single pair at a time, which made
 * every real arrangement a repetitive chore and hid the shape of what was
 * already configured inside a tab on another page.
 *
 * So the create form takes *sets* on both sides and saves the cross-product in
 * one request, and the table is the primary view — every rule, what it mirrors
 * where, whether it is on, and how much it has actually carried.
 */

const DIRECTIONS = ["wa_to_tg", "tg_to_wa", "both"];

/** Which side of a rule each direction feeds, for the arrow in the table. */
const DIRECTION_ICONS = {
  wa_to_tg: "fa-arrow-right",
  tg_to_wa: "fa-arrow-left",
  both: "fa-arrows-left-right",
};

const EMPTY_FORM = {
  whatsapp: [],
  telegram: [],
  direction: "wa_to_tg",
  note: "",
  enabled: true,
};

export default function Mirroring() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { confirm } = useAppDialog();
  const createModal = useRef(null);
  const editModal = useRef(null);
  const detailsModal = useRef(null);

  const [links, setLinks] = useState([]);
  const [waTargets, setWaTargets] = useState([]);
  const [chats, setChats] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [details, setDetails] = useState(null);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/telegram/links");
      setLinks(data.links || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  // Both directories, so the form can offer real names rather than raw ids.
  // A failure on either side is survivable: a rule can still be typed by hand.
  const loadDirectories = useCallback(async () => {
    try {
      const data = await apiJson("/telegram");
      setChats(
        (data.chats || []).map((chat) => ({
          chatId: String(chat.chatId),
          label: chat.title || chat.username || String(chat.chatId),
          type: chat.type,
        })),
      );
    } catch {
      setChats([]);
    }
    try {
      const data = await apiJson("/compose");
      setWaTargets([
        ...(data.contacts || []).map((c) => ({
          jid: c.jid,
          label: c.name || c.notify || c.jid,
          kind: "person",
        })),
        ...(data.groups || []).map((g) => ({
          jid: g.jid,
          label: g.name || g.subject || g.jid,
          kind: "group",
        })),
        ...(data.channels || []).map((c) => ({
          jid: c.jid,
          label: c.name || c.jid,
          kind: "channel",
        })),
      ]);
    } catch {
      setWaTargets([]);
    }
  }, []);

  useEffect(() => {
    load();
    loadDirectories();
  }, [load, loadDirectories]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return links.filter((link) => {
      if (stateFilter === "enabled" && !link.enabled) return false;
      if (stateFilter === "disabled" && link.enabled) return false;
      if (!needle) return true;
      return `${link.waLabel} ${link.waJid} ${link.telegramLabel} ${link.telegramChatId} ${link.note}`
        .toLowerCase()
        .includes(needle);
    });
  }, [links, search, stateFilter]);

  async function saveNew(event) {
    event.preventDefault();
    if (form.whatsapp.length === 0 || form.telegram.length === 0) {
      notify(t("mirroring.needBothSides"), "error");
      return;
    }
    setBusy(true);
    try {
      const response = await api("/telegram/links/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsapp: form.whatsapp.map((jid) => ({
            jid,
            label: waTargets.find((target) => target.jid === jid)?.label,
          })),
          telegram: form.telegram.map((chatId) => {
            const chat = chats.find((entry) => entry.chatId === chatId);
            return { chatId, label: chat?.label, type: chat?.type };
          }),
          direction: form.direction,
          note: form.note,
          enabled: form.enabled,
        }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);

      const created = result.data.links?.length ?? 0;
      const failed = result.data.errors?.length ?? 0;
      notify(
        failed > 0
          ? t("mirroring.savedPartial", { count: created, failed })
          : t("mirroring.savedCount", { count: created }),
        failed > 0 ? "warning" : "success",
      );
      createModal.current?.close();
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function patchLink(link, updates, message) {
    try {
      const response = await api(`/telegram/links/${link.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      if (message) notify(message, "success");
      await load();
      return true;
    } catch (err) {
      notify(err.message, "error");
      return false;
    }
  }

  async function saveEdit(event) {
    event.preventDefault();
    const ok = await patchLink(
      editing,
      {
        direction: editing.direction,
        note: editing.note,
        enabled: editing.enabled,
      },
      t("mirroring.updated"),
    );
    if (ok) editModal.current?.close();
  }

  async function remove(link) {
    const accepted = await confirm({
      title: t("mirroring.deleteTitle"),
      message: t("mirroring.deleteBody", {
        wa: link.waLabel,
        tg: link.telegramLabel,
      }),
      confirmLabel: t("common.delete"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/telegram/links/${link.id}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      notify(t("mirroring.deleted"), "success");
      await load();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  function openDetails(link) {
    setDetails(link);
    detailsModal.current?.showModal();
  }

  function editFromDetails(link) {
    detailsModal.current?.close();
    setEditing({ ...link });
    editModal.current?.showModal();
  }

  async function copyValue(value) {
    try {
      await navigator.clipboard.writeText(value);
      notify(t("mirroring.copied"), "success");
    } catch {
      notify(t("mirroring.copyFailed"), "error");
    }
  }

  const columns = [
    { key: "rule", label: t("mirroring.rule") },
    { key: "shape", label: t("mirroring.shape") },
    { key: "activity", label: t("mirroring.activity") },
    { key: "state", label: t("mirroring.state") },
    { key: "actions", label: "", className: "text-end" },
  ];

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-right-left text-primary" />
              {t("mirroring.title")}
            </h1>
            <p className="mt-1 text-base-content/60">
              {t("mirroring.subtitle")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary w-full gap-2 sm:w-auto"
            onClick={() => {
              setForm(EMPTY_FORM);
              createModal.current?.showModal();
            }}
          >
            <i className="fa-solid fa-plus" />
            {t("mirroring.newLink")}
          </button>
        </div>

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        <div className="card bg-base-100 shadow-xl">
          <div className="card-body">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <input
                type="search"
                className="input input-sm w-full sm:w-64"
                placeholder={t("mirroring.searchPlaceholder")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div role="tablist" className="tabs tabs-box tabs-sm">
                {["all", "enabled", "disabled"].map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={stateFilter === key}
                    className={`tab ${stateFilter === key ? "tab-active" : ""}`}
                    onClick={() => setStateFilter(key)}
                  >
                    {t(`mirroring.filter.${key}`)}
                  </button>
                ))}
              </div>
              <span className="ms-auto text-xs opacity-60">
                {t("mirroring.count", { count: visible.length })}
              </span>
            </div>

            <DataTable
              columns={columns}
              empty={visible.length === 0}
              emptyIcon="fa-link-slash"
              emptyText={
                links.length === 0
                  ? t("mirroring.empty")
                  : t("mirroring.noMatches")
              }
            >
              {visible.map((link) => (
                <tr
                  key={link.id}
                  tabIndex={0}
                  className={`cursor-pointer transition-colors hover:bg-base-200/40 ${link.enabled ? "" : "opacity-60"}`}
                  onClick={(event) => {
                    // The buttons, the toggle and its label keep their own
                    // actions; anywhere else on the row opens the details.
                    if (event.target.closest("button, input, label, a")) return;
                    openDetails(link);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    openDetails(link);
                  }}
                >
                  <td>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <i className="fa-brands fa-whatsapp text-success" />
                          {link.waLabel}
                        </span>
                        {/* Only an identifier a human can use: a person's
                            phone number. A group's or channel's JID is an
                            internal id, so those rows show the name alone —
                            the raw ids live in the details modal. */}
                        {link.waPhone && (
                          <span
                            className="block truncate text-xs opacity-50"
                            dir="ltr"
                          >
                            {link.waPhone}
                          </span>
                        )}
                      </span>
                      <i
                        className={`fa-solid ${DIRECTION_ICONS[link.direction]} shrink-0 text-primary`}
                        title={link.directionLabel}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <i className="fa-brands fa-telegram text-info" />
                          {link.telegramLabel}
                        </span>
                        {link.telegramUsername && (
                          <span
                            className="block truncate text-xs opacity-50"
                            dir="ltr"
                          >
                            {link.telegramUsername}
                          </span>
                        )}
                      </span>
                    </div>
                    {link.note && (
                      <p className="mt-1 truncate text-xs opacity-60">
                        {link.note}
                      </p>
                    )}
                  </td>
                  <td>
                    {/* A mismatched shape is legal but worth a second look: a
                        group feeding a broadcast channel is rarely intended. */}
                    <span
                      className={`badge badge-sm whitespace-nowrap ${link.matchedShape ? "badge-ghost" : "badge-warning badge-outline"}`}
                      title={
                        link.matchedShape
                          ? undefined
                          : t("mirroring.shapeMismatch")
                      }
                    >
                      {t(`chatKind.${link.waKind}`, {
                        defaultValue: link.waKind,
                      })}
                      {" → "}
                      {t(`chatKind.${link.telegramKind}`, {
                        defaultValue: link.telegramKind,
                      })}
                    </span>
                  </td>
                  <td>
                    <div className="text-xs">
                      <div>
                        {t("mirroring.mirrored", { count: link.mirroredCount })}
                      </div>
                      {link.lastMirroredAt && (
                        <div className="opacity-50">
                          {formatDateTime(link.lastMirroredAt)}
                        </div>
                      )}
                    </div>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      className="toggle toggle-sm toggle-success"
                      checked={link.enabled}
                      aria-label={t("mirroring.toggle", { name: link.waLabel })}
                      onChange={() =>
                        patchLink(
                          link,
                          { enabled: !link.enabled },
                          link.enabled
                            ? t("mirroring.disabled")
                            : t("mirroring.enabled"),
                        )
                      }
                    />
                  </td>
                  <td className="text-end">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        aria-label={t("common.edit")}
                        onClick={() => {
                          setEditing({ ...link });
                          editModal.current?.showModal();
                        }}
                      >
                        <i className="fa-solid fa-pen" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs text-error"
                        aria-label={t("common.delete")}
                        onClick={() => remove(link)}
                      >
                        <i className="fa-solid fa-trash" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </div>
      </div>

      <dialog ref={createModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box max-w-2xl">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <i className="fa-solid fa-right-left text-primary" />
            {t("mirroring.newLink")}
          </h3>
          <p className="py-2 text-sm text-base-content/60">
            {t("mirroring.newLinkHint")}
          </p>

          <form onSubmit={saveNew}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SidePicker
                label={t("mirroring.whatsappSide")}
                icon="fa-whatsapp"
                tone="text-success"
                options={waTargets.map((target) => ({
                  value: target.jid,
                  label: target.label,
                  kind: target.kind,
                }))}
                selected={form.whatsapp}
                onChange={(whatsapp) => setForm({ ...form, whatsapp })}
                emptyText={t("mirroring.noWhatsappTargets")}
              />
              <SidePicker
                label={t("mirroring.telegramSide")}
                icon="fa-telegram"
                tone="text-info"
                options={chats.map((chat) => ({
                  value: chat.chatId,
                  label: chat.label,
                  kind: telegramKindOf(chat.type),
                }))}
                selected={form.telegram}
                onChange={(telegram) => setForm({ ...form, telegram })}
                emptyText={t("mirroring.noTelegramChats")}
              />
            </div>

            {/* The cross-product, stated before saving: picking 3 and 4 makes
                twelve rules, which is easy to do by accident. */}
            {form.whatsapp.length > 0 && form.telegram.length > 0 && (
              <div className="alert alert-info mt-4 py-2 text-sm">
                <i className="fa-solid fa-circle-info" />
                <span>
                  {t("mirroring.willCreate", {
                    count: form.whatsapp.length * form.telegram.length,
                  })}
                </span>
              </div>
            )}

            <DirectionField
              value={form.direction}
              onChange={(direction) => setForm({ ...form, direction })}
            />

            <div className="form-control mt-3">
              <label htmlFor="link-note" className="label py-0 text-xs">
                {t("mirroring.note")}
              </label>
              <input
                id="link-note"
                className="input input-sm w-full"
                value={form.note}
                onChange={(event) =>
                  setForm({ ...form, note: event.target.value })
                }
              />
            </div>

            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => createModal.current?.close()}
              >
                {t("common.cancel")}
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                {t("common.save")}
              </button>
            </div>
          </form>
        </div>
        <ModalBackdrop />
      </dialog>

      <dialog ref={editModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <i className="fa-solid fa-pen text-primary" />
            {t("mirroring.editLink")}
          </h3>
          {editing && (
            <form onSubmit={saveEdit}>
              {/* The pair itself is the row's identity — changing it would be a
                  different rule, so it is shown and not edited. */}
              <p className="py-3 text-sm">
                <span className="font-medium">{editing.waLabel}</span>
                <i
                  className={`fa-solid ${DIRECTION_ICONS[editing.direction]} mx-2 text-primary`}
                />
                <span className="font-medium">{editing.telegramLabel}</span>
              </p>

              <DirectionField
                value={editing.direction}
                onChange={(direction) => setEditing({ ...editing, direction })}
              />

              <div className="form-control mt-3">
                <label htmlFor="edit-note" className="label py-0 text-xs">
                  {t("mirroring.note")}
                </label>
                <input
                  id="edit-note"
                  className="input input-sm w-full"
                  value={editing.note}
                  onChange={(event) =>
                    setEditing({ ...editing, note: event.target.value })
                  }
                />
              </div>

              <label className="label mt-3 cursor-pointer justify-start gap-3">
                <input
                  type="checkbox"
                  className="toggle toggle-success"
                  checked={editing.enabled}
                  onChange={(event) =>
                    setEditing({ ...editing, enabled: event.target.checked })
                  }
                />
                <span className="text-sm">{t("mirroring.enabledLabel")}</span>
              </label>

              <div className="modal-action">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => editModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t("common.save")}
                </button>
              </div>
            </form>
          )}
        </div>
        <ModalBackdrop />
      </dialog>
      <dialog ref={detailsModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box max-w-lg">
          {details && (
            <>
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <i className="fa-solid fa-right-left text-primary" />
                {t("mirroring.detailsTitle")}
              </h3>

              <div className="mt-4 space-y-3">
                <section className="rounded-box border border-base-300 p-3">
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <i className="fa-brands fa-whatsapp text-success" />
                    <span className="min-w-0 truncate">{details.waLabel}</span>
                    <span className="badge badge-ghost badge-sm ms-auto">
                      {t(`chatKind.${details.waKind}`, {
                        defaultValue: details.waKind,
                      })}
                    </span>
                  </p>
                  {details.waPhone && (
                    <DetailRow
                      label={t("mirroring.phone")}
                      value={details.waPhone}
                      onCopy={copyValue}
                    />
                  )}
                  <DetailRow
                    label={t("mirroring.technicalId")}
                    value={details.waJid}
                    onCopy={copyValue}
                  />
                </section>

                <p className="text-center text-sm text-primary">
                  <i
                    className={`fa-solid ${DIRECTION_ICONS[details.direction]} me-2`}
                  />
                  {t(`mirroring.directions.${details.direction}`)}
                </p>

                <section className="rounded-box border border-base-300 p-3">
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <i className="fa-brands fa-telegram text-info" />
                    <span className="min-w-0 truncate">
                      {details.telegramLabel}
                    </span>
                    <span className="badge badge-ghost badge-sm ms-auto">
                      {t(`chatKind.${details.telegramKind}`, {
                        defaultValue: details.telegramKind,
                      })}
                    </span>
                  </p>
                  {details.telegramUsername && (
                    <DetailRow
                      label={t("mirroring.username")}
                      value={details.telegramUsername}
                      onCopy={copyValue}
                    />
                  )}
                  <DetailRow
                    label={t("mirroring.technicalId")}
                    value={details.telegramChatId}
                    onCopy={copyValue}
                  />
                </section>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-box bg-base-200/50 p-3 text-sm">
                  <span className="opacity-60">
                    {t("mirroring.stateLabel")}
                  </span>
                  <span>
                    {details.enabled
                      ? t("mirroring.filter.enabled")
                      : t("mirroring.filter.disabled")}
                  </span>
                  <span className="opacity-60">{t("mirroring.activity")}</span>
                  <span>
                    {t("mirroring.mirrored", { count: details.mirroredCount })}
                  </span>
                  <span className="opacity-60">
                    {t("mirroring.lastMirrored")}
                  </span>
                  <span>
                    {details.lastMirroredAt
                      ? formatDateTime(details.lastMirroredAt)
                      : t("mirroring.notYet")}
                  </span>
                  <span className="opacity-60">{t("mirroring.created")}</span>
                  <span>
                    {formatDateTime(details.createdAt)}
                    {details.createdBy ? ` \u2014 ${details.createdBy}` : ""}
                  </span>
                  {details.note && (
                    <>
                      <span className="opacity-60">{t("mirroring.note")}</span>
                      <span className="min-w-0 break-words">
                        {details.note}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="modal-action">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-error gap-2"
                  onClick={() => {
                    detailsModal.current?.close();
                    remove(details);
                  }}
                >
                  <i className="fa-solid fa-trash" />
                  {t("common.delete")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm gap-2"
                  onClick={() => editFromDetails(details)}
                >
                  <i className="fa-solid fa-pen" />
                  {t("common.edit")}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => detailsModal.current?.close()}
                >
                  {t("common.close")}
                </button>
              </div>
            </>
          )}
        </div>
        <ModalBackdrop />
      </dialog>
    </DashboardLayout>
  );
}

/**
 * One labelled identifier with its copy button. The value is LTR always —
 * phone numbers, JIDs and @usernames are unreadable when bidi-reordered.
 *
 * @param {{label: string, value: string, onCopy: (value: string) => void}} props
 */
function DetailRow({ label, value, onCopy }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="w-24 shrink-0 text-xs opacity-60">{label}</span>
      <code className="min-w-0 flex-1 truncate text-xs" dir="ltr">
        {value}
      </code>
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square"
        aria-label={t("common.copy")}
        onClick={() => onCopy(value)}
      >
        <i className="fa-regular fa-copy text-xs" />
      </button>
    </div>
  );
}

/** The three chat kinds a rule can join, in display order. */
const KIND_ORDER = ["person", "group", "channel"];

const KIND_LABEL_KEYS = {
  person: "mirroring.category.contacts",
  group: "mirroring.category.groups",
  channel: "mirroring.category.channels",
};

/**
 * Telegram's chat types folded into the same three categories the WhatsApp
 * side uses. Deliberately the *same* vocabulary on both sides: the picker is
 * two columns of the one form, and "supergroup" vs "group" is a Telegram
 * implementation detail no rule cares about.
 *
 * @param {string} type a TelegramChat `type`
 * @returns {"person"|"group"|"channel"}
 */
function telegramKindOf(type) {
  if (type === "private") return "person";
  if (type === "channel") return "channel";
  return "group";
}

/** @param {{kind?: string}} option */
function kindOf(option) {
  return KIND_ORDER.includes(option.kind) ? option.kind : "person";
}

/**
 * One side of the many-to-many picker: category chips over a searchable list
 * of checkboxes.
 *
 * The categories are Compose's recipient vocabulary reduced to the ones a
 * mirroring rule can actually use — Contacts, Groups, Channels. The other
 * Compose categories (labels, contact groups, status, a typed number) are
 * fan-out sets or one-off addresses, not chats a rule can join, so they are
 * deliberately absent rather than disabled.
 *
 * Checkboxes rather than a multi-select, because the whole point of the page
 * is that several are normal — a control that hides what is already ticked
 * behind a closed dropdown would put the count back out of sight.
 *
 * @param {object} props
 */
function SidePicker({
  label,
  icon,
  tone,
  options,
  selected,
  onChange,
  emptyText,
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const counts = useMemo(() => {
    const map = { all: options.length };
    for (const kind of KIND_ORDER) {
      map[kind] = options.filter((option) => kindOf(option) === kind).length;
    }
    return map;
  }, [options]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options.filter((option) => {
      if (category !== "all" && kindOf(option) !== category) return false;
      if (!needle) return true;
      return `${option.label} ${option.value}`.toLowerCase().includes(needle);
    });
  }, [options, query, category]);

  // The "all" view keeps the kinds apart with headers instead of interleaving
  // a contact between two groups, which is what made the flat list unreadable.
  const groups = useMemo(() => {
    if (category !== "all") return [{ kind: category, items: shown }];
    return KIND_ORDER.map((kind) => ({
      kind,
      items: shown.filter((option) => kindOf(option) === kind),
    })).filter((group) => group.items.length > 0);
  }, [shown, category]);

  function toggle(value) {
    onChange(
      selected.includes(value)
        ? selected.filter((entry) => entry !== value)
        : [...selected, value],
    );
  }

  return (
    <div className="rounded-box border border-base-300 p-3">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <i className={`fa-brands ${icon} ${tone}`} />
        {label}
        {selected.length > 0 && (
          <span className="badge badge-primary badge-sm">
            {formatCount(selected.length)}
          </span>
        )}
      </p>

      {/* Empty categories are hidden, not disabled: a side with no channels
          has nothing to say about channels. */}
      <div className="mb-2 flex flex-wrap gap-1">
        {["all", ...KIND_ORDER]
          .filter((key) => key === "all" || counts[key] > 0)
          .map((key) => (
            <button
              key={key}
              type="button"
              className={`btn btn-xs gap-1 ${category === key ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setCategory(key)}
            >
              {t(
                key === "all" ? "mirroring.category.all" : KIND_LABEL_KEYS[key],
              )}
              <span className="badge badge-xs">{formatCount(counts[key])}</span>
            </button>
          ))}
      </div>

      <input
        type="search"
        className="input input-sm mb-2 w-full"
        placeholder={t("common.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <div className="max-h-52 overflow-y-auto">
        {shown.length === 0 && (
          <p className="px-1 py-6 text-center text-xs opacity-50">
            {options.length === 0 ? emptyText : t("select.noMatches")}
          </p>
        )}
        {groups.map((group) => (
          <div key={group.kind}>
            {category === "all" && (
              <p className="sticky top-0 z-10 bg-base-100 px-1 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide opacity-50">
                {t(KIND_LABEL_KEYS[group.kind])}
              </p>
            )}
            {group.items.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-base-200"
              >
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selected.includes(option.value)}
                  onChange={() => toggle(option.value)}
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {option.label}
                </span>
              </label>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * @param {{value: string, onChange: (value: string) => void}} props
 */
function DirectionField({ value, onChange }) {
  const { t } = useTranslation();
  return (
    <div className="form-control mt-4">
      <span className="label py-0 text-xs">{t("mirroring.direction")}</span>
      <div role="tablist" className="tabs tabs-box tabs-sm mt-1">
        {DIRECTIONS.map((direction) => (
          <button
            key={direction}
            type="button"
            role="tab"
            aria-selected={value === direction}
            className={`tab gap-2 ${value === direction ? "tab-active" : ""}`}
            onClick={() => onChange(direction)}
          >
            <i className={`fa-solid ${DIRECTION_ICONS[direction]}`} />
            {t(`mirroring.directions.${direction}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
