/* Consent engine. Pure DOM logic: no extension APIs, so it can be tested on its own.
 * Order of work: open settings -> object / switch off -> legitimate interest and
 * vendor views -> save. It never clicks anything that accepts. */
(function () {
  'use strict';

  // Containers used by common consent platforms.
  const KNOWN = [
    ['OneTrust', '#onetrust-pc-sdk, #onetrust-banner-sdk'],
    ['Didomi', '#didomi-popup, #didomi-notice'],
    ['Quantcast', '.qc-cmp2-container'],
    ['Google Funding Choices', '.fc-consent-root'],
    ['Cookiebot', '#CybotCookiebotDialog'],
    ['Usercentrics', '#usercentrics-root'],
    ['TrustArc', '#truste-consent-track, .truste_box_overlay'],
    ['Sourcepoint', '.message-container, .priv-manager-container, #priv-manager-content']
  ];

  // English only. A label must be a known verb followed only by words from a short
  // list, so wording can vary ("Confirm Options", "Save my cookie settings") while
  // anything unexpected ("Confirm all") is left alone.
  const NEVER = /\b(accept|agree|allow all|enable all|confirm all|select all|consent to all|got it|i understand|ok(ay)?)\b|^(i )?consent$/i;
  const phrase = (verbs, words) => `(${verbs})( (${words}))*`;
  const BULK = /^(reject|refuse|decline|deny|disagree( to)?|object( to)?|turn off) all( (cookies|vendors|partners|purposes|legitimate interests?))?$/i;
  const ESSENTIAL = '(strictly )?(necessary|essential|required)( cookies)?';
  const FIRST_REJECT = new RegExp('^(' + [
    phrase('reject|refuse|decline|deny|disallow', 'all|optional|non[- ]?essential|unnecessary|additional|cookies|and|&|close|exit|continue'),
    'disagree|do not consent|continue without (accepting|agreeing)',
    `((allow|use|keep) )?only ${ESSENTIAL}( only)?`,
    `((allow|use|keep) )?${ESSENTIAL} only`
  ].join('|') + ')$', 'i');
  const SETTINGS = new RegExp('^(' +
    phrase('manage|more|customi[sz]e|cookies?|privacy|consent|show|view|change|set|edit|adjust|review', 'my|your|the|and|&|cookies?|privacy|consent') +
    ' (options?|choices?|settings?|preferences?|cookies|purposes|information)' +
    '|options|settings|preferences|manage|customi[sz]e|learn more|let me choose)$', 'i');
  const WEAK_SETTINGS = /^(learn more|more information|show (more )?information)$/i;
  // The "settings" button of common platforms, tried before any wording match.
  const DIRECT = '.fc-cta-manage-options, #onetrust-pc-btn-handler, #didomi-notice-learn-more-button, ' +
    '#CybotCookiebotDialogBodyLevelButtonCustomize, #CybotCookiebotDialogBodyButtonDetails, .sp_choice_type_12';
  const CLOSE = /^close$/i;
  const SUBVIEW = /legitimate interest|\bvendors?\b|\bpartners\b|third[- ]part/i;
  const SAVE = new RegExp('^(' + phrase('save|confirm|submit|apply|update',
    'and|&|my|your|the|these|current|cookies?|consent|privacy|choices?|options?|settings?|preferences?|selections?|changes|exit|close|continue|proceed') +
    '|allow selection)$', 'i');
  // Standard buttons of common platforms, found whatever their label says.
  const SAVE_DIRECT = '.save-preference-btn-handler, .fc-confirm-choices';
  const REJECT_DIRECT = '.ot-pc-refuse-all-handler, #onetrust-reject-all-handler, ' +
    '#CybotCookiebotDialogBodyButtonDecline, #didomi-notice-disagree-button';
  const ROW_OBJECT = /^(object|object to legitimate interests?|disagree|reject|off)$/i;
  const BACK = /^(back|go back|‹ ?back|← ?back)$/i;
  const PAYWALL = /(subscribe|pay)\b.{0,80}\b(without|reject|ad[- ]free)|reject.{0,40}\b(subscribe|pay)\b/i;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || '').replace(/\s+/g, ' ').replace(/[›>»→]+\s*$/, '').trim();
  const label = (el) => clean(el.innerText || el.value || el.getAttribute('aria-label') || el.textContent);

  // querySelectorAll that also walks open shadow roots.
  function deep(root, selector) {
    const out = [];
    const walk = (node) => {
      if (node.shadowRoot) walk(node.shadowRoot);
      for (const el of node.querySelectorAll('*')) {
        if (el.matches(selector)) out.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(root);
    return out;
  }

  function visible(el) {
    if (el.shadowRoot) return [...el.shadowRoot.children].some(visible);
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    if (r.width > 1 && r.height > 1) return true;
    return [...el.children].some(visible);
  }

  // A banner floats above the page. This stops a page wrapper with "cookie" in its
  // class name from being treated as one, and its checkboxes from being touched.
  function isOverlay(el) {
    if (el.matches('[role=dialog], [role=alertdialog], [aria-modal=true]')) return true;
    for (let n = el; n && n !== el.ownerDocument.body; n = n.parentElement) {
      if (/fixed|sticky/.test(getComputedStyle(n).position)) return true;
    }
    return false;
  }

  // Some platforms keep the settings screen in the page, hidden, behind the first
  // one. The switch itself may be invisibly styled, so check what contains it.
  function shown(t) {
    const parent = t.parentElement;
    if (parent && getComputedStyle(parent).visibility === 'hidden') return false;
    for (let n = parent; n; n = n.parentElement ?? n.getRootNode().host) {
      if (getComputedStyle(n).display === 'none') return false;
    }
    return true;
  }

  function findDialog(doc) {
    for (const [name, selector] of KNOWN) {
      for (const one of selector.split(', ')) {
        const hit = [...doc.querySelectorAll(one)].find(visible);
        if (hit) return { name, root: hit };
      }
    }
    const candidates = doc.querySelectorAll(
      '[role=dialog], [role=alertdialog], [aria-modal=true], [id*=consent i], [class*=consent i], [id*=cookie i], [class*=cookie i], [id*=cmp i]');
    for (const el of candidates) {
      if (el === doc.body || el === doc.documentElement || !visible(el) || !isOverlay(el)) continue;
      const text = el.textContent || '';
      if (!/cookie|consent|legitimate interest|personal data|our partners/i.test(text)) continue;
      if (buttons(el).some((b) => isChoice(label(b)))) return { name: 'Unknown platform', root: el };
    }
    return null;
  }

  const isChoice = (t) => NEVER.test(t) || FIRST_REJECT.test(t) || SETTINGS.test(t) || BULK.test(t) || SAVE.test(t);

  function buttons(root) {
    return deep(root, 'button, [role=button], [role=tab], a, input[type=button], input[type=submit]')
      .filter((el) => {
        // Never follow a link that leaves the page.
        if (el.tagName !== 'A') return true;
        const href = el.getAttribute('href');
        return !href || href.startsWith('#') || href.startsWith('javascript:');
      });
  }

  const find = (root, test) => buttons(root).find((b) => visible(b) && test(label(b)));
  const direct = (root, selector) => deep(root, selector).find((b) => visible(b) && !NEVER.test(label(b)));
  const saveButton = (root) => direct(root, SAVE_DIRECT) ?? find(root, (t) => SAVE.test(t));
  const rejectButton = (root) => direct(root, REJECT_DIRECT)
    ?? find(root, (t) => (BULK.test(t) && !/^object/i.test(t)) || FIRST_REJECT.test(t));
  const SWITCHES = 'input[type=checkbox], [role=switch], [role=checkbox]';
  const toggles = (root) => deep(root, SWITCHES)
    // A native checkbox that also has a role must only be counted once (deep lists it once).
    .filter((t) => shown(t) && !/\bselect[- _]?all\b/i.test(t.id + ' ' + (t.getAttribute('aria-label') || '')));

  const isOn = (t) => (t.tagName === 'INPUT' ? t.checked : t.getAttribute('aria-checked') === 'true');
  const isLocked = (t) => t.disabled || t.getAttribute('aria-disabled') === 'true';
  const isLegit = (t) => {
    const hint = [t.id, t.className, t.name, t.getAttribute('aria-label')].join(' ');
    return /legit|leg[-_]?int|\bli\b|object/i.test(hint);
  };

  // Keep the banner out of sight while working. Opacity only: the buttons must
  // still count as visible to the engine, and everything comes back on failure.
  const WRAPPERS = '#onetrust-consent-sdk, #didomi-host, .qc-cmp2-container, .fc-consent-root, ' +
    '#CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay, #usercentrics-root';
  function veil(doc) {
    const style = doc.createElement('style');
    style.textContent = `${WRAPPERS}, [data-re-veil] { opacity: 0 !important; pointer-events: none !important; }`;
    const note = doc.createElement('div');
    note.textContent = 'Rejecting consent…';
    note.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;background:#15803d;' +
      'color:#fff;font:13px system-ui,sans-serif;padding:6px 12px;border-radius:16px';
    const marked = new Set();
    return {
      cover(el) {
        if (!style.isConnected) {
          doc.documentElement.appendChild(style);
          if (doc.defaultView === doc.defaultView.top) doc.documentElement.appendChild(note);
        }
        if (el && !el.closest(WRAPPERS)) { el.setAttribute('data-re-veil', ''); marked.add(el); }
      },
      lift() {
        style.remove();
        note.remove();
        marked.forEach((el) => el.removeAttribute('data-re-veil'));
      }
    };
  }

  // Wait for the page to react to a click and go quiet, instead of a fixed pause.
  function settle(node, max) {
    return new Promise((resolve) => {
      let quiet;
      const finish = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(limit); resolve(); };
      const observer = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(finish, 100); });
      observer.observe(node, { childList: true, subtree: true, attributes: true });
      quiet = setTimeout(finish, 250); // nothing changed at all
      const limit = setTimeout(finish, max);
    });
  }

  // The page structure around the switches, to work out why a list was missed.
  // Only the site's banner: no form values, no link addresses, long text cut.
  function outline(dialog) {
    const desc = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
      [...el.classList].slice(0, 4).map((c) => '.' + c).join('');
    const sample = (el) => {
      const copy = el.cloneNode(true);
      for (const n of [copy, ...copy.querySelectorAll('*')]) {
        for (const a of ['href', 'src', 'value', 'style']) n.removeAttribute(a);
        for (const c of n.childNodes) if (c.nodeType === 3 && c.data.length > 30) c.data = c.data.slice(0, 30) + '…';
      }
      return copy.outerHTML.replace(/\s+/g, ' ').slice(0, 900);
    };
    const switches = {};
    for (const t of deep(dialog, SWITCHES)) {
      const key = `${desc(t)} ${shown(t) ? 'shown' : 'hidden'} ${isOn(t) ? 'on' : 'off'}`.replace(/#[^.\s]*\d[^.\s]*/, '');
      switches[key] = (switches[key] ?? 0) + 1;
    }
    const scrollers = deep(dialog, 'div, ul, section, tbody')
      .filter((b) => b.scrollHeight > b.clientHeight + 40)
      .slice(0, 8).map((b) => `${desc(b)} ${b.scrollHeight}/${b.clientHeight} ${getComputedStyle(b).overflowY}`);
    const lists = deep(dialog, 'ul, ol, tbody').filter((l) => l.children.length > 3)
      .sort((a, b) => b.children.length - a.children.length);
    return JSON.stringify({
      switches: Object.entries(switches).slice(0, 20), scrollers,
      lists: lists.slice(0, 5).map((l) => `${desc(l)} ${l.children.length}`),
      rows: lists.length ? [...lists[0].children].slice(0, 2).map(sample) : []
    });
  }

  // Lists are often fetched after their view opens: wait until it stops growing.
  async function loaded(view, deadline) {
    let last = '', still = 0;
    for (let i = 0; i < 120 && Date.now() < deadline; i++) {
      const el = view();
      if (!el) return;
      const now = el.textContent.length + ':' + deep(el, SWITCHES).length;
      still = now === last ? still + 1 : 0;
      last = now;
      if (i >= 30 && still >= 15) return; // at least 3s, then 1.5s unchanged
      await sleep(100);
    }
  }

  async function run(doc, opts = {}) {
    const screen = veil(doc);
    const started = Date.now();
    try {
      const report = await work(doc, opts, screen);
      if (report) report.seconds = Math.round((Date.now() - started) / 100) / 10;
      return report;
    } finally {
      screen.lift();
    }
  }

  async function work(doc, opts, screen) {
    const delay = opts.delay ?? 450;
    const deadline = Date.now() + (opts.timeout ?? 90000);
    let dialog = findDialog(doc);
    if (!dialog) return null;

    const report = {
      platform: dialog.name, bulkClicks: [], consentOff: 0, legitimateOff: 0,
      objectClicks: 0, viewsOpened: [], clicked: [], lockedOn: 0, stillOn: 0, leftOff: 0, hidden: 0, views: [], always: [], saved: null, outcome: 'unfinished'
    };
    const done = new WeakSet();
    const opened = new Set();

    // `final` marks the press that saves: the page may reload before we can report.
    const click = async (el, final = false) => {
      if (NEVER.test(label(el))) return false;
      done.add(el);
      screen.cover(dialog.root);
      if (report.clicked.length < 20) report.clicked.push(label(el).slice(0, 40));
      if (final) report.saving = true;
      // Recorded before the press, so there is a report even if this page goes away.
      await opts.onProgress?.(report);
      el.click();
      await settle(dialog.root.closest(WRAPPERS) ?? dialog.root, delay * 2);
      return true;
    };
    // The dialog is often replaced between layers, so look it up again.
    const root = () => {
      const next = findDialog(doc);
      if (next && next.root !== dialog.root) { dialog = next; screen.cover(dialog.root); }
      return dialog.root.isConnected && visible(dialog.root) ? dialog.root : null;
    };

    // Layer 1: prefer settings, because a banner's "Reject all" often closes the
    // dialog before legitimate interest can be objected to.
    const inSettings = () => root() && (toggles(root()).length || find(root(), (t) => SAVE.test(t) || /^object all/i.test(t)));
    // A platform's own settings button, if showing, means we are on the first screen.
    if (deep(dialog.root, DIRECT).some(visible) || !inSettings()) {
      const wording = (t) => SETTINGS.test(t) || /^(manage|customi[sz]e)\b/i.test(t);
      const settings = deep(dialog.root, DIRECT).find(visible)
        ?? find(dialog.root, (t) => wording(t) && !WEAK_SETTINGS.test(t))
        ?? find(dialog.root, wording);
      if (settings) {
        await click(settings);
        for (let i = 0; i < 10 && root() && !inSettings(); i++) await sleep(delay);
        // Stop here rather than wander off clicking other links on the first screen.
        if (root() && !inSettings()) {
          // Inside a frame, settings usually open in another frame, which reports itself.
          report.outcome = doc.defaultView !== doc.defaultView.top ? 'opened-elsewhere' : 'settings-not-opened';
          return report;
        }
      } else {
        const reject = rejectButton(dialog.root);
        if (reject) {
          report.bulkClicks.push(label(reject));
          report.outcome = 'first-layer-only';
          await click(reject, true);
        } else {
          report.outcome = PAYWALL.test(dialog.root.textContent) ? 'pay-or-consent' : 'no-reject-path';
        }
        return report;
      }
    }

    // Open collapsed rows and sections, including ones that have only just loaded.
    async function expand(view) {
      let any = false;
      for (const h of deep(view, '[aria-expanded=false]')) {
        if (done.has(h) || h.tagName === 'A' || NEVER.test(label(h)) || /filter|sort|search/i.test(label(h)) || !visible(h)) continue;
        done.add(h);
        h.click();
        any = true;
      }
      if (any) await settle(view.closest(WRAPPERS) ?? view, delay);
    }

    // Every switch is counted once, as it was when first seen.
    const met = new Set();
    let viewName = 'Settings screen';
    // Rows marked "Always active" have no switch at all: list them by name.
    function noteAlwaysOn(view) {
      for (const el of deep(view, 'div, span, p, strong, em, label')) {
        if (el.children.length || !/^always (active|enabled|on)$/i.test(clean(el.textContent))) continue;
        let box = el.parentElement, name = '';
        for (let up = 0; up < 3 && box && !name; up++, box = box.parentElement) {
          name = clean(box.querySelector('h2, h3, h4, h5, [role=heading]')?.textContent).slice(0, 80);
        }
        if (name && !report.always.includes(name) && report.always.length < 30) report.always.push(name);
      }
    }

    function count(view) {
      if (viewName === 'Settings screen') noteAlwaysOn(view);
      for (const t of toggles(view)) {
        if (met.has(t)) continue;
        met.add(t);
        let row = report.views.find((v) => v.name === viewName);
        if (!row) report.views.push(row = { name: viewName, seen: 0, on: 0, off: 0, locked: 0 });
        row.seen++;
        // The last row reached, to compare with the bottom of the list.
        const name = t.closest('li')?.querySelector('h2, h3, h4, h5, label, button')?.textContent || t.getAttribute('aria-label');
        if (name && !t.closest('[id*=fltr], [class*=fltr]')) row.last = clean(name).slice(0, 40);
        if (isLocked(t)) row.locked++;
        else if (isOn(t) && !/^object\b/i.test(t.getAttribute('aria-label') || '')) row.on++;
        else row.off++;
      }
    }

    async function switchOff(view) {
      await expand(view);
      view = root() || view;
      count(view);
      for (const b of buttons(view)) {
        if (Date.now() > deadline) return;
        if (!done.has(b) && visible(b) && BULK.test(label(b)) && /^object/i.test(label(b))) {
          report.bulkClicks.push(label(b));
          await click(b);
        }
      }
      let n = 0;
      for (const t of toggles(view)) {
        if (done.has(t) || isLocked(t) || !isOn(t)) continue;
        // In an "Object" switch, ON means already objected.
        if (/^object\b/i.test(t.getAttribute('aria-label') || '')) continue;
        done.add(t);
        const legit = isLegit(t);
        t.click();
        if (!isOn(t)) legit ? report.legitimateOff++ : report.consentOff++;
        if (++n % 40 === 0) await sleep(30); // long vendor lists: keep the page responsive
        if (Date.now() > deadline) return;
      }
      // Per-row "Object" / "Disagree" buttons.
      for (const b of buttons(view)) {
        if (done.has(b) || !ROW_OBJECT.test(label(b)) || !visible(b)) continue;
        if (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true') continue;
        done.add(b);
        b.click();
        report.objectClicks++;
        if (report.objectClicks % 40 === 0) await sleep(30);
        if (Date.now() > deadline) return;
      }
    }

    // Work through one view, including collapsed sections and lazily loaded rows.
    async function processView() {
      let view = root();
      if (!view) return;
      await expand(view);
      await settle(view.closest(WRAPPERS) ?? view, delay);
      await switchOff(root() || view);
      view = root();
      if (!view) return;
      for (const box of deep(view, 'div, ul, section, tbody')) {
        if (box.scrollHeight <= box.clientHeight + 40 || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
        let scanned = null;
        box.scrollTop = 0;
        for (let step = 0; step < 500 && Date.now() < deadline; step++) {
          if (box.textContent !== scanned) {
            scanned = box.textContent;
            await switchOff(root() || view);
          }
          if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) {
            // At the bottom: give late rows up to a second before moving on.
            for (let w = 0; w < 10 && box.textContent === scanned; w++) await sleep(100);
            if (box.textContent === scanned) break;
          }
          box.scrollTop += Math.max(100, box.clientHeight * 0.8);
          await sleep(30);
        }
        // A very tall list can use up the steps above. Jump to the bottom until
        // nothing more loads, so the last batches are not left behind.
        for (let n = 0; n < 200 && Date.now() < deadline; n++) {
          box.scrollTop = box.scrollHeight;
          for (let w = 0; w < 10 && box.textContent === scanned; w++) await sleep(100);
          if (box.textContent === scanned) break;
          scanned = box.textContent;
          await switchOff(root() || view);
        }
      }
    }

    // Layers 2 and 3: this view, then every legitimate-interest / vendor view.
    await processView();
    for (let i = 0; i < 12 && root() && Date.now() < deadline; i++) {
      const unseen = (t) => t.length < 70 && SUBVIEW.test(t) && !/filter|search|sort/i.test(t) && !BULK.test(t) && !SAVE.test(t) && !NEVER.test(t) && !opened.has(t);
      // A row header that was just opened is not a link to another view.
      const next = () => buttons(root()).find((b) => !done.has(b) && visible(b) && unseen(label(b)));
      let link = next();
      if (!link) {
        const back = find(root(), (t) => BACK.test(t));
        if (!back || done.has(back)) break;
        await click(back);
        link = root() && next();
        if (!link) break;
      }
      opened.add(label(link));
      report.viewsOpened.push(label(link));
      viewName = label(link).slice(0, 40);
      const toggleCount = () => (root() ? toggles(root()).length : 0);
      const closers = () => (root() ? buttons(root()).filter((b) => visible(b) && CLOSE.test(label(b))) : []);
      const before = { toggles: toggleCount(), closers: closers() };
      await click(link);
      await loaded(root, deadline);
      // An information-only pop-up (a plain list of names): close it again.
      const closer = closers().find((b) => !before.closers.includes(b));
      if (closer && toggleCount() <= before.toggles) {
        await click(closer);
        continue;
      }
      await processView();
      if (root()) report.details = outline(root());
    }

    // Count what is left in the current view before saving.
    if (root()) {
      count(root());
      report.hidden = deep(dialog.root, SWITCHES).filter((t) => !met.has(t)).length;
      for (const t of new Set([...met, ...toggles(root())])) {
        if (/^object\b/i.test(t.getAttribute('aria-label') || '')) continue;
        if (!isOn(t)) { if (!isLocked(t)) report.leftOff++; continue; }
        isLocked(t) ? report.lockedOn++ : report.stillOn++;
      }
      let save = saveButton(root());
      if (!save) {
        const back = find(root(), (t) => BACK.test(t));
        if (back) { await click(back); save = root() && saveButton(root()); }
      }
      // "Reject all" is kept for last: when there is no save button, or when there
      // was nothing to switch off one by one.
      let rejectAll = rejectButton(root());
      // No save button at all: the banner behind the settings may still offer a reject.
      if (!save && !rejectAll) {
        const around = dialog.root.closest(WRAPPERS);
        if (around) rejectAll = rejectButton(around);
      }
      if (rejectAll && (!save || !(report.consentOff + report.legitimateOff + report.objectClicks))) {
        report.bulkClicks.push(label(rejectAll));
        await click(rejectAll, true);
        save = root() && saveButton(root());
        for (let i = 0; i < 30 && root() && !save; i++) await sleep(100);
      }
      // "Allow selection" is only safe when nothing optional is still ticked.
      if (!root()) {
        report.saved = true;
      } else if (save && !(report.stillOn && /^allow/i.test(label(save)))) {
        await click(save, true);
        for (let i = 0; i < 30 && root(); i++) await sleep(100); // closing animations
        report.saved = !root();
      } else {
        report.saved = false;
      }
    } else {
      report.saved = true; // a bulk button closed the dialog
    }
    // A run that hit the time limit may not have reached every row.
    report.outcome = report.stillOn || Date.now() >= deadline ? 'unfinished'
      : report.saved ? 'done' : report.saving ? 'save-unconfirmed' : 'no-save-button';
    return report;
  }

  const kinds = (t) => ({ never: NEVER.test(t), save: SAVE.test(t), reject: FIRST_REJECT.test(t) || BULK.test(t), settings: SETTINGS.test(t) });
  globalThis.RejectEngine = { run, findDialog, kinds }; // kinds is for tests
})();
