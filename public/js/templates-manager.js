/**
 * Templates Manager — Alpine.js Component
 * Reads from window.__TEMPLATES_DATA__ injected by EJS view
 */
function templatesManager() {
  const _d = window.__TEMPLATES_DATA__ || {};
  return {
    templates: _d.templates || [],
    selectedTemplate: null,
    previewText: "",
    previewVars: {},
    detectedVars: [],
    bulkFile: null,
    bulkDelayMin: 3,
    bulkDelayMax: 8,
    submitting: false,

    createForm: {
      name: "",
      text: "",
      messageType: "text",
      caption: "",
      category: "general",
    },

    init() {},

    extractVars() {
      const matches =
        (this.createForm.text || "").match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || [];
      this.detectedVars = [
        ...new Set(matches.map((m) => m.replace(/\{\{|\}\}/g, ""))),
      ];
    },

    openCreateModal() {
      this.createForm = {
        name: "",
        text: "",
        messageType: "text",
        caption: "",
        category: "general",
      };
      this.detectedVars = [];
      document.getElementById("createTemplateModal").showModal();
    },

    openPreviewModal(template) {
      this.selectedTemplate = template;
      this.previewText = template.text || "";
      this.previewVars = {};
      document.getElementById("previewTemplateModal").showModal();
    },

    openBulkSendModal(template) {
      this.selectedTemplate = template;
      this.bulkFile = null;
      document.getElementById("bulkSendModal").showModal();
    },

    async runPreview() {
      if (!this.selectedTemplate) return;
      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const res = await fetch(
          `/api/templates/${this.selectedTemplate._id}/preview`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": csrfToken,
            },
            body: JSON.stringify({ variables: this.previewVars }),
          },
        );
        const data = await res.json();
        if (data.success) this.previewText = data.data.preview;
      } catch (err) {
        window.showToast?.(err.message, "error");
      }
    },

    async submitCreateTemplate() {
      if (!this.createForm.name)
        return window.showToast?.("Name is required", "error");
      this.submitting = true;
      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const res = await fetch("/api/templates", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ ...this.createForm, _csrf: csrfToken }),
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.message || "Create failed");
        this.templates.unshift(data.data.template);
        document.getElementById("createTemplateModal").close();
        window.showToast?.("Template created", "success");
      } catch (err) {
        window.showToast?.(err.message, "error");
      } finally {
        this.submitting = false;
      }
    },

    async submitBulkSend() {
      if (!this.bulkFile)
        return window.showToast?.("Please select an Excel file", "error");
      if (!this.selectedTemplate) return;
      this.submitting = true;
      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const fd = new FormData();
        fd.append("excel", this.bulkFile);
        fd.append("delayMinSeconds", this.bulkDelayMin);
        fd.append("delayMaxSeconds", this.bulkDelayMax);
        fd.append("_csrf", csrfToken);

        const res = await fetch(
          `/api/templates/${this.selectedTemplate._id}/bulk-send`,
          {
            method: "POST",
            body: fd,
          },
        );
        const data = await res.json();
        if (!data.success) throw new Error(data.message || "Bulk send failed");

        document.getElementById("bulkSendModal").close();
        window.showToast?.(
          `Bulk send started — ${data.data.totalRecipients} messages queued`,
          "success",
        );
        if (data.data.redirectTo) {
          setTimeout(() => window.location.assign(data.data.redirectTo), 1200);
        }
      } catch (err) {
        window.showToast?.(err.message, "error");
      } finally {
        this.submitting = false;
      }
    },

    async deleteTemplate(id) {
      if (!confirm("Delete this template?")) return;
      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const res = await fetch(`/api/templates/${id}`, {
          method: "DELETE",
          headers: { "x-csrf-token": csrfToken },
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.message);
        this.templates = this.templates.filter((t) => t._id !== id);
        window.showToast?.("Template deleted", "success");
      } catch (err) {
        window.showToast?.(err.message, "error");
      }
    },
  };
}
