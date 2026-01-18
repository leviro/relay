function apiAccess() {
  return {
    loading: false,
    errorMsg: "",
    form: {
      name: "",
      expiresIn: "",
      maxRequests: "",
      rateLimit: 100,
      password: "",
    },
    createdToken: "",
    copied: false,

    // Edit Form State
    editLoading: false,
    editErrorMsg: "",
    editTokenId: null,
    editForm: {
      name: "",
      maxRequests: "",
      rateLimit: "",
    },

    openCreateModal() {
      this.form = {
        name: "",
        expiresIn: "",
        maxRequests: "",
        rateLimit: 100,
        password: "",
      };
      this.errorMsg = "";
      document.getElementById("create_token_modal").showModal();
    },

    async createToken() {
      this.loading = true;
      this.errorMsg = "";

      try {
        const payload = {
          name: this.form.name,
          expiresIn: this.form.expiresIn ? parseInt(this.form.expiresIn) : null,
          maxRequests: this.form.maxRequests
            ? parseInt(this.form.maxRequests)
            : null,
          rateLimit: this.form.rateLimit ? parseInt(this.form.rateLimit) : 100,
          password: this.form.password,
        };

        const response = await fetch("/api/v1/tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error.message || "Failed to create token");
        }

        this.createdToken = data.data.token;
        document.getElementById("create_token_modal").close();
        document.getElementById("token_success_modal").showModal();
      } catch (error) {
        this.errorMsg = error.message;
      } finally {
        hidePageLoader();
      }
    },

    async regenerateToken(id, name) {
      if (
        !confirm(
          `Regenerate the API key "${name}"? The current key will stop working immediately.`,
        )
      ) {
        return;
      }

      try {
        const response = await fetch(`/api/v1/tokens/${id}/regenerate`, {
          method: "POST",
        });

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error.message || "Failed to regenerate token");
        }

        // Show the new token
        this.createdToken = data.data.token;
        document.getElementById("token_success_modal").showModal();
      } catch (error) {
        alert(error.message);
      } finally {
        hidePageLoader();
      }
    },

    async deleteToken(id, name) {
      if (
        !confirm(
          `Permanently delete the API key "${name}"? This cannot be undone.`,
        )
      ) {
        return;
      }

      try {
        const response = await fetch(`/api/v1/tokens/${id}`, {
          method: "DELETE",
        });

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error.message || "Failed to delete token");
        }

        location.reload();
      } catch (error) {
        alert(error.message);
      } finally {
        hidePageLoader();
      }
    },

    async openEditModal(id) {
      this.editLoading = true;
      this.editErrorMsg = "";
      this.editTokenId = id;

      try {
        // Fetch current token details
        const response = await fetch(`/api/v1/tokens/${id}`);
        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error.message || "Failed to load token");
        }

        const token = data.data;
        this.editForm = {
          name: token.name || "",
          maxRequests: token.max_requests || "",
          rateLimit: token.rate_limit || "",
        };

        document.getElementById("edit_token_modal").showModal();
      } catch (error) {
        alert(error.message);
      } finally {
        hidePageLoader();
        this.editLoading = false;
      }
    },

    async updateToken() {
      this.editLoading = true;
      this.editErrorMsg = "";

      try {
        const payload = {
          name: this.editForm.name,
          maxRequests: this.editForm.maxRequests
            ? parseInt(this.editForm.maxRequests)
            : null,
          rateLimit: this.editForm.rateLimit
            ? parseInt(this.editForm.rateLimit)
            : 100,
        };

        const response = await fetch(`/api/v1/tokens/${this.editTokenId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error.message || "Failed to update token");
        }

        location.reload();
      } catch (error) {
        this.editErrorMsg = error.message;
      } finally {
        this.editLoading = false;
        hidePageLoader();
      }
    },

    copyToken() {
      navigator.clipboard.writeText(this.createdToken);
      this.copied = true;
      setTimeout(() => (this.copied = false), 2000);
    },
  };
}
