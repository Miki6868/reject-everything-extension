/* Wires the engine to the page and passes results to the background script. */
(function () {
  const api = globalThis.browser ?? globalThis.chrome;
  let busy = false, runs = 0, timer = null;
  const handled = new WeakSet(); // each dialog element is worked through once

  const send = (msg) => { try { Promise.resolve(api.runtime.sendMessage(msg)).catch(() => {}); } catch (e) {} };

  const isTop = window === window.top;
  if (isTop) send({ type: 'newpage' }); // lets a run cut off by a reload be reported
  let paused = false, notice = null;

  function showNotice(text, ok) {
    notice?.remove();
    notice = document.createElement('div');
    notice.textContent = text;
    notice.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:320px;' +
      'color:#fff;font:13px system-ui,sans-serif;padding:8px 14px;border-radius:12px;background:' +
      (ok ? '#15803d' : '#b45309');
    document.documentElement.appendChild(notice);
    const mine = notice;
    setTimeout(() => mine.remove(), 8000);
  }

  // Lets the popup tell "not running here" apart from "no banner recognised".
  api.runtime.onMessage.addListener((msg) => {
    if (!isTop) return;
    if (msg?.type === 'notice') showNotice(msg.text, msg.ok);
    if (msg?.type !== 'ping') return;
    const found = globalThis.RejectEngine.findDialog(document);
    return Promise.resolve({ running: true, paused, banner: found?.name ?? null });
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
    // Another copy of this script may be in the same page: only one works at a time.
    const lock = 'data-re-running';
    if (Date.now() - Number(document.documentElement.getAttribute(lock)) < 100000) return;
    document.documentElement.setAttribute(lock, Date.now());
    handled.add(found.root);
    busy = true;
    try {
      // Wait briefly for the background to have it, then carry on regardless.
      const onProgress = (r) => Promise.race([
        Promise.resolve(api.runtime.sendMessage({ type: 'progress', report: r })).catch(() => {}),
        new Promise((done) => setTimeout(done, 300))
      ]);
      const report = await globalThis.RejectEngine.run(document, { onProgress });
      // Don't start over on a window this run opened and could not finish.
      const after = globalThis.RejectEngine.findDialog(document);
      if (after) handled.add(after.root);
      if (report) {
        report.where = isTop ? '' : location.hostname || 'a blank frame';
        runs++;
        send({ type: 'report', report });
        window.postMessage({ __rejectEverythingAsk: true }, '*');
      }
    } catch (e) {
      send({ type: 'error', platform: found.name, message: String(e && e.message || e).slice(0, 200) });
    } finally {
      document.documentElement.removeAttribute(lock);
      busy = false;
    }
  }

  async function start() {
    const key = 'paused:' + (location.ancestorOrigins?.[location.ancestorOrigins.length - 1]
      ? new URL(location.ancestorOrigins[location.ancestorOrigins.length - 1]).hostname
      : location.hostname);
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
