(() => {
  const form = document.getElementById("login-form");
  const input = document.getElementById("participant-name");
  const errorBox = document.getElementById("login-error");
  const submitBtn = document.getElementById("login-btn");
  const btnText = submitBtn?.querySelector(".btn-text");
  const btnSpinner = submitBtn?.querySelector(".btn-spinner");

  if (!form || !input || !submitBtn) return;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    input.disabled = loading;
    if (btnText) btnText.textContent = loading ? "Checking Guest List..." : "Let's Go!";
    if (btnSpinner) btnSpinner.classList.toggle("hidden", !loading);
  }

  // Reload if restored from bfcache so server verifies device lock / session state.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      window.location.reload();
    }
  });

  input.addEventListener("input", clearError);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();

    const name = input.value.trim();
    if (!name) {
      showError("Please enter your registered name to continue.");
      input.focus();
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        showError(data.error || "Unable to verify your name. Please try again.");
        setLoading(false);
        input.focus();
        return;
      }

      document.body.classList.add("page-leaving");
      setTimeout(() => {
        window.location.href = data.redirect || "/wheel";
      }, 280);
    } catch (_err) {
      showError("Network error while connecting to the North Pole server. Please try again.");
      setLoading(false);
    }
  });
})();
