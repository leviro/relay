/**
 * Connection Status Alpine.js Component
 * Displays WhatsApp connection status on dashboard
 */
function connectionStatus(initialState) {
  return {
    state: initialState,
    get statusClass() {
      const status = this.state.status;
      if (status === "connected") return "alert-success";
      if (status === "connecting") return "alert-warning";
      if (status === "qr") return "alert-info";
      return "alert-error";
    },
    get statusIcon() {
      const status = this.state.status;
      if (status === "connected") return "fa-solid fa-circle-check";
      if (status === "connecting") return "fa-solid fa-spinner fa-spin";
      if (status === "qr") return "fa-solid fa-qrcode";
      return "fa-solid fa-circle-exclamation";
    },
    get statusTitle() {
      const status = this.state.status;
      if (status === "connected") return "Connected";
      if (status === "connecting") return "Connecting...";
      if (status === "qr") return "Scan QR Code";
      return "Disconnected";
    },
    get statusMessage() {
      const status = this.state.status;
      if (status === "connected") {
        return `Connected as ${this.state.phoneNumber || "Unknown"} (${
          this.state.name || "Unknown"
        })`;
      }
      if (status === "connecting") return "Establishing connection...";
      if (status === "qr") return "Please scan the QR code in the Session page";
      return "WhatsApp session is not active";
    },
  };
}
