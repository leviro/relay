/**
 * Page Loader Alpine.js Component
 * Manages page loading animation
 */
function pageLoader() {
  return {
    isLoading: true,

    init() {
      // Hide loader when page is ready
      window.addEventListener("DOMContentLoaded", () => {
        setTimeout(() => (this.isLoading = false), 100);
      });

      // Handle bfcache (back/forward)
      window.addEventListener("pageshow", (e) => {
        if (e.persisted) this.isLoading = false;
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
          this.isLoading = true;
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
          this.isLoading = true;
        }
      });
    },
  };
}
