import { useCallback, useEffect, useState } from "react";
import { api, apiJson } from "../lib/api.js";
import { contactId } from "../lib/contactIdentity.js";

/**
 * Local contact groups: creating them, deleting them, and who is in one.
 *
 * There are **two** notions of "the members of a group" here and they are
 * deliberately separate pieces of state:
 *
 * - `selectedGroupMemberIds` belongs to the sidebar filter — which rows the
 *   list shows.
 * - `currentGroupMembers` belongs to the management dialog — which contacts
 *   are being added and removed.
 *
 * Sharing one would mean that opening the dialog for group B, while the list
 * is filtered by group A, silently re-filters the list underneath the
 * operator. They are the same data about different groups at the same moment,
 * which is exactly when one variable is wrong.
 *
 * Membership changes are **optimistic and reverted on failure**: adding a
 * contact to a group is a click in a two-pane dialog, and waiting for a round
 * trip before the name moves makes the pane feel broken. The rollback restores
 * the exact row rather than re-fetching, so a failure does not also lose an
 * unrelated change made a second earlier.
 *
 * @param {object} params
 * @param {object[]} params.contacts
 * @param {(updater: Function) => void} params.setGroups
 * @param {(options: object) => Promise<boolean>} params.confirm
 * @param {(message: string, tone: string) => void} params.notify
 * @param {(key: string, values?: object) => string} params.t
 */
export default function useContactGroups({
  contacts,
  setGroups,
  confirm,
  notify,
  t,
}) {
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState(
    () => new Set(),
  );

  const [newGroupName, setNewGroupName] = useState("");
  const [currentGroupId, setCurrentGroupId] = useState(null);
  const [currentGroupMembers, setCurrentGroupMembers] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");

  /**
   * The ids in the sidebar-selected group, for the list filter.
   *
   * A contact DTO carries no group membership (see `dto/contact.js`), so they
   * come from the group's own members endpoint — the same one the management
   * dialog uses.
   */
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

  const createGroup = useCallback(async () => {
    if (!newGroupName) return false;
    try {
      const response = await api("/contacts/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName }),
      });
      const data = await response.json();
      if (data.success) {
        setGroups((current) => [...current, data.data]);
        notify(t("contacts.groupCreated"), "success");
        return true;
      }
      notify(data.error, "error");
    } catch {
      notify(t("contacts.groupCreateError"), "error");
    }
    return false;
  }, [newGroupName, notify, setGroups, t]);

  const deleteGroup = useCallback(
    async (id) => {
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
          // Deleting the group the list is filtered by would otherwise leave an
          // empty list with no visible filter to clear.
          setSelectedGroup((current) => (current === id ? null : current));
          notify(t("contacts.groupDeleted"), "success");
        }
      } catch {
        notify(t("contacts.groupDeleteError"), "error");
      }
    },
    [confirm, notify, setGroups, t],
  );

  const openGroupMembers = useCallback(
    async (groupId) => {
      setCurrentGroupId(groupId);
      setCurrentGroupMembers([]);
      try {
        const data = await apiJson(`/contacts/groups/${groupId}/members`);
        setCurrentGroupMembers(data.members || []);
      } catch (err) {
        notify(err.message || t("contacts.membersLoadFailed"), "error");
      }
    },
    [notify, t],
  );

  /** Contacts not already in the open group, narrowed by the dialog's search. */
  const availableContacts = useCallback(
    () =>
      contacts.filter((c) => {
        const isMember = currentGroupMembers.some(
          (m) => contactId(m) === contactId(c),
        );
        const matchesSearch =
          !memberSearch ||
          c.name.toLowerCase().includes(memberSearch.toLowerCase());
        return !isMember && matchesSearch;
      }),
    [contacts, currentGroupMembers, memberSearch],
  );

  const addMember = useCallback(
    async (cId) => {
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
    },
    [contacts, currentGroupId, notify, t],
  );

  const removeMember = useCallback(
    async (cId) => {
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
    },
    [currentGroupId, currentGroupMembers, notify, t],
  );

  return {
    selectedGroup,
    setSelectedGroup,
    selectedGroupMemberIds,
    newGroupName,
    setNewGroupName,
    createGroup,
    deleteGroup,
    currentGroupMembers,
    memberSearch,
    setMemberSearch,
    openGroupMembers,
    availableContacts,
    addMember,
    removeMember,
  };
}
