/**
 * Connection Status Alpine.js Component
 * Uses Socket.io (falls back to polling if unavailable)
 */
function connectionStatus(initialState) {
  return {
    state: initialState,

    init() {
      // Socket.io real-time updates
      if (window.socket) {
        window.socket.on("wa:status", (data) => {
          this.state = { ...this.state, ...data };
        });
        window.socket.on("wa:qr", (data) => {
          this.state.status = "qr";
          this.state.qr = data.qr;
        });
        window.socket.on("wa:connected", (data) => {
          this.state.status = "connected";
          this.state.phoneNumber = data.phoneNumber;
          this.state.name = data.name;
        });
        window.socket.on("wa:disconnected", () => {
          this.state.status = "disconnected";
        });
      }
    },

    get statusClass() {
      const s = this.state.status;
      if (s === "connected") return "alert-success";
      if (s === "connecting") return "alert-warning";
      if (s === "qr") return "alert-info";
      return "alert-error";
    },
    get statusIcon() {
      const s = this.state.status;
      if (s === "connected") return "fa-solid fa-circle-check";
      if (s === "connecting") return "fa-solid fa-spinner fa-spin";
      if (s === "qr") return "fa-solid fa-qrcode";
      return "fa-solid fa-circle-exclamation";
    },
    get statusTitle() {
      const s = this.state.status;
      if (s === "connected") return "Connected";
      if (s === "connecting") return "Connecting...";
      if (s === "qr") return "Scan QR Code";
      return "Disconnected";
    },
    get statusMessage() {
      const s = this.state.status;
      if (s === "connected")
        return `Connected as ${this.state.phoneNumber || "Unknown"} (${this.state.name || "Unknown"})`;
      if (s === "connecting") return "Establishing connection...";
      if (s === "qr") return "Please scan the QR code in the Session page";
      return "WhatsApp session is not active";
    },
  };
}
