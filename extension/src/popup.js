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

const siteKey = () => 'site:' + host.replace(/^www\./, '');
const historyIn = () => (tab.incognito ? api.storage.session : api.storage.local);
const recorded = (t) => (t && t.status !== 'cmpuishown' ? t : null);

function showReport(r) {
  line(r.platform, 'h2');
  line(OUTCOME[r.outcome] ?? r.outcome);
  line('At ' + new Date(r.at).toLocaleString(), 'p', 'note');
  if (r.error) line('Error: ' + r.error);
  if (r.seconds !== undefined) line(`Took ${r.seconds} seconds`);
  line(`Consent switches turned off: ${r.consentOff}`);
  line(`Legitimate interest switched off / objected: ${r.legitimateOff + r.objectClicks}`);
  if (r.clicked?.length) line('Pressed: ' + r.clicked.join(' > '), 'p', 'note');
  if (r.viewsOpened.length) line('Views opened: ' + r.viewsOpened.join(', '));
  if (r.lockedOn) line(`Site offers no off switch: ${r.lockedOn}`);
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
  const old = host ? (await historyIn().get(siteKey()))[siteKey()] : null;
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
    else if (old) line('Nothing was touched on this visit.');
    else line('Running, but no consent banner recognised on this page. Nothing was touched.');
    if (old) {
      line('Saved report from an earlier visit:', 'p', 'ok');
      showReport(old.report);
      const now = recorded(data?.tcf);
      showRecord(now ?? old.tcf, now ? 'What the site records now' : 'What the site recorded then');
    }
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
  document.getElementById('forget').hidden = !old;
  document.getElementById('forgetAll').hidden =
    !Object.keys(await historyIn().get(null)).some((k) => k.startsWith('site:'));
}

(async () => {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  try { host = new URL(tab.url).hostname; } catch (e) {}
  // Redraw while the popup is open, one redraw at a time.
  let chain = render();
  api.storage.onChanged.addListener(() => { chain = chain.then(render); });
  document.getElementById('forget').onclick = () => historyIn().remove(siteKey());
  document.getElementById('forgetAll').onclick = async () => {
    const all = Object.keys(await historyIn().get(null)).filter((k) => k.startsWith('site:'));
    await historyIn().remove(all);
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
