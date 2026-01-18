/**
 * Queue Manager Alpine.js Component
 * Manages message queue operations
 */
function queueManager() {
  return {
    selectedJobId: null,
    rescheduleDate: "",

    async cancelJob(jobId) {
      if (!confirm("Are you sure you want to cancel this job?")) return;

      try {
        const response = await fetchWithCsrf(`/queue/${jobId}/cancel`, {
          method: "POST",
        });
        const data = await response.json();
        if (data.success) {
          showToast("Job cancelled successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast(data.error, "error");
        }
      } catch (error) {
        showToast("Failed to cancel job", "error");
      } finally {
        hidePageLoader();
      }
    },

    async deleteJob(jobId) {
      if (!confirm("Are you sure you want to delete this job?")) return;

      try {
        const response = await fetchWithCsrf(`/queue/${jobId}`, {
          method: "DELETE",
        });
        const data = await response.json();
        if (data.success) {
          showToast("Job deleted successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast(data.error, "error");
        }
      } catch (error) {
        showToast("Failed to delete job", "error");
      } finally {
        hidePageLoader();
      }
    },

    async deleteStatus(jobId) {
      if (
        !confirm(
          "Are you sure you want to delete this status from WhatsApp? This will remove it for all viewers.",
        )
      )
        return;

      try {
        showPageLoader();
        const response = await fetchWithCsrf(`/queue/${jobId}/status`, {
          method: "DELETE",
        });
        const data = await response.json();
        if (data.success) {
          showToast("Status deleted from WhatsApp successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast(data.error || "Failed to delete status", "error");
        }
      } catch (error) {
        console.error(error);
        showToast("Failed to delete status", "error");
      } finally {
        hidePageLoader();
      }
    },

    openReschedule(jobId) {
      this.selectedJobId = jobId;
      this.rescheduleDate = new Date().toISOString().slice(0, 16);
      document.getElementById("rescheduleModal").showModal();
    },

    async submitReschedule() {
      if (!this.rescheduleDate) {
        showToast("Please select a date and time", "warning");
        return;
      }

      try {
        const response = await fetchWithCsrf(
          `/queue/${this.selectedJobId}/reschedule`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scheduleAt: new Date(this.rescheduleDate).toISOString(),
            }),
          },
        );
        const data = await response.json();
        if (data.success) {
          document.getElementById("rescheduleModal").close();
          showToast("Job rescheduled successfully", "success");
          setTimeout(() => window.location.reload(), 1000);
        } else {
          showToast(data.error, "error");
        }
      } catch (error) {
        showToast("Failed to reschedule job", "error");
      } finally {
        hidePageLoader();
      }
    },
  };
}
