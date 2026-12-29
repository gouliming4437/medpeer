#!/usr/bin/env node
/**
 * Build extension/data/journals.json from data-src/journals.csv + data-src/meta.json.
 *
 * CSV columns:
 *   journal,abbrev,issn,eissn,if,jcr,cas,top
 *
 * - `cas` accepts C1-C4 (preferred). Legacy B1-B4 is converted to C1-C4.
 * - `jcr` accepts Q1-Q4 or NA.
 * - `if` accepts a number-like string or NA.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "data-src");
const outDir = path.join(root, "extension", "data");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      if (row.length > 1 || row[0].trim() !== "") rows.push(row);
      row = [];
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0].trim() !== "") rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const obj = {};
    header.forEach((h, i) => (obj[h] = (r[i] ?? "").trim()));
    return obj;
  });
}

function normalizeJcr(value) {
  const v = (value || "").trim().toUpperCase();
  if (v === "Q1" || v === "Q2" || v === "Q3" || v === "Q4") return v;
  return "NA";
}

function normalizeCas(value) {
  let v = (value || "").trim().toUpperCase();
  if (/^B[1-4]$/.test(v)) v = "C" + v.slice(1);
  if (/^C[1-4]$/.test(v)) return v;
  return "NA";
}

function normalizeIf(value) {
  const v = (value || "").trim();
  if (!v || /^n\/?a$/i.test(v)) return "NA";
  return v;
}

function normalizeTop(value) {
  const v = (value || "").trim();
  if (v === "1" || /^true$/i.test(v) || /^yes$/i.test(v)) return "1";
  return "0";
}

const csvPath = path.join(srcDir, "journals.csv");
const metaPath = path.join(srcDir, "meta.json");

const csvText = await readFile(csvPath, "utf8");
const meta = JSON.parse(await readFile(metaPath, "utf8"));
const rows = parseCsv(csvText);

const journals = [];
const seen = new Set();
let convertedCas = 0;

for (const row of rows) {
  const name = row.journal;
  if (!name) continue;
  const casRaw = (row.cas || "").trim().toUpperCase();
  if (/^B[1-4]$/.test(casRaw)) convertedCas++;
  const record = {
    journal: name,
    abbrev: row.abbrev || "",
    issn: row.issn || "",
    eissn: row.eissn || "",
    if: normalizeIf(row.if),
    jcr: normalizeJcr(row.jcr),
    cas: normalizeCas(row.cas),
    top: normalizeTop(row.top),
  };
  const key = `${record.journal.toLowerCase()}|${record.issn}|${record.eissn}`;
  if (seen.has(key)) continue;
  seen.add(key);
  journals.push(record);
}

const payload = {
  meta: {
    dataVersion: meta.dataVersion || "unknown",
    jcrYear: meta.jcrYear ?? null,
    casYear: meta.casYear ?? null,
    journalCount: journals.length,
    source: meta.source || "",
  },
  journals,
};

await mkdir(outDir, { recursive: true });
const outPath = path.join(outDir, "journals.json");
await writeFile(outPath, JSON.stringify(payload), "utf8");
// The popup only needs the release information, not the complete journal list.
await writeFile(path.join(outDir, "meta.json"), JSON.stringify(payload.meta, null, 2) + "\n", "utf8");
console.log(
  `Built ${outPath}: ${journals.length} journals, dataVersion=${payload.meta.dataVersion}` +
    (convertedCas ? `, converted ${convertedCas} legacy B* CAS blocks to C*` : "")
);
