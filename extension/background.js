/* Background service worker: optional PubPeer comment lookup via a configured endpoint. */

const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map(); // key -> { ts, value }

function isValidPubPeerEndpoint(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "pubpeer.com" || url.hostname.endsWith(".pubpeer.com"))
    );
  } catch {
    return false;
  }
}

function feedbackKeys(feedback) {
  const keys = new Set();
  for (const field of [feedback.id, feedback.pmid, feedback.doi, feedback.DOI]) {
    if (field !== undefined && field !== null && String(field).trim() !== "") {
      keys.add(String(field).trim().toLowerCase());
    }
  }
  return keys;
}

async function lookupPubPeer(items) {
  const options = await chrome.storage.local.get({ pubpeerEndpoint: "" });
  const endpoint = String(options.pubpeerEndpoint || "").trim();
  if (!endpoint) {
    return { ok: false, error: "no-endpoint" };
  }
  if (!isValidPubPeerEndpoint(endpoint)) {
    return { ok: false, error: "invalid-endpoint" };
  }

  const now = Date.now();
  const results = {};
  const missing = [];
  for (const item of items) {
    const key = String(item.pmid || item.doi || "");
    if (!key) continue;
    const cached = cache.get(key);
    if (cached && now - cached.ts < CACHE_TTL_MS) {
      results[key] = cached.value;
    } else {
      missing.push(item);
    }
  }

  if (missing.length === 0) {
    return { ok: true, results };
  }

  const pmids = missing.map((item) => String(item.pmid || "")).filter(Boolean);
  if (pmids.length === 0) {
    return { ok: false, error: "no-pmids" };
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=UTF-8" },
      body: JSON.stringify({
        version: chrome.runtime.getManifest().version,
        browser: "Chrome",
        urls: [],
        pmids,
      }),
    });
  } catch (err) {
    return { ok: false, error: "network-error" };
  }

  if (!response.ok) {
    return { ok: false, error: `http-${response.status}` };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, error: "invalid-json" };
  }

  const feedbacks = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.feedbacks)
      ? payload.feedbacks
      : [];

  const mapped = feedbacks.map((feedback) => ({
    keys: feedbackKeys(feedback),
    count: Number(feedback.total_comments ?? feedback.totalComments ?? 0) || 0,
    url: String(feedback.url || ""),
    users: Array.isArray(feedback.users) ? feedback.users.join(", ") : String(feedback.users || ""),
  }));

  for (const item of missing) {
    const key = String(item.pmid || item.doi || "");
    const pmid = String(item.pmid || "").trim().toLowerCase();
    const doi = String(item.doi || "").trim().toLowerCase();
    const match = mapped.find(
      (entry) =>
        (pmid && entry.keys.has(pmid)) || (doi && entry.keys.has(doi))
    );
    const value = match
      ? { count: match.count, url: match.url, users: match.users }
      : { count: 0, url: "", users: "" };
    results[key] = value;
    cache.set(key, { ts: now, value });
  }

  return { ok: true, results };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "pubpeer:lookup") {
    lookupPubPeer(Array.isArray(message.items) ? message.items : [])
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: "lookup-failed" }));
    return true;
  }
  return false;
});
