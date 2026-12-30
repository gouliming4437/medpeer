# MedPeer privacy policy

**MedPeer – Journal Metrics for PubMed**

Effective December 30, 2026 · Version 0.2.3

[MedPeer](https://github.com/gouliming4437/medpeer) helps you review a PubMed paper alongside its journal metrics and PubPeer discussion. MedPeer processes article information and drafts in your browser. It has no account system, analytics or advertising. The maintainer operates no server that receives your searches, reading activity or drafts.

## What MedPeer reads and why

- **On PubMed**, MedPeer reads article titles, journal names and abbreviations, ISSNs, PubMed identifiers (PMIDs) and DOIs. It matches journals against data packaged with the extension. If the separate PubPeer extension displays a count beside a PMID, MedPeer can use the count and discussion link for that article.
- **On PubPeer**, MedPeer reads the publication URL, article identifiers and visible comment total to update matching citations. It identifies PubMed tabs to notify them when a count changes. The count feature does not save comment bodies.
- **When you draft a comment**, MedPeer handles your text, the article citation and the destination tab identifier. If you choose to insert the draft, MedPeer checks that it can identify the publication and an empty comment editor. It never submits a comment.

## Storage and deletion

| Information | Where it is kept | How it is cleared |
| --- | --- | --- |
| Your three display preferences | Chrome’s local extension storage | Change them in the popup or remove MedPeer. |
| Article identifiers, discussion URL, count and timestamp | Chrome’s extension session storage | MedPeer reuses a result for up to 30 minutes. Entries can remain in memory until Chrome clears the extension session. |
| A draft closed on PubMed | The current page’s memory | Select **Resume** and **Discard**, reload the page or close the tab. |
| A draft sent to a new PubPeer tab, including its citation and transfer time | Chrome’s extension session storage, associated with the destination tab | Dismiss the panel, insert the draft successfully, close that tab or end the extension session. |

Chrome clears extension session storage when the extension is disabled, reloaded or updated, or when the browser restarts. Copies already in a website editor or your system clipboard are controlled separately.

Version 0.2.3 does not ask for an API key or send automatic requests to the PubPeer API. On update, MedPeer removes the optional endpoint setting saved by older versions, including any key in that setting. Removing a saved value does not revoke a key with its provider.

## Websites and actions you choose

- Journal matching and comment-count matching run locally. Clicking a PubPeer link or **Open PubPeer** navigates to the discussion or searches PubPeer using the paper’s DOI or PMID. PubPeer receives the requested URL and the network information normally sent when visiting a website.
- The composer and draft panel appear within the websites you visit. Text you type or preview can be accessible to those pages. **Copy draft** writes the draft to your clipboard. **Insert into comment box** places it in the PubPeer editor. A site can process text in its interface before you publish it. Avoid entering private information or patient identifiers.
- The [official PubPeer extension](https://pubpeer.com/extensions) is optional and operates independently. PubPeer’s own services are covered by its [privacy policy](https://pubpeer.com/privacy). When you follow links to the Chrome Web Store or GitHub, those sites handle your visit under their own policies.

## Limited use

MedPeer’s use and transfer of user data complies with the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). MedPeer uses information only for the article review features explained here. It does not sell user data or use it for advertising, profiling or credit decisions.

## Contact

Contact the maintainer through [MedPeer support](https://github.com/gouliming4437/medpeer/issues). Issues are public. Please leave out private information, drafts, access keys and patient details.
