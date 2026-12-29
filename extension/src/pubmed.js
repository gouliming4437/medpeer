/* PubMed content script: journal metrics badges + PubPeer links + comment draft composer. */
(function () {
  "use strict";

  const DEFAULTS = {
    showIF: true,
    showJCR: true,
    showCAS: true,
    pubpeerEndpoint: "",
  };
  const PEER_TTL_MS = 30 * 60 * 1000;
  const PEER_ERR_TTL_MS = 2 * 60 * 1000;
  const INLINE_ROW_CLASS = "jm-row";

  let options = { ...DEFAULTS };
  let matcher = null;
  let dataMeta = null;
  let scanTimer = null;
  let peerTimer = null;
  const peerCache = new Map(); // pmid -> { ts, count, url, users, error }
  const peerQueue = new Map(); // pmid -> { pmid, doi }
  const peerInFlight = new Set();
  let modalState = null;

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
      .replace(/[.,;)\]]+$/, "");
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
        pmidText.match(/\d{5,}/) ||
        String(article.getAttribute("data-article-id") || "").match(/\d{5,}/);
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
    const doi = cleanDoi(metaContent("citation_doi"));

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

  function chip(text, className, title) {
    const span = document.createElement("span");
    span.className = `jm-chip ${className}`;
    span.textContent = text;
    if (title) span.title = title;
    return span;
  }

  function buildRow(item) {
    const row = document.createElement("div");
    row.className = INLINE_ROW_CLASS;
    row.dataset.jmKey = item.key;

    const metrics = matcher
      ? matcher.lookup({
          abbrev: item.abbrev,
          name: item.name,
          issn: item.issn,
          eissn: item.eissn,
        })
      : null;

    const dataTitle = (label) => {
      const year =
        label === "JCR"
          ? dataMeta && dataMeta.jcrYear
            ? ` ${dataMeta.jcrYear}`
            : ""
          : dataMeta && dataMeta.casYear
            ? ` ${dataMeta.casYear}`
            : "";
      return `${metrics && metrics.journal ? metrics.journal : ""} · ${label}${year}`;
    };

    if (metrics && metrics.found) {
      if (options.showIF) {
        row.appendChild(
          chip(`IF ${metrics.impactFactor}`, "jm-if", dataTitle("JCR"))
        );
      }
      if (options.showJCR) {
        const q = String(metrics.jcr || "NA").toUpperCase();
        const qClass = /^Q[1-4]$/.test(q) ? `jm-${q.toLowerCase()}` : "jm-na";
        row.appendChild(chip(q, qClass, dataTitle("JCR")));
      }
      if (options.showCAS) {
        const c = String(metrics.cas || "NA").toUpperCase();
        const cClass = /^C[1-4]$/.test(c) ? `jm-${c.toLowerCase()}` : "jm-na";
        row.appendChild(chip(c, cClass, dataTitle("CAS")));
      }
    } else if (matcher) {
      row.appendChild(
        chip("Not in journal data", "jm-na", "No match in bundled JCR/CAS data")
      );
    }

    const slot = document.createElement("span");
    slot.className = "jm-peer-slot";
    slot.dataset.pmid = item.pmid;
    slot.dataset.doi = item.doi || "";
    row.appendChild(slot);

    const commentBtn = document.createElement("button");
    commentBtn.type = "button";
    commentBtn.className = "jm-btn";
    commentBtn.textContent = "Comment";
    commentBtn.title = "Draft a PubPeer comment for this article";
    commentBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openComposer(item);
    });
    row.appendChild(commentBtn);

    renderPeerSlot(slot);
    return row;
  }

  function getPeerCache(pmid) {
    const entry = peerCache.get(pmid);
    if (!entry) return null;
    const ttl = entry.error ? PEER_ERR_TTL_MS : PEER_TTL_MS;
    if (Date.now() - entry.ts > ttl) {
      peerCache.delete(pmid);
      return null;
    }
    return entry;
  }

  function enqueuePeerLookup(pmid, doi) {
    if (!pmid) return;
    if (peerInFlight.has(pmid) || peerQueue.has(pmid)) return;
    peerQueue.set(pmid, { pmid, doi: doi || "" });
    if (peerTimer) return;
    peerTimer = setTimeout(flushPeerQueue, 80);
  }

  function flushPeerQueue() {
    peerTimer = null;
    if (peerQueue.size === 0) return;
    const items = Array.from(peerQueue.values());
    peerQueue.clear();
    for (const item of items) peerInFlight.add(item.pmid);

    chrome.runtime.sendMessage(
      { type: "pubpeer:lookup", items },
      (response) => {
        const hasError = chrome.runtime.lastError;
        const ok = !hasError && response && response.ok;
        const now = Date.now();
        if (ok) {
          for (const item of items) {
            const found = response.results && response.results[item.pmid];
            peerCache.set(item.pmid, {
              ts: now,
              count: found ? found.count : 0,
              url: found ? found.url : "",
              users: found ? found.users : "",
              error: false,
            });
          }
        } else {
          for (const item of items) {
            peerCache.set(item.pmid, {
              ts: now,
              count: null,
              url: "",
              users: "",
              error: true,
            });
          }
        }
        for (const item of items) peerInFlight.delete(item.pmid);
        refreshPeerSlots();
      }
    );
  }

  function renderPeerSlot(slot) {
    const pmid = slot.dataset.pmid || "";
    const doi = slot.dataset.doi || "";
    const item = { pmid, doi };
    const endpoint = String(options.pubpeerEndpoint || "").trim();
    const url = searchUrlFor(item);
    slot.textContent = "";

    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "jm-peer-link";

    if (!endpoint) {
      link.textContent = "PubPeer";
      link.title = "Open PubPeer search for this article";
      slot.appendChild(link);
      return;
    }

    const cached = getPeerCache(pmid);
    if (cached && !cached.error) {
      if (cached.count > 0) {
        link.href = cached.url || url;
        link.textContent = `PubPeer ${cached.count}`;
        link.title = cached.users
          ? `${cached.count} comment(s) on PubPeer by ${cached.users}`
          : `${cached.count} comment(s) on PubPeer`;
        link.classList.add("jm-peer-has");
      } else {
        link.textContent = "PubPeer 0";
        link.title = "No PubPeer comments found for this article";
      }
      slot.appendChild(link);
      return;
    }

    if (cached && cached.error) {
      link.textContent = "PubPeer";
      link.title = "PubPeer lookup failed — click to search PubPeer";
      slot.appendChild(link);
      return;
    }

    link.textContent = "PubPeer …";
    link.title = "Looking up PubPeer comments";
    link.classList.add("jm-peer-loading");
    slot.appendChild(link);
    enqueuePeerLookup(pmid, doi);
  }

  function refreshPeerSlots() {
    document.querySelectorAll(".jm-peer-slot").forEach((slot) => {
      renderPeerSlot(slot);
    });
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
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      processPage();
    }, 180);
  }

  function resetRows() {
    document.querySelectorAll(`.${INLINE_ROW_CLASS}`).forEach((row) => row.remove());
    document
      .querySelectorAll('[data-jm-done="1"]')
      .forEach((el) => delete el.dataset.jmDone);
    processPage();
  }

  function ensureModal() {
    if (modalState) return modalState;
    const backdrop = document.createElement("div");
    backdrop.className = "jm-modal-backdrop";
    backdrop.hidden = true;

    const modal = document.createElement("div");
    modal.className = "jm-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");

    const heading = document.createElement("h3");
    heading.textContent = "Draft a PubPeer comment";
    const subtitle = document.createElement("p");
    subtitle.className = "jm-modal-sub";
    const textarea = document.createElement("textarea");
    textarea.placeholder = "Write your comment draft…";
    const error = document.createElement("p");
    error.className = "jm-modal-error";
    error.hidden = true;
    const note = document.createElement("p");
    note.className = "jm-modal-note";
    note.textContent =
      "Opens PubPeer in a new tab. Nothing is posted automatically: after you log in, insert the draft into PubPeer's comment box, review it, and click PubPeer's own Post button.";

    const actions = document.createElement("div");
    actions.className = "jm-modal-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "jm-primary";
    openBtn.textContent = "Open PubPeer";
    actions.append(cancelBtn, openBtn);

    modal.append(heading, subtitle, textarea, error, note, actions);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    cancelBtn.addEventListener("click", () => {
      backdrop.hidden = true;
      modalState.item = null;
    });
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        backdrop.hidden = true;
        modalState.item = null;
      }
    });
    textarea.addEventListener("input", () => {
      error.hidden = true;
    });
    openBtn.addEventListener("click", () => {
      if (!modalState || !modalState.item) return;
      const draftText = textarea.value.trim();
      if (!draftText) {
        error.textContent = "Please write a comment draft first.";
        error.hidden = false;
        textarea.focus();
        return;
      }
      const item = modalState.item;
      const cached = getPeerCache(item.pmid);
      const targetUrl =
        cached && !cached.error && cached.count > 0 && cached.url
          ? cached.url
          : searchUrlFor(item);
      chrome.storage.local.set({
        ppDraft: {
          pmid: item.pmid,
          doi: item.doi || "",
          title: item.title || "",
          journal: item.abbrev || item.name || "",
          text: draftText,
          targetUrl,
          createdAt: Date.now(),
        },
      });
      window.open(targetUrl, "_blank", "noopener,noreferrer");
      backdrop.hidden = true;
      modalState.item = null;
    });

    modalState = { backdrop, subtitle, textarea, error, item: null };
    return modalState;
  }

  function openComposer(item) {
    const state = ensureModal();
    state.item = item;
    const label = [item.title, item.abbrev || item.name || item.pmid]
      .filter(Boolean)
      .join(" — ");
    state.subtitle.textContent = label;
    state.error.hidden = true;
    state.backdrop.hidden = false;
    state.textarea.focus();
  }

  function applyStoredOptions(stored) {
    options = { ...DEFAULTS, ...stored };
  }

  function observeChanges() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes && mutation.addedNodes.length > 0) {
          scheduleScan();
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function listenForOptionChanges() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const relevant = [
        "showIF",
        "showJCR",
        "showCAS",
        "pubpeerEndpoint",
      ].filter((key) => key in changes);
      if (relevant.length === 0) return;
      for (const key of relevant) {
        options[key] = changes[key].newValue;
      }
      if (modalState && modalState.backdrop.hidden === false) return;
      resetRows();
    });
  }

  async function init() {
    const stored = await chrome.storage.local.get(DEFAULTS);
    applyStoredOptions(stored);
    await loadData();
    processPage();
    observeChanges();
    listenForOptionChanges();
  }

  init();
})();
