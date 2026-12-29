/* PubPeer content script: shows a draft panel and inserts text into the comment box (no auto-submit). */
(function () {
  "use strict";

  const PANEL_ID = "jm-pp-draft-panel";
  const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 40 &&
      rect.height > 20 &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0"
    );
  }

  function findCommentBox() {
    const candidates = [];

    document.querySelectorAll("textarea").forEach((el) => {
      if (!isVisible(el)) return;
      const rect = el.getBoundingClientRect();
      const hint = [
        el.name,
        el.id,
        el.placeholder,
        el.getAttribute("aria-label"),
      ]
        .join(" ")
        .toLowerCase();
      let score = rect.width * rect.height;
      if (/comment|reply|review|message|content/.test(hint)) score *= 5;
      candidates.push({ el, type: "textarea", score });
    });

    document.querySelectorAll('[contenteditable="true"]').forEach((el) => {
      if (!isVisible(el)) return;
      const rect = el.getBoundingClientRect();
      candidates.push({
        el,
        type: "contenteditable",
        score: rect.width * rect.height * 0.8,
      });
    });

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] || null;
  }

  function insertText(box, text) {
    const el = box.el;
    el.focus();
    if (box.type === "textarea") {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      ).set;
      setter.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      el.textContent = text;
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text,
        })
      );
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function removePanel() {
    const existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();
  }

  function showPanel(draft) {
    removePanel();

    const panel = document.createElement("div");
    panel.id = PANEL_ID;
    Object.assign(panel.style, {
      position: "fixed",
      right: "16px",
      bottom: "16px",
      zIndex: "2147483647",
      width: "min(340px, calc(100vw - 32px))",
      background: "#ffffff",
      border: "1px solid #cbd5e1",
      borderRadius: "8px",
      boxShadow: "0 12px 30px rgba(15, 23, 42, 0.25)",
      padding: "12px",
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
      color: "#111827",
      fontSize: "13px",
      lineHeight: "1.45",
    });

    const title = document.createElement("div");
    title.textContent = "PubPeer comment draft";
    Object.assign(title.style, {
      fontWeight: "700",
      fontSize: "14px",
      marginBottom: "4px",
    });

    const meta = document.createElement("div");
    meta.textContent = [draft.journal, draft.pmid ? `PMID ${draft.pmid}` : "", draft.doi]
      .filter(Boolean)
      .join(" · ");
    Object.assign(meta.style, {
      color: "#6b7280",
      fontSize: "11px",
      marginBottom: "8px",
      wordBreak: "break-all",
    });

    const preview = document.createElement("pre");
    preview.textContent =
      draft.text.length > 400 ? `${draft.text.slice(0, 400)}…` : draft.text;
    Object.assign(preview.style, {
      margin: "0 0 10px",
      padding: "8px",
      maxHeight: "140px",
      overflow: "auto",
      background: "#f8fafc",
      border: "1px solid #e2e8f0",
      borderRadius: "5px",
      whiteSpace: "pre-wrap",
      wordBreak: "break-word",
      fontSize: "12px",
      fontFamily: "inherit",
    });

    const status = document.createElement("div");
    Object.assign(status.style, {
      fontSize: "12px",
      color: "#4b5563",
      marginBottom: "8px",
      minHeight: "16px",
    });

    const actions = document.createElement("div");
    Object.assign(actions.style, {
      display: "flex",
      gap: "8px",
      justifyContent: "flex-end",
    });

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.textContent = "Dismiss";
    Object.assign(dismissBtn.style, {
      padding: "6px 10px",
      fontSize: "12px",
      border: "1px solid #cbd5e1",
      borderRadius: "4px",
      background: "#fff",
      color: "#1f2937",
      cursor: "pointer",
    });

    const insertBtn = document.createElement("button");
    insertBtn.type = "button";
    insertBtn.textContent = "Insert into comment box";
    Object.assign(insertBtn.style, {
      padding: "6px 10px",
      fontSize: "12px",
      border: "1px solid #0b5cad",
      borderRadius: "4px",
      background: "#0b5cad",
      color: "#fff",
      fontWeight: "600",
      cursor: "pointer",
    });

    actions.append(dismissBtn, insertBtn);
    panel.append(title, meta, preview, status, actions);
    document.body.appendChild(panel);

    dismissBtn.addEventListener("click", () => {
      chrome.storage.local.remove("ppDraft");
      removePanel();
    });

    insertBtn.addEventListener("click", () => {
      const box = findCommentBox();
      if (!box) {
        status.textContent =
          "Comment box not found. Log in to PubPeer and open the comment form, then try again.";
        status.style.color = "#b91c1c";
        return;
      }
      insertText(box, draft.text);
      status.textContent =
        "Draft inserted. Review it and click PubPeer's Post button.";
      status.style.color = "#166534";
      chrome.storage.local.remove("ppDraft");
    });
  }

  function checkDraft() {
    chrome.storage.local.get({ ppDraft: null }, (stored) => {
      const draft = stored.ppDraft;
      if (!draft || !draft.text) return;
      if (draft.createdAt && Date.now() - draft.createdAt > DRAFT_MAX_AGE_MS) {
        chrome.storage.local.remove("ppDraft");
        return;
      }
      if (document.body) showPanel(draft);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", checkDraft);
  } else {
    checkDraft();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if ("ppDraft" in changes && changes.ppDraft.newValue) {
      const draft = changes.ppDraft.newValue;
      if (draft && draft.text) showPanel(draft);
    }
  });
})();
