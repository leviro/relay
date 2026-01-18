/**
 * Contacts Manager Alpine.js Component
 * Manages contacts, groups, channels, and related operations
 */

// Helper function to get CSRF token
function getCsrfToken() {
  // Try to get from meta tag first
  const metaTag = document.querySelector('meta[name="csrf-token"]');
  if (metaTag) {
    return metaTag.getAttribute("content");
  }
  // Fallback to hidden input
  const input = document.querySelector('input[name="_csrf"]');
  return input ? input.value : null;
}

// Helper function to create headers with CSRF token
function getHeaders(includeContentType = true) {
  const headers = {};
  const token = getCsrfToken();
  if (token) {
    headers["X-CSRF-Token"] = token;
  }
  if (includeContentType) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

document.addEventListener("alpine:init", () => {
  const serverContacts = JSON.parse(
    document.getElementById("server-contacts").textContent,
  );

  Alpine.data("contactsManager", () => ({
    search: "",
    selectedGroup: null,
    contacts: serverContacts,
    channels: [],
    curTab: "contacts", // 'contacts' or 'channels'
    loadingChannels: false,
    newGroupName: "",
    memberSearch: "",
    currentGroupId: null,
    currentGroupMembers: [],
    selectedChannel: null,

    // State for edit/validate/upload
    validating: false,
    validatingId: null,
    updating: false,
    editForm: { id: null, name: "", phone_number: "", notes: "" },
    uploadResult: { inserted: 0, skipped: 0, invalidFormat: 0, errors: [] },

    // WebSocket and validation progress
    ws: null,
    validationProgress: { current: 0, total: 0, active: false },

    // New contact form state
    newContact: { name: "", phone_number: "", notes: "" },
    creatingContact: false,

    init() {
      this.connectWebSocket();
    },

    connectWebSocket() {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      this.ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      this.ws.onmessage = (event) => {
        const { event: evt, data } = JSON.parse(event.data);
        this.handleWebSocketEvent(evt, data);
      };

      this.ws.onclose = () => {
        // Reconnect after 3 seconds
        setTimeout(() => this.connectWebSocket(), 3000);
      };
    },

    handleWebSocketEvent(evt, data) {
      switch (evt) {
        case "contact_validated":
          this.updateContactValidation(data.id, data.validated);
          break;
        case "validation_started":
          this.validationProgress = {
            current: 0,
            total: data.total,
            active: true,
          };
          break;
        case "validation_progress":
          this.validationProgress.current = data.current;
          break;
        case "validation_complete":
          this.validationProgress.active = false;
          showToast(
            `Validated: ${data.onWhatsApp} on WhatsApp, ${data.notOnWhatsApp} not found`,
            "success",
          );
          break;
      }
    },

    updateContactValidation(id, validated) {
      // Update the contact in our local array
      const contact = this.contacts.find((c) => c.id === id);
      if (contact) {
        contact.validated = validated;
      }
      // Also update the DOM badge directly for server-rendered rows
      const row = document.querySelector(`tr[data-contact-id="${id}"]`);
      if (row) {
        const badgeCell = row.querySelector("td:nth-child(3)");
        if (badgeCell) {
          badgeCell.innerHTML = this.getValidationBadgeHtml(validated);
        }
      }
    },

    getValidationBadgeHtml(validated) {
      if (validated === 1) {
        return `<span class="badge badge-success gap-1">
          <i class="fa-brands fa-whatsapp text-xs"></i>
          On WhatsApp
        </span>`;
      } else if (validated === 2) {
        return `<span class="badge badge-warning gap-1">
          <i class="fa-solid fa-user-slash text-xs"></i>
          Not on WhatsApp
        </span>`;
      } else if (validated === 3) {
        return `<span class="badge badge-error gap-1">
          <i class="fa-solid fa-triangle-exclamation text-xs"></i>
          Invalid Number
        </span>`;
      } else {
        return `<span class="badge badge-ghost gap-1">
          <i class="fa-solid fa-circle-question text-xs"></i>
          Not Validated
        </span>`;
      }
    },

    triggerValidation(contactIds) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        showToast("WebSocket not connected", "error");
        return;
      }
      this.ws.send(
        JSON.stringify({
          event: "validate_contacts",
          data: { contactIds },
        }),
      );
    },

    getTimeGreeting() {
      const hour = new Date().getHours();
      if (hour < 12) return "Good morning";
      if (hour < 18) return "Good afternoon";
      return "Good evening";
    },

    openContactModal() {
      this.newContact = { name: "", phone_number: "", notes: "" };
      document.getElementById("contact_modal").showModal();
    },

    async createContact() {
      if (!this.newContact.name || !this.newContact.phone_number) {
        showToast("Name and phone number are required", "error");
        return;
      }

      this.creatingContact = true;
      try {
        const res = await fetch("/contacts", {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify(this.newContact),
        });
        const data = await res.json();

        if (data.success) {
          // Add to local contacts array
          this.contacts.unshift(data.data);

          // Add row to table
          this.addContactRowToTable(data.data);

          document.getElementById("contact_modal").close();
          showToast("Contact created! Validating...", "success");

          // Trigger validation for the new contact
          this.triggerValidation([data.data.id]);
        } else {
          showToast(data.error || "Failed to create contact", "error");
        }
      } catch (e) {
        showToast("Error creating contact", "error");
      } finally {
        this.creatingContact = false;
        hidePageLoader();
      }
    },

    addContactRowToTable(contact) {
      const tbody = document.querySelector("table.table tbody");
      if (!tbody) return;

      const row = document.createElement("tr");
      row.className = "hover";
      row.setAttribute("data-contact-id", contact.id);
      row.innerHTML = `
        <td class="font-bold flex items-center gap-2 max-w-[180px] truncate">
          <div class="avatar placeholder">
            <div class="bg-primary text-primary-content rounded-full w-8 flex items-center justify-center">
              <span class="text-xs">${contact.name.charAt(0).toUpperCase()}</span>
            </div>
          </div>
          ${this.escapeHtml(contact.name)}
        </td>
        <td class="font-mono text-sm">${this.escapeHtml(contact.phone_number)}</td>
        <td class="hidden sm:table-cell max-w-[180px] truncate">
          ${this.getValidationBadgeHtml(0)}
        </td>
        <td class="text-sm hidden md:table-cell max-w-[250px] truncate">
          ${contact.notes ? this.escapeHtml(contact.notes) : "-"}
        </td>
        <td class="text-right">
          <div class="flex gap-1 justify-end">
            <button
              class="btn btn-ghost btn-sm btn-square text-info"
              @click="validateSingle(${contact.id})"
              title="Validate on WhatsApp"
            >
              <i class="fa-solid fa-circle-check"></i>
            </button>
            <button
              class="btn btn-ghost btn-sm btn-square text-warning"
              @click="openEditModal(${JSON.stringify(contact).replace(/"/g, "&quot;")})"
              title="Edit contact"
            >
              <i class="fa-solid fa-pen"></i>
            </button>
            <button
              class="btn btn-ghost btn-sm btn-square text-error"
              @click="deleteContact(${contact.id})"
              title="Delete contact"
            >
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </td>
      `;

      // Insert at the beginning of tbody
      tbody.insertBefore(row, tbody.firstChild);
    },

    escapeHtml(text) {
      const div = document.createElement("div");
      div.textContent = text;
      return div.innerHTML;
    },

    openGroupModal() {
      this.newGroupName = "";
      document.getElementById("group_modal").showModal();
    },

    openChannelModal(channel) {
      this.selectedChannel = channel;
      document.getElementById("channel_modal").showModal();
    },

    async fetchChannels() {
      if (this.channels.length > 0) return;
      this.loadingChannels = true;
      try {
        const res = await fetch("/contacts/channels");
        const data = await res.json();
        if (data.success) {
          this.channels = data.data.channels;
        }
      } catch (e) {
        showToast("Failed to load channels", "error");
      } finally {
        this.loadingChannels = false;
        hidePageLoader();
      }
    },

    filterContact(name, phone) {
      if (!this.search) return true;
      const q = this.search.toLowerCase();
      return name.toLowerCase().includes(q) || phone.includes(q);
    },

    // File upload handler
    async handleFileUpload(event) {
      const file = event.target.files[0];
      if (!file) return;

      const formData = new FormData();
      formData.append("file", file);

      try {
        showToast("Uploading contacts...", "info");
        const formDataHeaders = getHeaders(false);
        const res = await fetch("/contacts/upload", {
          method: "POST",
          headers: formDataHeaders,
          body: formData,
        });
        const data = await res.json();

        if (data.success) {
          this.uploadResult = data.data;
          document.getElementById("upload_result_modal").showModal();

          // Trigger validation for inserted contacts
          if (data.data.insertedIds && data.data.insertedIds.length > 0) {
            showToast(
              `Validating ${data.data.insertedIds.length} new contacts...`,
              "info",
            );
            this.triggerValidation(data.data.insertedIds);
          }
        } else {
          showToast(data.error || "Upload failed", "error");
        }
      } catch (e) {
        showToast("Error uploading file", "error");
      } finally {
        hidePageLoader();
      }

      // Reset file input
      event.target.value = "";
    },

    // Validate all contacts
    async validateAll() {
      if (this.validating) return;
      this.validating = true;

      try {
        showToast("Validating contacts...", "info");
        const res = await fetch("/contacts/validate-batch", {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify({}),
        });
        const data = await res.json();

        if (data.success) {
          showToast(
            `Validated: ${data.data.onWhatsApp} on WhatsApp, ${data.data.notOnWhatsApp} not found`,
            "success",
          );
        } else {
          showToast(data.error || "Validation failed", "error");
        }
      } catch (e) {
        showToast("Validation error", "error");
      } finally {
        this.validating = false;
        hidePageLoader();
      }
    },

    // Validate single contact
    async validateSingle(id) {
      if (this.validatingId === id) return;
      this.validatingId = id;

      try {
        const res = await fetch(`/contacts/${id}/validate`, {
          method: "POST",
          headers: getHeaders(),
        });
        const data = await res.json();

        if (data.success) {
          const status = data.data.exists ? "On WhatsApp" : "Not found";
          showToast(
            `Contact: ${status}`,
            data.data.exists ? "success" : "warning",
          );
        } else {
          showToast(data.error || "Validation failed", "error");
        }
      } catch (e) {
        showToast("Validation error", "error");
      } finally {
        this.validatingId = null;
        hidePageLoader();
      }
    },

    // Open edit modal
    openEditModal(contact) {
      this.editForm = {
        id: contact.id,
        name: contact.name,
        phone_number: contact.phone_number,
        notes: contact.notes || "",
      };
      document.getElementById("edit_modal").showModal();
    },

    // Update contact
    async updateContact() {
      if (this.updating) return;
      this.updating = true;

      try {
        const res = await fetch(`/contacts/${this.editForm.id}`, {
          method: "PUT",
          headers: getHeaders(),
          body: JSON.stringify({
            name: this.editForm.name,
            phone_number: this.editForm.phone_number,
            notes: this.editForm.notes,
          }),
        });
        const data = await res.json();

        if (data.success) {
          // Update local contacts array
          const idx = this.contacts.findIndex((c) => c.id === this.editForm.id);
          if (idx !== -1) {
            this.contacts[idx] = { ...this.contacts[idx], ...data.data };
          }

          // Update the DOM row
          this.updateContactRowInTable(data.data);

          showToast("Contact updated", "success");
          document.getElementById("edit_modal").close();

          // Reset form to prevent stale data
          this.editForm = { id: null, name: "", phone_number: "", notes: "" };
        } else {
          showToast(data.error || "Update failed", "error");
        }
      } catch (e) {
        showToast("Error updating contact", "error");
      } finally {
        this.updating = false;
        hidePageLoader();
      }
    },

    updateContactRowInTable(contact) {
      const row = document.querySelector(`tr[data-contact-id="${contact.id}"]`);
      if (!row) return;

      // Update name cell (first td)
      const nameCell = row.querySelector("td:nth-child(1)");
      if (nameCell) {
        nameCell.innerHTML = `
          <div class="avatar placeholder">
            <div class="bg-primary text-primary-content rounded-full w-8 flex items-center justify-center">
              <span class="text-xs">${contact.name.charAt(0).toUpperCase()}</span>
            </div>
          </div>
          ${this.escapeHtml(contact.name)}
        `;
      }

      // Update phone cell
      const phoneCell = row.querySelector("td:nth-child(2)");
      if (phoneCell) {
        phoneCell.textContent = contact.phone_number;
      }

      // Update notes cell
      const notesCell = row.querySelector("td:nth-child(4)");
      if (notesCell) {
        notesCell.textContent = contact.notes || "-";
      }
    },

    async deleteContact(id) {
      if (!confirm("Are you sure you want to delete this contact?")) return;
      try {
        const res = await fetch(`/contacts/${id}`, {
          method: "DELETE",
          headers: getHeaders(false),
        });
        if (res.ok) {
          // Remove from local array
          this.contacts = this.contacts.filter((c) => c.id !== id);

          // Remove from DOM
          const row = document.querySelector(`tr[data-contact-id="${id}"]`);
          if (row) {
            row.remove();
          }

          showToast("Contact deleted successfully", "success");
        } else {
          showToast("Failed to delete contact", "error");
        }
      } catch (e) {
        showToast("Error deleting contact", "error");
      } finally {
        hidePageLoader();
      }
    },

    async createGroup() {
      if (!this.newGroupName) return;
      try {
        const res = await fetch("/contacts/groups", {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify({ name: this.newGroupName }),
        });
        const data = await res.json();
        if (data.success) {
          showToast("Group created successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast(data.error, "error");
        }
      } catch (e) {
        showToast("Error creating group", "error");
      } finally {
        hidePageLoader();
      }
    },

    async deleteGroup(id) {
      if (!confirm("Delete this group? Contacts will remain safe.")) return;
      try {
        const res = await fetch(`/contacts/groups/${id}`, {
          method: "DELETE",
          headers: getHeaders(false),
        });
        if (res.ok) {
          showToast("Group deleted successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        }
      } catch (e) {
        showToast("Error deleting group", "error");
      } finally {
        hidePageLoader();
      }
    },

    async manageGroupMembers(groupId) {
      this.currentGroupId = groupId;
      this.currentGroupMembers = [];
      document.getElementById("members_modal").showModal();

      try {
        const res = await fetch(`/contacts/groups/${groupId}/members`);
        const data = await res.json();
        if (data.success) {
          this.currentGroupMembers = data.data.members;
        } else {
          showToast(data.error || "Failed to load members", "error");
        }
      } catch (e) {
        showToast("Error loading group members", "error");
      } finally {
        hidePageLoader();
      }
    },

    availableContacts() {
      return this.contacts.filter((c) => {
        const isMember = this.currentGroupMembers.some((m) => m.id === c.id);
        const matchesSearch =
          !this.memberSearch ||
          c.name.toLowerCase().includes(this.memberSearch.toLowerCase());
        return !isMember && matchesSearch;
      });
    },

    async addMember(contactId) {
      const contact = this.contacts.find((c) => c.id === contactId);
      this.currentGroupMembers.push(contact);

      try {
        await fetch(`/contacts/groups/${this.currentGroupId}/members`, {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify({ contactIds: [contactId] }),
        });
        showToast("Member added", "success");
      } catch (e) {
        showToast("Failed to add member", "error");
        this.currentGroupMembers = this.currentGroupMembers.filter(
          (m) => m.id !== contactId,
        );
      } finally {
        hidePageLoader();
      }
    },

    async removeMember(contactId) {
      const member = this.currentGroupMembers.find((m) => m.id === contactId);
      this.currentGroupMembers = this.currentGroupMembers.filter(
        (m) => m.id !== contactId,
      );

      try {
        await fetch(
          `/contacts/groups/${this.currentGroupId}/members/${contactId}`,
          {
            method: "DELETE",
            headers: getHeaders(false),
          },
        );
        showToast("Member removed", "info");
      } catch (e) {
        showToast("Failed to remove member", "error");
        this.currentGroupMembers.push(member);
      } finally {
        hidePageLoader();
      }
    },
  }));
});
