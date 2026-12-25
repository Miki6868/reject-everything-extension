/* Runs in the page's own context to read the IAB TCF result. Read-only. */
(function () {
  let last = null, listening = false, tries = 0;
  const post = () => last && window.postMessage({ __rejectEverythingTcf: last }, '*');
  const on = (obj) => Object.entries(obj || {}).filter(([, v]) => v === true).map(([k]) => Number(k));

  function listen() {
    if (listening || typeof window.__tcfapi !== 'function') return;
    listening = true;
    window.__tcfapi('addEventListener', 2, (d, ok) => {
      if (!ok || !d || !d.purpose) return;
      last = {
        status: d.eventStatus,
        purposeConsent: on(d.purpose.consents),
        purposeLegit: on(d.purpose.legitimateInterests),
        vendorConsent: on(d.vendor?.consents).length,
        vendorIds: on(d.vendor?.consents).slice(0, 20),
        vendorLegit: on(d.vendor?.legitimateInterests).length
      };
      post();
    });
  }
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data?.__rejectEverythingAsk) { listen(); post(); }
  });
  const wait = setInterval(() => { listen(); if (listening || ++tries > 30) clearInterval(wait); }, 500);
})();
