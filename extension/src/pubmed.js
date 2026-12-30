/* PubMed content script: journal metrics badges + PubPeer links + comment draft composer. */
(function () {
  "use strict";

  const DEFAULTS = MedPeerSettings.defaults;
  const INLINE_ROW_CLASS = "jm-row";

  let options = { ...DEFAULTS };
  let matcher = null;
  let dataMeta = null;
  let scanTimer = null;
  let peerTimer = null;
  const peerQueue = new Map();
  let endpointGeneration = 0;

  function textOf(el) {
    return el && el.textContent ? el.textContent.trim() : "";
  }

  function metaContent(name) {
    const el = document.querySelector(`meta[name="${name}"]`);
    return el ? (el.getAttribute("content") || "").trim() : "";
  }

  function cleanDoi(raw) {
    return String(raw || "")
      .trim()
      .replace(/[.,;]+$/, "");
  }

  function searchUrlFor(item) {
    return `https://pubpeer.com/search?q=${encodeURIComponent(item.doi || item.pmid)}`;
  }

  function loadData() {
    return fetch(chrome.runtime.getURL("data/journals.json"))
      .then((res) => res.json())
      .then((payload) => {
        dataMeta = payload.meta || null;
        matcher = window.JournalMatcher.createMatcher(payload);
      })
      .catch((err) => {
        console.error("[Journal Metrics] Failed to load journal data", err);
        matcher = null;
      });
  }

  function parseSearchArticles() {
    const nodes = Array.from(
      document.querySelectorAll("article.full-docsum, article[data-article-id]")
    );
    const items = [];
    for (const article of nodes) {
      if (!article.querySelector(".docsum-title")) continue;
      if (article.dataset.jmDone === "1") continue;

      const pmidText = textOf(article.querySelector(".docsum-pmid"));
      const pmidMatch =
        pmidText.match(/\d+/) ||
        String(article.getAttribute("data-article-id") || "").match(/\d+/);
      if (!pmidMatch) continue;
      const pmid = pmidMatch[0];

      const citationEl =
        article.querySelector(".docsum-journal-citation.full-journal-citation") ||
        article.querySelector(".docsum-journal-citation");
      const citationText = textOf(citationEl);
      const abbrev = citationText.split(".")[0].trim();
      const doiMatch = citationText.match(/doi:\s*(10\.\d{4,9}\/[^\s]+)/i);
      const doi = doiMatch ? cleanDoi(doiMatch[1]) : "";
      const title = textOf(article.querySelector(".docsum-title"));
      const citationWrap =
        (citationEl && citationEl.closest(".docsum-citation")) || citationEl;

      items.push({
        key: `pmid:${pmid}`,
        pmid,
        doi,
        abbrev,
        name: "",
        issn: "",
        eissn: "",
        title,
        node: article,
        anchor: citationWrap,
      });
    }
    return items;
  }

  function parseArticlePage() {
    const match = location.pathname.match(/^\/(\d+)\/?$/);
    if (!match) return null;
    const pmid = match[1];
    const key = `pmid:${pmid}:page`;
    if (document.querySelector(`.${INLINE_ROW_CLASS}[data-jm-key="${key}"]`)) {
      return null;
    }

    const issnValues = Array.from(
      document.querySelectorAll('meta[name="citation_issn"]')
    )
      .map((el) => (el.getAttribute("content") || "").trim())
      .filter(Boolean);
    const issn = issnValues[0] || "";
    const eissn = issnValues[1] || "";

    const title = metaContent("citation_title") || document.title;
    const name =
      metaContent("citation_journal_title") ||
      textOf(document.querySelector("#full-view-journal-trigger"));
    const doi = metaContent("citation_doi") || textOf(document.querySelector(
      '#full-view-heading .identifier.doi a, #full-view-identifiers a[href*="doi.org/"]'
    ));

    const anchor =
      document.querySelector(".article-citation") ||
      document.querySelector("#full-view-journal-trigger") ||
      document.querySelector("h1");

    return {
      key,
      pmid,
      doi,
      abbrev: "",
      name,
      issn,
      eissn,
      title,
      node: null,
      anchor,
    };
  }

  const rows = new WeakMap();
  const drafts = new Map();

  function icon(path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const shape = document.createElementNS(svg.namespaceURI, "path");
    shape.setAttribute("d", path);
    svg.appendChild(shape);
    return svg;
  }

  function renderMetrics(row, metrics) {
    row.querySelector(".jm-metrics, .jm-missing")?.remove();
    if (!options.showIF && !options.showJCR && !options.showCAS) return;
    const group = document.createElement("span");
    if (metrics?.found) {
      group.className = "jm-metrics";
      const add = (label, value, description, year) => {
        const chip = document.createElement("span");
        chip.className = "jm-chip jm-" + label.toLowerCase();
        chip.title = [metrics.journal, description, year].filter(Boolean).join(" · ");
        const number = document.createElement("strong");
        number.textContent = value && value !== "NA" ? value : "—";
        chip.append(label + " ", number);
        group.appendChild(chip);
      };
      if (options.showIF) add("IF", metrics.impactFactor, "Impact factor", dataMeta?.jcrYear);
      if (options.showJCR) add("JCR", metrics.jcr, "JCR quartile", dataMeta?.jcrYear);
      if (options.showCAS) add("CAS", metrics.cas, "CAS block", dataMeta?.casYear);
    } else {
      group.className = "jm-missing";
      group.textContent = matcher ? "No journal match" : "Metrics unavailable";
    }
    row.prepend(group);
  }

  function renderPeer(item, link, state, result) {
    const count = result?.count;
    item.discussionUrl = count > 0 && result.url ? result.url : "";
    link.href = item.discussionUrl || searchUrlFor(item);
    link.dataset.state = state;
    link.className = "jm-peer-link";
    if (state === "positive" || state === "zero") {
      link.textContent = `PubPeer · ${count}`;
      const author = count && result.users ? " by " + result.users : "";
      link.title = `${count} ${count === 1 ? "comment" : "comments"} on PubPeer${author}`;
      if (count > 0) {
        link.classList.add("jm-peer-has");
        link.prepend(icon("M5 3h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9l-5 3v-3a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3Z M6 8h8 M6 11h5"));
      }
    } else if (state === "loading") {
      link.textContent = "PubPeer …";
      link.title = "Checking PubPeer for comments";
    } else if (state === "unavailable") {
      link.textContent = "PubPeer ";
      const detail = document.createElement("span");
      detail.textContent = "unavailable";
      link.appendChild(detail);
      link.title = "Comment count unavailable. Search PubPeer for this article.";
    } else {
      link.textContent = "PubPeer ↗";
      link.title = "Open the matching PubPeer discussion to show its comment count";
    }
    link.setAttribute("aria-label", link.title + " · PMID " + item.pmid);
  }

  function displayPeer(item, link) {
    const result = item.pageCount || item.inlineCount || item.apiCount;
    if (result) {
      renderPeer(item, link, result.count === 0 ? "zero" : "positive", result);
    } else {
      renderPeer(item, link, item.pending ? "loading" : options.pubpeerEndpoint ? "unavailable" : "off");
    }
  }

  // Reading session counts is entirely local and never initiates an API request.
  let readGeneration = 0;
  async function readPageCounts() {
    const generation = ++readGeneration;
    const entries = Array.from(document.querySelectorAll(".jm-row"), row => rows.get(row)).filter(Boolean);
    if (!entries.length) return;
    const items = entries.map(({ item }) => ({ pmid: item.pmid, doi: item.doi }));
    const reply = await chrome.runtime.sendMessage({ type: "pubpeer:read-counts", items })
      .catch(() => null);
    if (!reply?.ok || generation !== readGeneration) return;
    for (const { item, link } of entries) {
      const seen = reply.results[item.pmid];
      if (!link.isConnected || seen?.ts === item.pageCount?.ts) continue;
      item.pageCount = seen;
      displayPeer(item, link);
    }
  }

  // The official extension can annotate individual PMIDs on PubMed. Never use
  // page-level totals, which could refer to related articles or other results.
  function readInlineCounts() {
    const counts = new Map();
    for (const badge of document.querySelectorAll(".pp_comm")) {
      const anchor = badge.querySelector("a[href]");
      const url = MedPeerSettings.publicationUrl(anchor?.href);
      const id = textOf(badge.previousElementSibling).match(/^(?:PMID:\s*)?(\d+)$/i);
      const match = textOf(anchor).match(/\b([\d,]+)\s+comments?\s+on PubPeer\b/i);
      if (!id || !match || !url) continue;
      const count = Number(match[1].replaceAll(",", ""));
      if (Number.isSafeInteger(count)) counts.set(id[1], { count, url });
    }
    for (const row of document.querySelectorAll(".jm-row")) {
      const entry = rows.get(row);
      if (!entry) continue;
      const { item, link } = entry;
      const next = counts.get(item.pmid);
      if (item.inlineCount?.count === next?.count && item.inlineCount?.url === next?.url) continue;
      item.inlineCount = next;
      displayPeer(item, link);
    }
  }

  function queuePeer(item, link) {
    item.apiCount = null;
    item.pending = Boolean(options.pubpeerEndpoint);
    displayPeer(item, link);
    if (!item.pending) return;
    peerQueue.set(link, item);
    if (!peerTimer) peerTimer = setTimeout(flushPeerQueue, 80);
  }

  async function flushPeerQueue() {
    peerTimer = null;
    const generation = endpointGeneration;
    const batch = [...peerQueue].filter(([link]) => link.isConnected);
    peerQueue.clear();
    if (!batch.length) return;
    const items = batch.map(([, { pmid, doi }]) => ({ pmid, doi }));
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: "pubpeer:lookup", items });
    } catch {
      // Extension reloads and interrupted requests leave the search link available.
    }
    if (generation !== endpointGeneration) return;
    for (const [link, item] of batch) {
      if (!link.isConnected) continue;
      const result = response?.results?.[item.pmid];
      const count = result?.count;
      item.pending = false;
      item.apiCount = Number.isSafeInteger(count) && count >= 0 ? result : null;
      displayPeer(item, link);
    }
  }

  function setDraftLabel(button, item) {
    const label = drafts.has(item.pmid) ? "Resume" : "Draft";
    button.replaceChildren(icon("M3 17l4-1 10-10a2.1 2.1 0 0 0-3-3L4 13zM12 5l3 3"), label);
    button.setAttribute("aria-label", label + " a PubPeer comment for " + (item.title || item.pmid));
  }

  function buildRow(item) {
    const row = document.createElement("div");
    row.className = INLINE_ROW_CLASS;
    row.dataset.jmKey = item.key;
    const metrics = matcher?.lookup(item);
    renderMetrics(row, metrics);

    const actions = document.createElement("span");
    actions.className = "jm-actions";
    const link = document.createElement("a");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    queuePeer(item, link);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "jm-btn";
    button.title = "Draft a PubPeer comment for this article";
    setDraftLabel(button, item);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openComposer(item, button);
    });
    actions.append(link, button);
    row.appendChild(actions);
    rows.set(row, { item, metrics, link });
    return row;
  }

  function insertRow(item, row) {
    if (item.node) {
      item.node.dataset.jmDone = "1";
      if (item.anchor && item.anchor.parentNode) {
        item.anchor.insertAdjacentElement("afterend", row);
      } else {
        const content =
          item.node.querySelector(".docsum-content") || item.node;
        content.appendChild(row);
      }
      return;
    }
    const anchor = item.anchor;
    if (anchor && anchor.parentNode) {
      anchor.insertAdjacentElement("afterend", row);
    } else {
      const articleSection =
        document.querySelector(".article-citation") ||
        document.querySelector(".abstract-content") ||
        document.body;
      articleSection.prepend(row);
    }
  }

  function processPage() {
    if (!document.body) return;
    const searchItems = parseSearchArticles();
    for (const item of searchItems) {
      if (document.querySelector(`.${INLINE_ROW_CLASS}[data-jm-key="${item.key}"]`)) {
        item.node.dataset.jmDone = "1";
        continue;
      }
      insertRow(item, buildRow(item));
    }
    const pageItem = parseArticlePage();
    if (pageItem) {
      insertRow(pageItem, buildRow(pageItem));
    }
    if (pageItem || searchItems.length) readPageCounts();
    readInlineCounts();
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      processPage();
    }, 180);
  }

  function openComposer(item, trigger) {
    const dialog = document.createElement("dialog");
    dialog.className = "jm-modal";
    dialog.setAttribute("aria-labelledby", "jm-editor-title");

    const heading = document.createElement("h3");
    heading.id = "jm-editor-title";
    heading.textContent = "Draft a PubPeer comment";
    const reference = document.createElement("div");
    reference.className = "jm-reference";
    const title = document.createElement("strong");
    title.textContent = item.title;
    const citation = document.createElement("span");
    citation.textContent = [item.abbrev || item.name, "PMID " + item.pmid, item.doi]
      .filter(Boolean).join(" · ");
    reference.append(title, citation);

    const label = document.createElement("label");
    label.htmlFor = "jm-draft";
    label.textContent = "Comment draft";
    const textarea = document.createElement("textarea");
    textarea.id = label.htmlFor;
    textarea.placeholder = "Write a note for this paper…";
    textarea.value = drafts.get(item.pmid) || "";
    textarea.autofocus = true;
    textarea.setAttribute("aria-describedby", "jm-draft-help");
    const note = document.createElement("p");
    note.id = "jm-draft-help";
    note.textContent = "Close keeps the draft here until you reload. Open PubPeer to review and post it yourself.";
    const error = document.createElement("p");
    error.setAttribute("role", "alert");
    textarea.addEventListener("input", () => { error.textContent = ""; });

    const actions = document.createElement("div");
    actions.className = "jm-modal-actions";
    function action(text, className) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.textContent = text;
      actions.appendChild(button);
      return button;
    }
    const discard = action("Discard", "jm-discard");
    const close = action("Close", "jm-close");
    const open = action("Open PubPeer", "jm-primary");
    discard.onclick = () => dialog.close("discard");
    close.onclick = () => dialog.close();
    dialog.oncancel = (event) => { if (open.disabled) event.preventDefault(); };

    open.onclick = async () => {
      const text = textarea.value.trim();
      if (!text) {
        error.textContent = "Write a comment draft first.";
        textarea.focus();
        return;
      }
      const targetUrl = item.discussionUrl || searchUrlFor(item);
      discard.disabled = close.disabled = open.disabled = textarea.readOnly = true;
      try {
        const response = await chrome.runtime.sendMessage({
          type: "pubpeer:open-draft",
          draft: {
            pmid: item.pmid, doi: item.doi, title: item.title,
            journal: item.abbrev || item.name, text, targetUrl, createdAt: Date.now(),
          },
        });
        if (!response?.ok) throw new Error("Draft handoff failed");
        dialog.close("sent");
      } catch {
        error.textContent = "Couldn’t open the draft. Your text is still here.";
      } finally {
        discard.disabled = close.disabled = open.disabled = textarea.readOnly = false;
      }
    };

    dialog.addEventListener("close", () => {
      if (!dialog.returnValue && textarea.value.trim()) drafts.set(item.pmid, textarea.value);
      else drafts.delete(item.pmid);
      setDraftLabel(trigger, item);
      dialog.remove();
      trigger.focus({ preventScroll: true });
    }, { once: true });
    dialog.append(heading, reference, label, textarea, note, error, actions);
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function observeChanges() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.target.parentElement?.closest(".jm-row, .jm-modal")) continue;
        if (mutation.addedNodes.length || mutation.removedNodes.length ||
            mutation.target.parentElement?.closest(".pp_comm")) {
          scheduleScan();
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function listenForOptionChanges() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const keys = Object.keys(DEFAULTS).filter(key => key in changes);
      if (!keys.length) return;
      for (const key of keys) options[key] = changes[key].newValue ?? DEFAULTS[key];

      const endpointChanged = keys.includes("pubpeerEndpoint");
      if (endpointChanged) {
        endpointGeneration++;
        clearTimeout(peerTimer);
        peerTimer = null;
        peerQueue.clear();
      }
      document.querySelectorAll(".jm-row").forEach(row => {
        const entry = rows.get(row);
        if (!entry) return;
        if (endpointChanged) queuePeer(entry.item, entry.link);
        if (keys.some(key => key.startsWith("show"))) renderMetrics(row, entry.metrics);
      });
    });
  }

  async function init() {
    options = await chrome.storage.local.get(DEFAULTS);
    listenForOptionChanges();
    chrome.runtime.onMessage.addListener(message => {
      if (message?.type === "pubpeer:page-updated") readPageCounts();
    });
    window.addEventListener("pageshow", readPageCounts);
    await loadData();
    processPage();
    observeChanges();
  }

  init();
})();
