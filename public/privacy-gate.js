// Privacy gate. Loaded first, synchronously, in <head> on every page of the portfolio and of
// both demos (same code in each repo: portfolio assets/privacy-gate.js, and public/privacy-gate.js
// in the planning demo and the estimator; keep them in step, a test checks).
//
// It decides which tracking is allowed for this visitor and only then starts it:
//   ga          Google Analytics 4
//   clarity     Microsoft Clarity
//   outreach    the outreach link tracker (cookie ds_outreach + messages to Daniel's Apps Script)
//   engagement  engagement measurement (a part of the outreach tracker)
// Everything is on by default (notice and opt-out). A service is off when
//   - the browser sends Global Privacy Control or Do Not Track (all services, cannot be overridden), or
//   - the visitor turned it off on https://danielsullivanportfolio.com/privacy. The choice is kept
//     in the first-party cookie ds_privacy ("v1" followed by "-" and the services that are OFF,
//     e.g. "v1-ga-clarity"), shared by the portfolio and its demo subdomains for 12 months.
// Cookies of services that are off are deleted on every page load.
//
// It also removes utm_content from outreach links (utm_campaign=outreach) before Google Analytics
// or Clarity start, so the recipient ID never reaches them. The ID is handed once, in memory, to
// the outreach tracker through dsPrivacy.takeRecipient(). Source, medium, campaign are untouched.
(function () {
  var GA_ID = 'G-KCXLV5WGRE', CLARITY_ID = 'zcnxaf3eut';
  var SERVICES = ['ga', 'clarity', 'outreach', 'engagement'];
  var COOKIE = 'ds_privacy', MAX_AGE = 365 * 24 * 60 * 60;
  var BASE = 'danielsullivanportfolio.com';
  var host = location.hostname;
  var prod = host === BASE || host.slice(-(BASE.length + 1)) === '.' + BASE;

  function signal() {
    try {
      var nav = navigator;
      if (nav.globalPrivacyControl === true) return 'gpc';
      if (nav.doNotTrack === '1' || nav.msDoNotTrack === '1' || window.doNotTrack === '1') return 'dnt';
    } catch (err) {}
    return '';
  }
  function readChoice() {
    var off = [];
    try {
      var m = document.cookie.match(/(?:^|;\s*)ds_privacy=([^;]*)/);
      if (m) {
        var parts = decodeURIComponent(m[1]).split('-');
        if (parts[0] === 'v1') for (var i = 1; i < parts.length; i++) if (SERVICES.indexOf(parts[i]) > -1 && off.indexOf(parts[i]) < 0) off.push(parts[i]);
      }
    } catch (err) {}
    return off;
  }
  // The services that are off right now: all of them under a signal, else what the visitor saved.
  function compute() {
    var s = signal(), list = s ? SERVICES.slice() : readChoice();
    // Engagement measurement is part of the outreach tracker: it cannot run without it.
    if (list.indexOf('outreach') > -1 && list.indexOf('engagement') < 0) list.push('engagement');
    return { sig: s, off: list };
  }
  var start = compute(), sig = start.sig, off = start.off;
  function allows(service) { return off.indexOf(service) < 0; }
  // Checked again by the outreach tracker before every message, so choosing "off" on /privacy also
  // stops a tab that was already open (Google Analytics and Clarity, already running there, stop at the next page).
  function current(service) { return compute().off.indexOf(service) < 0; }

  // ---- delete the cookies of services that are off ----
  function expire(name) {
    var base = name + '=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/';
    var secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = base + secure; // host-only
    if (prod) document.cookie = base + '; Domain=' + BASE + secure;
    if (prod && host !== BASE) document.cookie = base + '; Domain=' + host + secure;
  }
  function cookieNames() {
    return (document.cookie || '').split(';').map(function (c) { return c.split('=')[0].replace(/^\s+/, ''); }).filter(Boolean);
  }
  try {
    var names = cookieNames();
    if (!allows('ga')) names.forEach(function (n) { if (n === '_ga' || n === '_gid' || /^_ga_/.test(n) || /^_gat/.test(n) || n === '_gcl_au') expire(n); });
    if (!allows('clarity')) names.forEach(function (n) { if (n === '_clck' || n === '_clsk' || n === 'CLID' || n === 'ANONCHK' || n === 'MR' || n === 'MUID' || n === 'SM') expire(n); });
    if (!allows('outreach')) {
      expire('ds_outreach');
      try { localStorage.removeItem('ds_outreach'); } catch (err) {}
    }
  } catch (err) {}

  // ---- keep the recipient ID away from third parties ----
  var recipient = '';
  try {
    var search = location.search;
    if (search.length > 1) {
      var segs = search.slice(1).split('&'), kept = [], campaign = '', content = null, found = false;
      var dec = function (s) { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (err) { return s; } };
      segs.forEach(function (seg) {
        var i = seg.indexOf('='), k = dec(i < 0 ? seg : seg.slice(0, i)), v = i < 0 ? '' : dec(seg.slice(i + 1));
        if (k === 'utm_campaign' && !campaign) campaign = v.trim().toLowerCase();
        if (k === 'utm_content') { found = true; if (content === null) content = v; }
      });
      if (found && campaign === 'outreach') {
        // On outreach links utm_content only ever carries the recipient ID. Remove it whatever it holds,
        // so not even a mistyped name could be sent on to Google or Microsoft.
        segs.forEach(function (seg) {
          var i = seg.indexOf('='), k = dec(i < 0 ? seg : seg.slice(0, i));
          if (k !== 'utm_content') kept.push(seg);
        });
        if (/^[1-9][0-9]{0,8}$/.test(content || '')) recipient = content;
        history.replaceState(history.state, '', location.pathname + (kept.length ? '?' + kept.join('&') : '') + location.hash);
      }
    }
  } catch (err) {}

  // ---- start what is allowed ----
  if (allows('ga')) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    var g = document.createElement('script');
    g.async = true; g.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    (document.head || document.documentElement).appendChild(g);
  }
  if (allows('clarity')) {
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', CLARITY_ID);
  }

  window.dsPrivacy = {
    allows: allows,                                 // as decided when this page loaded
    current: current,                               // the same, read again now
    signal: function () { return sig; },          // '', 'gpc' or 'dnt'
    off: function () { return off.slice(); },       // services that are off right now (all of them under GPC or DNT)
    saved: function () { return readChoice(); },    // the services the visitor saved as off in ds_privacy
    // The recipient ID found on the link, once, from memory. Nothing else can read it.
    takeRecipient: function () { var r = recipient; recipient = ''; return r; }
  };
})();
