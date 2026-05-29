/**
 * Session Manager Alpine.js Component
 * Manages WhatsApp session connection and QR code
 */
function sessionManager(initialState) {
  return {
    state: initialState,
    qrCode: null,
    loading: false,
    message: null,
    messageType: "success",
    sync: initialState.sync || {
      isSyncing: false,
      progress: 0,
      contactsCount: 0,
      chatsCount: 0,
      messagesCount: 0,
      isComplete: false,
    },
    _socketHandlers: null,

    init() {
      this.bindSocket();
    },

    destroy() {
      this.unbindSocket();
    },

    get statusBadgeClass() {
      const status = this.state.status;
      if (status === "connected") return "badge-success";
      if (status === "connecting") return "badge-warning";
      if (status === "qr") return "badge-info";
      return "badge-error";
    },

    get statusIcon() {
      const status = this.state.status;
      if (status === "connected") return "fa-solid fa-circle-check";
      if (status === "connecting") return "fa-solid fa-spinner fa-spin";
      if (status === "qr") return "fa-solid fa-qrcode";
      return "fa-solid fa-circle-xmark";
    },

    bindSocket() {
      // Real-time updates arrive via Socket.io (window.socket is set up in
      // the page layout). The API server bridges Redis Pub/Sub channels
      // 'wa:session', 'wa:qr', 'wa:sync:progress' from the worker.
      if (!window.socket) {
        console.warn("session-manager: window.socket is not initialized");
        return;
      }

      const onSession = (data) => {
        if (!data) return;
        this.state = { ...this.state, ...data };
        if (data.sync) this.sync = data.sync;
        if (data.status && data.status !== "qr") {
          this.qrCode = null;
        }
      };

      const onQr = (data) => {
        if (!data) return;
        this.qrCode = data.qr || null;
        this.state.status = "qr";
      };

      const onSync = (data) => {
        if (data) this.sync = data;
      };

      window.socket.on("wa:session", onSession);
      window.socket.on("wa:qr", onQr);
      window.socket.on("wa:sync:progress", onSync);

      this._socketHandlers = { onSession, onQr, onSync };
    },

    unbindSocket() {
      if (!window.socket || !this._socketHandlers) return;
      const { onSession, onQr, onSync } = this._socketHandlers;
      window.socket.off("wa:session", onSession);
      window.socket.off("wa:qr", onQr);
      window.socket.off("wa:sync:progress", onSync);
      this._socketHandlers = null;
    },

    async connect() {
      this.loading = true;
      this.message = null;

      try {
        const response = await fetchWithCsrf("/session/connect", {
          method: "POST",
        });
        const data = await response.json();

        if (data.success) {
          this.message = data.message;
          this.messageType = "success";
        } else {
          this.message = data.error;
          this.messageType = "error";
        }
      } catch (error) {
        this.message = "Failed to connect";
        this.messageType = "error";
      } finally {
        this.loading = false;
        hidePageLoader();
      }
    },

    async logout() {
      if (
        !confirm(
          "Are you sure you want to logout? You will need to scan the QR code again.",
        )
      ) {
        return;
      }

      this.loading = true;
      this.message = null;

      try {
        const response = await fetchWithCsrf("/session/logout", {
          method: "POST",
        });
        const data = await response.json();

        if (data.success) {
          this.message = data.message;
          this.messageType = "success";
          this.qrCode = null;
        } else {
          this.message = data.error;
          this.messageType = "error";
        }
      } catch (error) {
        this.message = "Failed to logout";
        this.messageType = "error";
      } finally {
        this.loading = false;
        hidePageLoader();
      }
    },

    async refreshData() {
      this.loading = true;
      this.message = null;

      try {
        const response = await fetchWithCsrf("/session/refresh", {
          method: "POST",
        });
        const data = await response.json();

        if (data.success) {
          this.message = `Data refreshed: ${data.data.contacts} contacts, ${data.data.groups} groups`;
          this.messageType = "success";
        } else {
          this.message = data.error;
          this.messageType = "error";
        }
      } catch (error) {
        this.message = "Failed to refresh data";
        this.messageType = "error";
      } finally {
        this.loading = false;
        hidePageLoader();
      }
    },
  };
}
