import { useCallback, useState } from "react";
import { api } from "../lib/api.js";

const EMPTY_RESULT = {
  inserted: 0,
  skipped: 0,
  invalidFormat: 0,
  errors: [],
};

/**
 * Importing a spreadsheet of contacts.
 *
 * Two things this does that a plain upload would not:
 *
 * - **The input is cleared in `finally`.** A `<input type="file">` keeps its
 *   value, so choosing the same file twice in a row fires no `change` event at
 *   all — the operator fixes a row, picks the same file again, and nothing
 *   happens. Clearing it on every path, including the failures, is what makes
 *   a retry work.
 * - **Newly imported numbers are validated immediately.** A contact row is not
 *   useful until WhatsApp has confirmed the account exists, and asking the
 *   operator to press "Validate all" straight after an import is asking them
 *   to do the obvious thing by hand.
 *
 * @param {object} params
 * @param {() => Promise<void>} params.reloadContacts
 * @param {(ids: string[]) => Promise<boolean>} params.validateContacts
 * @param {(message: string, tone: string) => void} params.notify
 * @param {(key: string, values?: object) => string} params.t
 */
export default function useContactImport({
  reloadContacts,
  validateContacts,
  notify,
  t,
}) {
  const [uploadResult, setUploadResult] = useState(EMPTY_RESULT);

  /**
   * @param {Event} event the file input's change event
   * @returns {Promise<boolean>} whether the result dialog should open
   */
  const importFile = useCallback(
    async (event) => {
      const file = event.target.files[0];
      if (!file) return false;
      const formData = new FormData();
      formData.append("file", file);
      try {
        notify(t("contacts.uploading"), "info");
        const response = await api("/contacts/upload", {
          method: "POST",
          body: formData,
        });
        const data = await response.json();
        if (!data.success) {
          notify(data.error || t("contacts.uploadFailed"), "error");
          return false;
        }
        setUploadResult(data.data);
        await reloadContacts();
        if (data.data.insertedIds?.length > 0) {
          notify(
            t("contacts.validatingNew", {
              count: data.data.insertedIds.length,
            }),
            "info",
          );
          void validateContacts(data.data.insertedIds);
        }
        return true;
      } catch {
        notify(t("contacts.uploadError"), "error");
        return false;
      } finally {
        event.target.value = "";
      }
    },
    [notify, reloadContacts, t, validateContacts],
  );

  return { uploadResult, importFile };
}
