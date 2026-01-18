/**
 * CSRF Token Utility
 * Provides helper functions for including CSRF tokens in requests
 */

/**
 * Get CSRF token from the page
 * @returns {string|null} The CSRF token or null if not found
 */
function getCsrfToken() {
  // Try to get from meta tag first
  const metaTag = document.querySelector('meta[name="csrf-token"]');
  if (metaTag) {
    return metaTag.getAttribute("content");
  }
  // Fallback to hidden input
  const input = document.querySelector('input[name="_csrf"]');
  return input ? input.value : null;
}

/**
 * Create headers object with CSRF token
 * @param {boolean} includeContentType - Whether to include Content-Type: application/json
 * @returns {Object} Headers object with CSRF token
 */
function getCsrfHeaders(includeContentType = true) {
  const headers = {};
  const token = getCsrfToken();
  if (token) {
    headers["X-CSRF-Token"] = token;
  }
  if (includeContentType) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

/**
 * Make a fetch request with CSRF token automatically included
 * @param {string} url - The URL to fetch
 * @param {Object} options - Fetch options (method, body, etc.)
 * @returns {Promise<Response>} The fetch response
 */
async function fetchWithCsrf(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();

  // Only add CSRF token for state-changing methods
  if (["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
    const token = getCsrfToken();

    if (token) {
      // Initialize headers if not present
      options.headers = options.headers || {};

      // Add CSRF token to headers
      options.headers["X-CSRF-Token"] = token;

      // Add Content-Type if body is present and not FormData
      if (options.body && !(options.body instanceof FormData)) {
        if (!options.headers["Content-Type"]) {
          options.headers["Content-Type"] = "application/json";
        }
      }
    }
  }

  const response = await fetch(url, options);

  // If response indicates an error (4xx or 5xx), dispatch event to hide page loader
  // This ensures the loading spinner doesn't persist on error responses
  if (!response.ok) {
    window.dispatchEvent(new CustomEvent("hidePageLoader"));
  }

  return response;
}

// Make functions available globally
window.getCsrfToken = getCsrfToken;
window.getCsrfHeaders = getCsrfHeaders;
window.fetchWithCsrf = fetchWithCsrf;
