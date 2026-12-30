# MedPeer · Journal Metrics & PubPeer

MedPeer adds journal metrics and a PubPeer link to PubMed search results and article pages in Chrome. It matches journals locally against **21,269 manually compiled records**. You can draft a comment while reading a paper and review it on PubPeer before posting.

<img src="docs/pubpeer-states.png" width="704" alt="The same example article with four PubPeer states. A teal speech bubble marks three comments. A plain blue zero marks no comments. Unknown counts and disabled lookup have separate labels.">

## Install in Chrome

1. [Download the repository ZIP](https://github.com/gouliming4437/medpeer/archive/refs/heads/main.zip) and extract it, or clone the repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the **`extension/`** folder inside the project.
4. Open or refresh a [PubMed search](https://pubmed.ncbi.nlm.nih.gov/?term=oral+cancer).

The repository includes the built data and icons. You can use the extension without installing Node.js.

**Recommended for automatic comment counts** — Install the [official PubPeer extension from The PubPeer Foundation](https://chromewebstore.google.com/detail/pubpeer/fmcdfigcdfkdghdklblbbpacikcchbbh) alongside MedPeer. Enable both extensions and refresh open PubMed tabs. MedPeer can then show the counts PubPeer displays next to matching articles, with no API key to configure.

## Reading a citation

Use the extension popup to show or hide impact factor (IF), Journal Citation Reports quartile (JCR Q1–Q4), and Chinese Academy of Sciences block (CAS C1–C4). Hover over a metric to see the matched journal and data year.

| PubPeer display | Meaning |
| --- | --- |
| **PubPeer · 3** with a teal speech bubble | Three comments were reported for this paper. Click to open the discussion when its URL is known. |
| **PubPeer · 0** | A source explicitly reported zero comments for this paper. |
| **PubPeer unavailable** | The request failed or the response contained no usable count for this paper. |
| **PubPeer ↗** | No count is available locally and API lookup is off. Click to search PubPeer. |

The link falls back to a PubPeer search using the DOI or, if absent, the PMID. The speech bubble indicates discussion activity. It makes no judgment about the paper.

### Showing comment counts

**Using MedPeer alone** — The official extension is optional. Open the paper’s discussion on PubPeer and MedPeer will match its DOI or PMID to update the article and search results. You can open either tab first. If you see **PubPeer ↗**, the count is unknown. Only an explicit zero appears as **PubPeer · 0**.

**If you have a PubPeer API key**, expand **Automatic lookup with an API key** in the popup. Save your own [PubPeer API](https://pubpeer.com/integrations) endpoint URL, such as `https://pubpeer.com/v3/publications?devkey=YOUR_KEY`. No key is bundled. Select **Turn off API lookup** to remove the endpoint and return to local counts and search links.

After updating an unpacked extension, reload it at `chrome://extensions` and refresh any PubMed and PubPeer tabs that were already open.

## Drafting a comment

1. Click **Draft** beside the paper. **Close** or **Escape** keeps the text available under **Resume** on that page until reload. **Discard** removes it.
2. Choose **Open PubPeer**. If the new tab opens search results, open the matching paper in that same tab.
3. Log in if necessary and open one empty comment editor. Click **Insert into comment box**. If MedPeer cannot verify the paper or the editor already contains text, use **Copy draft** and paste it manually.
4. Review the text and click PubPeer’s own **Post** button when ready. MedPeer never submits the comment.

## Data and privacy

- The maintainer prepared [the source CSV](data-src/journals.csv) manually. The build converts it to local JSON. Journal matching sends no data to a server.
- For discussions you open, MedPeer keeps the identifiers, discussion URL, count and timestamp in Chrome’s session storage. It reuses these counts for up to 30 minutes. This local feature makes no background web requests and stores no comment bodies or author names.
- Display preferences and the optional endpoint URL, including its key, stay in Chrome’s local extension storage. With API lookup enabled, the worker sends batches of PMIDs to `https://pubpeer.com/` with the extension version and browser name. API results are cached in memory for up to 30 minutes.
- Opening PubPeer navigates to the discussion or searches by DOI or PMID. Pending draft transfers use extension session storage for the destination tab. Inserting, dismissing or closing that tab clears the pending draft.
- The extension runs on `pubmed.ncbi.nlm.nih.gov` and `pubpeer.com`. It has no analytics and stores no PubPeer login credentials.

## Development

Use Node.js 18 or newer. Build and test scripts require no npm dependencies. Packaging also requires the `zip` command.

```sh
npm run build
npm test
npm run package
```

The package is written to `dist/journal-metrics-pubpeer-<version>.zip`. Tests use local fixtures for PubPeer and require no account or network access.

### Updating journal data

1. Edit `data-src/journals.csv`. Keep the columns `journal,abbrev,issn,eissn,if,jcr,cas,top`. Use PubMed abbreviations, JCR values Q1–Q4, CAS values C1–C4, and `NA` for missing metrics. Legacy B1–B4 values are converted to C1–C4.
2. Update the version and years in `data-src/meta.json`. Run `npm run build` to regenerate `extension/data/journals.json` and the compact popup summary in `extension/data/meta.json`.
3. Update the extension version in both `extension/manifest.json` and `package.json`. Run the tests and package the extension. Commit the updated source and generated files together.

## License

The extension code is distributed under the [MIT license](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for software acknowledgments and journal data information.
