/**
 * Templates Manager Alpine.js Component
 * Manages message templates
 */
function templatesManager() {
  return {
    openTemplateModal() {
      document.getElementById("template_modal").showModal();
    },

    async deleteTemplate(id) {
      if (!confirm("Are you sure you want to delete this template?")) return;
      try {
        const res = await fetchWithCsrf(`/templates/${id}`, {
          method: "DELETE",
        });
        if (res.ok) {
          showToast("Template deleted successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast("Failed to delete template", "error");
        }
      } catch (e) {
        showToast("Error deleting template", "error");
      } finally {
        hidePageLoader();
      }
    },

    copyContent(content) {
      navigator.clipboard.writeText(content).then(() => {
        showToast("Copied to clipboard!", "success");
      });
    },
  };
}
