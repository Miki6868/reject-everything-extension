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
  interrupted: 'The page changed before it finished',
  'opened-elsewhere': 'Settings opened in another part of the page',
  error: 'Stopped because of an error',
  'no-reject-path': 'No way to reject found, left untouched',
  'pay-or-consent': 'Looks like a pay-or-accept wall, left untouched'
};

let tab, host = '';

async function render() {
  out.textContent = '';
  const data = (await api.storage.session.get('tab:' + tab.id))['tab:' + tab.id];
  if (host) document.getElementById('title').textContent = host;

  const running = Object.values(data?.progress ?? {});
  for (const p of running) {
    line(`Working on the ${p.platform} banner...`);
    if (p.clicked?.length) line('Pressed so far: ' + p.clicked.join(' > '), 'p', 'note');
  }
  if (!running.length && !data?.reports.length) {
    let page = null;
    try { page = await api.tabs.sendMessage(tab.id, { type: 'ping' }, { frameId: 0 }); } catch (e) {}
    if (!page) line('Not running on this page. Reload the page. If that does not help, allow this extension access to all websites.');
    else if (page.paused) line('Paused on this site. Nothing was touched.');
    else if (page.banner) line(`Banner seen (${page.banner}), no result yet.`);
    else line('Running, but no consent banner recognised on this page. Nothing was touched.');
  }
  for (const r of data?.reports ?? []) {
    line(r.platform, 'h2');
    line(OUTCOME[r.outcome] ?? r.outcome);
    line('At ' + new Date(r.at).toLocaleTimeString(), 'p', 'note');
    if (r.error) line('Error: ' + r.error);
    if (r.seconds !== undefined) line(`Took ${r.seconds} seconds`);
    line(`Consent switches turned off: ${r.consentOff}`);
    line(`Legitimate interest switched off / objected: ${r.legitimateOff + r.objectClicks}`);
    if (r.clicked?.length) line('Pressed: ' + r.clicked.join(' > '), 'p', 'note');
    if (r.viewsOpened.length) line('Views opened: ' + r.viewsOpened.join(', '));
    if (r.lockedOn) line(`Site offers no off switch: ${r.lockedOn}`);
    if (r.stillOn) line(`Failed to switch off: ${r.stillOn}`);
  }
  if (data?.reports.length) {
    line('What the site recorded', 'h2');
    const t = data.tcf;
    if (!t) line("Couldn't confirm: no readable TCF record.");
    else if (t.status === 'cmpuishown') line('Nothing saved yet: the banner is still open.');
    else {
      line(`Purposes with consent: ${t.purposeConsent.join(', ') || 'none'}`);
      line(`Purposes on legitimate interest: ${t.purposeLegit.join(', ') || 'none'}`);
      line(`Vendors with consent: ${t.vendorConsent}`);
      line(`Vendors on legitimate interest: ${t.vendorLegit}`);
      if (t.vendorConsent || t.vendorLegit) {
        const ids = t.vendorConsent ? ` (vendor IDs ${(t.vendorIds ?? []).join(', ')})` : '';
        if (!t.purposeConsent.length && !t.purposeLegit.length) {
          line(`Not a problem: some vendors are still flagged${ids}, but no purpose is on, so the flag gives them nothing to use.`, 'p', 'ok');
        } else {
          line(`Check this: vendors are still flagged${ids} and at least one purpose is on.`, 'p', 'warn');
        }
      }
    }
  }
  line('Version ' + api.runtime.getManifest().version, 'p', 'note');
}

(async () => {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  try { host = new URL(tab.url).hostname; } catch (e) {}
  // Redraw while the popup is open, one redraw at a time.
  let chain = render();
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'session') chain = chain.then(render);
  });

  const button = document.getElementById('pause');
  if (!host) { button.hidden = true; return; }
  const key = 'paused:' + host;
  let paused = !!(await api.storage.local.get(key))[key];
  const draw = () => { button.textContent = paused ? 'Resume on this site (then reload)' : 'Pause on this site'; };
  draw();
  button.onclick = async () => {
    paused = !paused;
    paused ? await api.storage.local.set({ [key]: true }) : await api.storage.local.remove(key);
    draw();
  };
})();
