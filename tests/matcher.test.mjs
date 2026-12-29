import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

await import("../extension/src/matcher.js");
const { createMatcher, normalizeText, normalizeIssn } = globalThis.JournalMatcher;

const payload = JSON.parse(
  await readFile(path.join(root, "extension", "data", "journals.json"), "utf8")
);

const matcher = createMatcher(payload);

assert.ok(payload.journals.length > 20000, "expected >20000 journals");
assert.ok(
  payload.journals.every((r) => /^(C[1-4]|NA)$/.test(r.cas)),
  "all CAS values must be C1-C4 or NA"
);
assert.ok(
  payload.journals.every((r) => /^(Q[1-4]|NA)$/.test(r.jcr)),
  "all JCR values must be Q1-Q4 or NA"
);
assert.equal(payload.meta.journalCount, payload.journals.length);
const summary = JSON.parse(
  await readFile(path.join(root, "extension", "data", "meta.json"), "utf8")
);
assert.deepEqual(summary, payload.meta, "popup metadata must match the bundled data");

assert.equal(normalizeIssn("0007-9235"), "00079235");
assert.equal(normalizeText("CA-CANCER J CLIN"), "ca cancer j clin");

const byIssn = matcher.lookup({ issn: "0007-9235" });
assert.equal(byIssn.found, true);
assert.equal(byIssn.journal, "CA-A CANCER JOURNAL FOR CLINICIANS");
assert.equal(byIssn.impactFactor, "685.2");
assert.equal(byIssn.jcr, "Q1");
assert.equal(byIssn.cas, "C1");

const byName = matcher.lookup({
  name: "ca a cancer journal for clinicians",
});
assert.equal(byName.found, true);
assert.equal(byName.journal, "CA-A CANCER JOURNAL FOR CLINICIANS");

const byAbbrev = matcher.lookup({ abbrev: "Nat Rev Mol Cell Biol" });
assert.equal(byAbbrev.found, true);
assert.ok(byAbbrev.impactFactor !== "NA");
assert.match(byAbbrev.cas, /^C[1-4]$|^NA$/);

const missing = matcher.lookup({
  abbrev: "JOURNAL THAT DOES NOT EXIST",
  name: "Journal That Does Not Exist Anywhere",
});
assert.equal(missing.found, false);
assert.equal(missing.cas, "NA");

console.log("All matcher tests passed.");
