/* Wires the engine to the page and passes results to the background script. */
(function () {
  const api = globalThis.browser ?? globalThis.chrome;
  let busy = false, runs = 0, timer = null;
  const handled = new WeakSet(); // each dialog element is worked through once

  const send = (msg) => { try { Promise.resolve(api.runtime.sendMessage(msg)).catch(() => {}); } catch (e) {} };

  const isTop = window === window.top;
  if (isTop) send({ type: 'newpage' }); // a real page load starts a fresh report

  // Lets the popup tell "not running here" apart from "no banner recognised".
  api.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'ping' || !isTop) return;
    const found = globalThis.RejectEngine.findDialog(document);
    return Promise.resolve({ running: true, banner: found?.name ?? null });
  });

  // What the site's consent framework recorded (from tcf-main.js, top frame only).
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__rejectEverythingTcf) {
      send({ type: 'tcf', tcf: e.data.__rejectEverythingTcf });
    }
  });
  window.postMessage({ __rejectEverythingAsk: true }, '*');

  async function attempt() {
    const found = busy || runs >= 3 ? null : globalThis.RejectEngine.findDialog(document);
    if (!found || handled.has(found.root)) return;
    handled.add(found.root);
    busy = true;
    send({ type: 'working', platform: found.name });
    try {
      const report = await globalThis.RejectEngine.run(document);
      if (!report) send({ type: 'working', platform: null });
      // Don't start over on a window this run opened and could not finish.
      const after = globalThis.RejectEngine.findDialog(document);
      if (after) handled.add(after.root);
      if (report) {
        runs++;
        send({ type: 'report', report });
        window.postMessage({ __rejectEverythingAsk: true }, '*');
      }
    } catch (e) {
      send({ type: 'error', message: String(e && e.message || e).slice(0, 200) });
    } finally {
      busy = false;
    }
  }

  async function start() {
    const key = 'paused:' + (location.ancestorOrigins?.[location.ancestorOrigins.length - 1]
      ? new URL(location.ancestorOrigins[location.ancestorOrigins.length - 1]).hostname
      : location.hostname);
    let paused = false;
    try {
      // In iframes without ancestorOrigins (Firefox), ask the background for the tab's host.
      const reply = await api.runtime.sendMessage({ type: 'isPaused', fallback: key });
      paused = !!reply?.paused;
    } catch (e) {}
    if (paused) return;
    const schedule = () => { timer ??= setTimeout(() => { timer = null; attempt(); }, 200); };
    new MutationObserver(schedule).observe(document.documentElement,
      { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    schedule();
    // Busy pages never stop changing, so also check on a timer for a while.
    let ticks = 0;
    const poll = setInterval(() => { attempt(); if (++ticks > 15) clearInterval(poll); }, 2000);
  }
  start();
})();
