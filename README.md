# Journal Metrics & PubPeer

A small Chrome (Manifest V3) extension for PubMed that:

- shows **journal impact factor**, **JCR quartile (Q1–Q4)**, and **CAS block (C1–C4)** on PubMed search results and article pages;
- shows a **PubPeer** link for each article, with an optional configurable PubPeer lookup endpoint that displays comment counts;
- provides a **comment draft** flow: write a draft on PubMed, open PubPeer, and insert the draft into PubPeer's comment box (nothing is posted automatically; the user reviews and clicks PubPeer's own Post button).

The project maintainer compiled the journal records in `data-src/journals.csv` manually. The extension matches journals locally using a JSON file built from that CSV. Journal metric lookups send no data to a server.

## Project layout

```
data-src/
  journals.csv        # editable source dataset (journal, abbrev, issn, eissn, if, jcr, cas, top)
  meta.json           # dataVersion, jcrYear, casYear, source
scripts/
  build-data.mjs      # CSV + meta -> extension/data/journals.json
  build-icons.mjs     # generates PNG icons
  package.mjs         # zips extension/ into dist/
extension/            # unpacked Chrome extension (load this folder in Chrome)
  manifest.json
  background.js
  popup.html / popup.css / popup.js
  src/matcher.js
  src/pubmed.js
  src/pubpeer.js
  src/content.css
  data/journals.json  # generated; do not edit by hand
  icons/
tests/
  matcher.test.mjs
```

## Build and test

No npm dependencies are required (Node 18+).

```bash
npm run build      # build icons and data
npm test           # validate data + matcher
npm run package    # create dist/journal-metrics-pubpeer-<version>.zip
```

## Load in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.
4. Visit `https://pubmed.ncbi.nlm.nih.gov/` and search for articles.

## Updating journal data

1. Edit `data-src/journals.csv` (columns: `journal,abbrev,issn,eissn,if,jcr,cas,top`).
   - `abbrev` should be the PubMed journal abbreviation (e.g. `Nat Rev Mol Cell Biol`).
   - `jcr` is `Q1`–`Q4` or `NA`.
   - `cas` is `C1`–`C4` or `NA` (legacy `B1`–`B4` is auto-converted to `C1`–`C4` during build).
   - `top` is `1`, `0`, or `NA`.
2. Update `data-src/meta.json` (`dataVersion`, `jcrYear`, `casYear`).
3. Run `npm run build` and `npm test`.
4. Bump `version` in `extension/manifest.json` and `package.json`, then run `npm run package` and publish the new zip to the Chrome Web Store.

Users receive the updated data when they receive the extension update.

## PubPeer options

Open the extension popup:

- Toggle display of IF / JCR / CAS.
- Optionally enter a PubPeer v3 endpoint URL (for example `https://pubpeer.com/v3/publications?devkey=YOUR_KEY`). The endpoint must be `https://pubpeer.com/...`.
  - Blank (default): each article shows a plain **PubPeer** link that opens PubPeer search for the article's DOI (or PMID).
  - Configured: the background worker sends the batch `POST` request to the endpoint and shows comment counts when available, falling back to search links on errors.
- The popup also shows the bundled data version and years.

## One-click comment flow

1. Click **Comment** next to a PubMed result.
2. Write a draft and click **Open PubPeer**.
3. PubPeer opens in a new tab (publication page if known, otherwise search).
4. A draft panel appears on pubpeer.com. Log in if needed, open the comment form, and click **Insert into comment box**.
5. Review the inserted text and click PubPeer's own **Post** button.

The extension never auto-submits a comment and never stores PubPeer credentials.

## Permissions and privacy

- `storage`: save display options and the pending comment draft locally.
- Content scripts: `https://pubmed.ncbi.nlm.nih.gov/*` and `https://pubpeer.com/*`.
- Host permission: `https://pubpeer.com/*` for the optional background lookup request.
- No analytics, no remote code, no collection of personal data.

## License

MIT — see `LICENSE` and `THIRD-PARTY-NOTICES.md`.
