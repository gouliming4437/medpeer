# MedPeer – Journal Metrics for PubMed

MedPeer adds journal metrics and a link to the matching PubPeer discussion on PubMed search results and article pages. It matches journals locally against **21,269 manually compiled records**. You can draft a comment beside the paper and review it on PubPeer before posting.

[Privacy policy](PRIVACY.md) · [Support](https://github.com/gouliming4437/medpeer/issues) · [Third-party notices](THIRD-PARTY-NOTICES.md)

<img src="docs/pubpeer-states.png" width="704" alt="Example article with three display states. A teal speech bubble highlights existing comments. A blue zero indicates a reported zero, and an arrow opens search when the count is unknown.">

## Install in Chrome

1. [Download the repository ZIP](https://github.com/gouliming4437/medpeer/archive/refs/heads/main.zip) and extract it, or clone this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the **`extension/`** folder inside the project.
4. Open or refresh a [PubMed search](https://pubmed.ncbi.nlm.nih.gov/?term=oral+cancer).

The repository includes the built data and icons. You can use the extension without installing Node.js. To update an unpacked installation, replace the files in the same folder, reload MedPeer at `chrome://extensions`, then refresh open PubMed and PubPeer tabs.

**Recommended for automatic counts** — Install [the official PubPeer extension from The PubPeer Foundation](https://chromewebstore.google.com/detail/pubpeer/fmcdfigcdfkdghdklblbbpacikcchbbh) alongside MedPeer. Enable both and refresh PubMed. MedPeer can use the count the official extension displays next to a matching PMID.

## Reading a citation

Choose which metrics to display in the popup. Hover over a metric to see the matched journal and data year.

- **IF** is the journal impact factor.
- **JCR** shows the Journal Citation Reports quartile, Q1 through Q4.
- **CAS** shows the Chinese Academy of Sciences block, C1 through C4.

### PubPeer comments

The companion extension is optional. You can open a paper’s discussion on PubPeer yourself. MedPeer uses its visible comment total and matching DOI or PMID to update the corresponding PubMed article and results. You can open either tab first.

| Display | Meaning |
| --- | --- |
| **PubPeer · 3** with a teal speech bubble | Three comments were reported. Select the link to read the discussion. |
| **PubPeer · 0** | A source explicitly reported zero comments. |
| **PubPeer ↗** | The count is unknown. Select the link to search by DOI or PMID. |

A comment count indicates discussion activity. It makes no judgment about a paper’s reliability.

## Drafting a comment

1. Choose **Draft** beside an article. **Close** or **Escape** keeps your text under **Resume** for this paper until you reload. **Discard** removes it.
2. Select **Open PubPeer**. If the new tab shows search results, open the matching paper in that same tab.
3. Sign in if necessary and open one empty comment editor. Choose **Insert into comment box**. If MedPeer cannot verify the paper or the editor already contains text, use **Copy draft** and paste manually.
4. Review the text and use PubPeer’s own **Post** button when ready. MedPeer never submits a comment.

## Data and privacy

Journal and discussion matching run on your device. MedPeer reuses observed counts for up to 30 minutes. Opening a discussion or search takes you to PubPeer. The separate official extension operates under its own policies.

Version 0.2.3 removes the optional API configuration. Upgrading clears the old saved endpoint without reading its value. Your display choices remain in place. For details on draft handling, site access, storage and deletion, read the [privacy policy](PRIVACY.md).

## Development

Use Node.js 18 or newer. The build and tests require no npm dependencies. Packaging also requires the `zip` command.

```sh
npm run build
npm test
npm run package
```

The upload package is written to `dist/medpeer-<version>.zip`. The automated tests use local fixtures and require no account or network access.

### Updating journal data

1. Edit [the manually prepared CSV](data-src/journals.csv). Keep the columns `journal,abbrev,issn,eissn,if,jcr,cas,top`. Use PubMed abbreviations, JCR values Q1–Q4, CAS values C1–C4, and `NA` for missing metrics. Legacy B1–B4 values are converted to C1–C4.
2. Update the version and years in `data-src/meta.json`. Run `npm run build` to regenerate `extension/data/journals.json` and the compact popup summary in `extension/data/meta.json`.
3. Update the extension version in both `extension/manifest.json` and `package.json`. Run the tests and package the extension. Commit the source and generated files together.

## License

The extension code is distributed under the [MIT license](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for software acknowledgments and journal data information. MedPeer is an independent project.
