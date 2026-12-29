/* Optional PubPeer comment counts. A missing result is unknown, never a zero. */
importScripts("src/settings.js");

const CACHE_TTL_MS = 30 * 60 * 1000;
let peerCache = new Map();

chrome.storage.onChanged.addListener((changes, area) => {
  // Detach the old map so late responses cannot populate the new cache.
  if (area === "local" && changes.pubpeerEndpoint) peerCache = new Map();
});

function parseCount(value) {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function indexFeedback(payload) {
  if (!payload || payload.error || payload.success === false || payload.ok === false) return null;
  const entries = Array.isArray(payload) ? payload : payload.feedbacks;
  if (!Array.isArray(entries)) return null;

  const index = new Map();
  for (const entry of entries) {
    if (!entry || entry.error) continue;
    const count = parseCount(entry.total_comments ?? entry.totalComments);
    if (count === null) continue;
    const url = typeof entry.url === "string" && MedPeerSettings.isPubPeerUrl(entry.url)
      ? entry.url : "";
    const users = Array.isArray(entry.users) ? entry.users.join(", ") : String(entry.users || "");
    const result = { count, url, users };
    for (const id of [entry.id, entry.pmid, entry.doi, entry.DOI]) {
      const key = String(id ?? "").trim().toLowerCase();
      if (key) index.set(key, result);
    }
  }
  return index;
}

async function lookupPubPeer(items) {
  const cache = peerCache;
  const stored = await chrome.storage.local.get({ pubpeerEndpoint: "" });
  const endpoint = String(stored.pubpeerEndpoint || "").trim();
  if (!endpoint) return { ok: false, error: "no-endpoint" };
  if (!MedPeerSettings.isPubPeerUrl(endpoint)) return { ok: false, error: "invalid-endpoint" };

  const results = {};
  const missing = new Map();
  for (const item of items) {
    const pmid = String(item.pmid || "").trim();
    if (!/^\d+$/.test(pmid)) continue;
    const cached = cache.get(pmid);
    if (cached && cached.endpoint === endpoint && Date.now() - cached.ts < CACHE_TTL_MS) {
      results[pmid] = cached.value;
    } else {
      missing.set(pmid, String(item.doi || "").trim().toLowerCase());
    }
  }
  if (!missing.size) return { ok: true, results };

  // Preserve known hits if the network request for the remaining articles fails.
  const failure = (error) => ({ ok: false, error, results });
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json;charset=UTF-8" },
      body: JSON.stringify({
        version: chrome.runtime.getManifest().version,
        browser: "Chrome",
        urls: [],
        pmids: [...missing.keys()],
      }),
    });
  } catch {
    return failure("network-error");
  }
  if (!response.ok) return failure(`http-${response.status}`);

  let index;
  try {
    index = indexFeedback(await response.json());
  } catch {
    return failure("invalid-json");
  }
  if (!index) return failure("invalid-response");

  for (const [pmid, doi] of missing) {
    const value = index.get(pmid) || index.get(doi);
    if (!value) continue;
    results[pmid] = value;
    cache.set(pmid, { endpoint, ts: Date.now(), value });
  }
  return { ok: true, results };
}

// Record the draft before navigation. Only the new tab can retrieve its own draft.
const draftKey = tabId => "pubpeer:draft:" + tabId;

async function openDraft(draft, sender) {
  if (new URL(sender.url).origin !== "https://pubmed.ncbi.nlm.nih.gov" ||
      !/^\d+$/.test(draft?.pmid) || !draft.text?.trim()) return { ok: false };

  const direct = MedPeerSettings.isPubPeerUrl(draft.targetUrl) &&
    new URL(draft.targetUrl).pathname.startsWith("/publications/");
  const url = direct ? draft.targetUrl :
    "https://pubpeer.com/search?q=" + encodeURIComponent(draft.doi || draft.pmid);
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  const key = draftKey(tab.id);
  try {
    await chrome.storage.session.set({ [key]: { ...draft, targetUrl: url } });
    await chrome.tabs.update(tab.id, { url, active: true });
    return { ok: true };
  } catch {
    await chrome.storage.session.remove(key);
    await chrome.tabs.remove(tab.id).catch(() => {});
    return { ok: false };
  }
}

async function tabDraft(sender, clear) {
  if (!sender.tab || !MedPeerSettings.isPubPeerUrl(sender.url)) return { ok: false };
  const key = draftKey(sender.tab.id);
  if (clear) {
    await chrome.storage.session.remove(key);
    return { ok: true };
  }
  return { ok: true, draft: (await chrome.storage.session.get(key))[key] };
}

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(draftKey(tabId)));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  let result;
  switch (message?.type) {
    case "pubpeer:lookup":
      result = lookupPubPeer(Array.isArray(message.items) ? message.items : []);
      break;
    case "pubpeer:open-draft":
      result = openDraft(message.draft, sender);
      break;
    case "pubpeer:get-draft":
    case "pubpeer:clear-draft":
      result = tabDraft(sender, message.type === "pubpeer:clear-draft");
      break;
    default:
      return false;
  }
  result.then(sendResponse).catch(() => sendResponse({ ok: false }));
  return true;
});
