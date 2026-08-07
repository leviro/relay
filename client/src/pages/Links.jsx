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
 * Mirroring rules, on their own page.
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

export default function Links() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { confirm } = useAppDialog();
  const createModal = useRef(null);
  const editModal = useRef(null);

  const [links, setLinks] = useState([]);
  const [waTargets, setWaTargets] = useState([]);
  const [chats, setChats] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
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
      notify(t("links.needBothSides"), "error");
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
          ? t("links.savedPartial", { count: created, failed })
          : t("links.savedCount", { count: created }),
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
      t("links.updated"),
    );
    if (ok) editModal.current?.close();
  }

  async function remove(link) {
    const accepted = await confirm({
      title: t("links.deleteTitle"),
      message: t("links.deleteBody", {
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
      notify(t("links.deleted"), "success");
      await load();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  const columns = [
    { key: "rule", label: t("links.rule") },
    { key: "shape", label: t("links.shape") },
    { key: "activity", label: t("links.activity") },
    { key: "state", label: t("links.state") },
    { key: "actions", label: "", className: "text-end" },
  ];

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-link text-primary" />
              {t("links.title")}
            </h1>
            <p className="mt-1 text-base-content/60">{t("links.subtitle")}</p>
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
            {t("links.newLink")}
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
                placeholder={t("links.searchPlaceholder")}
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
                    {t(`links.filter.${key}`)}
                  </button>
                ))}
              </div>
              <span className="ms-auto text-xs opacity-60">
                {t("links.count", { count: visible.length })}
              </span>
            </div>

            <DataTable
              columns={columns}
              empty={visible.length === 0}
              emptyIcon="fa-link-slash"
              emptyText={
                links.length === 0 ? t("links.empty") : t("links.noMatches")
              }
            >
              {visible.map((link) => (
                <tr key={link.id} className={link.enabled ? "" : "opacity-60"}>
                  <td>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <i className="fa-brands fa-whatsapp text-success" />
                          {link.waLabel}
                        </span>
                        <span
                          className="block truncate text-xs opacity-50"
                          dir="ltr"
                        >
                          {link.waJid}
                        </span>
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
                        <span
                          className="block truncate text-xs opacity-50"
                          dir="ltr"
                        >
                          {link.telegramChatId}
                        </span>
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
                        link.matchedShape ? undefined : t("links.shapeMismatch")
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
                        {t("links.mirrored", { count: link.mirroredCount })}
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
                      aria-label={t("links.toggle", { name: link.waLabel })}
                      onChange={() =>
                        patchLink(
                          link,
                          { enabled: !link.enabled },
                          link.enabled
                            ? t("links.disabled")
                            : t("links.enabled"),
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
            <i className="fa-solid fa-link text-primary" />
            {t("links.newLink")}
          </h3>
          <p className="py-2 text-sm text-base-content/60">
            {t("links.newLinkHint")}
          </p>

          <form onSubmit={saveNew}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SidePicker
                label={t("links.whatsappSide")}
                icon="fa-whatsapp"
                tone="text-success"
                options={waTargets.map((target) => ({
                  value: target.jid,
                  label: target.label,
                }))}
                selected={form.whatsapp}
                onChange={(whatsapp) => setForm({ ...form, whatsapp })}
                emptyText={t("links.noWhatsappTargets")}
              />
              <SidePicker
                label={t("links.telegramSide")}
                icon="fa-telegram"
                tone="text-info"
                options={chats.map((chat) => ({
                  value: chat.chatId,
                  label: chat.label,
                }))}
                selected={form.telegram}
                onChange={(telegram) => setForm({ ...form, telegram })}
                emptyText={t("links.noTelegramChats")}
              />
            </div>

            {/* The cross-product, stated before saving: picking 3 and 4 makes
                twelve rules, which is easy to do by accident. */}
            {form.whatsapp.length > 0 && form.telegram.length > 0 && (
              <div className="alert alert-info mt-4 py-2 text-sm">
                <i className="fa-solid fa-circle-info" />
                <span>
                  {t("links.willCreate", {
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
                {t("links.note")}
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
            {t("links.editLink")}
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
                  {t("links.note")}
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
                <span className="text-sm">{t("links.enabledLabel")}</span>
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
    </DashboardLayout>
  );
}

/**
 * One side of the many-to-many picker: a searchable list of checkboxes.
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

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.value}`.toLowerCase().includes(needle),
    );
  }, [options, query]);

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

      <input
        type="search"
        className="input input-sm mb-2 w-full"
        placeholder={t("common.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <div className="max-h-52 space-y-0.5 overflow-y-auto">
        {shown.length === 0 && (
          <p className="px-1 py-6 text-center text-xs opacity-50">
            {options.length === 0 ? emptyText : t("select.noMatches")}
          </p>
        )}
        {shown.map((option) => (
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
      <span className="label py-0 text-xs">{t("links.direction")}</span>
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
            {t(`links.directions.${direction}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
