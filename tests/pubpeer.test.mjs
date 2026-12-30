import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const endpoint = "https://pubpeer.com/v3/publications?devkey=fixture";
const item = { pmid: "12345", doi: "10.1234/Example" };
const discussion = "https://pubpeer.com/publications/TEST";
const record = (count) => ({ id: item.pmid, total_comments: count, url: discussion });

// Exercise the extension's actual message listener. Replace only Chrome and the network.
function worker() {
  let url = endpoint;
  let now = 1_700_000_000_000;
  let listener, closeTab;
  const session = {};
  const opened = [];
  const notifications = [];
  const listeners = [];
  const requests = [];
  const responses = [];
  const env = vm.createContext({
    URL, AbortSignal, Date: { now: () => now },
    chrome: {
      runtime: {
        getManifest: () => ({ version: "1" }),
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
        local: { get: async () => ({ pubpeerEndpoint: url }) },
        onChanged: { addListener: (fn) => listeners.push(fn) },
      },
    },
    fetch: async (target, options) => {
      requests.push({ target, body: JSON.parse(options.body) });
      const next = await responses.shift();
      if (next instanceof Error) throw next;
      return next instanceof Response ? next : Response.json(next);
    },
  });
  function load(path) {
    const file = new URL("../extension/" + path, import.meta.url);
    vm.runInContext(readFileSync(file, "utf8"), env, { filename: path });
  }
  env.importScripts = load;
  load("background.js");
  return {
    requests, responses, opened, notifications,
    advance: milliseconds => { now += milliseconds; },
    closeTab: id => closeTab(id),
    request(message, sender) {
      return new Promise(resolve => {
        if (!listener(message, sender, resolve)) resolve(undefined);
      });
    },
    configure(value) {
      const oldValue = url;
      url = value;
      for (const fn of listeners) fn({ pubpeerEndpoint: { oldValue, newValue: value } }, "local");
    },
    lookup(items = [item]) {
      return new Promise((resolve) => listener({ type: "pubpeer:lookup", items }, {}, resolve));
    },
  };
}

test("search-only mode never makes a lookup", async () => {
  const w = worker();
  w.configure("");
  assert.equal((await w.lookup()).ok, false);
  assert.equal(w.requests.length, 0);
});

const paperPage = { url: "https://pubmed.ncbi.nlm.nih.gov/12345/", tab: { id: 1 } };
const peerPage = { url: discussion + "?source=example#2", tab: { id: 3 } };
const observed = { type: "pubpeer:page-count", doi: "10.1234/example", count: 3 };
const readPages = { type: "pubpeer:read-counts", items: [item] };

test("an opened publication updates matching PubMed tabs without any API call", async () => {
  const w = worker();
  w.configure("");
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

test("a mixed batch preserves positive and explicit zero counts and caches both", async () => {
  const w = worker();
  const items = [item, { pmid: "98765" }];
  w.responses.push({ feedbacks: [record("3"), { pmid: 98765, total_comments: 0 }] });
  const { results } = await w.lookup(items);
  assert.equal(results["12345"].count, 3);
  assert.equal(results["12345"].url, discussion);
  assert.equal(results["98765"].count, 0);
  assert.deepEqual(w.requests[0].body.pmids, ["12345", "98765"]);
  await w.lookup(items);
  assert.equal(w.requests.length, 1);
});

test("an absent article or missing count is unknown, including in a partial batch", async () => {
  const w = worker();
  w.responses.push({ feedbacks: [record(2), { id: "55555" }] });
  const { results } = await w.lookup([item, { pmid: "55555" }, { pmid: "11111" }]);
  assert.equal(results["12345"].count, 2);
  assert.equal(results["55555"]?.count, undefined);
  assert.equal(results["11111"]?.count, undefined);
});

test("failures cannot become a cached zero even with HTTP 200", async () => {
  for (const bad of [
    { error: "no access" }, { error: "rate limited", feedbacks: [] }, { data: [] },
    { feedbacks: [] }, null, new Response("bad JSON"), new Response(null, { status: 429 }),
    new Error("offline"), ...["", "NaN", "  ", "0.5", null, -1, false, 0.5].map(n => [record(n)]),
  ]) {
    const w = worker();
    w.responses.push(bad, [record(4)]);
    const first = await w.lookup();
    assert.equal(first.results?.[item.pmid]?.count, undefined, JSON.stringify(bad));
    assert.equal((await w.lookup()).results[item.pmid].count, 4);
    assert.equal(w.requests.length, 2);
  }
});

test("keep a valid count but discard a non-PubPeer destination", async () => {
  const w = worker();
  w.responses.push([{ doi: item.doi.toLowerCase(), totalComments: 1, url: "https://example.org/path" }]);
  const result = (await w.lookup()).results[item.pmid];
  assert.equal(result.count, 1);
  assert.equal(result.url, "");
});

test("changing endpoint drops cached counts", async () => {
  const w = worker();
  w.responses.push([record(1)], [record(3)]);
  await w.lookup();
  w.configure(endpoint + "2");
  assert.equal((await w.lookup()).results[item.pmid].count, 3);
  assert.equal(w.requests[1].target, endpoint + "2");
});

test("late results from an old endpoint do not overwrite newer ones", async () => {
  const w = worker();
  let finish;
  w.responses.push(new Promise(resolve => { finish = resolve; }), [record(0)]);
  const old = w.lookup();
  await new Promise(resolve => setImmediate(resolve));
  w.configure(endpoint + "2");
  assert.equal((await w.lookup()).results[item.pmid].count, 0);
  finish([record(5)]);
  await old;
  assert.equal((await w.lookup()).results[item.pmid].count, 0);
});

test("only the supported HTTPS origin is eligible for PubPeer lookups", async () => {
  for (const url of ["http://pubpeer.com/v3", "https://other.pubpeer.com/v3",
    "https://pubpeer.com:8443/v3", "https://example.org/v3"]) {
    const w = worker();
    w.configure(url);
    assert.equal((await w.lookup()).ok, false);
    assert.equal(w.requests.length, 0);
  }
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
