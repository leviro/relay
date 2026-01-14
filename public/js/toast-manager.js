/**
 * Toast Manager Alpine.js Component
 * Manages toast notifications
 */
function toastManager() {
  return {
    toasts: [],
    add(message, type = "info") {
      const id = Date.now();
      this.toasts.push({ id, message, type });
      setTimeout(() => this.remove(id), 3000);
    },
    remove(id) {
      this.toasts = this.toasts.filter((t) => t.id !== id);
    },
    init() {
      window.addEventListener("toast", (e) => {
        this.add(e.detail.message, e.detail.type);
      });
    },
  };
}

// Global showToast function
window.showToast = function (message, type = "info") {
  window.dispatchEvent(new CustomEvent("toast", { detail: { message, type } }));
};
