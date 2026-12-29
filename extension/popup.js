/* Popup: display options, optional PubPeer endpoint, bundled data info. */
(function () {
  "use strict";

  const DEFAULTS = {
    showIF: true,
    showJCR: true,
    showCAS: true,
    pubpeerEndpoint: "",
  };

  const els = {
    showIF: document.getElementById("showIF"),
    showJCR: document.getElementById("showJCR"),
    showCAS: document.getElementById("showCAS"),
    pubpeerEndpoint: document.getElementById("pubpeerEndpoint"),
    saveEndpoint: document.getElementById("saveEndpoint"),
    endpointStatus: document.getElementById("endpointStatus"),
    dataVersion: document.getElementById("dataVersion"),
    jcrYear: document.getElementById("jcrYear"),
    casYear: document.getElementById("casYear"),
    journalCount: document.getElementById("journalCount"),
  };

  function isValidEndpoint(value) {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        (url.hostname === "pubpeer.com" ||
          url.hostname.endsWith(".pubpeer.com"))
      );
    } catch {
      return false;
    }
  }

  function setStatus(text, isError) {
    els.endpointStatus.textContent = text;
    els.endpointStatus.className = isError ? "status error" : "status";
  }

  async function init() {
    const stored = await chrome.storage.local.get(DEFAULTS);
    els.showIF.checked = Boolean(stored.showIF);
    els.showJCR.checked = Boolean(stored.showJCR);
    els.showCAS.checked = Boolean(stored.showCAS);
    els.pubpeerEndpoint.value = stored.pubpeerEndpoint || "";

    for (const key of ["showIF", "showJCR", "showCAS"]) {
      els[key].addEventListener("change", () => {
        chrome.storage.local.set({ [key]: els[key].checked });
      });
    }

    els.saveEndpoint.addEventListener("click", () => {
      const value = els.pubpeerEndpoint.value.trim();
      if (value && !isValidEndpoint(value)) {
        setStatus("Endpoint must start with https://pubpeer.com/", true);
        return;
      }
      chrome.storage.local.set({ pubpeerEndpoint: value }, () => {
        setStatus(value ? "Endpoint saved." : "Using PubPeer search links.", false);
      });
    });

    try {
      const response = await fetch(chrome.runtime.getURL("data/journals.json"));
      const payload = await response.json();
      const meta = payload.meta || {};
      els.dataVersion.textContent = meta.dataVersion || "—";
      els.jcrYear.textContent = meta.jcrYear ?? "—";
      els.casYear.textContent = meta.casYear ?? "—";
      els.journalCount.textContent = meta.journalCount ?? (payload.journals || []).length;
    } catch (err) {
      els.dataVersion.textContent = "Unavailable";
    }
  }

  init();
})();
