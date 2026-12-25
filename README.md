# Reject Everything

A browser extension that works through cookie consent banners for you: it opens the
settings, switches off consent, objects to legitimate interest, checks the vendor
list, saves, and then shows what the site actually recorded (IAB TCF).

## How it works
1. Opens the banner's settings.
2. Switches off consent and objects to legitimate interest, including vendor views.
3. Saves. "Reject all" is used if there is no save button, or nothing to switch off.

The banner is hidden while it works and comes back if it fails.

It never presses Accept or Consent. If a site shows the banner again, it goes
through it again.

## Status
- Worked on thejournal.ie (Google Funding Choices) in Firefox 162.
- Other banner platforms are only tested against mock pages, in Chromium.
- Button labels are English only. Pay-or-accept walls are left alone.
- A zero in the report covers TCF purposes and vendors only.

## Sites to check next
Mainstream sites still to be tried in Firefox. Ticked means it worked.

- [x] thejournal.ie
- [ ] independent.ie
- [ ] irishtimes.com
- [ ] breakingnews.ie
- [ ] rte.ie
- [ ] speedtest.net
- [ ] theguardian.com

US sites (as seen from Ireland, where the banner may differ from the US one):

- [ ] cnn.com
- [ ] nytimes.com
- [ ] washingtonpost.com
- [ ] foxnews.com
- [ ] nbcnews.com
- [ ] usatoday.com
- [ ] forbes.com
- [ ] weather.com
- [ ] espn.com
- [ ] yahoo.com

## Install
**Firefox (140+)**
- Signed build: `about:addons` > gear icon > *Install Add-on From File* > pick the `.xpi`.
- For development: `about:debugging` > *This Firefox* > *Load Temporary Add-on* >
  `extension/manifest.json` (removed when Firefox restarts).

**Chrome, Edge, Brave:** extensions page > Developer mode > *Load unpacked* > `extension/`.

## Develop
- Pack for signing: `cd extension && zip -r ../reject-everything.zip .`
- Test: `pip install playwright && playwright install chromium && python tests/run.py`

## Privacy
Everything stays on your device. The extension sends nothing anywhere. It keeps only:
- each tab's report, until the tab moves to another site, is closed, or the browser closes
- the list of sites you paused, until you resume them

## Credits
Some banner names and selectors were informed by
[Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic) (MIT, Aarhus University).
