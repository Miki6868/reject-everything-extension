/* Keeps one report per tab, in session storage (cleared when the browser closes). */
const api = globalThis.browser ?? globalThis.chrome;
let queue = Promise.resolve();

function update(tabId, change) {
  queue = queue.then(async () => {
    const key = 'tab:' + tabId;
    const data = (await api.storage.session.get(key))[key] ?? { reports: [], tcf: null };
    change(data);
    await api.storage.session.set({ [key]: data });
    const last = data.reports[data.reports.length - 1];
    const left = data.tcf ? data.tcf.purposeConsent.length + data.tcf.purposeLegit.length : 0;
    const bad = left > 0 || (last && last.outcome !== 'done');
    if (last) {
      await api.action.setBadgeText({ tabId, text: bad ? '!' : '✓' });
      await api.action.setBadgeBackgroundColor({ tabId, color: bad ? '#b45309' : '#15803d' });
    }
  }).catch(console.error);
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  if (msg.type === 'isPaused') {
    let key = msg.fallback;
    try { key = 'paused:' + new URL(sender.tab.url).hostname; } catch (e) {}
    api.storage.local.get(key).then((v) => sendResponse({ paused: !!v[key] }));
    return true;
  }
  if (msg.type === 'report') update(tabId, (d) => { d.working = null; d.reports.push(msg.report); d.reports = d.reports.slice(-4); });
  if (msg.type === 'working') update(tabId, (d) => { d.working = msg.platform; });
  if (msg.type === 'error') update(tabId, (d) => { d.working = null; d.error = msg.message; });
  if (msg.type === 'newpage') {
    queue = queue.then(async () => {
      await api.storage.session.remove('tab:' + tabId);
      await api.action.setBadgeText({ tabId, text: '' });
    }).catch(console.error);
  }
  if (msg.type === 'tcf' && sender.frameId === 0) update(tabId, (d) => { d.tcf = msg.tcf; });
});
