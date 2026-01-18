/**
 * Page Loader Alpine.js Component
 * Manages page loading animation
 */
function pageLoader() {
  return {
    isLoading: true,
    loadingTimeout: null,

    init() {
      const self = this;

      // Hide loader when page is ready
      window.addEventListener("DOMContentLoaded", () => {
        setTimeout(() => self.hideLoader(), 100);
      });

      // Handle bfcache (back/forward)
      window.addEventListener("pageshow", (e) => {
        if (e.persisted) self.hideLoader();
      });

      // Hide loader if page is being unloaded (navigation cancelled/failed)
      window.addEventListener("pagehide", () => {
        self.hideLoader();
      });

      // Listen for custom event to hide loader (fired from fetchWithCsrf on errors)
      window.addEventListener("hidePageLoader", () => {
        self.hideLoader();
      });

      // Show loader on internal link navigation
      document.addEventListener("click", (e) => {
        const link = e.target.closest("a[href]");
        if (!link || link.target || link.dataset.noLoader) return;

        const url = new URL(link.href, location.origin);
        if (
          url.origin === location.origin &&
          url.pathname !== location.pathname
        ) {
          self.showLoader();
        }
      });

      // Show loader on non-AJAX form submit
      document.addEventListener("submit", (e) => {
        const form = e.target;
        if (
          !form.dataset.ajax &&
          !form.hasAttribute("x-on:submit") &&
          form.getAttribute("method") !== "dialog"
        ) {
          self.showLoader();
        }
      });

      // Expose global functions to show/hide loader
      window.hidePageLoader = () => self.hideLoader();
      window.showPageLoader = () => self.showLoader();
    },

    showLoader() {
      this.isLoading = true;
      // Clear any existing timeout
      if (this.loadingTimeout) {
        clearTimeout(this.loadingTimeout);
      }
      // Fallback: hide loader after 10 seconds if still showing
      // This prevents infinite loading on network errors or failed navigations
      this.loadingTimeout = setTimeout(() => {
        if (this.isLoading) {
          console.warn("Page loader timeout - hiding loader");
          this.hideLoader();
        }
      }, 10000);
    },

    hideLoader() {
      this.isLoading = false;
      if (this.loadingTimeout) {
        clearTimeout(this.loadingTimeout);
        this.loadingTimeout = null;
      }
    },
  };
}
