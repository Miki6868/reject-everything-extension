# Reject Everything

A browser extension that works through cookie consent banners for you: it opens the
settings, switches off consent, objects to legitimate interest, checks the vendor
list, saves, and then shows what the site actually recorded (IAB TCF).

## Status
- Worked on thejournal.ie (Google Funding Choices) in Firefox 162.
- Other banner platforms are only tested against mock pages, in Chromium.
- Button labels are English only. Pay-or-accept walls are left alone.
- A zero in the report covers TCF purposes and vendors only.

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
Everything stays on your device. Nothing is sent anywhere.

## Credits
Some banner names and selectors were informed by
[Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic) (MIT, Aarhus University).
