// Checks that nothing from a private window is written to disk. Run: node tests/private.js
const fs = require('fs');
const assert = require('assert');
const area = () => {
  const d = {};
  return {
    d,
    get: async (k) => (k === null ? { ...d } : k in d ? { [k]: d[k] } : {}),
    set: async (o) => Object.assign(d, structuredClone(o)),
    remove: async (k) => [].concat(k).forEach((x) => delete d[x])
  };
};
const local = area(), session = area();
let send;
globalThis.chrome = {
  storage: { local, session },
  action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  tabs: { sendMessage: async () => {}, onRemoved: { addListener() {} } },
  runtime: { onMessage: { addListener: (f) => { send = f; } } }
};
new Function(fs.readFileSync(__dirname + '/../extension/src/background.js', 'utf8'))();
const report = { outcome: 'done', consentOff: 1, legitimateOff: 0, objectClicks: 0 };
const visit = async (incognito, host) => {
  const tab = { id: incognito ? 2 : 1, incognito, url: `https://${host}/` };
  send({ type: 'newpage' }, { tab, frameId: 0, url: tab.url });
  send({ type: 'report', report }, { tab, frameId: 0 });
  await new Promise((r) => setTimeout(r, 50));
};
(async () => {
  await visit(true, 'www.private.example');
  assert.deepStrictEqual(Object.keys(local.d), []);
  assert('site:private.example' in session.d);
  await visit(false, 'www.normal.example');
  assert.deepStrictEqual(Object.keys(local.d), ['site:normal.example']);
  console.log('PRIVATE CHECKS PASSED');
})();
