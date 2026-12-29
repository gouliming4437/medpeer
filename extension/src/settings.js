/* Shared by the popup, the PubMed content script and the service worker. */
globalThis.MedPeerSettings = Object.freeze({
  defaults: Object.freeze({
    showIF: true,
    showJCR: true,
    showCAS: true,
    pubpeerEndpoint: "",
  }),

  isPubPeerUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.host === "pubpeer.com" &&
        !url.username && !url.password;
    } catch {
      return false;
    }
  },
});
