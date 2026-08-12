import { useCallback, useEffect, useRef, useState } from "react";
import { useAppDialog } from "../components/AppDialog.jsx";
import ChannelDetailsDialog from "../components/contacts/ChannelDetailsDialog.jsx";
import ChannelGrid from "../components/contacts/ChannelGrid.jsx";
import ContactFormDialog from "../components/contacts/ContactFormDialog.jsx";
import ContactsTable from "../components/contacts/ContactsTable.jsx";
import ContactsToolbar from "../components/contacts/ContactsToolbar.jsx";
import {
  CreateGroupDialog,
  GroupMembersDialog,
} from "../components/contacts/GroupDialogs.jsx";
import GroupSidebar from "../components/contacts/GroupSidebar.jsx";
import {
  ImportResultDialog,
  ImportSchemaDialog,
} from "../components/contacts/ImportDialogs.jsx";
import ValidationBadge from "../components/contacts/ValidationBadge.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import {
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
} from "../components/DetailsModal.jsx";
import Pager from "../components/Pager.jsx";
import { useToast } from "../components/Toast.jsx";
import useContactCrud from "../hooks/useContactCrud.js";
import useContactDirectory from "../hooks/useContactDirectory.js";
import useContactGroups from "../hooks/useContactGroups.js";
import useContactImport from "../hooks/useContactImport.js";
import useContactValidation from "../hooks/useContactValidation.js";
import { api } from "../lib/api.js";
import { contactId, contactPhone } from "../lib/contactIdentity.js";
import { formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import usePagedList from "../lib/usePagedList.js";

/**
 * Contacts is a coordinator.
 *
 * Five domains — the directory and its socket, contact CRUD, validation,
 * groups and membership, and the spreadsheet import — each owning its own
 * state, plus the search box, which is genuinely page-level: it narrows the
 * table and nothing else.
 *
 * What stays here is what belongs to no domain: which tab is showing, which
 * dialog is open, and the two places a domain's result has to open one. Dialog
 * refs deliberately do **not** move into the hooks — a hook that reaches for a
 * `<dialog>` is a hook that can only be used on this page, and the three that
 * matter (create, import, members) are exactly the ones whose "and then show
 * the result" step is a page decision rather than a domain one.
 */
export default function Contacts() {
  const { t } = useTranslation();
  const { confirm } = useAppDialog();
  const { notify } = useToast();

  const contactModal = useRef(null);
  const groupModal = useRef(null);
  const membersModal = useRef(null);
  const editModal = useRef(null);
  const uploadResultModal = useRef(null);
  const importSchemaModal = useRef(null);
  const channelModal = useRef(null);
  const contactDetailsModal = useRef(null);

  const [curTab, setCurTab] = useState("contacts");
  const [search, setSearch] = useState("");
  const [selectedChannel, setSelectedChannel] = useState(null);
  const [contactDetails, setContactDetails] = useState(null);

  const directory = useContactDirectory({ t, notify });
  const {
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
  } = directory;

  // Signing out empties the channel list, so a details dialog left open would
  // describe a channel that is no longer there.
  useEffect(() => {
    if (!loggedOutAt) return;
    setSelectedChannel(null);
    channelModal.current?.close();
  }, [loggedOutAt]);

  const {
    newContact,
    setNewContact,
    resetNewContact,
    creating: creatingContact,
    createContact,
    editForm,
    setEditForm,
    editContact,
    updating,
    updateContact,
    deleteContact,
  } = useContactCrud({ setContacts, confirm, notify, t });

  // A validation run is reported three ways at once — on mount, over the
  // socket, and by polling while active — because a socket event only reaches
  // a browser connected when it was published. See the hook.
  const {
    validating,
    setValidating,
    validatingId,
    setValidatingId,
    progress: validationProgress,
    setProgress: setValidationProgress,
    validateContacts: triggerValidation,
  } = useContactValidation({
    reloadContacts: loadContacts,
    onContactValidated: useCallback(
      (id, validated) => {
        setContacts((current) =>
          current.map((c) => (contactId(c) === id ? { ...c, validated } : c)),
        );
      },
      [setContacts],
    ),
    notify,
    t,
  });

  const contactGroups = useContactGroups({
    contacts,
    setGroups,
    confirm,
    notify,
    t,
  });
  const { selectedGroup, selectedGroupMemberIds } = contactGroups;

  const { uploadResult, importFile } = useContactImport({
    reloadContacts: loadContacts,
    validateContacts: triggerValidation,
    notify,
    t,
  });

  /**
   * The rows on screen: the search, and the selected group.
   *
   * The group half was missing entirely. Picking a group in the sidebar set
   * `selectedGroup`, which was read by nothing except the highlight class — so
   * the control sat beside "All Contacts", showed a member count, lit up when
   * clicked, and left the list exactly as it was. An operator reads that as an
   * empty group or a broken filter; there is no way to read it as "this is not
   * a filter".
   */
  const visibleContacts = contacts.filter((contact) => {
    if (search) {
      const q = search.toLowerCase();
      const matches =
        contact.name.toLowerCase().includes(q) ||
        contactPhone(contact).includes(q);
      if (!matches) return false;
    }
    if (!selectedGroup) return true;
    return selectedGroupMemberIds.has(contactId(contact));
  });

  /**
   * Channels narrowed by the same box that narrows contacts.
   *
   * One search field serves both halves, so it has to be applied to both — a
   * box that visibly does nothing on one tab is worse than no box at all.
   */
  const visibleChannels = channels.filter((channel) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (channel.name || "").toLowerCase().includes(q) ||
      (channel.description || "").toLowerCase().includes(q)
    );
  });

  // A page each, over the already-filtered lists. An address book of two
  // thousand rendered every one of them into a single scroll.
  const contactPage = usePagedList(visibleContacts, 25);
  const channelPage = usePagedList(visibleChannels, 12);

  async function handleCreateContact(event) {
    event.preventDefault();
    const created = await createContact();
    if (!created) return;
    contactModal.current?.close();
    // A new number is validated straight away: the row is useless until
    // WhatsApp has confirmed the account exists.
    void triggerValidation([contactId(created)]);
  }

  async function handleUpdateContact(event) {
    event.preventDefault();
    if (await updateContact()) editModal.current?.close();
  }

  function openEditModal(contact) {
    editContact(contact);
    editModal.current?.showModal();
  }

  /**
   * "Validate every unvalidated contact."
   *
   * The optimistic `active: true` matters: the run happens on the worker and
   * the first progress event is a round trip away, so without it the button
   * re-enables for a moment and reads as having done nothing.
   */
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
              aria-label={t("common.dismissError")}
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-6">
          <GroupSidebar
            groups={groups}
            contactCount={contacts.length}
            selectedGroup={selectedGroup}
            onSelect={contactGroups.setSelectedGroup}
            onCreate={() => {
              contactGroups.setNewGroupName("");
              groupModal.current?.showModal();
            }}
            onManageMembers={(id) => {
              membersModal.current?.showModal();
              void contactGroups.openGroupMembers(id);
            }}
            onDelete={contactGroups.deleteGroup}
          />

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

                  <ContactsToolbar
                    tab={curTab}
                    // Selecting "Channels" also loads them, so this is not a
                    // plain setter.
                    onTabChange={(key) => {
                      setCurTab(key);
                      if (key === "channels") void fetchChannels();
                    }}
                    search={search}
                    onSearchChange={setSearch}
                    onImportFile={async (event) => {
                      if (await importFile(event))
                        uploadResultModal.current?.showModal();
                    }}
                    onShowFormat={() => importSchemaModal.current?.showModal()}
                    onValidateAll={validateAll}
                    onAddContact={() => {
                      resetNewContact();
                      contactModal.current?.showModal();
                    }}
                    validating={validating}
                    progress={validationProgress}
                  />

                  {curTab === "contacts" && (
                    <ContactsTable
                      contacts={contactPage.visible}
                      searching={Boolean(search)}
                      validatingId={validatingId}
                      onOpenDetails={(contact) => {
                        setContactDetails(contact);
                        contactDetailsModal.current?.showModal();
                      }}
                      onValidate={validateSingle}
                      onEdit={openEditModal}
                      onDelete={deleteContact}
                    />
                  )}
                  {curTab === "contacts" && (
                    <Pager {...contactPage} onChange={contactPage.setPage} />
                  )}

                  {curTab === "channels" && (
                    <ChannelGrid
                      channels={channelPage.visible}
                      loading={loadingChannels}
                      onSelect={(channel) => {
                        setSelectedChannel(channel);
                        channelModal.current?.showModal();
                      }}
                    />
                  )}
                  {curTab === "channels" && !loadingChannels && (
                    <Pager {...channelPage} onChange={channelPage.setPage} />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <ContactFormDialog
          modalRef={contactModal}
          idPrefix="new-contact"
          title={t("contacts.addNew")}
          icon="fa-user-plus text-primary"
          value={newContact}
          onChange={setNewContact}
          onSubmit={handleCreateContact}
          busy={creatingContact}
          submitLabel={t("contacts.saveContact")}
          busyLabel={t("contacts.creating")}
          closeLabel={t("contacts.closeForm")}
        />

        <ContactFormDialog
          modalRef={editModal}
          idPrefix="edit-contact"
          title={t("contacts.editContact")}
          icon="fa-user-pen text-warning"
          value={editForm}
          onChange={setEditForm}
          onSubmit={handleUpdateContact}
          busy={updating}
          submitLabel={t("common.saveChanges")}
          busyLabel={t("common.saving")}
          submitClassName="btn-warning"
          closeLabel={t("contacts.closeEditor")}
        />

        <CreateGroupDialog
          modalRef={groupModal}
          value={contactGroups.newGroupName}
          onChange={contactGroups.setNewGroupName}
          onCreate={async () => {
            if (await contactGroups.createGroup()) groupModal.current?.close();
          }}
        />

        <GroupMembersDialog
          modalRef={membersModal}
          available={contactGroups.availableContacts()}
          members={contactGroups.currentGroupMembers}
          search={contactGroups.memberSearch}
          onSearchChange={contactGroups.setMemberSearch}
          onAdd={contactGroups.addMember}
          onRemove={contactGroups.removeMember}
        />

        <ImportResultDialog
          modalRef={uploadResultModal}
          result={uploadResult}
        />
        <ImportSchemaDialog modalRef={importSchemaModal} />

        <ChannelDetailsDialog
          modalRef={channelModal}
          channel={selectedChannel}
          notify={notify}
        />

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
