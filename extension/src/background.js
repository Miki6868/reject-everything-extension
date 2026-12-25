/* Keeps the report for each tab, in session storage (memory only, gone when the
 * browser closes). It stays while the tab is on the same site, so a site that
 * reloads after saving can't wipe it. Every run must end up as a report. */
const api = globalThis.browser ?? globalThis.chrome;
let queue = Promise.resolve();
const GOOD = ['done', 'saved-reloaded'];
const blank = () => ({ host: '', reports: [], progress: {}, tcf: null });
const hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return ''; } };

function addReport(data, report) {
  data.reports.push({ ...report, at: Date.now() });
  data.reports = data.reports.slice(-3);
}

async function paint(tabId, data) {
  const results = data.reports.filter((r) => r.outcome !== 'opened-elsewhere');
  const last = results[results.length - 1];
  const left = data.tcf ? data.tcf.purposeConsent.length + data.tcf.purposeLegit.length : 0;
  let text = '';
  if (Object.keys(data.progress).length) text = '…';
  else if (last) text = left > 0 || !GOOD.includes(last.outcome) ? '!' : '✓';
  await api.action.setBadgeText({ tabId, text });
  if (text) await api.action.setBadgeBackgroundColor({ tabId, color: text === '✓' ? '#15803d' : '#b45309' });
}

// A short on-page notice, so the result is visible without opening the popup.
function announce(tabId, r) {
  if (r.outcome === 'opened-elsewhere') return;
  const off = r.consentOff + r.legitimateOff + r.objectClicks;
  const ok = GOOD.includes(r.outcome);
  const text = ok
    ? `✓ Rejection saved (${off} switched off)`
    : '! Could not reject everything. Click the extension icon for details.';
  Promise.resolve(api.tabs.sendMessage(tabId, { type: 'notice', ok, text }, { frameId: 0 })).catch(() => {});
}

function update(tabId, change) {
  queue = queue.then(async () => {
    const key = 'tab:' + tabId;
    const data = (await api.storage.session.get(key))[key] ?? blank();
    const finished = change(data) ?? [];
    await api.storage.session.set({ [key]: data });
    await paint(tabId, data);
    finished.forEach((r) => announce(tabId, r));
  }).catch(console.error);
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  const frame = sender.frameId ?? 0;
  if (msg.type === 'isPaused') {
    const host = hostOf(sender.tab.url);
    const wanted = host ? 'paused:' + host : msg.fallback;
    Promise.all([api.storage.local.get(wanted), sender.tab.incognito ? api.storage.session.get(wanted) : {}])
      .then(([a, b]) => sendResponse({ paused: Object.values({ ...a, ...b }).some(Boolean) }));
    return true;
  }
  if (msg.type === 'progress') update(tabId, (d) => { d.progress[frame] = msg.report; });
  if (msg.type === 'report') {
    update(tabId, (d) => { delete d.progress[frame]; addReport(d, msg.report); return [msg.report]; });
  }
  if (msg.type === 'error') {
    update(tabId, (d) => {
      const base = d.progress[frame] ?? {
        platform: msg.platform, clicked: [], viewsOpened: [], bulkClicks: [],
        consentOff: 0, legitimateOff: 0, objectClicks: 0, lockedOn: 0, stillOn: 0
      };
      delete d.progress[frame];
      const report = { ...base, outcome: 'error', error: msg.message };
      addReport(d, report);
      return [report];
    });
  }
  if (msg.type === 'newpage') {
    const host = hostOf(sender.url ?? sender.tab.url);
    update(tabId, (d) => {
      // A run cut off by this page load becomes a report now.
      const cut = Object.values(d.progress).map((p) => ({
        ...p, outcome: !p.saving ? 'interrupted' : p.stillOn ? 'unfinished' : 'saved-reloaded'
      }));
      if (!cut.length && d.host !== host) Object.assign(d, blank());
      d.host = host;
      d.progress = {};
      d.tcf = null; // read again from the new page
      cut.forEach((r) => addReport(d, r));
      return cut;
    });
  }
  if (msg.type === 'tcf' && frame === 0) update(tabId, (d) => { d.tcf = msg.tcf; });
});

api.tabs.onRemoved.addListener((tabId) => {
  queue = queue.then(() => api.storage.session.remove('tab:' + tabId)).catch(console.error);
});

// Version 0.2.7 saved a report per site. Delete what it left behind.
api.runtime.onInstalled.addListener(async () => {
  const old = Object.keys(await api.storage.local.get(null)).filter((k) => k.startsWith('site:'));
  if (old.length) await api.storage.local.remove(old);
});
