/* Journal matching logic shared by the content script and Node tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.JournalMatcher = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeIssn(value) {
    return String(value || "")
      .toUpperCase()
      .replace(/[^0-9X]/g, "");
  }

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function bigramDice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const grams = new Map();
    for (let i = 0; i < a.length - 1; i++) {
      const g = a.slice(i, i + 2);
      grams.set(g, (grams.get(g) || 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < b.length - 1; i++) {
      const g = b.slice(i, i + 2);
      const n = grams.get(g) || 0;
      if (n > 0) {
        grams.set(g, n - 1);
        overlap++;
      }
    }
    return (2 * overlap) / (a.length - 1 + b.length - 1);
  }

  function createMatcher(payload) {
    const records = Array.isArray(payload) ? payload : payload.journals || [];
    const byIssn = new Map();
    const byAbbrev = new Map();
    const byName = new Map();

    function addToMap(map, key, record) {
      if (!key) return;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, record);
      } else if (existing.if === "NA" && record.if !== "NA") {
        map.set(key, record);
      }
    }

    for (const record of records) {
      addToMap(byIssn, normalizeIssn(record.issn), record);
      addToMap(byIssn, normalizeIssn(record.eissn), record);
      addToMap(byAbbrev, normalizeText(record.abbrev), record);
      addToMap(byName, normalizeText(record.journal), record);
    }

    function format(record) {
      if (!record) return null;
      return {
        found: true,
        journal: record.journal,
        abbrev: record.abbrev,
        impactFactor: record.if,
        jcr: record.jcr,
        cas: record.cas,
        top: record.top,
      };
    }

    function lookup(criteria) {
      const c = criteria || {};
      const issns = [normalizeIssn(c.issn), normalizeIssn(c.eissn)].filter(Boolean);
      for (const issn of issns) {
        if (byIssn.has(issn)) return format(byIssn.get(issn));
      }

      const abbrev = normalizeText(c.abbrev || c.abbreviation);
      if (abbrev && byAbbrev.has(abbrev)) return format(byAbbrev.get(abbrev));

      const name = normalizeText(c.name || c.journal);
      if (name) {
        if (byName.has(name)) return format(byName.get(name));
        // Try name without a leading "the "
        if (name.startsWith("the ") && byName.has(name.slice(4))) {
          return format(byName.get(name.slice(4)));
        }
        // Small fuzzy fallback for full titles that differ slightly.
        let best = null;
        let bestScore = 0;
        for (const [key, record] of byName) {
          if (Math.abs(key.length - name.length) > 12) continue;
          const score = bigramDice(name, key);
          if (score > bestScore) {
            bestScore = score;
            best = record;
          }
        }
        if (best && bestScore >= 0.93) return format(best);
      }

      return { found: false, impactFactor: "NA", jcr: "NA", cas: "NA", top: "0" };
    }

    return { lookup, size: records.length };
  }

  return { createMatcher, normalizeText, normalizeIssn, bigramDice };
});
