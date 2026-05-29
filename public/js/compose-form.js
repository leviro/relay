/**
 * Compose Form Alpine.js Component
 * Manages message composition and sending
 */
function composeForm() {
  return {
    targetType: "contact",
    target: "",
    targetName: "",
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

    // Media Viewing State
    viewingMedia: null, // { type: 'image'|'video', src: 'url' }

    // Audio Preview State
    audioPlaying: null, // Index of currently playing audio
    audioProgress: {}, // { idx: percentage }
    audioDuration: {}, // { idx: currentTime }
    audioElement: null, // HTMLAudioElement

    // Validation state
    isPhoneValid: true,
    phoneInputInstance: null,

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
      { id: "label", label: "Label", icon: "fa-solid fa-tag" },
      { id: "channel", label: "Channel", icon: "fa-solid fa-bullhorn" },
      { id: "status", label: "My Status", icon: "fa-solid fa-circle-dot" },
      { id: "custom", label: "Manual", icon: "fa-solid fa-phone" },
      { id: "jid", label: "Custom JID", icon: "fa-solid fa-code" },
    ],

    // Search + album + delay
    recipientSearch: "",
    sendAsAlbum: false,
    delayMinSeconds: 3,
    delayMaxSeconds: 8,
    bypassWorkingHours: false,
    labelChats: [],
    labelId: "",
    campaignRedirect: null, // Set when server creates a campaign auto-redirect

    init() {
      // Watch for target type changes to reset validation
      this.$watch("targetType", () => {
        if (this.targetType !== "custom") {
          this.destroyPhoneInput();
        }
        if (this.targetType !== "label") {
          this.labelChats = [];
        }
        // Channels do not accept documents (WhatsApp limitation)
        if (this.targetType === "channel" && this.messageType === "document") {
          this.messageType = "text";
          this.clearAllMedia();
        }
        // Status doesn't accept documents or albums — reset if needed
        if (
          this.targetType === "status" &&
          ["document", "album"].includes(this.messageType)
        ) {
          this.messageType = "text";
          this.sendAsAlbum = false;
          this.clearAllMedia();
        }
      });

      // Watch for custom number changes
      this.$watch("customNumber", () => {
        this.validatePhone();
      });

      // Watch for custom JID changes
      this.$watch("customJid", () => {
        if (this.validatedTarget !== this.customJid) {
          this.resetValidation();
        }
      });
    },

    async loadLabelChats(labelId) {
      if (!labelId) {
        this.labelChats = [];
        return;
      }
      try {
        this.labelChats = [];
        const res = await fetch(
          `/compose/label-chats?labelId=${encodeURIComponent(labelId)}`,
        );
        const data = await res.json();
        this.labelChats = data?.data?.chats || [];
      } catch {
        this.labelChats = [];
      }
    },

    initPhoneInput(inputEl) {
      if (this.phoneInputInstance) return;
      if (!inputEl || !window.intlTelInput) return;

      this.phoneInputInstance = window.intlTelInput(inputEl, {
        initialCountry: "auto",
        geoIpLookup: (callback) => {
          fetch("https://ipapi.co/json")
            .then((res) => res.json())
            .then((data) => callback(data.country_code))
            .catch(() => callback("EG"));
        },
        utilsScript:
          "https://cdn.jsdelivr.net/npm/intl-tel-input@25.3.1/build/js/utils.js",

        separateDialCode: true,
        nationalMode: false,
        formatOnDisplay: true,
        placeholderNumberType: "MOBILE",
        preferredCountries: ["eg", "sa", "ae", "us", "gb"],

        containerClass: "w-full",

        // 🔥 ده الحل السحري
        dropdownContainer: document.body,
      });

      // Update customNumber when input changes
      inputEl.addEventListener("countrychange", () => {
        this.resetValidation();
      });
    },

    destroyPhoneInput() {
      if (this.phoneInputInstance) {
        this.phoneInputInstance.destroy();
        this.phoneInputInstance = null;
      }
    },

    getFullPhoneNumber() {
      if (this.phoneInputInstance) {
        return this.phoneInputInstance.getNumber();
      }
      return this.customNumber;
    },

    resetValidation() {
      this.isPhoneValid = true;
    },

    validatePhone() {
      if (this.phoneInputInstance && this.customNumber) {
        this.isPhoneValid = this.phoneInputInstance.isValidNumber();
      } else {
        this.isPhoneValid = !!this.customNumber; // Basic check if instance not ready
      }
    },

    setMsgType(type) {
      this.messageType = type;
      if (type === "text") this.clearAllMedia();
    },

    clearAllMedia() {
      // Stop any playing audio
      this.stopAudioPreview();
      this.audioProgress = {};
      this.audioDuration = {};

      // Revoke URLs to prevent memory leaks
      this.mediaFiles.forEach((f) => {
        if (f.preview) URL.revokeObjectURL(f.preview);
      });
      this.mediaFiles = [];
      this.caption = "";
    },

    removeMedia(index) {
      // Stop audio if removing the playing one
      if (this.audioPlaying === index) {
        this.stopAudioPreview();
      }

      const file = this.mediaFiles[index];
      if (file && file.preview) URL.revokeObjectURL(file.preview);
      this.mediaFiles.splice(index, 1);

      // Reset audio state for removed index
      delete this.audioProgress[index];
      delete this.audioDuration[index];
    },

    formatFileSize(bytes) {
      if (bytes === 0) return "0 B";
      const k = 1024;
      const sizes = ["B", "KB", "MB", "GB", "TB"];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
    },

    viewMedia(file, type) {
      this.viewingMedia = { type, src: file.preview, caption: this.caption };
    },

    closeMediaView() {
      this.viewingMedia = null;
    },

    // Audio Preview Functions
    toggleAudioPreview(file, idx) {
      // If same audio is playing, pause it
      if (this.audioPlaying === idx && this.audioElement) {
        this.audioElement.pause();
        this.audioPlaying = null;
        return;
      }

      // Stop any currently playing audio
      this.stopAudioPreview();

      // Create new audio element
      const audio = new Audio(file.preview);
      this.audioElement = audio;
      this.audioPlaying = idx;

      // Update progress as it plays
      audio.addEventListener("timeupdate", () => {
        if (audio.duration) {
          this.audioProgress[idx] = (audio.currentTime / audio.duration) * 100;
          this.audioDuration[idx] = audio.currentTime;
        }
      });

      // When audio ends
      audio.addEventListener("ended", () => {
        this.audioPlaying = null;
        this.audioProgress[idx] = 0;
        this.audioDuration[idx] = 0;
      });

      audio.play();
    },

    stopAudioPreview() {
      if (this.audioElement) {
        this.audioElement.pause();
        this.audioElement = null;
      }
      this.audioPlaying = null;
    },

    formatDuration(seconds) {
      const mins = Math.floor(seconds / 60);
      const secs = Math.floor(seconds % 60);
      return `${mins}:${secs.toString().padStart(2, "0")}`;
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
        document:
          "application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain",
        album:
          "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime",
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

    get isValidated() {
      return true; // Deprecated but keeping for compatibility if referenced elsewhere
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
        hasTarget = !!this.customNumber && this.isPhoneValid;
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
        // Create preview URLs for images, videos, and audio
        const preview =
          this.messageType === "image" ||
          this.messageType === "video" ||
          this.messageType === "audio"
            ? URL.createObjectURL(file)
            : null;
        this.mediaFiles.push({ file, preview });
      });
      // Reset input so same file can be selected again
      event.target.value = "";
    },

    get displayTargetName() {
      if (this.targetName)
        return this.targetName.length > 20
          ? this.targetName.slice(0, 20) + "…"
          : this.targetName;

      if (!this.target) return "—";

      const base = this.target.split("@")[0];

      return base.length > 20 ? base.slice(0, 20) + "…" : base;
    },

    async submit() {
      this.loading = true;

      const formData = new FormData();

      // Get CSRF token (for header)
      const csrfToken =
        document.getElementById("csrf-token")?.value ||
        document.querySelector('meta[name="csrf-token"]')?.content;

      formData.append("targetType", this.targetType);

      if (this.targetType === "custom") {
        formData.append("target", this.getFullPhoneNumber());
      } else if (this.targetType === "jid") {
        formData.append("target", this.customJid);
      } else if (this.targetType === "status") {
        formData.append("target", "status@broadcast");
      } else {
        formData.append("target", this.target);
      }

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
        console.error(error);
        showToast("Network error", "error");
      } finally {
        this.loading = false;
        if (typeof hidePageLoader === "function") hidePageLoader();
      }
    },
  };
}
