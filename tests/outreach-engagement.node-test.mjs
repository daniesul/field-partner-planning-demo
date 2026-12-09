// Run with: node --test tests/engagement.test.mjs
// Checks the engagement measurement in the outreach tracker (the copy in this repo)
// against the message contract of the deployed Apps Script: event "engagement" with
// page_id, seq, active_s, engaged_s, trusted, scroll and optionally auto. The page,
// clock, timers, input events and the beacon are all fakes: nothing leaves the sandbox.
// To test another copy: OUTREACH_FILE=../other-repo/<its file> node --test tests/engagement.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const candidates = ['../assets/site.js', '../public/outreach.js'].map(p => new URL(p, import.meta.url));
const file = process.env.OUTREACH_FILE || candidates.find(u => existsSync(u));
const src = readFileSync(file, 'utf8');
const isDemo = src.includes('window.dsOutreach = makeOutreach(');
const start = src.indexOf('function makeOutreach');
const end = src.indexOf(isDemo ? '  window.dsOutreach = makeOutreach' : 'var outreach = makeOutreach');
assert.ok(start > 0 && end > start, 'could not find makeOutreach in ' + file);
const body = src.slice(start, end).trimEnd();

// Keep the three copies in step: this is the fingerprint of makeOutreach, which is the
// same in the portfolio and in both demos. If you change it on purpose, change it in all
// three repos and update SYNC_FINGERPRINT in all three tests.
const SYNC_FINGERPRINT = '468efab3b6b740d3';

const ENDPOINT_RE = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/;
const OUTREACH_URL = 'https://danielsullivanportfolio.com/?utm_source=acme&utm_medium=linkedin&utm_campaign=outreach&utm_content=7';

function makePage(opts = {}) {
  const o = Object.assign({ url: OUTREACH_URL, pointerEvents: true, sourceTransform: s => s, nav: {}, privacy: undefined, host: 'danielsullivanportfolio.com', jar: {} }, opts);
  const sent = [];
  const clock = { t: 5000 };
  const timers = [];
  const listeners = { document: {}, window: {} };
  const st = { visibility: 'visible', focus: true };
  const scrollEl = { scrollTop: 0, scrollHeight: 4000, clientHeight: 800 };
  const u = new URL(o.url);
  const jar = o.jar;
  const add = (who) => (type, fn) => { (listeners[who][type] = listeners[who][type] || []).push(fn); };
  const navigator = Object.assign({
    sendBeacon: (_e, b) => { sent.push(JSON.parse(b)); return true; },
    webdriver: false, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    languages: ['en-US'], doNotTrack: null, globalPrivacyControl: false
  }, o.nav);
  const document = {
    get cookie() { return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(s) { const [kv] = s.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); },
    get visibilityState() { return st.visibility; },
    hasFocus: () => st.focus,
    scrollingElement: scrollEl, documentElement: scrollEl, body: {},
    addEventListener: add('document')
  };
  const win = { matchMedia: () => ({ matches: false }), innerHeight: 800, addEventListener: add('window') };
  if (o.pointerEvents) win.PointerEvent = function PointerEvent() {};
  // the privacy gate: everything allowed unless the test says otherwise (null = no gate on the page)
  if (o.privacy !== null) win.dsPrivacy = o.privacy || { allows: () => true, current: () => true, takeRecipient: () => '' };
  const ctx = {
    location: { search: u.search, hostname: o.host, protocol: 'https:', pathname: u.pathname },
    document, window: win, navigator,
    localStorage: { getItem: () => null, removeItem() {} },
    matchMedia: () => ({ matches: false }), screen: { width: 1440, height: 900 },
    fetch: () => Promise.resolve(),
    performance: { now: () => clock.t - 5000 },
    setInterval: (fn, ms) => { timers.push({ fn, ms, next: clock.t + ms }); return timers.length; },
    crypto: globalThis.crypto, Uint8Array, URLSearchParams, JSON, Math, Number, Array, String, Object,
    encodeURIComponent, decodeURIComponent, RegExp, Date: { now: () => 1_800_000_000_000 + clock.t }
  };
  const code = o.sourceTransform(body);
  const make = vm.runInNewContext(`(function(){ ${code}; return makeOutreach; })()`, ctx);
  const track = make('danielsullivanportfolio.com');
  const page = {
    sent, track, scrollEl, st, jar,
    get engagement() { return sent.filter(m => m.event === 'engagement'); },
    get last() { return this.engagement[this.engagement.length - 1]; },
    // one-second clock steps, running due timers each step
    advance(ms) {
      let left = ms;
      while (left > 0) {
        const step = Math.min(1000, left); left -= step; clock.t += step;
        timers.forEach(t => { while (t.next <= clock.t) { t.fn(); t.next += t.ms; } });
      }
    },
    freeze(ms) { clock.t += ms; }, // time passes but no timer or event runs (page frozen or in the back/forward cache)
    jump(ms) { clock.t += ms; timers.forEach(t => { if (t.next <= clock.t) { t.fn(); t.next = clock.t + t.ms; } }); },
    fire(where, type, props = {}) { (listeners[where][type] || []).forEach(fn => fn(Object.assign({ type, isTrusted: true }, props))); },
    input(type, props) { this.fire('document', type, props); },
    fake(type, props) { this.fire('document', type, Object.assign({ isTrusted: false }, props)); },
    hide() { st.visibility = 'hidden'; this.fire('document', 'visibilitychange'); },
    show() { st.visibility = 'visible'; this.fire('document', 'visibilitychange'); },
    blur() { st.focus = false; this.fire('window', 'blur'); },
    focus() { st.focus = true; this.fire('window', 'focus'); },
    scrollTo(top, props) { scrollEl.scrollTop = top; this.fire('document', 'scroll', Object.assign({ target: document }, props)); },
    listenerCount() { return Object.values(listeners.document).flat().length + Object.values(listeners.window).flat().length; }
  };
  return page;
}

// ---------- contract ----------
function assertContract(m) {
  assert.equal(m.event, 'engagement');
  assert.match(m.page_id, /^[A-Za-z0-9]{4,24}$/);
  assert.ok(Number.isInteger(m.seq) && m.seq >= 1 && m.seq <= 1_000_000);
  for (const k of ['active_s', 'engaged_s', 'trusted', 'scroll']) assert.ok(Number.isInteger(m[k]) && m[k] >= 0, k);
  assert.ok(m.active_s <= 7200 && m.engaged_s <= m.active_s && m.trusted <= 1000 && m.scroll <= 100);
  if ('auto' in m) assert.ok(['webdriver', 'headless', 'bot_ua', 'other'].includes(m.auto));
  assert.ok(JSON.stringify(m).length < 4000);
}

test('SYNC: makeOutreach is identical in all three repositories', () => {
  const fp = createHash('sha256').update(body).digest('hex').slice(0, 16);
  assert.equal(fp, SYNC_FINGERPRINT, 'makeOutreach changed: update it in portfolio, planning demo and estimator, then update SYNC_FINGERPRINT in all three tests (new value: ' + fp + ')');
});

test('POSITIVE: an engaged human produces valid, cumulative engagement messages', () => {
  const p = makePage();
  assert.equal(p.sent[0].event, 'page_view');
  p.advance(2000); p.input('pointerdown', { clientX: 1, clientY: 2 });
  p.advance(3000); p.input('keydown', { repeat: false });
  p.advance(30000); p.input('pointerdown');
  p.advance(20000);
  p.hide();
  const msgs = p.engagement;
  assert.ok(msgs.length >= 4, 'messages: ' + msgs.length);
  msgs.forEach(assertContract);
  for (let i = 1; i < msgs.length; i++) {
    assert.equal(msgs[i].seq, msgs[i - 1].seq + 1);
    for (const k of ['active_s', 'engaged_s', 'trusted', 'scroll']) assert.ok(msgs[i][k] >= msgs[i - 1][k], k + ' never goes down');
  }
  const l = p.last;
  assert.ok(l.active_s >= 54 && l.active_s <= 55, 'active ' + l.active_s);
  assert.equal(l.trusted, 3);
  assert.ok(l.engaged_s >= 23 && l.engaged_s <= 25, 'engaged ' + l.engaged_s); // 3 inputs, 10 s window each (first two overlap)
  // same identity fields as every other message for this visit
  const pv = p.sent[0];
  for (const k of ['campaign', 'content', 'source', 'visit_id', 'visit_number', 'host', 'path', 'device', 'test', 'recipient', 'medium'])
    assert.deepEqual(l[k], pv[k], k);
  assert.equal(l.detail, '');
  assert.equal(l.recipient, '7');
});

test('POSITIVE: first message arrives at 5 active seconds, then 15, 30, 60, then every minute', () => {
  const p = makePage();
  p.input('pointerdown');
  p.advance(200000);
  assert.deepEqual(p.engagement.slice(0, 5).map(m => m.active_s), [5, 15, 30, 60, 120]);
  assert.ok(p.engagement.length <= 6 || p.engagement[5].active_s === 180);
});

test('NEGATIVE: synthetic events never count as interaction, engagement or scroll', () => {
  const p = makePage();
  p.advance(10000);
  for (let i = 0; i < 50; i++) { p.fake('pointerdown'); p.fake('keydown', { repeat: false }); p.fake('wheel'); p.fake('click', { detail: 0 }); p.fake('touchmove'); }
  p.scrollEl.scrollTop = 2500; p.fire('document', 'scroll', { target: p.scrollEl, isTrusted: false });
  p.advance(40000);
  p.hide();
  assert.ok(p.engagement.length > 0);
  assert.equal(p.last.trusted, 0);
  assert.equal(p.last.engaged_s, 0);
  assert.equal(p.last.scroll, 0);
  assert.ok(p.last.active_s >= 49);
});

test('NEGATIVE: a script scrolling the page (trusted scroll event, no input) never counts', () => {
  const p = makePage();
  p.advance(6000);
  p.scrollTo(2000);               // no input before it
  p.advance(20000);
  p.input('pointerdown'); p.input('pointerup');
  p.advance(5000);                // longer than the 3 s gate after the last input
  p.scrollTo(3200);
  p.hide();
  assert.equal(p.last.scroll, 0);
});

test('NEGATIVE: a synthetic scroll event right after real input does not count', () => {
  const p = makePage();
  p.advance(1000); p.input('wheel');
  p.scrollEl.scrollTop = 3000;
  p.fire('document', 'scroll', { target: p.scrollEl, isTrusted: false });
  p.hide();
  assert.equal(p.last.scroll, 0);
});

test('NEGATIVE: background tab does not accumulate time', () => {
  const p = makePage();
  p.input('pointerdown');
  p.advance(10000);
  p.hide();
  const atHide = p.last.active_s;
  p.advance(600000);
  p.show();
  p.advance(3000);
  p.hide();
  assert.ok(p.last.active_s - atHide <= 4, 'grew by ' + (p.last.active_s - atHide));
  assert.ok(atHide >= 9 && atHide <= 10);
  assert.ok(p.engagement.filter(m => m.active_s === atHide).length === 1, 'no duplicate for the same totals');
});

test('NEGATIVE: unfocused window does not accumulate time, focus resumes it', () => {
  const p = makePage();
  p.advance(5000); p.blur(); p.advance(300000); p.focus(); p.advance(5000); p.hide();
  assert.ok(p.last.active_s >= 9 && p.last.active_s <= 11, 'active ' + p.last.active_s);
});

test('NEGATIVE: engagement stops 10 s after the last trusted input', () => {
  const p = makePage();
  p.advance(1000); p.input('pointerdown');
  p.advance(60000);
  p.hide();
  assert.equal(p.last.engaged_s, 10);
  assert.ok(p.last.active_s >= 60);
});

test('NEGATIVE: a device that sleeps or freezes cannot add more than the clipped gap', () => {
  const p = makePage();
  p.advance(4000);
  p.jump(3 * 3600 * 1000);          // lid closed for three hours, page still "visible"
  p.advance(2000);
  p.hide();
  assert.ok(p.last.active_s <= 4 + 3 + 2 + 1, 'active ' + p.last.active_s);
});

test('NEGATIVE: duplicate calls and repeated hide/pagehide send nothing new', () => {
  const p = makePage();
  p.input('pointerdown'); p.advance(8000);
  p.hide(); p.show(); p.hide(); p.fire('window', 'pagehide'); p.fire('window', 'pagehide');
  assert.equal(p.engagement.length, 2, JSON.stringify(p.engagement.map(m => [m.seq, m.active_s]))); // the 5 s message, then one hide
  assert.deepEqual(p.engagement.map(m => m.seq), [1, 2]);
});

test('NEGATIVE: nothing is sent for a page load with no measurable activity', () => {
  const p = makePage();
  p.hide();
  assert.equal(p.engagement.length, 0);
});

test('PAGE LOAD: pagehide flushes, and a new page load starts from zero with a new page_id', () => {
  const jar = {};
  const a = makePage({ jar });
  a.input('pointerdown'); a.advance(20000); a.fire('window', 'pagehide');
  const lastA = a.last;
  assert.ok(lastA.active_s >= 19);
  a.advance(60000); // nothing after navigation
  assert.equal(a.last.seq, lastA.seq);
  const b = makePage({ jar, url: 'https://danielsullivanportfolio.com/docebo.html' });
  b.advance(7000); b.hide();
  assert.notEqual(b.last.page_id, lastA.page_id);
  assert.equal(b.last.seq, 2 > b.engagement.length ? b.last.seq : b.engagement.length);
  assert.ok(b.last.active_s >= 6 && b.last.active_s <= 7);
  assert.equal(b.last.trusted, 0);
  assert.equal(b.last.visit_id, lastA.visit_id, 'same visit across pages');
});

test('PAGE LOAD: back/forward cache restore does not count the time spent away', () => {
  const p = makePage();
  p.advance(6000);
  p.fire('window', 'pagehide');
  p.freeze(600000);
  p.fire('window', 'pageshow');
  p.advance(1000);
  p.hide();
  assert.ok(p.last.active_s <= 7, 'active ' + p.last.active_s);
});

test('PAGE LOAD: a frozen page resumes without counting the frozen time, and counts again afterwards', () => {
  const p = makePage();
  p.input('pointerdown'); p.advance(6000);
  p.fire('document', 'freeze');
  p.freeze(900000);
  p.fire('document', 'resume');
  p.advance(4000);
  p.hide();
  assert.ok(p.last.active_s >= 9 && p.last.active_s <= 11, 'active ' + p.last.active_s);
});

test('SCROLL: trusted wheel then scroll records depth as the share of scrollable distance', () => {
  const p = makePage();
  p.advance(1000); p.input('wheel'); p.scrollTo(1600);   // range = 4000 - 800 = 3200 -> 50%
  p.hide();
  assert.equal(p.last.scroll, 50);
  p.show(); p.input('wheel'); p.scrollTo(800); p.hide(); // going back up never lowers it
  assert.ok(p.engagement.every(assertContractTrue));
  const q = makePage();
  q.input('wheel'); q.scrollTo(3200); q.advance(6000);
  assert.equal(q.last.scroll, 100);
});
function assertContractTrue(m) { assertContract(m); return true; }

test('SCROLL: keyboard, touch drag and scrollbar drag all count', () => {
  const kb = makePage(); kb.input('keydown', { repeat: false }); kb.scrollTo(800); kb.hide();
  assert.equal(kb.last.scroll, 25);
  const touch = makePage(); touch.input('pointerdown'); touch.input('pointercancel'); touch.advance(1000);
  touch.input('touchmove'); touch.advance(1500); touch.scrollTo(1600); touch.hide();
  assert.equal(touch.last.scroll, 50);
  const bar = makePage(); bar.input('pointerdown'); bar.advance(8000); bar.scrollTo(2400); bar.hide(); // pointer still down
  assert.equal(bar.last.scroll, 75);
});

test('SCROLL: pages that do not scroll and small scrolling boxes record nothing', () => {
  const p = makePage();
  p.scrollEl.scrollHeight = 810;
  p.input('wheel'); p.scrollTo(5); p.hide();
  assert.equal(p.last.scroll, 0);
  const q = makePage();
  q.input('wheel');
  q.scrollEl.scrollTop = 0;
  q.fire('document', 'scroll', { target: { nodeType: 1, clientHeight: 120, scrollHeight: 2000, scrollTop: 1800 } });
  q.advance(6000);
  assert.equal(q.last.scroll, 0);
  const big = makePage();   // a large inner scroller (single-page app layout) does count
  big.input('wheel');
  big.fire('document', 'scroll', { target: { nodeType: 1, clientHeight: 700, scrollHeight: 2200, scrollTop: 1500 } });
  big.hide();
  assert.equal(big.last.scroll, 100);
});

test('INPUT: held-down keys and bursts are rate limited, and the count is capped', () => {
  const p = makePage();
  for (let i = 0; i < 100; i++) p.input('keydown', { repeat: true });
  assert.equal(p.last, undefined);
  p.hide();
  assert.equal(p.engagement.length, 0, 'auto-repeat keydowns alone count nothing');
  const q = makePage();
  for (let i = 0; i < 500; i++) q.input('pointerdown'); // same millisecond
  q.advance(5000); q.hide();
  assert.equal(q.last.trusted, 1);
  const r = makePage();
  for (let i = 0; i < 1500; i++) { r.advance(300); r.input('pointerdown'); }
  r.hide();
  assert.equal(r.last.trusted, 1000);
});

test('INPUT: mouse fallback, touchstart fallback and assistive-technology clicks', () => {
  const old = makePage({ pointerEvents: false });
  old.input('mousedown'); old.advance(1000); old.input('touchstart'); old.advance(5000); old.hide();
  assert.equal(old.last.trusted, 2);
  const at = makePage();
  at.advance(1000); at.input('click', { detail: 0 }); at.advance(5000); at.hide();   // screen reader activation
  assert.equal(at.last.trusted, 1);
  const mouse = makePage();
  mouse.advance(1000); mouse.input('pointerdown'); mouse.input('click', { detail: 1 }); mouse.advance(5000); mouse.hide();
  assert.equal(mouse.last.trusted, 1, 'a normal click is one interaction');
  const kb = makePage();
  kb.advance(1000); kb.input('keydown', { repeat: false }); kb.advance(300); kb.input('click', { detail: 0 }); kb.advance(5000); kb.hide();
  assert.equal(kb.last.trusted, 1, 'Enter on a link is one interaction');
});

test('PRIVACY: no key contents, coordinates, scroll positions, user agent or language in any message', () => {
  const p = makePage({ nav: { userAgent: 'Mozilla/5.0 SECRET-UA-STRING Chrome/200', languages: ['xx-SECRET'] } });
  p.advance(2000);
  p.input('keydown', { key: 'SECRETKEY', code: 'KeyZ', repeat: false });
  p.input('pointerdown', { clientX: 987654, clientY: 456789, pageX: 987654, pageY: 456789 });
  p.input('wheel', { deltaY: 77777 }); p.scrollTo(1234);
  p.advance(20000); p.hide();
  const text = JSON.stringify(p.sent);
  for (const s of ['SECRET', 'KeyZ', '987654', '456789', '77777', '1234', 'Mozilla', 'xx-']) assert.ok(!text.includes(s), 'leaked ' + s);
  const allowed = new Set(['medium', 'campaign', 'content', 'source', 'visit_id', 'visit_number', 'event', 'host', 'path', 'detail', 'device', 'test', 'recipient', 'page_id', 'seq', 'active_s', 'engaged_s', 'trusted', 'scroll', 'auto']);
  for (const m of p.sent) for (const k of Object.keys(m)) assert.ok(allowed.has(k), 'unexpected field ' + k);
});

test('AUTOMATION: webdriver, headless, bot user agents and empty language lists are flagged as an enum only', () => {
  const run = (nav) => { const p = makePage({ nav }); p.advance(6000); p.hide(); return p.last; };
  assert.equal(run({ webdriver: true }).auto, 'webdriver');
  assert.equal(run({ userAgent: 'Mozilla/5.0 HeadlessChrome/120.0' }).auto, 'headless');
  assert.equal(run({ userAgent: 'Mozilla/5.0 (compatible; Bingbot/2.0)' }).auto, 'bot_ua');
  assert.equal(run({ userAgent: 'Mozilla/5.0 Microsoft Preview/2.0' }).auto, 'bot_ua');
  assert.equal(run({ languages: [] }).auto, 'other');
  assert.equal(run({ webdriver: true, userAgent: 'HeadlessChrome' }).auto, 'webdriver', 'strongest indicator wins');
  // negative control: ordinary browsers carry no auto field at all
  for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0'])
    assert.ok(!('auto' in run({ userAgent: ua })), ua);
});

test('AUTOMATION: a flagged page load with no activity still reports the indicator when it leaves', () => {
  const p = makePage({ nav: { webdriver: true } });
  p.fire('window', 'pagehide');
  assert.equal(p.engagement.length, 1);
  assert.equal(p.last.auto, 'webdriver');
  assert.equal(p.last.active_s, 0);
  assertContract(p.last);
});

test('CONSENT: Global Privacy Control, Do Not Track and the page switch turn measurement off', () => {
  for (const nav of [{ globalPrivacyControl: true }, { doNotTrack: '1' }]) {
    const p = makePage({ nav });
    p.input('pointerdown'); p.advance(30000); p.hide();
    assert.equal(p.engagement.length, 0, JSON.stringify(nav));
    assert.equal(p.listenerCount(), 0, 'no listeners attached');
    assert.equal(p.sent[0].event, 'page_view', 'the existing page view is unchanged');
  }
  const off = makePage({ sourceTransform: s => 'window.DS_ENGAGEMENT_OFF = true;\n' + s });
  off.input('pointerdown'); off.advance(30000); off.hide();
  assert.equal(off.engagement.length, 0);
  // positive control: the same page with the signals absent measures normally
  const on = makePage({ nav: { globalPrivacyControl: false, doNotTrack: '0' } });
  on.input('pointerdown'); on.advance(30000); on.hide();
  assert.ok(on.engagement.length > 0);
});

test('PRIVACY GATE: without the gate, or with outreach tracking off, nothing is stored or sent', () => {
  const noGate = makePage({ privacy: null });
  noGate.input('pointerdown'); noGate.advance(30000); noGate.hide();
  assert.equal(noGate.sent.length, 0);
  assert.deepEqual(noGate.jar, {});
  const off = makePage({ privacy: { allows: s => s !== 'outreach', takeRecipient: () => '' } });
  off.input('pointerdown'); off.advance(30000); off.hide(); off.track('case_study_open', { item_name: 'X' });
  assert.equal(off.sent.length, 0);
  assert.deepEqual(off.jar, {});
});

test('PRIVACY GATE: choosing "off" on /privacy stops a page that was already open, from its next message on', () => {
  const live = { outreach: true, engagement: true };
  const p = makePage({ privacy: { allows: () => true, current: s => live[s], takeRecipient: () => '' } });
  p.input('pointerdown'); p.advance(40000);
  const before = p.sent.length;
  assert.ok(p.engagement.length >= 3);
  live.engagement = false;                                   // engagement switched off in another tab
  p.advance(120000); p.hide(); p.show(); p.track('case_study_open', { item_name: 'Docebo' });
  assert.equal(p.engagement.length, p.sent.slice(0, before).filter(m => m.event === 'engagement').length, 'no more engagement messages');
  assert.ok(p.sent.some(m => m.event === 'case_study_open'), 'actions still go while outreach tracking is on');
  live.outreach = false;                                     // then everything
  const n = p.sent.length;
  p.track('case_study_open', { item_name: 'Again' }); p.advance(60000); p.hide();
  assert.equal(p.sent.length, n, 'nothing at all after outreach tracking is switched off');
});

test('PRIVACY GATE (negative control): while nothing is switched off, nothing is held back', () => {
  const p = makePage({ privacy: { allows: () => true, current: () => true, takeRecipient: () => '' } });
  p.input('pointerdown'); p.advance(20000); p.hide(); p.track('case_study_open', { item_name: 'Docebo' });
  assert.ok(p.engagement.length >= 3 && p.sent.some(m => m.event === 'case_study_open'));
});

test('PRIVACY GATE: engagement can be switched off on its own; page views and actions continue', () => {
  const p = makePage({ privacy: { allows: s => s !== 'engagement', takeRecipient: () => '' } });
  p.input('pointerdown'); p.advance(60000); p.hide(); p.track('case_study_open', { item_name: 'Docebo' });
  assert.equal(p.engagement.length, 0);
  assert.equal(p.listenerCount(), 0);
  assert.deepEqual(p.sent.map(m => m.event), ['page_view', 'case_study_open']);
});

test('PRIVACY GATE: the recipient ID arrives from the gate, not from the address bar', () => {
  const url = 'https://danielsullivanportfolio.com/?utm_source=acme&utm_medium=email&utm_campaign=outreach'; // gate already removed utm_content
  let taken = 0;
  const p = makePage({ url, privacy: { allows: () => true, takeRecipient: () => { taken++; return '12'; } } });
  assert.equal(p.sent[0].recipient, '12');
  assert.equal(taken, 1);
  const q = makePage({ url });
  assert.ok(!('recipient' in q.sent[0]), 'no ID, no recipient field');
});

test('ROLLBACK: ENGAGEMENT_ON = false restores the previous behavior exactly', () => {
  const off = makePage({ sourceTransform: s => { assert.ok(s.includes('var ENGAGEMENT_ON = true;')); return s.replace('var ENGAGEMENT_ON = true;', 'var ENGAGEMENT_ON = false;'); } });
  off.input('pointerdown'); off.advance(120000); off.hide(); off.track('case_study_open', { item_name: 'X' });
  assert.equal(off.engagement.length, 0);
  assert.equal(off.listenerCount(), 0);
  assert.deepEqual(off.sent.map(m => m.event), ['page_view', 'case_study_open']);
});

test('ACTIONS: existing page views and action events are unchanged and carry no engagement fields', () => {
  const p = makePage();
  p.advance(6000);
  p.track('case_study_open', { item_name: 'Docebo' });
  const ev = p.sent.find(m => m.event === 'case_study_open');
  assert.equal(ev.detail, 'Docebo');
  for (const k of ['page_id', 'seq', 'active_s', 'engaged_s', 'trusted', 'scroll', 'auto']) assert.ok(!(k in ev), k);
  assert.ok(!('page_id' in p.sent[0]));
});

test('NO OUTREACH LINK: ordinary visitors get no listeners, timers or messages', () => {
  const p = makePage({ url: 'https://danielsullivanportfolio.com/?utm_source=google&utm_medium=cpc' });
  p.input('pointerdown'); p.advance(60000); p.hide();
  assert.equal(p.sent.length, 0);
  assert.equal(p.listenerCount(), 0);
});

test('PREVIEW: preview deployments mark engagement messages as tests', () => {
  const p = makePage({ host: 'my-branch.vercel.app' });
  p.advance(6000); p.hide();
  assert.equal(p.last.test, true);
  assert.equal(p.last.host, 'danielsullivanportfolio.com');
});

test('LIMITS: at most 40 engagement messages per page load, and values stay within the server caps', () => {
  const p = makePage();
  p.input('pointerdown');
  for (let i = 0; i < 6; i++) { p.advance(1800000); p.input('pointerdown'); }
  p.hide();
  assert.ok(p.engagement.length <= 40, 'messages ' + p.engagement.length);
  p.engagement.forEach(assertContract);
});

test('ENDPOINT: messages go to the same Apps Script web app as every other event', () => {
  assert.match(body, /https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/);
});
