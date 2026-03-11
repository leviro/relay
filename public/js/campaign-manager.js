/**
 * Campaign Manager — Alpine.js Component
 * Data is injected by the EJS view via window.__CAMPAIGN_DATA__
 */
function campaignManager() {
  const _data = window.__CAMPAIGN_DATA__ || {};

  return {
    campaigns: _data.campaigns || [],
    total: _data.total || 0,
    progressData: {},

    form: {
      name: "",
      text: "",
      messageType: "text",
      delayMinSeconds: _data.defaultDelayMin || 3,
      delayMaxSeconds: _data.defaultDelayMax || 8,
      scheduledStartTime: "",
      recipients: [],
    },
    tab: "groups",
    recipientSearch: "",
    customNumber: "",
    submitting: false,
    workingHoursWarning: { show: false, message: "", nextSlot: null },

    allGroups: _data.groups || [],
    allContacts: _data.contacts || [],

    init() {
      if (window.socket) {
        window.socket.on("wa:campaign:progress", (data) => {
          this.progressData[data.campaignId] = data;
          const c = this.campaigns.find((c) => c._id === data.campaignId);
          if (c) {
            c.status = data.isDone ? "done" : "running";
            c.sentCount = data.sentCount;
            c.failedCount = data.failedCount;
          }
        });
      }
    },

    get filteredGroups() {
      const q = this.recipientSearch.toLowerCase();
      return this.allGroups.filter(
        (g) => !q || (g.name || g.subject || "").toLowerCase().includes(q),
      );
    },
    get filteredContacts() {
      const q = this.recipientSearch.toLowerCase();
      return this.allContacts.filter(
        (c) =>
          !q ||
          (c.name || "").toLowerCase().includes(q) ||
          (c.phone_number || "").toLowerCase().includes(q),
      );
    },

    isSelected(jid) {
      return this.form.recipients.some((r) => r.jid === jid);
    },
    toggleRecipient(jid, name) {
      this.isSelected(jid)
        ? this.removeRecipient(jid)
        : this.form.recipients.push({ jid, name });
    },
    removeRecipient(jid) {
      this.form.recipients = this.form.recipients.filter((r) => r.jid !== jid);
    },
    addCustomNumber() {
      const num = this.customNumber.trim();
      if (num && !this.isSelected(num))
        this.form.recipients.push({ jid: num, name: num });
      this.customNumber = "";
    },

    openCreateModal() {
      this.form = {
        name: "",
        text: "",
        messageType: "text",
        delayMinSeconds: _data.defaultDelayMin || 3,
        delayMaxSeconds: _data.defaultDelayMax || 8,
        scheduledStartTime: "",
        recipients: [],
      };
      this.workingHoursWarning = { show: false, message: "", nextSlot: null };
      document.getElementById("createCampaignModal").showModal();
    },

    async submitCampaign(bypassWorkingHours = false) {
      if (!this.form.name)
        return window.showToast?.("Campaign name is required", "error");
      if (this.form.recipients.length === 0)
        return window.showToast?.("Add at least one recipient", "error");

      this.submitting = true;
      this.workingHoursWarning = { show: false, message: "", nextSlot: null };

      try {
        const csrfToken = document.getElementById("csrf-token")?.value;

        const body = {
          name: this.form.name,
          text: this.form.text,
          messageType: this.form.messageType,
          delayMinSeconds: this.form.delayMinSeconds,
          delayMaxSeconds: this.form.delayMaxSeconds,
          scheduledStartTime: this.form.scheduledStartTime || "",
          recipientJids: JSON.stringify(this.form.recipients),
          bypassWorkingHours: bypassWorkingHours ? "true" : "false",
          _csrf: csrfToken,
        };

        const createRes = await fetch("/campaign", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(body),
        });
        const createData = await createRes.json();
        if (!createData.success)
          throw new Error(createData.message || "Create failed");

        const campaignId = createData.data.campaignId;

        const queueRes = await fetch(`/campaign/${campaignId}/queue`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            bypassWorkingHours: bypassWorkingHours ? "true" : "false",
            _csrf: csrfToken,
          }),
        });
        const queueData = await queueRes.json();

        if (queueData.warning && queueData.code === "OUTSIDE_WORKING_HOURS") {
          this.workingHoursWarning = {
            show: true,
            message: queueData.message,
            nextSlot: queueData.nextSlot,
          };
          return;
        }
        if (!queueData.success)
          throw new Error(queueData.message || "Queue failed");

        document.getElementById("createCampaignModal").close();
        window.showToast?.(
          `Campaign queued — ${queueData.data.totalJobs} messages scheduled`,
          "success",
        );
        setTimeout(() => window.location.reload(), 1200);
      } catch (err) {
        window.showToast?.(err.message, "error");
      } finally {
        this.submitting = false;
      }
    },

    async queueCampaign(campaignId) {
      if (!confirm("Queue this campaign for sending?")) return;
      const csrfToken = document.getElementById("csrf-token")?.value;
      try {
        const res = await fetch(`/campaign/${campaignId}/queue`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ _csrf: csrfToken }),
        });
        const data = await res.json();
        if (data.warning && data.code === "OUTSIDE_WORKING_HOURS") {
          const bypass = confirm(
            data.message +
              "\n\nClick OK to send anyway, Cancel to auto-adjust time.",
          );
          const res2 = await fetch(`/campaign/${campaignId}/queue`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              bypassWorkingHours: bypass ? "true" : "false",
              _csrf: csrfToken,
            }),
          });
          const data2 = await res2.json();
          if (!data2.success) throw new Error(data2.message);
        } else if (!data.success) {
          throw new Error(data.message);
        }
        const c = this.campaigns.find((c) => c._id === campaignId);
        if (c) c.status = "queued";
        window.showToast?.("Campaign queued!", "success");
      } catch (err) {
        window.showToast?.(err.message, "error");
      }
    },

    async deleteCampaign(campaignId) {
      if (!confirm("Delete this campaign? This cannot be undone.")) return;
      const csrfToken = document.getElementById("csrf-token")?.value;
      try {
        const res = await fetch(`/campaign/${campaignId}`, {
          method: "DELETE",
          headers: { "x-csrf-token": csrfToken },
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.message);
        this.campaigns = this.campaigns.filter((c) => c._id !== campaignId);
        this.total = this.campaigns.length;
        window.showToast?.("Campaign deleted", "success");
      } catch (err) {
        window.showToast?.(err.message, "error");
      }
    },

    sourceIcon(source) {
      const icons = {
        label: "fa-solid fa-tag",
        local_group: "fa-solid fa-folder-open",
        manual: "fa-solid fa-pen",
      };
      return icons[source] || "fa-solid fa-bullhorn";
    },
    statusBadge(status) {
      const classes = {
        draft: "badge-ghost",
        queued: "badge-warning",
        running: "badge-warning badge-outline",
        done: "badge-success",
        failed: "badge-error",
      };
      return classes[status] || "badge-ghost";
    },
    formatDate(d) {
      return d ? new Date(d).toLocaleString() : "";
    },
  };
}
