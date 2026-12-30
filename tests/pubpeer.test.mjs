import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const item = { pmid: "12345", doi: "10.1234/Example" };
const discussion = "https://pubpeer.com/publications/TEST";
// Exercise the real worker through its Chrome messaging boundary.
function worker() {
  const local = { showIF: false, showJCR: true, showCAS: false, pubpeerEndpoint: "legacy-setting" };
  let now = 1_700_000_000_000;
  let listener, closeTab, onInstall;
  const session = {};
  const opened = [];
  const notifications = [];
  const requests = [];
  const env = vm.createContext({
    URL, Date: { now: () => now },
    chrome: {
      runtime: {
        onInstalled: { addListener: fn => { onInstall = fn; } },
        onMessage: { addListener: (fn) => { listener = fn; } },
      },
      tabs: {
        onRemoved: { addListener: fn => { closeTab = fn; } },
        query: async () => [{ id: 1, incognito: false }, { id: 2, incognito: true }],
        sendMessage: async (id, message) => notifications.push({ id, message }),
        create: async () => ({ id: 10 + opened.length }),
        update: async (id, options) => opened.push({ id, ...options }),
      },
      storage: {
        session: {
          get: async key => Object.fromEntries(
            [key].flat().filter(k => k in session).map(k => [k, session[k]])
          ),
          set: async values => Object.assign(session, values),
          remove: async key => { delete session[key]; },
        },
        local: {
          get: async () => ({ ...local }),
          remove: async key => { delete local[key]; },
        },
        onChanged: { addListener() {} },
      },
    },
    fetch: async url => {
      requests.push(url);
      throw Error("Unexpected network request");
    },
  });
  function load(path) {
    const file = new URL("../extension/" + path, import.meta.url);
    vm.runInContext(readFileSync(file, "utf8"), env, { filename: path });
  }
  env.importScripts = load;
  load("background.js");
  return {
    requests, local, opened, notifications,
    upgrade: () => onInstall?.({ reason: "update" }),
    advance: milliseconds => { now += milliseconds; },
    closeTab: id => closeTab(id),
    request(message, sender) {
      return new Promise(resolve => {
        if (!listener(message, sender, resolve)) resolve(undefined);
      });
    },
  };
}

test("upgrade clears only the obsolete endpoint and preserves display choices", async () => {
  const w = worker();
  await w.upgrade();
  await w.upgrade();
  assert.deepEqual(w.local, { showIF: false, showJCR: true, showCAS: false });
  assert.deepEqual(w.requests, []);
});

test("a stale lookup message cannot send a request even when an old endpoint exists", async () => {
  const w = worker();
  const reply = await w.request({ type: "pubpeer:lookup", items: [item] }, paperPage);
  assert.equal(reply, undefined);
  assert.deepEqual(w.requests, []);
});

const paperPage = { url: "https://pubmed.ncbi.nlm.nih.gov/12345/", tab: { id: 1 } };
const peerPage = { url: discussion + "?source=example#2", tab: { id: 3 } };
const observed = { type: "pubpeer:page-count", doi: "10.1234/example", count: 3 };
const readPages = { type: "pubpeer:read-counts", items: [item] };

test("an opened publication updates matching PubMed tabs without any API call", async () => {
  const w = worker();
  assert.ok((await w.request(observed, peerPage))?.ok);
  assert.deepEqual(w.notifications.map(n => n.id), [1]);
  const reply = await w.request(readPages, paperPage);
  assert.equal(reply.results[item.pmid].count, 3);
  assert.equal(reply.results[item.pmid].url, discussion);
  assert.equal(w.requests.length, 0);
  assert.equal((await w.request(readPages, { ...paperPage, tab: { incognito: true } })).results[item.pmid], undefined);
  assert.equal((await w.request(readPages, peerPage)).ok, false);
});

test("same PMID with a conflicting DOI never borrows a discussion", async () => {
  const w = worker();
  assert.ok((await w.request({ ...observed, pmid: item.pmid }, peerPage))?.ok);
  const bad = await w.request({ ...readPages, items: [{ ...item, doi: "10.5555/different" }] }, paperPage);
  assert.equal(bad.results[item.pmid], undefined);
  const byPmid = await w.request({ ...readPages, items: [{ pmid: item.pmid }] }, paperPage);
  assert.equal(byPmid.results[item.pmid].count, 3);
});

test("no publication, invalid totals and missing article IDs cannot create observations", async () => {
  const w = worker();
  for (const [value, sender] of [
    [observed, paperPage], [observed, { ...peerPage, url: "https://pubpeer.com/search" }],
    [{ ...observed, count: -1 }, peerPage], [{ ...observed, count: null }, peerPage],
    [{ ...observed, doi: "" }, peerPage],
  ]) assert.equal((await w.request(value, sender))?.ok, false);
  assert.equal(w.notifications.length, 0);
});

test("a new page total replaces a prior count and a numeric zero remains zero", async () => {
  const w = worker();
  for (const count of [3, 4, 0]) {
    assert.ok((await w.request({ ...observed, count }, peerPage))?.ok);
    assert.equal((await w.request(readPages, paperPage)).results[item.pmid].count, count);
  }
});

test("an observed count expires after 30 minutes and remains distinct from an explicit zero", async () => {
  const w = worker();
  await w.request(observed, peerPage);
  w.advance(30 * 60 * 1000 - 1);
  assert.equal((await w.request(readPages, paperPage)).results[item.pmid].count, 3);
  w.advance(1);
  assert.equal((await w.request(readPages, paperPage)).results[item.pmid], undefined);
  assert.equal(w.requests.length, 0);
});

test("opening a draft is restricted to a PubMed content script", async () => {
  const w = worker();
  const reply = await w.request({ type: "pubpeer:open-draft", draft: { pmid: "10001", text: "A" } },
    { tab: { id: 1 }, url: "https://pubpeer.com/search" });
  assert.equal(reply?.ok, false);
});

test("only the destination tab can fetch or clear its pending draft", async () => {
  const w = worker();
  const from = { tab: { id: 1 }, url: "https://pubmed.ncbi.nlm.nih.gov/10001/" };
  const to = (id) => ({ tab: { id }, url: "https://pubpeer.com/search" });
  const open = (text) => w.request({ type: "pubpeer:open-draft",
    draft: { pmid: "10001", doi: "10.1000/sample", targetUrl: "https://example.org", text } }, from);
  const load = (id) => w.request({ type: "pubpeer:get-draft" }, to(id));
  assert.ok((await open("one")).ok);
  assert.ok((await open("two")).ok);
  assert.equal(w.opened[0].url, "https://pubpeer.com/search?q=10.1000%2Fsample");
  const [first, second] = w.opened.map(tab => tab.id);
  assert.equal((await load(first)).draft.text, "one");
  assert.equal((await load(second)).draft.text, "two");
  assert.ok(!(await load(99)).draft);
  await w.request({ type: "pubpeer:clear-draft" }, to(second));
  assert.ok(!(await load(second)).draft);
  assert.equal((await load(first)).draft.text, "one");
  await w.closeTab(first);
  assert.ok(!(await load(first)).draft);
});
