/**
 * Login Form Alpine.js Component
 * Handles user authentication
 */
function loginForm() {
  return {
    username: "",
    password: "",
    loading: false,
    error: null,

    async login() {
      this.loading = true;
      this.error = null;

      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const res = await fetch("/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CSRF-Token": csrfToken,
          },
          body: JSON.stringify({
            username: this.username,
            password: this.password,
          }),
        });

        const data = await res.json();

        if (data.success) {
          window.location.href = "/";
        } else {
          this.error = data.error || "Invalid credentials";
        }
      } catch {
        this.error = "Something went wrong. Please try again.";
      } finally {
        this.loading = false;
      }
    },
  };
}
