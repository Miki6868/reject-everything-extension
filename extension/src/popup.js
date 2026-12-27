const api = globalThis.browser ?? globalThis.chrome;
const out = document.getElementById('out');
const line = (text, tag = 'p', cls = '') => {
  const el = document.createElement(tag);
  el.textContent = text; // page-supplied strings are never treated as HTML
  el.className = cls;
  out.appendChild(el);
};
const OUTCOME = {
  done: 'Worked through the dialog and saved',
  unfinished: 'Failed to reject everything, check the banner yourself',
  'first-layer-only': 'Only a top-level reject was possible; legitimate interest not checked',
  'settings-not-opened': 'Pressed the settings button but the settings never appeared',
  'saved-reloaded': 'Pressed save, then the page reloaded',
  'save-unconfirmed': 'Pressed save, but could not confirm the banner closed',
  'no-save-button': 'Could not find a save button, so nothing was saved. Check the banner yourself',
  interrupted: 'The page changed before it finished',
  'opened-elsewhere': 'Settings opened in another part of the page',
  error: 'Stopped because of an error',
  'no-reject-path': 'No way to reject found, left untouched',
  'pay-or-consent': 'Looks like a pay-or-accept wall, left untouched'
};

let tab, host = '', details = '';

const historyIn = () => (tab.incognito ? api.storage.session : api.storage.local); // for the pause list

function showReport(r) {
  line(r.platform + (r.where ? ` (in a frame: ${r.where})` : ''), 'h2');
  line(OUTCOME[r.outcome] ?? r.outcome);
  line('At ' + new Date(r.at).toLocaleString(), 'p', 'note');
  if (r.error) line('Error: ' + r.error);
  if (r.seconds !== undefined) line(`Took ${r.seconds} seconds`);
  line(`Consent switches turned off: ${r.consentOff}`);
  line(`Legitimate interest switched off / objected: ${r.legitimateOff + r.objectClicks}`);
  if (r.views?.length) {
    const sum = (k) => r.views.reduce((n, v) => n + v[k], 0);
    line(`All switches seen: ${sum('seen')} (${sum('on')} were on, ${sum('off')} already off, ${sum('locked')} locked)`);
    for (const v of r.views) {
      const last = v.name !== 'Settings screen' && v.last ? `, last one reached: ${v.last}` : '';
      line(`${v.name}: ${v.seen} switches, ${v.on} were on${last}`, 'p', 'note');
    }
  }
  if (r.hidden) line(`Hidden switches it did not touch: ${r.hidden}`);
  if (r.always?.length) {
    line(`Always active, with no switch to refuse them (${r.always.length}):`);
    for (const name of r.always) line('• ' + name, 'p', 'note');
    line('The banner gives no way to turn these off. Under the IAB ad framework, "special purposes" such as security cannot be objected to, ' +
      'and "features" such as linking devices are only allowed as tools for purposes you do get a choice on.', 'p', 'note');
  }
  if (r.clicked?.length) line('Pressed: ' + r.clicked.join(' > '), 'p', 'note');
  if (r.viewsOpened.length) line('Views opened: ' + r.viewsOpened.join(', '));
  if (r.outcome === 'done' && r.leftOff && !(r.consentOff + r.legitimateOff + r.objectClicks)) {
    line(`Not a problem: nothing needed switching off, the ${r.leftOff} optional switches were already off.`, 'p', 'ok');
  }
  if (r.lockedOn) {
    line(`Site offers no off switch: ${r.lockedOn}`);
    line('These are locked on by the site, often because it calls them strictly necessary. They cannot be refused in the banner.', 'p', 'note');
  }
  if (r.stillOn) line(`Failed to switch off: ${r.stillOn}`);
}

function showRecord(t, title) {
  line(title, 'h2');
  if (!t) return line("Couldn't confirm: no readable TCF record.");
  if (t.status === 'cmpuishown') return line('Nothing saved yet: the banner is still open.');
  line(`Purposes with consent: ${t.purposeConsent.join(', ') || 'none'}`);
  line(`Purposes on legitimate interest: ${t.purposeLegit.join(', ') || 'none'}`);
  line(`Vendors with consent: ${t.vendorConsent}`);
  line(`Vendors on legitimate interest: ${t.vendorLegit}`);
  if (!t.vendorConsent && !t.vendorLegit) return;
  const ids = t.vendorConsent ? ` (vendor IDs ${(t.vendorIds ?? []).join(', ')})` : '';
  if (!t.purposeConsent.length && !t.purposeLegit.length) {
    line(`Not a problem: some vendors are still flagged${ids}, but no purpose is on, so the flag gives them nothing to use.`, 'p', 'ok');
  } else {
    line(`Check this: vendors are still flagged${ids} and at least one purpose is on.`, 'p', 'warn');
  }
}

async function render() {
  const data = (await api.storage.session.get('tab:' + tab.id))['tab:' + tab.id];
  const running = Object.values(data?.progress ?? {});
  const current = (data?.reports ?? []).filter((r) => r.outcome !== 'opened-elsewhere');
  let page = null;
  if (!running.length && !current.length) {
    try { page = await api.tabs.sendMessage(tab.id, { type: 'ping' }, { frameId: 0 }); } catch (e) {}
  }
  const allowedPrivate = await api.extension.isAllowedIncognitoAccess();

  out.textContent = '';
  if (host) document.getElementById('title').textContent = host;
  for (const p of running) {
    line(`Working on the ${p.platform} banner...`);
    if (p.clicked?.length) line('Pressed so far: ' + p.clicked.join(' > '), 'p', 'note');
  }
  if (!running.length && !current.length) {
    if (!page) line('Not running on this page. Reload the page. If that does not help, allow this extension access to all websites.');
    else if (page.paused) line('Paused on this site. Nothing was touched.');
    else if (page.banner) line(`Banner seen (${page.banner}), no result yet.`);
    else line('Running, but no consent banner recognised on this page. Nothing was touched.');
  }
  for (const r of data?.reports ?? []) showReport(r);
  if (data?.reports.length) showRecord(data.tcf, 'What the site recorded');
  if (!allowedPrivate) {
    const where = navigator.userAgent.includes('Firefox')
      ? 'about:addons > Reject Everything > Run in Private Windows > Allow'
      : 'the extensions page > Details > Allow in Incognito';
    line('Off in private windows. Only you can turn that on: ' + where, 'p', 'warn');
  }
  line('Version ' + api.runtime.getManifest().version, 'p', 'note');
  const withDetails = [...(data?.reports ?? [])].reverse().filter((r) => r.details);
  details = (withDetails.find((r) => !r.where) ?? withDetails[0])?.details ?? ''; // the page's own first
  document.getElementById('copy').hidden = !details;
}

(async () => {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  try { host = new URL(tab.url).hostname; } catch (e) {}
  // Redraw while the popup is open, one redraw at a time.
  let chain = render();
  api.storage.onChanged.addListener(() => { chain = chain.then(render); });

  const copy = document.getElementById('copy');
  copy.onclick = async () => {
    await navigator.clipboard.writeText(`${host} ${api.runtime.getManifest().version} ${details}`);
    copy.textContent = 'Copied';
  };

  const button = document.getElementById('pause');
  if (!host) { button.hidden = true; return; }
  const key = 'paused:' + host;
  let paused = !!((await api.storage.local.get(key))[key] || (await historyIn().get(key))[key]);
  const draw = () => { button.textContent = paused ? 'Resume on this site (then reload)' : 'Pause on this site'; };
  draw();
  button.onclick = async () => {
    paused = !paused;
    if (paused) await historyIn().set({ [key]: true }); // in memory only for private windows
    else { await historyIn().remove(key); await api.storage.local.remove(key); }
    draw();
  };
})();
