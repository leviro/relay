/**
 * Compose Form Alpine.js Component
 * Manages message composition and sending
 */
function composeForm() {
  return {
    targetType: "contact",
    target: "",
    customNumber: "",
    customJid: "",
    messageType: "text",
    text: "",
    mediaFiles: [], // Array of {file, preview}
    caption: "",
    ptt: false,
    isScheduled: false,
    scheduleAt: "",
    recurrence: "",
    loading: false,

    targetOptions: [
      { id: "contact", label: "WA Contact", icon: "fa-solid fa-user" },
      {
        id: "local_contact",
        label: "Local Contact",
        icon: "fa-solid fa-address-book",
      },
      { id: "group", label: "WA Group", icon: "fa-solid fa-users" },
      {
        id: "contact_group",
        label: "Local Group",
        icon: "fa-solid fa-folder-open",
      },
      { id: "channel", label: "Channel", icon: "fa-solid fa-bullhorn" },
      { id: "custom", label: "Manual", icon: "fa-solid fa-phone" },
    ],

    setMsgType(type) {
      this.messageType = type;
      if (type === "text") this.clearAllMedia();
    },

    clearAllMedia() {
      // Revoke URLs to prevent memory leaks
      this.mediaFiles.forEach((f) => {
        if (f.preview) URL.revokeObjectURL(f.preview);
      });
      this.mediaFiles = [];
      this.caption = "";
    },

    removeMedia(index) {
      const file = this.mediaFiles[index];
      if (file && file.preview) URL.revokeObjectURL(file.preview);
      this.mediaFiles.splice(index, 1);
    },

    loadTemplate(template) {
      this.messageType = template.type;
      if (template.type === "text") {
        this.text = template.content;
      } else {
        this.caption = template.content;
      }
    },

    get hasContent() {
      if (this.messageType === "text") return this.text.length > 0;
      return this.mediaFiles.length > 0;
    },

    get acceptTypes() {
      const types = {
        image: "image/jpeg,image/png,image/gif,image/webp",
        video: "video/mp4,video/webm,video/quicktime",
        audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a",
      };
      return types[this.messageType] || "";
    },

    get minDateTime() {
      const now = new Date();
      const offset = now.getTimezoneOffset() * 60000;
      const localDate = new Date(now.getTime() - offset);
      return localDate.toISOString().slice(0, 16);
    },

    getDefaultScheduleTime() {
      // Default to 1 hour from now
      const date = new Date();
      date.setHours(date.getHours() + 1);
      // Round to nearest 5 minutes
      date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5);
      date.setSeconds(0);
      return date.toISOString().slice(0, 16);
    },

    get isValid() {
      let hasTarget = false;
      if (
        [
          "contact",
          "group",
          "channel",
          "local_contact",
          "contact_group",
        ].includes(this.targetType)
      ) {
        hasTarget = !!this.target;
      } else if (this.targetType === "custom") {
        hasTarget = !!this.customNumber;
      } else if (this.targetType === "jid") {
        hasTarget = !!this.customJid;
      } else if (this.targetType === "status") {
        hasTarget = true;
      }

      if (!hasTarget) return false;
      if (this.messageType === "text" && !this.text) return false;
      if (this.messageType !== "text" && this.mediaFiles.length === 0)
        return false;
      if (this.isScheduled && !this.scheduleAt) return false;

      return true;
    },

    handleFileChange(event) {
      const files = Array.from(event.target.files);
      files.forEach((file) => {
        const preview =
          this.messageType === "image" || this.messageType === "video"
            ? URL.createObjectURL(file)
            : null;
        this.mediaFiles.push({ file, preview });
      });
      // Reset input so same file can be selected again
      event.target.value = "";
    },

    async submit() {
      this.loading = true;

      const formData = new FormData();

      // Get CSRF token (for header)
      const csrfToken =
        document.getElementById("csrf-token")?.value ||
        document.querySelector('meta[name="csrf-token"]')?.content;

      formData.append("targetType", this.targetType);

      if (this.targetType === "custom")
        formData.append("target", this.customNumber);
      else if (this.targetType === "jid")
        formData.append("target", this.customJid);
      else formData.append("target", this.target);

      formData.append("messageType", this.messageType);
      formData.append("text", this.text);
      formData.append("caption", this.caption);
      formData.append("ptt", this.ptt);

      // Append all media files
      this.mediaFiles.forEach((f, i) => {
        formData.append("media", f.file);
      });

      if (this.isScheduled && this.scheduleAt) {
        formData.append("scheduleAt", new Date(this.scheduleAt).toISOString());
        if (this.recurrence) formData.append("recurrence", this.recurrence);
      }

      try {
        const response = await fetch("/compose", {
          method: "POST",
          headers: {
            "X-CSRF-Token": csrfToken,
          },
          body: formData,
        });
        const data = await response.json();

        if (data.success) {
          showToast("Message sent/scheduled successfully!", "success");
          setTimeout(() => window.location.reload(), 2000);
        } else {
          showToast(data.error || "Failed...", "error");
        }
      } catch (error) {
        showToast("Network error", "error");
      } finally {
        this.loading = false;
      }
    },
  };
}
