import { useCallback, useEffect, useRef, useState } from "react";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { useToast } from "../components/Toast.jsx";
import WhatsAppAvatar from "../components/WhatsAppAvatar.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import socket from "../lib/socket.js";

/**
 * The import schema, kept in step with `extractContactFromRow` in
 * src/services/fileParser.js — that function is what actually decides which
 * header names are recognised, so anything listed here has to exist there.
 */
const CONTACT_IMPORT_COLUMNS = [
  {
    name: "name",
    required: true,
    // The aliases are the literal header strings the parser matches, so they
    // are data, not copy — including the Arabic ones, which the parser has
    // always accepted.
    aliases: ["full name", "fullname", "contact name", "الاسم", "اسم"],
    rulesKey: "contacts.importRuleName",
  },
  {
    name: "phone",
    required: true,
    aliases: ["phone number", "mobile", "tel", "telephone", "رقم الهاتف"],
    rulesKey: "contacts.importRulePhone",
  },
  {
    name: "notes",
    required: false,
    aliases: ["note", "comments", "ملاحظات"],
    rulesKey: "contacts.importRuleNotes",
  },
];

const CONTACT_IMPORT_EXAMPLE = `name,phone,notes
Ahmed Ali,+201012345678,VIP customer
Sara Mohamed,+201098765432,`;

function contactId(contact) {
  return contact.id;
}
function contactPhone(contact) {
  return contact.phone_number || contact.phoneNumber || "";
}

function normalizeChannels(channels) {
  return channels.map((channel) => ({
    ...channel,
    subscriberCount: channel.subscriberCount ?? channel.subscriber_count ?? 0,
    isVerified: channel.isVerified ?? channel.is_verified ?? false,
    inviteCode: channel.inviteCode ?? channel.invite_code ?? null,
    isMuted: channel.isMuted ?? channel.is_muted ?? false,
    createdAt: channel.createdAt ?? channel.created_at ?? null,
    // The API sends a URL to the cached avatar route rather than an inlined
    // base64 image, so the channel list payload stays small.
    avatarUrl: channel.avatarUrl ?? channel.image ?? null,
  }));
}

function ValidationBadge({ validated }) {
  const { t } = useTranslation();

  if (validated === 1) {
    return (
      <span className="badge badge-success gap-1">
        <i className="fa-brands fa-whatsapp text-xs" />
        {t("contacts.onWhatsApp")}
      </span>
    );
  }
  if (validated === 2) {
    return (
      <span className="badge badge-warning gap-1">
        <i className="fa-solid fa-user-slash text-xs" />
        {t("contacts.notOnWhatsApp")}
      </span>
    );
  }
  if (validated === 3) {
    return (
      <span className="badge badge-error gap-1">
        <i className="fa-solid fa-triangle-exclamation text-xs" />
        {t("contacts.invalidNumber")}
      </span>
    );
  }
  return (
    <span className="badge badge-ghost gap-1">
      <i className="fa-solid fa-circle-question text-xs" />
      {t("contacts.notValidated")}
    </span>
  );
}

export default function Contacts() {
  const { t } = useTranslation();
  const contactModal = useRef(null);
  const groupModal = useRef(null);
  const membersModal = useRef(null);
  const editModal = useRef(null);
  const uploadResultModal = useRef(null);
  const importSchemaModal = useRef(null);
  const channelModal = useRef(null);
  const contactDetailsModal = useRef(null);

  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [channels, setChannels] = useState([]);
  const [curTab, setCurTab] = useState("contacts");
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedGroup, setSelectedGroup] = useState(null);
  const { confirm } = useAppDialog();
  const { notify } = useToast();
  const [error, setError] = useState(null);

  const [newContact, setNewContact] = useState({
    name: "",
    phone_number: "",
    notes: "",
  });
  const [creatingContact, setCreatingContact] = useState(false);

  const [editForm, setEditForm] = useState({
    id: null,
    name: "",
    phone_number: "",
    notes: "",
  });
  const [updating, setUpdating] = useState(false);

  const [newGroupName, setNewGroupName] = useState("");

  const [currentGroupId, setCurrentGroupId] = useState(null);
  const [currentGroupMembers, setCurrentGroupMembers] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");

  const [selectedChannel, setSelectedChannel] = useState(null);
  const [contactDetails, setContactDetails] = useState(null);

  const [validating, setValidating] = useState(false);
  const [validatingId, setValidatingId] = useState(null);
  const [validationProgress, setValidationProgress] = useState({
    current: 0,
    total: 0,
    active: false,
  });

  const [uploadResult, setUploadResult] = useState({
    inserted: 0,
    skipped: 0,
    invalidFormat: 0,
    errors: [],
  });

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

  const handleValidationEvent = useCallback(
    ({ event: evt, data } = {}) => {
      if (!evt || !data) return;
      if (evt === "contact_validated") {
        setContacts((current) =>
          current.map((c) =>
            contactId(c) === data.id ? { ...c, validated: data.validated } : c,
          ),
        );
        setValidatingId((current) => (current === data.id ? null : current));
      } else if (evt === "validation_started") {
        setValidationProgress({ current: 0, total: data.total, active: true });
      } else if (evt === "validation_progress") {
        setValidationProgress((p) => ({ ...p, current: data.current }));
      } else if (evt === "validation_complete") {
        setValidationProgress((p) => ({ ...p, active: false }));
        setValidatingId(null);
        // The per-contact events already patched the rows, but only the ones
        // that arrived while this page was listening. Re-reading the list is
        // one request and makes the table match the database whatever the
        // socket did — which is what "I have to refresh to see the result"
        // was really about.
        loadContacts();
        notify(
          t("contacts.validationSummary", {
            onWhatsApp: formatCount(data.onWhatsApp),
            notFound: formatCount(data.notOnWhatsApp),
          }),
          "success",
        );
      } else if (evt === "validation_error" && !data.willRetry) {
        setValidationProgress((p) => ({ ...p, active: false }));
        setValidatingId(null);
        loadContacts();
        notify(data.message || t("contacts.validationFailed"), "error");
      }
    },
    [loadContacts, notify, t],
  );

  /**
   * The run's state, from the server rather than from events.
   *
   * Socket events only reach a page that is connected at that moment. Asking
   * on mount is what makes a run survive a reload or a navigation, and polling
   * while one is active is what makes the result appear even if the socket
   * dropped silently — the case the operator hit.
   */
  const syncValidationStatus = useCallback(async () => {
    try {
      const status = await apiJson("/contacts/validation-status");
      setValidationProgress((current) => {
        const wasActive = current.active;
        if (status.active) {
          return {
            active: true,
            current: status.current || current.current,
            total: status.total || current.total,
          };
        }
        // Finished while nobody was listening: reconcile the table once.
        if (wasActive) {
          loadContacts();
          setValidatingId(null);
        }
        return { ...current, active: false };
      });
    } catch {
      // A failed poll is not worth a toast; the next one may well work.
    }
  }, [loadContacts]);

  useEffect(() => {
    syncValidationStatus();
  }, [syncValidationStatus]);

  useEffect(() => {
    if (!validationProgress.active) return undefined;
    const timer = window.setInterval(syncValidationStatus, 4000);
    return () => window.clearInterval(timer);
  }, [validationProgress.active, syncValidationStatus]);

  useEffect(() => {
    socket.connect();
    socket.on("wa:contact:validation", handleValidationEvent);
    const onSession = (data) => {
      if (data?.status === "logged_out") {
        setChannels([]);
        setSelectedChannel(null);
        channelModal.current?.close();
      }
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
      socket.off("wa:contact:validation", handleValidationEvent);
      socket.off("wa:session", onSession);
      socket.off("wa:sync:progress", onSync);
    };
  }, [handleValidationEvent]);

  async function triggerValidation(contactIds) {
    setValidationProgress({
      current: 0,
      total: contactIds.length,
      active: true,
    });
    try {
      const response = await api("/contacts/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactIds }),
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(data.error || t("contacts.validationFailed"));
      return true;
    } catch (validationError) {
      setValidationProgress((current) => ({ ...current, active: false }));
      notify(validationError.message || t("contacts.validationError"), "error");
      return false;
    }
  }

  function filterContact(contact) {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      contact.name.toLowerCase().includes(q) ||
      contactPhone(contact).includes(q)
    );
  }

  function openContactModal() {
    setNewContact({ name: "", phone_number: "", notes: "" });
    contactModal.current?.showModal();
  }

  async function createContact(event) {
    event.preventDefault();
    if (!newContact.name || !newContact.phone_number) {
      notify(t("contacts.nameAndPhoneRequired"), "error");
      return;
    }
    setCreatingContact(true);
    try {
      const response = await api("/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newContact),
      });
      const data = await response.json();
      if (data.success) {
        setContacts((current) => [data.data, ...current]);
        contactModal.current?.close();
        notify(t("contacts.created"), "success");
        void triggerValidation([contactId(data.data)]);
      } else {
        notify(data.error || t("contacts.createFailed"), "error");
      }
    } catch {
      notify(t("contacts.createError"), "error");
    } finally {
      setCreatingContact(false);
    }
  }

  async function fetchChannels() {
    setCurTab("channels");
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
  }

  async function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    try {
      notify(t("contacts.uploading"), "info");
      const response = await api("/contacts/upload", {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (data.success) {
        setUploadResult(data.data);
        await loadContacts();
        uploadResultModal.current?.showModal();
        if (data.data.insertedIds?.length > 0) {
          notify(
            t("contacts.validatingNew", {
              count: data.data.insertedIds.length,
            }),
            "info",
          );
          void triggerValidation(data.data.insertedIds);
        }
      } else {
        notify(data.error || t("contacts.uploadFailed"), "error");
      }
    } catch {
      notify(t("contacts.uploadError"), "error");
    } finally {
      event.target.value = "";
    }
  }

  async function validateAll() {
    if (validating) return;
    setValidating(true);
    setValidationProgress((current) => ({
      ...current,
      current: 0,
      active: true,
    }));
    try {
      notify(t("contacts.validating"), "info");
      const response = await api("/contacts/validate-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (data.success) {
        if (data.data.total === 0) {
          setValidationProgress((current) => ({ ...current, active: false }));
          notify(t("contacts.allValidated"), "info");
        } else {
          notify(
            t("contacts.queuedForValidation", { count: data.data.total }),
            "info",
          );
        }
      } else {
        setValidationProgress((current) => ({ ...current, active: false }));
        notify(data.error || t("contacts.validationFailed"), "error");
      }
    } catch {
      setValidationProgress((current) => ({ ...current, active: false }));
      notify(t("contacts.validationError"), "error");
    } finally {
      setValidating(false);
    }
  }

  async function validateSingle(id) {
    if (validatingId === id) return;
    setValidatingId(id);
    const queued = await triggerValidation([id]);
    if (!queued) setValidatingId(null);
  }

  function openContactDetails(contact) {
    setContactDetails(contact);
    contactDetailsModal.current?.showModal();
  }

  function openEditModal(contact) {
    setEditForm({
      id: contactId(contact),
      name: contact.name,
      phone_number: contactPhone(contact),
      notes: contact.notes || "",
    });
    editModal.current?.showModal();
  }

  async function updateContact(event) {
    event.preventDefault();
    if (updating) return;
    setUpdating(true);
    try {
      const response = await api(`/contacts/${editForm.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name,
          phone_number: editForm.phone_number,
          notes: editForm.notes,
        }),
      });
      const data = await response.json();
      if (data.success) {
        setContacts((current) =>
          current.map((c) =>
            contactId(c) === editForm.id ? { ...c, ...data.data } : c,
          ),
        );
        notify(t("contacts.updated"), "success");
        editModal.current?.close();
      } else {
        notify(data.error || t("contacts.updateFailed"), "error");
      }
    } catch {
      notify(t("contacts.updateError"), "error");
    } finally {
      setUpdating(false);
    }
  }

  async function deleteContact(id) {
    const accepted = await confirm({
      title: t("contacts.deleteTitle"),
      message: t("contacts.deleteBody"),
      confirmLabel: t("contacts.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/contacts/${id}`, { method: "DELETE" });
      if (response.ok) {
        setContacts((current) => current.filter((c) => contactId(c) !== id));
        notify(t("contacts.deleted"), "success");
      } else {
        notify(t("contacts.deleteFailed"), "error");
      }
    } catch {
      notify(t("contacts.deleteError"), "error");
    }
  }

  async function createGroup() {
    if (!newGroupName) return;
    try {
      const response = await api("/contacts/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName }),
      });
      const data = await response.json();
      if (data.success) {
        setGroups((current) => [...current, data.data]);
        groupModal.current?.close();
        notify(t("contacts.groupCreated"), "success");
      } else {
        notify(data.error, "error");
      }
    } catch {
      notify(t("contacts.groupCreateError"), "error");
    }
  }

  async function deleteGroup(id) {
    const accepted = await confirm({
      title: t("contacts.deleteGroupTitle"),
      message: t("contacts.deleteGroupBody"),
      confirmLabel: t("contacts.deleteGroupConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/contacts/groups/${id}`, {
        method: "DELETE",
      });
      if (response.ok) {
        setGroups((current) => current.filter((g) => g.id !== id));
        if (selectedGroup === id) setSelectedGroup(null);
        notify(t("contacts.groupDeleted"), "success");
      }
    } catch {
      notify(t("contacts.groupDeleteError"), "error");
    }
  }

  /**
   * The ids in the sidebar-selected group, for the list filter above.
   *
   * Kept apart from `currentGroupMembers`, which belongs to the management
   * dialog: opening that dialog for one group while the list is filtered by
   * another would otherwise silently re-filter the list underneath the
   * operator.
   */
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState(
    () => new Set(),
  );

  useEffect(() => {
    if (!selectedGroup) {
      setSelectedGroupMemberIds(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson(`/contacts/groups/${selectedGroup}/members`);
        if (cancelled) return;
        setSelectedGroupMemberIds(
          new Set((data.members || []).map((member) => contactId(member))),
        );
      } catch {
        // An unreadable group shows nothing rather than silently showing
        // everything, which would look like the filter had been cleared.
        if (!cancelled) setSelectedGroupMemberIds(new Set());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedGroup]);

  async function manageGroupMembers(groupId) {
    setCurrentGroupId(groupId);
    setCurrentGroupMembers([]);
    membersModal.current?.showModal();
    try {
      const data = await apiJson(`/contacts/groups/${groupId}/members`);
      setCurrentGroupMembers(data.members || []);
    } catch (err) {
      notify(err.message || t("contacts.membersLoadFailed"), "error");
    }
  }

  function availableContacts() {
    return contacts.filter((c) => {
      const isMember = currentGroupMembers.some(
        (m) => contactId(m) === contactId(c),
      );
      const matchesSearch =
        !memberSearch ||
        c.name.toLowerCase().includes(memberSearch.toLowerCase());
      return !isMember && matchesSearch;
    });
  }

  async function addMember(cId) {
    const contact = contacts.find((c) => contactId(c) === cId);
    setCurrentGroupMembers((current) => [...current, contact]);
    try {
      await api(`/contacts/groups/${currentGroupId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactIds: [cId] }),
      });
      notify(t("contacts.memberAdded"), "success");
    } catch {
      notify(t("contacts.memberAddFailed"), "error");
      setCurrentGroupMembers((current) =>
        current.filter((m) => contactId(m) !== cId),
      );
    }
  }

  async function removeMember(cId) {
    const member = currentGroupMembers.find((m) => contactId(m) === cId);
    setCurrentGroupMembers((current) =>
      current.filter((m) => contactId(m) !== cId),
    );
    try {
      await api(`/contacts/groups/${currentGroupId}/members/${cId}`, {
        method: "DELETE",
      });
      notify(t("contacts.memberRemoved"), "info");
    } catch {
      notify(t("contacts.memberRemoveFailed"), "error");
      setCurrentGroupMembers((current) => [...current, member]);
    }
  }

  /**
   * The rows on screen: the search, and the selected group.
   *
   * The group half was missing entirely. Picking a group in the sidebar set
   * `selectedGroup`, which was read by nothing except the highlight class — so
   * the control sat beside "All Contacts", showed a member count, lit up when
   * clicked, and left the list exactly as it was. An operator reads that as an
   * empty group or a broken filter; there is no way to read it as "this is not
   * a filter".
   *
   * A contact DTO carries no group membership (see `dto/contact.js`), so the
   * ids come from the group's own members endpoint — the same one the
   * management dialog uses.
   */
  const visibleContacts = contacts.filter((contact) => {
    if (!filterContact(contact)) return false;
    if (!selectedGroup) return true;
    return selectedGroupMemberIds.has(contactId(contact));
  });

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-6">
          <div className="w-full xl:w-1/4 space-y-4">
            <div className="card bg-base-100 shadow-xl animate-fade-in-up">
              <div className="card-body p-4">
                <div className="flex justify-between items-center mb-4">
                  <h2 className="card-title text-lg gap-2">
                    <i className="fa-solid fa-folder text-primary" />
                    {t("campaign.groups")}
                  </h2>
                  <button
                    type="button"
                    className="btn btn-sm btn-circle btn-ghost"
                    onClick={() => {
                      setNewGroupName("");
                      groupModal.current?.showModal();
                    }}
                  >
                    <i className="fa-solid fa-plus" />
                  </button>
                </div>

                {/* `flex-nowrap` is load-bearing: daisyUI's `.menu` is
                    `flex-flow: column wrap`, and a wrapping column's single
                    flex line takes the width of its widest item — so one long
                    group name pushed the whole list past the page and no
                    `min-w-0`/`truncate` below could resolve against it. The
                    sidebar's nav menu carries the same class for the same
                    reason. */}
                <ul className="menu w-full min-w-0 flex-nowrap gap-2 rounded-box bg-base-200">
                  <li className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedGroup(null)}
                      className={`gap-2 ${selectedGroup === null ? "menu-active" : ""}`}
                    >
                      <i className="fa-solid fa-users" />
                      <span className="flex-1">{t("contacts.all")}</span>
                      <span className="badge badge-sm">
                        {formatCount(contacts.length)}
                      </span>
                    </button>
                  </li>
                  {groups.map((group) => (
                    <li key={group.id} className="min-w-0 ps-6">
                      <div
                        className={`relative flex w-full min-w-0 items-center gap-2 ${selectedGroup === group.id ? "menu-active" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedGroup(group.id)}
                          className="flex min-w-0 flex-1 items-center gap-2"
                        >
                          <i className="fa-solid fa-folder-open" />
                          <span className="flex-1 truncate">{group.name}</span>
                          <span className="badge badge-sm">
                            {formatCount(group.member_count)}
                          </span>
                        </button>
                        <ActionMenu
                          label={t("contacts.groupActions", {
                            name: group.name,
                          })}
                          align="left"
                          buttonClassName="btn btn-ghost btn-xs btn-circle"
                          menuClassName="w-44"
                        >
                          <li>
                            <button
                              type="button"
                              onClick={() => manageGroupMembers(group.id)}
                              className="text-info gap-2"
                            >
                              <i className="fa-solid fa-users-gear" />
                              {t("contacts.manageMembers")}
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              onClick={() => deleteGroup(group.id)}
                              className="text-error gap-2"
                            >
                              <i className="fa-solid fa-trash" />
                              {t("common.delete")}
                            </button>
                          </li>
                        </ActionMenu>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          <div className="w-full xl:w-3/4">
            <div className="card bg-base-100 shadow-xl animate-fade-in-up">
              <div className="card-body">
                <div className="flex flex-col w-full justify-between items-center gap-4 mb-6">
                  <div>
                    <h2 className="card-title text-2xl gap-2">
                      <i
                        className={`fa-solid ${curTab === "contacts" ? "fa-address-book text-primary" : "fa-bullhorn text-secondary"}`}
                      />
                      <span>
                        {curTab === "contacts"
                          ? t("nav.contacts")
                          : t("campaign.channels")}
                      </span>
                    </h2>
                  </div>

                  <div className="flex flex-col gap-4 w-full items-center">
                    <ScrollTabs
                      ariaLabel={t("nav.contacts")}
                      value={curTab}
                      // Selecting "Channels" also loads them, so this is not a
                      // plain setter.
                      onChange={(key) =>
                        key === "channels" ? fetchChannels() : setCurTab(key)
                      }
                      items={[
                        {
                          value: "contacts",
                          label: t("nav.contacts"),
                          icon: "fa-address-book",
                        },
                        {
                          value: "channels",
                          label: t("campaign.channels"),
                          icon: "fa-bullhorn",
                        },
                      ]}
                    />
                    {curTab === "contacts" && (
                      <div className="flex flex-col gap-2 flex-wrap justify-end w-full">
                        <div className="form-control w-full sm:w-auto relative">
                          <i className="fa-solid fa-magnifying-glass absolute start-3 top-1/2 -translate-y-1/2 text-base-content/50" />
                          <input
                            autoComplete="off"
                            type="text"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={t("contacts.searchPlaceholder")}
                            className="input  w-full ps-10"
                          />
                        </div>
                        <div className="flex flex-wrap items-stretch gap-2">
                          <ActionMenu
                            label={t("contacts.import")}
                            icon="fa-file-import"
                            align="top"
                            showLabel
                            containerClassName="flex-1 basis-0 min-w-[9rem]"
                            buttonClassName="btn btn-outline gap-2 w-full"
                            menuClassName="w-60"
                          >
                            <li>
                              <label className="gap-2 cursor-pointer">
                                <i className="fa-solid fa-file-csv text-success" />
                                {t("contacts.uploadFile")}
                                <input
                                  type="file"
                                  accept=".csv,.xlsx"
                                  className="hidden"
                                  onChange={handleFileUpload}
                                />
                              </label>
                            </li>
                            <li>
                              <a
                                href="/templates/contacts-template.csv"
                                download
                                className="gap-2"
                              >
                                <i className="fa-solid fa-download text-info" />
                                {t("contacts.downloadTemplate")}
                              </a>
                            </li>
                            <li>
                              <button
                                type="button"
                                className="gap-2"
                                onClick={() =>
                                  importSchemaModal.current?.showModal()
                                }
                              >
                                <i className="fa-solid fa-table-list text-warning" />
                                {t("contacts.fileFormat")}
                              </button>
                            </li>
                          </ActionMenu>
                          <button
                            type="button"
                            className="btn btn-outline btn-info gap-2 flex-1 basis-0 min-w-[9rem]"
                            onClick={validateAll}
                            disabled={validating || validationProgress.active}
                          >
                            <i
                              className={`fa-solid fa-check-double ${validating || validationProgress.active ? "animate-spin" : ""}`}
                            />
                            <span>
                              {validating || validationProgress.active
                                ? t("contacts.validating")
                                : t("contacts.validateAll")}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary gap-2 flex-1 basis-0 min-w-[9rem]"
                            onClick={openContactModal}
                          >
                            <i className="fa-solid fa-plus" />
                            <span>{t("contacts.add")}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {validationProgress.active && (
                    <div className="w-full mb-4">
                      <div className="flex items-center gap-3 p-3 bg-info/10 rounded-lg">
                        <span className="loading loading-spinner loading-sm text-info" />
                        <div className="flex-1">
                          <div className="flex justify-between text-sm mb-1">
                            <span className="font-medium">
                              {t("contacts.validating")}
                            </span>
                            <span dir="ltr">
                              {formatCount(validationProgress.current)}/
                              {formatCount(validationProgress.total)}
                            </span>
                          </div>
                          <progress
                            className="progress progress-info w-full"
                            value={validationProgress.current}
                            max={validationProgress.total}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {curTab === "contacts" && (
                    <DataTable
                      columns={[
                        t("common.name"),
                        t("contacts.phone"),
                        {
                          label: t("common.status"),
                          className: "hidden sm:table-cell",
                        },
                        {
                          label: t("contacts.notes"),
                          className: "hidden md:table-cell",
                        },
                        { label: t("common.actions"), className: "text-end" },
                      ]}
                      empty={visibleContacts.length === 0}
                      emptyIcon="fa-user-plus"
                      emptyText={
                        search ? t("contacts.noMatches") : t("contacts.empty")
                      }
                      containerClassName="overflow-x-auto w-full"
                      tableClassName="table table-zebra w-full"
                    >
                      {visibleContacts.map((contact) => (
                        <tr
                          key={contactId(contact)}
                          className={`hover ${CLICKABLE_ROW_CLASS}`}
                          {...rowClickProps(() => openContactDetails(contact))}
                        >
                          <td className="font-bold flex items-center gap-2 max-w-[180px] truncate">
                            <div className="avatar placeholder">
                              <div className="bg-primary text-primary-content rounded-full w-8 flex items-center justify-center">
                                <span className="text-xs">
                                  {contact.name.charAt(0).toUpperCase()}
                                </span>
                              </div>
                            </div>
                            {contact.name}
                          </td>
                          <td className="font-mono text-sm">
                            {contactPhone(contact)}
                          </td>
                          <td className="hidden sm:table-cell max-w-[180px] truncate">
                            <ValidationBadge validated={contact.validated} />
                          </td>
                          <td className="text-sm hidden md:table-cell max-w-[250px] truncate">
                            {contact.notes || "-"}
                          </td>
                          <td className="text-end">
                            <div className="flex gap-1 justify-end">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-square text-info"
                                onClick={() =>
                                  validateSingle(contactId(contact))
                                }
                                disabled={validatingId === contactId(contact)}
                                title={t("contacts.validateOne")}
                              >
                                <i
                                  className={`fa-solid fa-circle-check ${validatingId === contactId(contact) ? "animate-spin" : ""}`}
                                />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-square text-warning"
                                onClick={() => openEditModal(contact)}
                                title={t("contacts.editContact")}
                              >
                                <i className="fa-solid fa-pen" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-square text-error"
                                onClick={() =>
                                  deleteContact(contactId(contact))
                                }
                                title={t("contacts.deleteContact")}
                              >
                                <i className="fa-solid fa-trash" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  )}

                  {curTab === "channels" && (
                    <div className="w-full">
                      {loadingChannels ? (
                        <div className="p-8 text-center text-base-content/50">
                          <span className="loading loading-spinner loading-lg" />
                          <p className="mt-2">
                            {t("contacts.loadingChannels")}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {channels.map((channel) => (
                              <div
                                role="button"
                                tabIndex={0}
                                onKeyDown={(event) => {
                                  if (
                                    event.key === "Enter" ||
                                    event.key === " "
                                  ) {
                                    event.preventDefault();
                                    event.currentTarget.click();
                                  }
                                }}
                                key={channel.jid}
                                className="card bg-base-200 hover:bg-base-300 transition-colors cursor-pointer border border-base-content/5"
                                onClick={() => {
                                  setSelectedChannel(channel);
                                  channelModal.current?.showModal();
                                }}
                              >
                                <div className="card-body p-4 flex-row gap-4 items-center">
                                  <WhatsAppAvatar
                                    image={channel.avatarUrl}
                                    name={channel.name}
                                    connected
                                    className="size-12 text-xl"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <h3 className="font-bold text-lg truncate">
                                        {channel.name}
                                      </h3>
                                      {channel.isVerified && (
                                        <i className="fa-solid fa-circle-check text-success text-xs" />
                                      )}
                                    </div>
                                    <div className="flex gap-2 text-xs opacity-70">
                                      <span className="badge badge-sm badge-outline">
                                        {t(`channelRole.${channel.role}`, {
                                          defaultValue: channel.role,
                                        })}
                                      </span>
                                      {channel.subscriberCount > 0 && (
                                        <span>
                                          {t("contacts.subsShort", {
                                            count: channel.subscriberCount,
                                          })}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div>
                                    <i className="fa-solid fa-chevron-right opacity-30" />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                          {channels.length === 0 && (
                            <div className="text-center py-12 opacity-50">
                              <i className="fa-solid fa-bullhorn text-4xl mb-4 opacity-30 block" />
                              {t("contacts.noChannels")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <dialog
          ref={contactModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-user-plus text-primary" />
              {t("contacts.addNew")}
            </h3>
            <form onSubmit={createContact} className="space-y-4">
              <div className="form-control">
                <label htmlFor="field-7" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-user text-base-content/50" />
                    Name
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="field-7"
                  type="text"
                  value={newContact.name}
                  onChange={(event) =>
                    setNewContact({ ...newContact, name: event.target.value })
                  }
                  className="input  w-full"
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field-6" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-phone text-base-content/50" />
                    {t("contacts.phoneWithCode")}
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="field-6"
                  type="text"
                  value={newContact.phone_number}
                  onChange={(event) =>
                    setNewContact({
                      ...newContact,
                      phone_number: event.target.value,
                    })
                  }
                  className="input  w-full"
                  placeholder={t("contacts.phonePlaceholder")}
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field-5" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-sticky-note text-base-content/50" />
                    {t("contacts.notes")}
                  </span>
                </label>
                <textarea
                  id="field-5"
                  value={newContact.notes}
                  onChange={(event) =>
                    setNewContact({ ...newContact, notes: event.target.value })
                  }
                  className="textarea  h-24"
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => contactModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary gap-2"
                  disabled={creatingContact}
                >
                  <i
                    className={`fa-solid ${creatingContact ? "fa-spinner animate-spin" : "fa-check"}`}
                  />
                  <span>
                    {creatingContact
                      ? t("contacts.creating")
                      : t("contacts.saveContact")}
                  </span>
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={contactModal}
            label={t("contacts.closeForm")}
          />
        </dialog>

        <dialog ref={groupModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-folder-plus text-primary" />
              {t("contacts.createGroup")}
            </h3>
            <div className="form-control w-full">
              <label htmlFor="field-4" className="label">
                <span className=" flex items-center gap-2">
                  <i className="fa-solid fa-tag text-base-content/50" />
                  {t("contacts.groupName")}
                </span>
              </label>
              <input
                autoComplete="off"
                id="field-4"
                type="text"
                value={newGroupName}
                onChange={(event) => setNewGroupName(event.target.value)}
                className="input  w-full"
              />
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => groupModal.current?.close()}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="btn btn-primary gap-2"
                onClick={createGroup}
              >
                <i className="fa-solid fa-check" />
                {t("common.create")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={groupModal}
            label={t("contacts.closeGroupForm")}
          />
        </dialog>

        <dialog
          ref={membersModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box w-11/12 max-w-3xl">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-users-gear text-primary" />
              {t("contacts.manageGroupMembers")}
            </h3>
            <div className="flex gap-4 h-96">
              <div className="flex-1 flex flex-col border rounded-lg p-2">
                <h4 className="font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2">
                  <i className="fa-solid fa-users" />
                  {t("contacts.availableContacts")}
                </h4>
                <input
                  autoComplete="off"
                  type="text"
                  value={memberSearch}
                  onChange={(event) => setMemberSearch(event.target.value)}
                  placeholder={t("select.searchPlaceholder")}
                  className="input input-sm  mb-2 w-full"
                />
                <div className="overflow-y-auto flex-1 space-y-1">
                  {availableContacts().map((contact) => (
                    <div
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.currentTarget.click();
                        }
                      }}
                      key={contactId(contact)}
                      className="flex justify-between items-center p-2 hover:bg-base-200 rounded cursor-pointer group"
                      onClick={() => addMember(contactId(contact))}
                    >
                      <span className="text-sm">{contact.name}</span>
                      <span className="btn btn-xs btn-ghost btn-circle text-success opacity-0 group-hover:opacity-100">
                        <i className="fa-solid fa-plus" />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex-1 flex flex-col border rounded-lg p-2 bg-base-200/50">
                <h4 className="font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2">
                  <i className="fa-solid fa-user-group" />
                  {t("contacts.currentMembers")}
                </h4>
                <div className="overflow-y-auto flex-1 space-y-1">
                  {currentGroupMembers.map((member) => (
                    <div
                      key={contactId(member)}
                      className="flex justify-between items-center p-2 bg-base-100 rounded shadow-sm"
                    >
                      <span className="text-sm">{member.name}</span>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost btn-circle text-error"
                        onClick={() => removeMember(contactId(member))}
                      >
                        <i className="fa-solid fa-xmark" />
                      </button>
                    </div>
                  ))}
                  {currentGroupMembers.length === 0 && (
                    <div className="text-center text-xs opacity-50 mt-10">
                      <i className="fa-solid fa-users-slash text-2xl mb-2 opacity-30 block" />
                      {t("contacts.noMembers")}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => membersModal.current?.close()}
              >
                {t("common.done")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={membersModal}
            label={t("contacts.closeMembers")}
          />
        </dialog>

        <dialog ref={editModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-user-pen text-warning" />
              {t("contacts.editContact")}
            </h3>
            <form onSubmit={updateContact} className="space-y-4">
              <div className="form-control">
                <label htmlFor="field-3" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-user text-base-content/50" />
                    Name
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="field-3"
                  type="text"
                  value={editForm.name}
                  onChange={(event) =>
                    setEditForm({ ...editForm, name: event.target.value })
                  }
                  className="input  w-full"
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field-2" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-phone text-base-content/50" />
                    {t("contacts.phoneWithCode")}
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="field-2"
                  type="text"
                  value={editForm.phone_number}
                  onChange={(event) =>
                    setEditForm({
                      ...editForm,
                      phone_number: event.target.value,
                    })
                  }
                  className="input  w-full"
                  placeholder={t("contacts.phonePlaceholder")}
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-sticky-note text-base-content/50" />
                    {t("contacts.notes")}
                  </span>
                </label>
                <textarea
                  id="field"
                  value={editForm.notes}
                  onChange={(event) =>
                    setEditForm({ ...editForm, notes: event.target.value })
                  }
                  className="textarea  h-24"
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => editModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-warning gap-2"
                  disabled={updating}
                >
                  <i
                    className={`fa-solid fa-check ${updating ? "animate-spin" : ""}`}
                  />
                  <span>
                    {updating ? t("common.saving") : t("common.saveChanges")}
                  </span>
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={editModal}
            label={t("contacts.closeEditor")}
          />
        </dialog>

        <dialog
          ref={uploadResultModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-file-import text-success" />
              {t("contacts.importResults")}
            </h3>
            <div className="space-y-3">
              <div className="stats stats-vertical w-full shadow">
                <div className="stat">
                  <div className="stat-title">{t("contacts.inserted")}</div>
                  <div className="stat-value text-success">
                    {formatCount(uploadResult.inserted)}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-title">{t("contacts.skipped")}</div>
                  <div className="stat-value text-warning">
                    {formatCount(uploadResult.skipped)}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-title">
                    {t("contacts.invalidFormat")}
                  </div>
                  <div className="stat-value text-error">
                    {formatCount(uploadResult.invalidFormat)}
                  </div>
                </div>
              </div>
              {uploadResult.errors?.length > 0 && (
                <div className="alert alert-warning">
                  <div>
                    <h4 className="font-bold">{t("contacts.errors")}</h4>
                    <ul className="text-xs mt-1 list-disc list-inside">
                      {uploadResult.errors.slice(0, 5).map((err) => (
                        <li
                          key={`${err.row || err.name || "error"}-${err.reason || err.error || "unknown"}`}
                        >
                          {err.name
                            ? `${err.name}: ${err.error}`
                            : t("contacts.rowError", {
                                row: err.row,
                                reason: err.reason,
                              })}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  uploadResultModal.current?.close();
                }}
              >
                {t("common.done")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={uploadResultModal}
            label={t("contacts.closeResults")}
          />
        </dialog>

        <dialog
          ref={importSchemaModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box max-w-2xl">
            <h3 className="mb-1 flex items-center gap-2 text-lg font-bold">
              <i className="fa-solid fa-table-list text-warning" />
              {t("contacts.importFormat")}
            </h3>
            <p className="mb-4 text-sm text-base-content/70">
              {t("contacts.importFormatHint")}
            </p>

            <div className="overflow-x-auto rounded-box border border-base-300">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>{t("contacts.column")}</th>
                    <th>{t("common.required")}</th>
                    <th>{t("contacts.alsoAccepted")}</th>
                    <th>{t("contacts.rules")}</th>
                  </tr>
                </thead>
                <tbody>
                  {CONTACT_IMPORT_COLUMNS.map((column) => (
                    <tr key={column.name}>
                      <td className="font-mono font-semibold">{column.name}</td>
                      <td>
                        {column.required ? (
                          <span className="badge badge-error badge-sm">
                            {t("common.required")}
                          </span>
                        ) : (
                          <span className="badge badge-ghost badge-sm">
                            {t("contacts.optional")}
                          </span>
                        )}
                      </td>
                      <td className="text-xs">
                        {column.aliases.map((alias) => (
                          <code
                            key={alias}
                            className="me-1 inline-block rounded bg-base-200 px-1"
                          >
                            {alias}
                          </code>
                        ))}
                      </td>
                      <td className="text-xs text-base-content/70">
                        {t(column.rulesKey)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4">
              <p className="mb-1 text-sm font-medium">
                {t("contacts.example")}
              </p>
              <pre className="overflow-x-auto rounded-box bg-base-200 p-3 font-mono text-xs">
                {CONTACT_IMPORT_EXAMPLE}
              </pre>
            </div>

            <ul className="mt-4 space-y-1.5 text-xs text-base-content/70">
              <li className="flex gap-2">
                <i className="fa-solid fa-circle-info mt-0.5 text-info" />
                {t("contacts.importNoteCountry")}
              </li>
              <li className="flex gap-2">
                <i className="fa-solid fa-circle-info mt-0.5 text-info" />
                {t("contacts.importNoteSkipped")}
              </li>
              <li className="flex gap-2">
                <i className="fa-solid fa-circle-info mt-0.5 text-info" />
                {t("contacts.importNoteDuplicate")}
              </li>
            </ul>

            <div className="modal-action">
              <a
                href="/templates/contacts-template.csv"
                download
                className="btn btn-outline gap-2"
              >
                <i className="fa-solid fa-download" />
                {t("contacts.downloadTemplate")}
              </a>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => importSchemaModal.current?.close()}
              >
                {t("pwa.gotIt")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={importSchemaModal}
            label={t("contacts.closeFormatHelp")}
          />
        </dialog>

        <dialog
          ref={channelModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box max-w-lg">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-bullhorn text-primary" />
              {t("contacts.channelDetails")}
            </h3>
            {selectedChannel && (
              <div className="py-2 space-y-4">
                <div className="flex items-center gap-4 p-4 bg-base-200 rounded-lg">
                  <WhatsAppAvatar
                    image={selectedChannel.avatarUrl}
                    name={selectedChannel.name}
                    connected
                    className="size-16 text-2xl"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-xl">
                        {selectedChannel.name}
                      </h3>
                      {selectedChannel.isVerified && (
                        <i className="fa-solid fa-circle-check text-success" />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <span className="badge badge-primary">
                        {t(`channelRole.${selectedChannel.role}`, {
                          defaultValue: selectedChannel.role,
                        })}
                      </span>
                      {selectedChannel.subscriberCount > 0 && (
                        <span className="badge badge-ghost">
                          {t("contacts.subscribers", {
                            count: selectedChannel.subscriberCount,
                          })}
                        </span>
                      )}
                      {selectedChannel.isMuted && (
                        <span className="badge badge-warning gap-1">
                          <i className="fa-solid fa-bell-slash text-xs" />
                          {t("contacts.muted")}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {selectedChannel.description && (
                  <div className="p-3 bg-base-200 rounded-lg">
                    <div className="text-xs uppercase opacity-50 mb-2">
                      {t("contacts.description")}
                    </div>
                    <p className="text-sm whitespace-pre-wrap">
                      {selectedChannel.description}
                    </p>
                  </div>
                )}
                <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
                  <i className="fa-solid fa-fingerprint text-info" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs uppercase opacity-50">
                      {t("contacts.channelId")}
                    </div>
                    {/* Truncated, not wrapped: the JID is an 18-digit id plus a
                        suffix, and letting it wrap to three lines pushed the
                        rest of the dialog down for a value nobody reads by eye.
                        The copy button hands over the whole thing. */}
                    <span
                      className="block truncate font-mono text-sm"
                      dir="ltr"
                      title={selectedChannel.jid}
                    >
                      {selectedChannel.jid}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost btn-square"
                    aria-label={t("contacts.copyChannelId")}
                    title={t("contacts.copyChannelId")}
                    onClick={() => {
                      navigator.clipboard.writeText(selectedChannel.jid);
                      notify(t("contacts.idCopied"), "success");
                    }}
                  >
                    <i className="fa-solid fa-copy" />
                  </button>
                </div>
                {selectedChannel.inviteCode && (
                  <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
                    <i className="fa-solid fa-link text-success" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs uppercase opacity-50">
                        {t("contacts.inviteLink")}
                      </div>
                      <a
                        href={`https://whatsapp.com/channel/${selectedChannel.inviteCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="link link-primary text-sm break-all"
                      >
                        {`whatsapp.com/channel/${selectedChannel.inviteCode}`}
                      </a>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-square"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          `https://whatsapp.com/channel/${selectedChannel.inviteCode}`,
                        );
                        notify(t("contacts.linkCopied"), "success");
                      }}
                    >
                      <i className="fa-solid fa-copy" />
                    </button>
                  </div>
                )}
                {selectedChannel.createdAt && (
                  <div className="flex items-center gap-3 p-3 bg-base-200 rounded-lg">
                    <i className="fa-solid fa-calendar-plus text-warning" />
                    <div>
                      <div className="text-xs uppercase opacity-50">
                        {t("contacts.addedToDb")}
                      </div>
                      <span className="text-sm">
                        {formatDateTime(selectedChannel.createdAt)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="modal-action">
              {selectedChannel?.inviteCode && (
                <a
                  href={`https://whatsapp.com/channel/${selectedChannel.inviteCode}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-success gap-2"
                >
                  <i className="fa-brands fa-whatsapp" />
                  {t("contacts.openInWhatsApp")}
                </a>
              )}
              <button
                type="button"
                className="btn btn-ghost gap-2"
                onClick={() => channelModal.current?.close()}
              >
                <i className="fa-solid fa-xmark" />
                {t("common.close")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={channelModal}
            label={t("contacts.closeChannelDetails")}
          />
        </dialog>

        <DetailsDialog
          modalRef={contactDetailsModal}
          title={t("contacts.detailsTitle")}
          icon="fa-address-book"
          actions={
            contactDetails && (
              <button
                type="button"
                className="btn btn-ghost btn-sm gap-2"
                onClick={() => {
                  contactDetailsModal.current?.close();
                  openEditModal(contactDetails);
                }}
              >
                <i className="fa-solid fa-pen" />
                {t("common.edit")}
              </button>
            )
          }
        >
          {contactDetails && (
            <>
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="min-w-0 truncate">{contactDetails.name}</span>
                <span className="ms-auto">
                  <ValidationBadge validated={contactDetails.validated} />
                </span>
              </p>

              <DetailRow
                label={t("contacts.phone")}
                value={contactPhone(contactDetails)}
              />

              <DetailText
                label={t("contacts.notes")}
                value={contactDetails.notes}
              />

              <DetailFacts
                items={[
                  {
                    label: t("details.created"),
                    value: contactDetails.created_at
                      ? formatDateTime(contactDetails.created_at)
                      : null,
                  },
                  {
                    label: t("details.updated"),
                    value: contactDetails.updatedAt
                      ? formatDateTime(contactDetails.updatedAt)
                      : null,
                  },
                ]}
              />
            </>
          )}
        </DetailsDialog>
      </div>
    </DashboardLayout>
  );
}
