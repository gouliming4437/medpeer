/* Local discussion counts and per-tab draft transfers. */
importScripts("src/settings.js");

const CACHE_TTL_MS = 30 * 60 * 1000;

// Older builds saved the full URL, which could include a key. Never read it.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "update") return chrome.storage.local.remove("pubpeerEndpoint");
});

// A count seen on a publication the reader opens can be reused locally. Session
// storage survives worker suspension. Keep private and regular windows separate.
function pageKeys(article, sender) {
  const prefix = sender.tab?.incognito ? "peer-private:" : "peer:";
  const doi = MedPeerSettings.doi(article.doi);
  const keys = [];
  if (doi) keys.push(prefix + doi);
  if (/^\d+$/.test(article.pmid)) keys.push(prefix + article.pmid);
  return keys;
}

async function rememberPage(message, sender) {
  const url = MedPeerSettings.publicationUrl(sender.url);
  const count = message.count;
  const keys = pageKeys(message, sender);
  if (!url || !sender.tab || !Number.isSafeInteger(count) || count < 0 || !keys.length) {
    return { ok: false };
  }

  const value = {
    count, url, ts: Date.now(), doi: MedPeerSettings.doi(message.doi),
    pmid: /^\d+$/.test(message.pmid) ? String(message.pmid) : "",
  };
  await chrome.storage.session.set(Object.fromEntries(keys.map(key => [key, value])));

  // Send only an invalidation signal. Each tab asks for its own papers.
  const tabs = await chrome.tabs.query({ url: "https://pubmed.ncbi.nlm.nih.gov/*" });
  await Promise.allSettled(tabs
    .filter(tab => Boolean(tab.incognito) === Boolean(sender.tab.incognito))
    .map(tab => chrome.tabs.sendMessage(tab.id, { type: "pubpeer:page-updated" })));
  return { ok: true };
}

async function readPageCounts(items, sender) {
  if (!sender.tab || new URL(sender.url).origin !== "https://pubmed.ncbi.nlm.nih.gov") {
    return { ok: false };
  }
  const keys = items.map(item => pageKeys(item, sender));
  const stored = await chrome.storage.session.get(keys.flat());
  const results = {};
  for (const [i, item] of items.entries()) {
    if (!/^\d+$/.test(item.pmid)) continue;
    const doi = MedPeerSettings.doi(item.doi);
    for (const key of keys[i]) {
      const record = stored[key];
      if (!record || Date.now() - record.ts >= CACHE_TTL_MS) continue;
      if (record.pmid && record.pmid !== String(item.pmid)) continue;
      if (record.doi && doi && record.doi !== doi) continue;
      results[item.pmid] = { count: record.count, url: record.url, ts: record.ts };
      break;
    }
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
    case "pubpeer:page-count":
      result = rememberPage(message, sender);
      break;
    case "pubpeer:read-counts":
      result = readPageCounts(message.items, sender);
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
