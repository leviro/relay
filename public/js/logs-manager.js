function logsPage() {
  return {
    fileToDelete: "",
    deleting: false,

    confirmDelete(filename) {
      this.fileToDelete = filename;
      document.getElementById("deleteModal").showModal();
    },

    async deleteFile() {
      if (!this.fileToDelete) return;

      this.deleting = true;
      try {
        const res = await fetch(`/logs/${this.fileToDelete}`, {
          method: "DELETE",
          headers: {
            "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
              .content,
          },
        });

        if (res.ok) {
          window.location.reload();
        } else {
          const data = await res.json();
          alert(data.error || "Failed to delete file");
        }
      } catch (error) {
        alert("Failed to delete file");
      } finally {
        this.deleting = false;
        hidePageLoader();
        document.getElementById("deleteModal").close();
      }
    },
  };
}
