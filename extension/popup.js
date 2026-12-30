/* Settings are local. The popup never tests an endpoint by sending article data. */
(async function () {
  "use strict";
  const { defaults, isPubPeerUrl } = MedPeerSettings;
  const byId = id => document.getElementById(id);
  const input = byId("pubpeerEndpoint");
  const status = byId("endpointStatus");
  const stored = await chrome.storage.local.get(defaults);

  for (const name of ["showIF", "showJCR", "showCAS"]) {
    const checkbox = byId(name);
    checkbox.checked = Boolean(stored[name]);
    checkbox.onchange = () => chrome.storage.local.set({ [name]: checkbox.checked });
  }

  function showMode(value) {
    input.value = value;
    byId("mode").textContent = !value
      ? "Open a PubPeer discussion to see its count on the matching PubMed article."
      : isPubPeerUrl(value) ? "Automatic lookup configured" : "Check your endpoint URL";
    byId("clearEndpoint").hidden = !value;
  }

  function feedback(message, error = false) {
    status.classList.toggle("error", error);
    status.textContent = message;
  }

  async function save(value) {
    if (value && !isPubPeerUrl(value)) {
      feedback("Enter a URL starting with https://pubpeer.com/", true);
      input.focus();
      return;
    }
    try {
      await chrome.storage.local.set({ pubpeerEndpoint: value });
      showMode(value);
      feedback(value ? "Endpoint saved." : "Automatic lookup is off.");
    } catch {
      feedback("Couldn’t save the setting. Try again.", true);
    }
  }

  showMode(stored.pubpeerEndpoint);
  input.oninput = () => feedback("");
  byId("endpointForm").onsubmit = (event) => {
    event.preventDefault();
    save(input.value.trim());
  };
  byId("clearEndpoint").onclick = () => save("");

  try {
    const response = await fetch(chrome.runtime.getURL("data/meta.json"));
    const { journalCount, dataVersion, jcrYear, casYear } = await response.json();
    byId("dataVersion").textContent = `${journalCount.toLocaleString("en-US")} journals · v${dataVersion}`;
    byId("years").textContent = `JCR ${jcrYear ?? "—"} · CAS ${casYear ?? "—"} · Stored locally`;
  } catch {
    byId("dataVersion").textContent = "Journal data info unavailable";
  }
})();
