import { useCallback, useState } from "react";
import { api } from "../lib/api.js";

/** The page's own id helper, kept here so the hook is self-contained. */
const idOf = (contact) => contact.id;
const phoneOf = (contact) => contact.phone_number || contact.phoneNumber || "";

const EMPTY_CONTACT = { name: "", phone_number: "", notes: "" };

/**
 * Creating, editing and deleting one contact.
 *
 * Three requests that share a shape — post, read the envelope, update the list
 * in place, report either way — and were three near-identical forty-line
 * functions interleaved with the group management, the import and the
 * validation run.
 *
 * The list is updated from the **server's** object, never from the form. The
 * server assigns the id and normalises the number, so a row built from what
 * was typed shows the operator their own spelling until the next reload, and
 * has no id to validate against.
 *
 * @param {object} options
 * @param {(updater: Function) => void} options.setContacts
 * @param {(options: object) => Promise<boolean>} options.confirm
 * @param {(message: string, tone: string) => void} options.notify
 * @param {(key: string, values?: object) => string} options.t
 */
export function useContactCrud({ setContacts, confirm, notify, t }) {
  const [newContact, setNewContact] = useState(EMPTY_CONTACT);
  const [creating, setCreating] = useState(false);
  const [editForm, setEditForm] = useState({ ...EMPTY_CONTACT, id: null });
  const [updating, setUpdating] = useState(false);

  const resetNewContact = useCallback(() => setNewContact(EMPTY_CONTACT), []);

  const editContact = useCallback((contact) => {
    setEditForm({
      id: idOf(contact),
      name: contact.name,
      phone_number: phoneOf(contact),
      notes: contact.notes || "",
    });
  }, []);

  /**
   * @returns {Promise<object|null>} the created contact, or null on failure
   */
  const createContact = useCallback(async () => {
    if (!newContact.name || !newContact.phone_number) {
      notify(t("contacts.nameAndPhoneRequired"), "error");
      return null;
    }
    setCreating(true);
    try {
      const response = await api("/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newContact),
      });
      const data = await response.json();
      if (!data.success) {
        notify(data.error || t("contacts.createFailed"), "error");
        return null;
      }
      setContacts((current) => [data.data, ...current]);
      notify(t("contacts.created"), "success");
      return data.data;
    } catch {
      notify(t("contacts.createError"), "error");
      return null;
    } finally {
      setCreating(false);
    }
  }, [newContact, setContacts, notify, t]);

  /** @returns {Promise<boolean>} whether the update landed */
  const updateContact = useCallback(async () => {
    if (updating) return false;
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
      if (!data.success) {
        notify(data.error || t("contacts.updateFailed"), "error");
        return false;
      }
      setContacts((current) =>
        current.map((c) =>
          idOf(c) === editForm.id ? { ...c, ...data.data } : c,
        ),
      );
      notify(t("contacts.updated"), "success");
      return true;
    } catch {
      notify(t("contacts.updateError"), "error");
      return false;
    } finally {
      setUpdating(false);
    }
  }, [editForm, updating, setContacts, notify, t]);

  const deleteContact = useCallback(
    async (id) => {
      // Asked first, always: a delete is not undoable and the rows are one
      // click apart.
      const accepted = await confirm({
        title: t("contacts.deleteTitle"),
        message: t("contacts.deleteBody"),
        confirmLabel: t("contacts.deleteConfirm"),
        tone: "danger",
      });
      if (!accepted) return false;
      try {
        const response = await api(`/contacts/${id}`, { method: "DELETE" });
        if (!response.ok) {
          notify(t("contacts.deleteFailed"), "error");
          return false;
        }
        setContacts((current) => current.filter((c) => idOf(c) !== id));
        notify(t("contacts.deleted"), "success");
        return true;
      } catch {
        notify(t("contacts.deleteError"), "error");
        return false;
      }
    },
    [confirm, setContacts, notify, t],
  );

  return {
    newContact,
    setNewContact,
    resetNewContact,
    creating,
    createContact,
    editForm,
    setEditForm,
    editContact,
    updating,
    updateContact,
    deleteContact,
  };
}

export default useContactCrud;
