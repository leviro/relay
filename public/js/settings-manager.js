/**
 * Settings Manager Alpine.js Component
 * Manages user settings and password changes
 */
function settingsManager() {
  return {
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
    loading: false,
    passwordResult: null,

    async changePassword() {
      if (this.newPassword !== this.confirmPassword) {
        this.passwordResult = {
          success: false,
          message: "Passwords do not match",
        };
        return;
      }

      if (this.newPassword.length < 8) {
        this.passwordResult = {
          success: false,
          message: "Password must be at least 8 characters",
        };
        return;
      }

      this.loading = true;
      this.passwordResult = null;

      try {
        const csrfToken = document.getElementById("csrf-token")?.value;
        const response = await fetch("/auth/change-password", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CSRF-Token": csrfToken,
          },
          body: JSON.stringify({
            currentPassword: this.currentPassword,
            newPassword: this.newPassword,
          }),
        });

        const data = await response.json();
        this.passwordResult = {
          success: data.success,
          message: data.success ? data.message : data.error,
        };

        if (data.success) {
          this.currentPassword = "";
          this.newPassword = "";
          this.confirmPassword = "";
          showToast(
            "Password changed successfully! Redirecting to login...",
            "success"
          );
          setTimeout(() => {
            window.location.href = "/auth/login";
          }, 2000);
        }
      } catch (error) {
        this.passwordResult = {
          success: false,
          message: "An error occurred",
        };
      } finally {
        this.loading = false;
      }
    },
  };
}
