import { useCallback, useEffect, useState } from "react";
import { api, apiJson } from "../lib/api.js";
import { contactId } from "../lib/contactIdentity.js";

/**
 * Whether a mutation actually happened.
 *
 * Both halves are needed. The status alone misses a 200 carrying
 * `{success: false}`, which is a shape this app's controllers do not currently
 * emit but which every `sendError` path is one edit away from; the envelope
 * alone misses a 500 whose body is a proxy's HTML, or nothing at all.
 *
 * An unreadable body over a 2xx counts as a failure on purpose: "we cannot
 * tell" and "it worked" are different statements, and only one of them is safe
 * to show an operator who is about to stop watching.
 *
 * @param {Response} response
 * @returns {Promise<boolean>}
 */
async function succeeded(response) {
  if (!response.ok) return false;
  // 204 has no body by definition, so `.json()` would throw on a success.
  if (response.status === 204) return true;
  try {
    const data = await response.json();
    return data?.success !== false;
  } catch {
    return false;
  }
}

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
        } else {
          // The `if` was alone: a refused delete removed nothing and said
          // nothing, so the operator confirmed a destructive action and got
          // silence back. The group is still there, and now they have to guess
          // whether the click registered.
          notify(t("contacts.groupDeleteError"), "error");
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

  /**
   * Both membership changes now ask whether the request actually succeeded.
   *
   * `api()` is `fetch`: it resolves with the `Response` for a 400 and for a
   * 500, and rejects only when the request never completed. So a `try` around
   * it caught a dropped connection and nothing else — these two functions
   * moved the contact, announced "Member added", and left the pane disagreeing
   * with the server for **every rejected request**. The operator's next reload
   * silently undid a change they had been told was saved, which is the worst
   * shape this bug could take: it is invisible when it happens and
   * unexplainable afterwards.
   *
   * Nothing else about the optimistic behaviour changes — the row still moves
   * on click, because waiting for a round trip in a two-pane picker makes it
   * feel broken. What changes is that the rollback is now reachable.
   */
  const addMember = useCallback(
    async (cId) => {
      const contact = contacts.find((c) => contactId(c) === cId);
      // No contact, nothing to show. `[...current, undefined]` used to put a
      // blank row in the pane that renders as nothing and cannot be removed,
      // because every lookup that could remove it goes through `contactId`.
      if (!contact) {
        notify(t("contacts.memberAddFailed"), "error");
        return;
      }
      // Guarded against a double-click: adding the same contact twice would
      // leave a duplicate behind after the rollback removed one of them.
      setCurrentGroupMembers((current) =>
        current.some((m) => contactId(m) === cId)
          ? current
          : [...current, contact],
      );
      try {
        const response = await api(
          `/contacts/groups/${currentGroupId}/members`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contactIds: [cId] }),
          },
        );
        if (!(await succeeded(response))) throw new Error("refused");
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
      const index = currentGroupMembers.findIndex((m) => contactId(m) === cId);
      // Already gone. There is nothing to remove, and nothing to put back if
      // the request fails — restoring `undefined` would be worse than the
      // no-op this is.
      if (index === -1) return;
      const member = currentGroupMembers[index];

      setCurrentGroupMembers((current) =>
        current.filter((m) => contactId(m) !== cId),
      );
      try {
        const response = await api(
          `/contacts/groups/${currentGroupId}/members/${cId}`,
          { method: "DELETE" },
        );
        if (!(await succeeded(response))) throw new Error("refused");
        notify(t("contacts.memberRemoved"), "info");
      } catch {
        notify(t("contacts.memberRemoveFailed"), "error");
        setCurrentGroupMembers((current) => {
          // Whatever else happened while the request was in flight, the member
          // appears once. Appending unconditionally duplicates them if the
          // list was reloaded underneath us.
          if (current.some((m) => contactId(m) === cId)) return current;
          const restored = [...current];
          // Back where they were, not at the end: this pane is a list the
          // operator is reading, and a failed removal that also reorders it
          // looks like a second thing went wrong.
          restored.splice(Math.min(index, restored.length), 0, member);
          return restored;
        });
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
