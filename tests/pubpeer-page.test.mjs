import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Run the real content script against a small publication header. One DOI is
// part of a reader's comment below the heading, so it must never identify the paper.
function publication({ heading = "3 Comments", doi = "10.1234/example", path = "/publications/ABC" } = {}) {
  const messages = [];
  const title = {
    textContent: heading,
    compareDocumentPosition: link => link.before ? 2 : 4,
  };
  const links = [{ href: "https://doi.org/10.5678/reference", before: false }];
  if (doi) links.unshift({ href: "https://doi.org/" + doi, before: true });
  let onChange;
  const context = vm.createContext({
    URL,
    location: new URL(path, "https://pubpeer.com"),
    Node: { DOCUMENT_POSITION_PRECEDING: 2 },
    document: {
      body: {},
      querySelector: () => null,
      querySelectorAll: selector => selector === "h2" ? [title] : links,
    },
    MutationObserver: class {
      constructor(callback) { onChange = callback; }
      observe() {}
    },
    window: { addEventListener() {} },
    setTimeout: fn => fn(),
    clearTimeout() {},
    chrome: { runtime: {
      id: "test",
      sendMessage: async message => {
        if (message.type === "pubpeer:page-count") messages.push({ ...message });
        return { ok: true };
      },
    } },
  });
  for (const filename of ["settings.js", "pubpeer.js"]) {
    const file = new URL("../extension/src/" + filename, import.meta.url);
    vm.runInContext(readFileSync(file, "utf8"), context, { filename });
  }
  return {
    messages,
    update(text) { title.textContent = text; onChange(); },
  };
}

test("reports the total for the header DOI and sends no comment text", () => {
  const page = publication({ doi: "10.1234/Example" });
  assert.deepEqual(page.messages, [
    { type: "pubpeer:page-count", doi: "10.1234/example", pmid: "", count: 3 },
  ]);
  page.update("3 COMMENTS");
  assert.equal(page.messages.length, 1);
  page.update("4 Comments");
  assert.equal(page.messages[1].count, 4);
});

test("a reference in a comment and a heading on a search page are not publication identities", () => {
  assert.deepEqual(publication({ doi: "" }).messages, []);
  assert.deepEqual(publication({ path: "/search?q=example" }).messages, []);
});

test("waits for a numeric count and handles singular and grouped totals", () => {
  const page = publication({ heading: "Comments" });
  assert.equal(page.messages.length, 0);
  page.update("1 comment");
  page.update("1,234 comments");
  assert.deepEqual(page.messages.map(m => m.count), [1, 1234]);
});
