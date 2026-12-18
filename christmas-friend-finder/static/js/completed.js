(() => {
  const lockedUrl = window.location.href;

  // Replace current history entry and trap browser Back navigation on /completed.
  function lockHistory() {
    try {
      window.history.replaceState({ turnCompleted: true }, "", lockedUrl);
      window.history.pushState({ turnCompleted: true }, "", lockedUrl);
    } catch (_err) {
      // Server-side route guards still enforce completion lock even if History API fails.
    }
  }

  lockHistory();

  window.addEventListener("popstate", () => {
    try {
      window.history.pushState({ turnCompleted: true }, "", lockedUrl);
    } catch (_err) {
      window.location.replace("/completed");
    }
  });

  // Guard against browser Back-Forward Cache (bfcache) restoring stale pages.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      window.location.reload();
    }
  });
})();
