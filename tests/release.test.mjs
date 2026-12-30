import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const manifest = JSON.parse(read("extension/manifest.json"));
const popup = read("extension/popup.html");
const name = "MedPeer – Journal Metrics for PubMed";
const policy = "https://github.com/gouliming4437/medpeer/blob/main/PRIVACY.md";

test("manifest, toolbar and popup use the store name and matching version", () => {
  assert.equal(manifest.name, name);
  assert.equal(manifest.action.default_title, name);
  assert.ok(popup.includes(`<title>${name}</title>`));
  assert.equal(manifest.version, JSON.parse(read("package.json")).version);
  assert.ok(manifest.description.length <= 132);
});

test("the public privacy policy is reachable from the popup and the project homepage", () => {
  assert.ok(popup.includes(`href="${policy}"`));
  assert.match(read("README.md"), /\[Privacy policy\]\(PRIVACY\.md\)/i);
  const text = read("PRIVACY.md");
  assert.ok(text.includes(name));
  assert.match(text, /Limited Use/);
});

test("the popup offers the companion extension without requesting credentials", () => {
  assert.match(popup, /https:\/\/chromewebstore\.google\.com\/detail\/pubpeer\//);
  assert.doesNotMatch(popup, /<form|endpoint|api key|type="(?:url|password)"/i);
  assert.doesNotMatch(read("extension/popup.js"), /pubpeerEndpoint/);
  assert.doesNotMatch(read("extension/src/settings.js"), /pubpeerEndpoint/);
  assert.doesNotMatch(read("extension/src/pubmed.js"), /pubpeer:lookup|pubpeerEndpoint/);
});

test("the worker has no API request path or cross-origin PubPeer host grant", () => {
  assert.doesNotMatch(read("extension/background.js"), /fetch\s*\(|XMLHttpRequest|pubpeer:lookup|\/v3\/publications/);
  assert.deepEqual(manifest.host_permissions, ["https://pubmed.ncbi.nlm.nih.gov/*"]);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.content_scripts.flatMap(s => s.matches).sort(), [
    "https://pubmed.ncbi.nlm.nih.gov/*", "https://pubpeer.com/*",
  ]);
});
