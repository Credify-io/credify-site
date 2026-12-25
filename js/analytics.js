/* Privacy-first analytics, reported to GoatCounter (no cookies, no visitor ID).

   To switch it on: create a free site at https://www.goatcounter.com and put
   its code below ('credify' for credify.goatcounter.com). While SITE_CODE is
   empty, nothing is sent.

   Why not GoatCounter's own count.js: it always sends location.search, and the
   home form opens /apply/?name=...&email=...&phone=... This file only ever
   sends a page path, a fixed event name, the page title, the referring site's
   origin and the screen width. Never add form values or query strings.

   Events (GoatCounter counts each once per visitor per session):
     apply-click         a link to /apply/ was followed from another page
     quote-form-start    first interaction with the short form on the home page
     quote-form-submit   that form was valid and opened /apply/
     apply-form-start    first interaction with the Apply form
     apply-form-submit   the Apply form reached its success state

   site.js announces both submissions with a 'credify:submitted' event. */
(function () {
  var SITE_CODE = '';
  var LIVE_HOSTS = ['getcredify.io', 'www.getcredify.io'];

  if (!SITE_CODE || LIVE_HOSTS.indexOf(location.hostname) === -1) return;

  var FORMS = { 'capture-form': 'quote-form', 'apply-form': 'apply-form' };

  function send(path, title, isEvent, referrer) {
    var data = new URLSearchParams({ p: path, t: title, s: screen.width });
    if (isEvent) data.set('e', 'true');
    if (referrer) data.set('r', referrer);
    if (navigator.webdriver) data.set('b', '153'); // GoatCounter's code for automated browsers
    data.set('rnd', Math.random().toString(36).slice(2, 7)); // avoids cached responses
    var url = 'https://' + SITE_CODE + '.goatcounter.com/count?' + data;
    // sendBeacon survives the page being left, which every Apply click does.
    if (!navigator.sendBeacon || !navigator.sendBeacon(url)) new Image().src = url;
  }

  function sendEvent(name) { send(name, name, true); }

  // ---------- Page views ----------
  function pagePath() {
    // The 404 page is served at whatever address was mistyped.
    if (document.body.dataset.page === '404') return '/404';
    return location.pathname.replace(/index\.html$/, '');
  }

  function externalReferrer() {
    try {
      var from = new URL(document.referrer);
      return LIVE_HOSTS.indexOf(from.hostname) === -1 ? from.origin : '';
    } catch (e) {
      return ''; // no referrer
    }
  }

  function countPage() {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', countPage);
    send(pagePath(), document.title, false, externalReferrer());
  }
  document.addEventListener('visibilitychange', countPage); // opened in a background tab
  countPage();

  // ---------- Clicks to Apply ----------
  function onLinkClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return; // middle click only
    var link = e.target.closest('a[href]');
    if (!link || link.hostname !== location.hostname) return;
    var isApply = /^\/apply\/?$/;
    if (isApply.test(link.pathname) && !isApply.test(location.pathname)) sendEvent('apply-click');
  }
  document.addEventListener('click', onLinkClick);
  document.addEventListener('auxclick', onLinkClick);

  // ---------- Form starts ----------
  // Typing, choosing an option, or pressing a day, time or amount button.
  // Prefilled values do not count, because scripts setting .value fire no events.
  Object.keys(FORMS).forEach(function (id) {
    var form = document.getElementById(id);
    if (!form) return;
    var started = false;
    function start(e) {
      if (started || (e.type === 'click' && !e.target.closest('button[type="button"]'))) return;
      started = true;
      sendEvent(FORMS[id] + '-start');
    }
    form.addEventListener('input', start);
    form.addEventListener('click', start);
  });

  // ---------- Submissions ----------
  window.addEventListener('credify:submitted', function (e) {
    var name = FORMS[e.detail.form];
    if (name) sendEvent(name + '-submit');
  });
})();
