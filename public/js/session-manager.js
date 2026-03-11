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
    ws: null,
    sync: initialState.sync || {
      isSyncing: false,
      progress: 0,
      contactsCount: 0,
      chatsCount: 0,
      messagesCount: 0,
      isComplete: false,
    },

    init() {
      this.connectWebSocket();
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

    connectWebSocket() {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      this.ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      this.ws.onmessage = (event) => {
        const data = JSON.parse(event.data);

        // Always update state for init, session, and status events
        if (
          data.event === "init" ||
          data.event === "session" ||
          data.event === "status"
        ) {
          this.state = { ...this.state, ...data.data };
          // Also update sync state if included
          if (data.data.sync) {
            this.sync = data.data.sync;
          }
        }

        // Handle sync progress updates
        if (data.event === "sync") {
          this.sync = data.data;
        }

        // Handle QR code - check if qr event OR if status is "qr" with qr data
        if (
          data.event === "qr" ||
          (data.data.status === "qr" && data.data.qr)
        ) {
          this.qrCode = data.data.qr;
          this.state.status = "qr";
        }
      };

      this.ws.onclose = () => {
        setTimeout(() => this.connectWebSocket(), 3000);
      };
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
