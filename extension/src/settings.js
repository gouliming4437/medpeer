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

  // Only a publication page can supply the count for a particular paper.
  publicationUrl(value) {
    if (!this.isPubPeerUrl(value)) return "";
    const url = new URL(value);
    const path = url.pathname.replace(/\/+$/, "");
    return /^\/publications\/[A-Za-z0-9_-]+$/.test(path) ? url.origin + path : "";
  },

  doi(value) {
    const id = String(value ?? "").trim().toLowerCase()
      .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, "");
    return /^10\.\d{4,9}\/\S+$/.test(id) ? id : "";
  },
});
