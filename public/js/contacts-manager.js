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
    document.getElementById("server-contacts").textContent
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

    // New state for edit/validate/upload
    validating: false,
    validatingId: null,
    updating: false,
    editForm: { id: null, name: "", phone_number: "", notes: "" },
    uploadResult: { inserted: 0, skipped: 0, invalidFormat: 0, errors: [] },

    getTimeGreeting() {
      const hour = new Date().getHours();
      if (hour < 12) return "Good morning";
      if (hour < 18) return "Good afternoon";
      return "Good evening";
    },

    openContactModal() {
      document.getElementById("contact_modal").showModal();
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
        } else {
          showToast(data.error || "Upload failed", "error");
        }
      } catch (e) {
        showToast("Error uploading file", "error");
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
            "success"
          );
        } else {
          showToast(data.error || "Validation failed", "error");
        }
      } catch (e) {
        showToast("Validation error", "error");
      } finally {
        this.validating = false;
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
            data.data.exists ? "success" : "warning"
          );
        } else {
          showToast(data.error || "Validation failed", "error");
        }
      } catch (e) {
        showToast("Validation error", "error");
      } finally {
        this.validatingId = null;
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
          showToast("Contact updated", "success");
          document.getElementById("edit_modal").close();
        } else {
          showToast(data.error || "Update failed", "error");
        }
      } catch (e) {
        showToast("Error updating contact", "error");
      } finally {
        this.updating = false;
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
          showToast("Contact deleted successfully", "success");
        } else {
          showToast("Failed to delete contact", "error");
        }
      } catch (e) {
        showToast("Error deleting contact", "error");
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
      }
    },

    async manageGroupMembers(groupId) {
      this.currentGroupId = groupId;
      this.currentGroupMembers = [];
      document.getElementById("members_modal").showModal();

      const res = await fetch(`/contacts/groups/${groupId}/members`);
      const data = await res.json();
      if (data.success) {
        this.currentGroupMembers = data.data.members;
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
          (m) => m.id !== contactId
        );
      }
    },

    async removeMember(contactId) {
      const member = this.currentGroupMembers.find((m) => m.id === contactId);
      this.currentGroupMembers = this.currentGroupMembers.filter(
        (m) => m.id !== contactId
      );

      try {
        await fetch(
          `/contacts/groups/${this.currentGroupId}/members/${contactId}`,
          {
            method: "DELETE",
            headers: getHeaders(false),
          }
        );
        showToast("Member removed", "info");
      } catch (e) {
        showToast("Failed to remove member", "error");
        this.currentGroupMembers.push(member);
      }
    },
  }));
});
