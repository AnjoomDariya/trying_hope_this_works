(() => {
  const authForm = document.getElementById("organizer-auth-form");
  const pinInput = document.getElementById("organizer-pin");
  const authError = document.getElementById("organizer-auth-error");

  if (authForm && pinInput) {
    authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      authError.classList.add("hidden");
      const pin = pinInput.value.trim();
      const resp = await fetch("/api/organizer/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        authError.textContent = data.error || "Incorrect passcode.";
        authError.classList.remove("hidden");
        return;
      }
      window.location.reload();
    });
    return;
  }

  const addForm = document.getElementById("add-participant-form");
  const newNameInput = document.getElementById("new-participant-name");
  const feedback = document.getElementById("organizer-feedback");
  const tbody = document.getElementById("participants-tbody");
  const resetDeviceBtn = document.getElementById("reset-device-btn");
  const resetBtn = document.getElementById("reset-event-btn");
  const logoutBtn = document.getElementById("organizer-logout-btn");

  function showFeedback(message, isError = false) {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.remove("hidden", "alert-error", "alert-success");
    feedback.classList.add(isError ? "alert-error" : "alert-success");
  }

  if (addForm && newNameInput) {
    addForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = newNameInput.value.trim();
      if (!name) {
        showFeedback("Please enter a participant name.", true);
        return;
      }
      const resp = await fetch("/api/organizer/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        showFeedback(data.error || "Could not add participant.", true);
        return;
      }
      window.location.reload();
    });
  }

  if (tbody) {
    tbody.addEventListener("click", async (e) => {
      const btn = e.target.closest(".delete-participant-btn");
      if (!btn) return;
      const pid = btn.dataset.id;
      const name = btn.dataset.name;
      if (!confirm(`Remove "${name}" from the guest list?`)) return;

      const resp = await fetch(`/api/organizer/participants/${pid}`, {
        method: "DELETE",
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        showFeedback(data.error || "Could not remove participant.", true);
        return;
      }
      window.location.reload();
    });
  }

  if (resetDeviceBtn) {
    resetDeviceBtn.addEventListener("click", async () => {
      resetDeviceBtn.disabled = true;
      try {
        const resp = await fetch("/api/organizer/reset-device", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.ok) {
          showFeedback(data.error || "Could not reset device session.", true);
          resetDeviceBtn.disabled = false;
          return;
        }
        window.location.replace(data.redirect || "/");
      } catch (_err) {
        showFeedback("Network error while resetting the device. Please try again.", true);
        resetDeviceBtn.disabled = false;
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", async () => {
      if (
        !confirm(
          "Reset all Christmas Friend assignments? Everyone will be able to spin again."
        )
      ) {
        return;
      }
      const resp = await fetch("/api/organizer/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        showFeedback(data.error || "Could not reset event.", true);
        return;
      }
      window.location.reload();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await fetch("/api/organizer/logout", { method: "POST" });
      window.location.reload();
    });
  }
})();
