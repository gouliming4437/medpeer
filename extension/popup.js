/* Display preferences and bundled journal data. */
(async function () {
  "use strict";
  const { defaults } = MedPeerSettings;
  const byId = id => document.getElementById(id);
  const stored = await chrome.storage.local.get(defaults);

  for (const name of Object.keys(defaults)) {
    const checkbox = byId(name);
    checkbox.checked = Boolean(stored[name]);
    checkbox.onchange = () => chrome.storage.local.set({ [name]: checkbox.checked });
  }

  try {
    const response = await fetch(chrome.runtime.getURL("data/meta.json"));
    const { journalCount, dataVersion, jcrYear, casYear } = await response.json();
    byId("dataVersion").textContent = `${journalCount.toLocaleString("en-US")} journals · v${dataVersion}`;
    byId("years").textContent = `JCR ${jcrYear ?? "—"} · CAS ${casYear ?? "—"} · Stored locally`;
  } catch {
    byId("dataVersion").textContent = "Journal data info unavailable";
  }
})();
