/* The worker releases drafts only to the tab opened by the user on PubMed. */
(function () {
  "use strict";

  const normalized = value => (value || "").trim().toLowerCase();
  const canonicalPath = url => url.pathname.replace(/\/+$/, "");

  // Do not scan comment bodies for identifiers or count rendered replies.
  // The publication header identifies the paper, and the heading gives the total.
  function publicationIds(heading) {
    const dois = new Set();
    const pmids = new Set();
    const doi = MedPeerSettings.doi(document.querySelector('meta[name="citation_doi"]')?.content);
    const pmid = document.querySelector('meta[name="citation_pmid"]')?.content?.trim();
    if (doi) dois.add(doi);
    if (/^\d+$/.test(pmid)) pmids.add(pmid);
    for (const link of document.querySelectorAll('a[href*="doi.org/"], a[href*="pubmed.ncbi.nlm.nih.gov/"]')) {
      if (!(heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
      const url = new URL(link.href);
      if (/^(?:dx\.)?doi\.org$/.test(url.hostname)) {
        const id = MedPeerSettings.doi(url.pathname.slice(1));
        if (id) dois.add(id);
      }
      if (url.hostname === "pubmed.ncbi.nlm.nih.gov" && /^\/\d+\/?$/.test(url.pathname)) {
        pmids.add(canonicalPath(url).slice(1));
      }
    }
    if (dois.size > 1 || pmids.size > 1 || (!dois.size && !pmids.size)) return null;
    return { doi: [...dois][0] || "", pmid: [...pmids][0] || "" };
  }

  let lastReport = "";
  function reportPageCount() {
    const url = MedPeerSettings.publicationUrl(location.href);
    if (!url || !chrome.runtime.id) return;
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    if (canonical && MedPeerSettings.publicationUrl(canonical) !== url) return;
    for (const heading of document.querySelectorAll("h2")) {
      const match = heading.textContent.trim().match(/^([\d,]+)\s*comments?$/i);
      if (!match) continue;
      const ids = publicationIds(heading);
      if (!ids) return;
      const count = Number(match[1].replaceAll(",", ""));
      const fingerprint = JSON.stringify([url, ids, count]);
      if (fingerprint === lastReport) return;
      lastReport = fingerprint;
      chrome.runtime.sendMessage({ type: "pubpeer:page-count", ...ids, count })
        .catch(() => { lastReport = ""; });
      return;
    }
  }

  let reportTimer;
  function scheduleReport() {
    clearTimeout(reportTimer);
    reportTimer = setTimeout(reportPageCount, 250);
  }
  new MutationObserver(scheduleReport).observe(document.body, {
    subtree: true, childList: true, characterData: true,
  });
  window.addEventListener("pageshow", scheduleReport);
  window.addEventListener("popstate", scheduleReport);
  scheduleReport();

  function matchesPublication(draft) {
    const here = new URL(location.href);
    const target = new URL(draft.targetUrl);
    if (!here.pathname.startsWith("/publications/")) return false;
    const meta = name => document.querySelector(`meta[name="${name}"]`)?.content?.trim();
    const pmid = meta("citation_pmid");
    const doi = normalized(meta("citation_doi"));
    if (pmid && pmid !== draft.pmid) return false;
    if (doi && draft.doi && doi !== normalized(draft.doi)) return false;
    if (target.pathname.startsWith("/publications/")) {
      return canonicalPath(target) === canonicalPath(here);
    }
    if (pmid || (doi && draft.doi)) return true;

    // A search result may lead to a publication without citation meta tags.
    // Require a publication identifier, not a match in the discussion text.
    const citationLinks = document.querySelectorAll(
      'a[rel="cite"][href], header a[href], .publication-info a[href], .publication-title a[href]'
    );
    for (const link of citationLinks) {
      const url = new URL(link.href);
      if (url.hostname === "pubmed.ncbi.nlm.nih.gov" && canonicalPath(url) === "/" + draft.pmid) return true;
      if (draft.doi && ["doi.org", "dx.doi.org"].includes(url.hostname) &&
          normalized(url.pathname.slice(1)) === normalized(draft.doi)) return true;
    }
    return false;
  }

  function findCommentBox() {
    const candidates = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]'));
    const editors = candidates.filter(el => {
      if (el.disabled || el.readOnly || el.closest('[aria-disabled="true"], [hidden], [inert]')) return false;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width < 40 || rect.height < 20 || style.visibility === "hidden" || style.opacity === "0") return false;
      const hint = [el.name, el.id, el.placeholder, el.getAttribute("aria-label"),
        el.closest("label")?.textContent, el.className].join(" ");
      return /comment|reply|respond|ql-editor|ProseMirror|tiptap/i.test(hint) ||
        el.closest('.comment-form, [data-testid="comment-form"]');
    });
    return editors.length === 1 ? editors[0] : null;
  }

  const read = el => el instanceof HTMLTextAreaElement ? el.value : el.textContent;

  function insertText(el, text) {
    el.focus();
    if (el instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      el.textContent = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
    el.scrollIntoView({ block: "center" });
  }

  function showPanel(draft) {
    const panel = document.createElement("aside");
    panel.id = "jm-pp-draft-panel";
    panel.setAttribute("aria-label", "PubPeer comment draft");
    const title = document.createElement("strong");
    title.textContent = draft.title || "PubPeer comment draft";
    const citation = document.createElement("p");
    citation.textContent = [draft.journal, "PMID " + draft.pmid, draft.doi].filter(Boolean).join(" · ");
    const preview = document.createElement("pre");
    const here = new URL(location.href);
    const searchMatches = canonicalPath(here) === "/search" &&
      here.searchParams.get("q") === (draft.doi || draft.pmid);
    if (searchMatches || matchesPublication(draft)) preview.textContent = draft.text;
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.textContent = "Open this paper’s comment form in this tab. Review your text before posting.";
    const actions = document.createElement("div");
    function action(label, name) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = name;
      button.textContent = label;
      actions.append(button);
      return button;
    }

    const dismiss = action("Dismiss", "jm-dismiss");
    const copy = action("Copy draft", "jm-copy");
    const insert = action("Insert into comment box", "jm-insert");
    panel.append(title, citation, preview, status, actions);
    document.body.appendChild(panel);

    const clear = () => chrome.runtime.sendMessage({ type: "pubpeer:clear-draft" });
    dismiss.onclick = async () => {
      if ((await clear())?.ok) panel.remove();
      else status.textContent = "Couldn’t dismiss the draft. Close this tab to clear it.";
    };
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(draft.text);
        status.textContent = "Draft copied. Check the article before pasting.";
      } catch {
        const text = document.createElement("textarea");
        text.readOnly = true;
        text.setAttribute("aria-label", "Draft to copy");
        text.value = draft.text;
        panel.querySelector("textarea")?.remove();
        panel.insertBefore(text, status);
        text.select();
        status.textContent = "Copy the selected text, then paste it into the matching article.";
      }
    };

    insert.onclick = async () => {
      if (!matchesPublication(draft)) {
        status.textContent = "Couldn’t verify this publication. Open the matching paper or copy the draft manually.";
        return;
      }
      const box = findCommentBox();
      if (!box) {
        status.textContent = "Open one comment form or use Copy draft to paste the text yourself.";
        return;
      }
      if (read(box).trim() || box.querySelector("img, video, iframe")) {
        status.textContent = "The editor already contains content. Use Copy draft to add your text manually.";
        return;
      }
      insert.disabled = true;
      insertText(box, draft.text);
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!box.isConnected || read(box).trim() !== draft.text.trim()) {
        status.textContent = "Please check the editor. Your draft is still available to copy.";
        insert.disabled = false;
        return;
      }
      status.textContent = "Draft inserted. Review it before clicking PubPeer’s Post button.";
      insert.remove();
      copy.remove();
      preview.remove();
      panel.querySelector("textarea")?.remove();
      dismiss.textContent = "Close";
      await clear();
    };
  }

  chrome.runtime.sendMessage({ type: "pubpeer:get-draft" }).then(response => {
    if (response?.draft?.text) showPanel(response.draft);
  });
})();
