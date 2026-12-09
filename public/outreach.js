// Outreach alerts for visitors who arrived on one of Daniel's outreach links.
// Same code as the portfolio's assets/site.js (repo daniesul/portfolio); keep them in step.
(function () {
  // Outreach alerts (same code in the portfolio's assets/site.js and in each
  // demo's public/outreach.js; keep them in step). Only for visitors who
  // arrived on one of Daniel's outreach links: utm_campaign starting
  // "job-search" (account = utm_source, channel = utm_medium), or
  // utm_campaign=outreach (account = utm_source, channel = utm_medium, any
  // medium; used by the /r/ short links; an optional numeric utm_content is
  // the recipient ID, a number only, never a name: the private table that maps
  // it to a person stays in Daniel's Google Sheet), or
  // utm_medium=outreach (account = utm_campaign, channel = utm_content).
  // The account and channel are kept for 90 days in one first-party cookie
  // shared by danielsullivanportfolio.com and its demo subdomains, so return
  // visits and clicks into a demo count as the same visitor. Each page view
  // and tracked action sends a short message (account, channel, page path,
  // event name, short label, random visit id, visit number, device type) to
  // Daniel's Google Apps Script, which logs it in his Sheet and emails him.
  // Nothing is stored or sent for other visitors, or for visitors who opted out (privacy-gate.js). After the page view, the same
  // message channel also carries cumulative engagement measures for the page
  // load (see startEngagement below); they are recorded and classified by the
  // Apps Script but never trigger an email by themselves.
  function makeOutreach(fallbackHost) {
    var ENDPOINT = 'https://script.google.com/macros/s/AKfycbwLhK6nIz1CdeQ29we-Oz0sSbVp3EQD4uchY_9UlGWwgmvZTFYt_HBQNsx5gUOpdDU3aw/exec';
    var KEY = 'ds_outreach', VISIT_GAP = 30 * 60 * 1000, KEEP = 90 * 24 * 60 * 60 * 1000;
    var noop = function () {};
    // The privacy gate (privacy-gate.js) decides what is allowed. Without it, or when the visitor or
    // their browser (Global Privacy Control, Do Not Track) turned outreach tracking off, nothing is
    // stored or sent.
    var privacy = window.dsPrivacy;
    if (!privacy || !privacy.allows('outreach')) return noop;
    var prod = /(^|\.)danielsullivanportfolio\.com$/.test(location.hostname);
    function read() {
      try {
        var m = document.cookie.match(/(?:^|;\s*)ds_outreach=([^;]*)/);
        if (m) return JSON.parse(decodeURIComponent(m[1]));
        var old = localStorage.getItem(KEY); // where the first version kept it
        return old ? JSON.parse(old) : null;
      } catch (err) { return null; }
    }
    function save(r) {
      try {
        document.cookie = KEY + '=' + encodeURIComponent(JSON.stringify(r)) + '; Max-Age=' + KEEP / 1000 +
          '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') +
          (prod ? '; Domain=danielsullivanportfolio.com' : '');
        localStorage.removeItem(KEY);
      } catch (err) {}
    }
    var rec, now = Date.now();
    try {
      var q = new URLSearchParams(location.search);
      var tag = function (v) { v = (v || '').trim().toLowerCase(); return /^[a-z0-9][a-z0-9._-]{0,79}$/.test(v) ? v : ''; };
      rec = read();
      if (rec && now - rec.last > KEEP) rec = null;
      var med = tag(q.get('utm_medium')), cmp = tag(q.get('utm_campaign')), src = tag(q.get('utm_source'));
      var hit = null;
      // The gate removes utm_content from the address bar before Google Analytics and Clarity start
      // and hands the recipient ID over here, once, from memory.
      var rcp = (privacy.takeRecipient && privacy.takeRecipient()) || q.get('utm_content') || '';
      rcp = /^[1-9][0-9]{0,8}$/.test(rcp) ? rcp : ''; // positive integer or nothing
      if (/^job-search/.test(cmp) && src) hit = { account: src, channel: med, from: cmp };
      else if (cmp === 'outreach' && src) hit = { account: src, channel: med, from: cmp, recipient: rcp };
      else if (med === 'outreach' && cmp) hit = { account: cmp, channel: tag(q.get('utm_content')), from: src };
      if (hit && (!rec || rec.campaign !== hit.account || rec.content !== hit.channel ||
          (rec.recipient || '') !== (hit.recipient || ''))) {
        rec = { campaign: hit.account, content: hit.channel, source: hit.from, recipient: hit.recipient || '', visits: 0, last: 0 };
      }
      if (!rec) return noop;
      if (!rec.visitId || now - rec.last > VISIT_GAP) {
        rec.visits = (rec.visits || 0) + 1;
        rec.visitId = Math.random().toString(36).slice(2, 10) + now.toString(36);
      }
      rec.last = now;
      save(rec);
    } catch (err) { return noop; } // storage blocked or unreadable: send nothing

    var coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    var device = !coarse ? 'desktop' : (Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'mobile');

    function send(event, detail, extra) {
      // Choosing "off" on /privacy also stops a tab that was already open.
      if (privacy.current && !(privacy.current('outreach') && (!extra || privacy.current('engagement')))) return;
      var stored = read();
      if (stored && stored.visitId === rec.visitId) { stored.last = Date.now(); save(stored); }
      var msg = {
        medium: 'outreach', campaign: rec.campaign, content: rec.content, source: rec.source,
        visit_id: rec.visitId, visit_number: rec.visits, event: event,
        host: prod ? location.hostname : fallbackHost, path: location.pathname,
        detail: detail || '', device: device,
        test: !prod // preview deployments send marked test messages
      };
      // Only present for recipient-specific links, so company-level and legacy
      // messages are exactly what they were before.
      if (/^[1-9][0-9]{0,8}$/.test(rec.recipient || '')) msg.recipient = rec.recipient;
      // Engagement measures (see startEngagement): only these named fields are copied.
      if (extra) ['page_id', 'seq', 'active_s', 'engaged_s', 'trusted', 'scroll', 'auto'].forEach(function (k) {
        if (extra[k] !== undefined) msg[k] = extra[k];
      });
      var body = JSON.stringify(msg);
      if (!(navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, body))) {
        fetch(ENDPOINT, { method: 'POST', body: body, mode: 'no-cors', keepalive: true }).catch(noop);
      }
    }
    // Engagement measurement (Phase 3). Sends "engagement" messages that carry
    // cumulative measures for this page load. They never trigger an email on
    // their own: the Apps Script only records and classifies them.
    //   active_s   seconds the page was visible AND the window focused
    //   engaged_s  seconds of that active time within 10 s of a trusted input
    //   trusted    count of trusted (isTrusted) pointer, touch, keyboard, wheel
    //              and assistive-technology click inputs, rate limited
    //   scroll     furthest scroll position reached through trusted input, 0-100
    //   auto       "webdriver" | "headless" | "bot_ua" | "other", only when found
    //   page_id    random id for this page load; seq increases with every change
    // Not collected: key contents, pointer coordinates, the user agent string,
    // or anything else usable as a fingerprint. Scripts cannot raise the numbers
    // by dispatching events, because those have isTrusted === false.
    // Rollback: set ENGAGEMENT_ON to false (or define window.DS_ENGAGEMENT_OFF = true
    // before this script). Measurement is also skipped when the browser sends
    // Global Privacy Control or Do Not Track.
    var ENGAGEMENT_ON = true;
    function startEngagement() {
      try {
        if (!ENGAGEMENT_ON || window.DS_ENGAGEMENT_OFF === true || !privacy.allows('engagement')) return;
        if (navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
        if (!document.addEventListener || !window.addEventListener || typeof performance === 'undefined' || !performance.now) return;
      } catch (err) { return; }
      var ENGAGE_WINDOW = 10000, TICK = 1000, MAX_GAP = 3000, SCROLL_GATE = 3000;
      var COUNT_GAP = 250, WHEEL_GAP = 1000, MAX_TRUSTED = 1000, MAX_MESSAGES = 40;
      var FLUSH_AT = [5, 15, 30, 60]; // active seconds; then every 60 s
      var pageId = '', seq = 0, sentCount = 0;
      var active = 0, engaged = 0, trusted = 0, scroll = 0; // ms, ms, count, percent
      var visible = document.visibilityState !== 'hidden';
      var focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      var last = performance.now(), engagedUntil = 0, lastInputAt = -1e9, lastCountAt = -1e9;
      var pointerDown = false, flushIdx = 0, lastSnap = '', auto = '';
      try {
        var b = new Uint8Array(10);
        crypto.getRandomValues(b);
        for (var i = 0; i < b.length; i++) pageId += (b[i] % 36).toString(36);
      } catch (err) {
        for (var j = 0; j < 10; j++) pageId += Math.floor(Math.random() * 36).toString(36);
      }
      try {
        var ua = navigator.userAgent || ''; // tested here, never stored or sent
        if (navigator.webdriver === true) auto = 'webdriver';
        else if (/HeadlessChrome|PhantomJS|Puppeteer|Playwright/i.test(ua)) auto = 'headless';
        else if (/bot\b|crawl|spider|slurp|preview|facebookexternalhit|lighthouse|python-requests|curl\/|wget|mimecast|barracuda|proofpoint|urldefense|safelinks/i.test(ua)) auto = 'bot_ua';
        else if (navigator.languages && navigator.languages.length === 0) auto = 'other';
      } catch (err) {}

      // Adds the time since the last call to the totals, using the state that
      // held during that time. Gaps over MAX_GAP (sleep, frozen tab) are
      // clipped, so the totals can only under-count.
      function settle() {
        var n = performance.now(), d = n - last;
        last = n;
        if (!(d > 0)) return;
        if (d > MAX_GAP) d = MAX_GAP;
        if (visible && focused) {
          active += d;
          var e = engagedUntil - (n - d);
          if (e > 0) engaged += Math.min(e, d);
        }
      }
      function flush() {
        settle();
        if (sentCount >= MAX_MESSAGES) return;
        var a = Math.floor(active / 1000), g = Math.min(Math.floor(engaged / 1000), a);
        var snap = [a, g, trusted, scroll, auto].join('|');
        if (snap === lastSnap) return; // nothing new: never send a duplicate
        if (!a && !g && !trusted && !scroll && !auto) return;
        lastSnap = snap;
        seq += 1; sentCount += 1;
        var extra = { page_id: pageId, seq: seq, active_s: a, engaged_s: g, trusted: trusted, scroll: scroll };
        if (auto) extra.auto = auto;
        send('engagement', '', extra);
      }
      function touchInput(now) { // trusted input that is not counted, but keeps the page engaged and lets scroll count
        lastInputAt = now;
        engagedUntil = now + ENGAGE_WINDOW;
      }
      function countInput(e, gap) {
        if (!e || e.isTrusted !== true) return;
        settle();
        var n = performance.now();
        focused = true; // you cannot type into a window that is not focused
        touchInput(n);
        if (trusted < MAX_TRUSTED && n - lastCountAt >= gap) { trusted += 1; lastCountAt = n; }
      }
      var opts = { capture: true, passive: true };
      function on(type, fn) { document.addEventListener(type, fn, opts); }
      if (window.PointerEvent) {
        on('pointerdown', function (e) { if (e.isTrusted === true) pointerDown = true; countInput(e, COUNT_GAP); });
        on('pointerup', function () { pointerDown = false; });
        on('pointercancel', function () { pointerDown = false; });
      } else {
        on('mousedown', function (e) { if (e.isTrusted === true) pointerDown = true; countInput(e, COUNT_GAP); });
        on('mouseup', function () { pointerDown = false; });
        on('touchstart', function (e) { countInput(e, COUNT_GAP); });
      }
      on('keydown', function (e) { if (!e.repeat) countInput(e, COUNT_GAP); });
      on('wheel', function (e) { countInput(e, WHEEL_GAP); });
      on('touchmove', function (e) { if (e.isTrusted === true) { settle(); touchInput(performance.now()); } });
      on('touchend', function (e) { if (e.isTrusted === true) { settle(); touchInput(performance.now()); } });
      // Screen readers and switch controls activate controls with a click that
      // has no pointer or key event before it (detail 0): count those too.
      on('click', function (e) {
        if (e.isTrusted === true && e.detail === 0 && performance.now() - lastCountAt > 400) countInput(e, COUNT_GAP);
      });
      // Scroll depth counts only when trusted input is in progress or just ended
      // (wheel, touch, key, scrollbar drag). A script calling scrollTo() never counts.
      // It is the share of the scrollable distance travelled, not how much of the page the window covers.
      on('scroll', function (e) {
        if (!e || e.isTrusted !== true) return;
        var n = performance.now();
        if (!(pointerDown || n - lastInputAt <= SCROLL_GATE)) return;
        var t = e.target, top, view, total;
        if (!t || t === document || t === document.documentElement || t === document.body) {
          var el = document.scrollingElement || document.documentElement;
          top = el.scrollTop; view = window.innerHeight || el.clientHeight; total = el.scrollHeight;
        } else if (t.nodeType === 1 && t.clientHeight >= 0.5 * (window.innerHeight || 0)) {
          top = t.scrollTop; view = t.clientHeight; total = t.scrollHeight;
        } else return;
        var range = total - view;
        if (!(range > 40)) return; // the page does not scroll
        var pct = Math.max(0, Math.min(100, Math.round(top / range * 100)));
        settle();
        touchInput(n);
        if (pct > scroll) scroll = pct;
      });
      document.addEventListener('visibilitychange', function () {
        settle();
        visible = document.visibilityState !== 'hidden';
        pointerDown = false;
        if (!visible) flush();
      });
      window.addEventListener('blur', function () { settle(); focused = false; pointerDown = false; });
      window.addEventListener('focus', function () { settle(); focused = true; });
      window.addEventListener('pagehide', function () { settle(); visible = false; flush(); });
      window.addEventListener('pageshow', function () { // back/forward cache restore: carry on from here
        last = performance.now();
        visible = document.visibilityState !== 'hidden';
        focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      });
      document.addEventListener('freeze', function () { settle(); visible = false; flush(); });
      document.addEventListener('resume', function () { // the page was frozen: nothing ran meanwhile, so start counting again from now
        last = performance.now();
        visible = document.visibilityState !== 'hidden';
        focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      });
      setInterval(function () {
        settle();
        var a = Math.floor(active / 1000), due;
        while (true) {
          due = flushIdx < FLUSH_AT.length ? FLUSH_AT[flushIdx]
            : FLUSH_AT[FLUSH_AT.length - 1] + 60 * (flushIdx - FLUSH_AT.length + 1);
          if (a < due) break;
          flushIdx += 1;
          flush();
        }
      }, TICK);
    }
    send('page_view');
    startEngagement();
    return function (event, params) {
      params = params || {};
      send(event, String(params.item_name || params.section_name || params.link_text || ''));
    };
  }
  window.dsOutreach = makeOutreach('planning-framework-demo.danielsullivanportfolio.com');
})();
