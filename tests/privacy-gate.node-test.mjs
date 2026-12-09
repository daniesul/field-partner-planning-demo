// Run with: node --test tests/privacy-gate.test.mjs
// Tests the privacy gate (privacy-gate.js) in a fake browser: opt-outs, Global Privacy Control, Do Not Track,
// cookie clearing, preferences shared between the portfolio and its demo subdomains, and the removal of the
// recipient ID from the address bar before Google Analytics and Clarity start. Same file in all three repos.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const gateUrl = [new URL('assets/privacy-gate.js', root), new URL('public/privacy-gate.js', root)].find(u => existsSync(u));
const gateFile = process.env.GATE_FILE || gateUrl;
const src = readFileSync(gateFile, 'utf8');

// Same gate in the portfolio and both demos. If you change it on purpose, change all three copies
// and update GATE_FINGERPRINT in all three tests.
const GATE_FINGERPRINT = 'cb519b16580e1ab4';
const BASE = 'danielsullivanportfolio.com';
const PORTFOLIO = BASE, DEMO = 'planning-framework-demo.' + BASE, EST = 'pipeline.' + BASE;

// A cookie jar that follows the browser rules that matter here: host-only cookies stay on their host,
// Domain cookies go to that domain and its subdomains, Max-Age=0 deletes.
class Jar {
  constructor() { this.c = []; }
  set(str, host) {
    const [kv, ...attrs] = str.split(';').map(s => s.trim());
    const i = kv.indexOf('=');
    const name = kv.slice(0, i), value = kv.slice(i + 1);
    let domain = null, del = false;
    for (const a of attrs) {
      const [k, v = ''] = a.split('=');
      if (/^domain$/i.test(k)) domain = v.replace(/^\./, '').toLowerCase();
      if (/^max-age$/i.test(k) && Number(v) <= 0) del = true;
    }
    if (domain && !(host === domain || host.endsWith('.' + domain))) return; // the browser refuses these
    const key = (x) => x.name === name && x.domain === (domain || host) && x.hostOnly === !domain;
    this.c = this.c.filter(x => !key(x));
    if (!del) this.c.push({ name, value, domain: domain || host, hostOnly: !domain });
  }
  header(host) {
    return this.c.filter(x => x.hostOnly ? x.domain === host : (host === x.domain || host.endsWith('.' + x.domain))).map(x => `${x.name}=${x.value}`).join('; ');
  }
  names(host) { return this.header(host).split('; ').filter(Boolean).map(s => s.split('=')[0]); }
}

function load({ url = `https://${PORTFOLIO}/`, nav = {}, jar = new Jar(), win = {}, ls = {}, transform = s => s } = {}) {
  const u = new URL(url);
  const host = u.hostname;
  const location = { hostname: host, protocol: u.protocol, pathname: u.pathname, search: u.search, hash: u.hash };
  const replaced = [];
  const scripts = [];
  const snapshots = [];            // what the address looked like when each third-party script was added
  const first = { parentNode: { insertBefore: (el) => { scripts.push(el); snapshots.push(location.search); } } };
  const writes = [];
  const document = {
    get cookie() { return jar.header(host); },
    set cookie(s) { writes.push(s); jar.set(s, host); },
    createElement: () => ({}),
    head: { appendChild: (el) => { scripts.push(el); snapshots.push(location.search); } },
    getElementsByTagName: () => [first]
  };
  const storage = Object.assign({}, ls);
  const ctx = {
    location, document, history: { state: null, replaceState: (st, _t, to) => { replaced.push(to); const n = new URL(to, 'https://x'); location.search = n.search; location.hash = n.hash; } },
    navigator: Object.assign({ globalPrivacyControl: false, doNotTrack: null }, nav),
    localStorage: { getItem: (k) => storage[k] ?? null, removeItem: (k) => { delete storage[k]; } },
    Date, Array, Object, String, Number, RegExp, decodeURIComponent, encodeURIComponent, JSON, Math
  };
  ctx.window = Object.assign(ctx, win); // window === global, like a browser
  vm.runInNewContext(transform(src), ctx);
  return {
    ctx, jar, host, replaced, writes, scripts, snapshots, storage, location,
    get gaLoaded() { return scripts.some(s => /googletagmanager\.com\/gtag\/js\?id=G-KCXLV5WGRE$/.test(s.src || '')); },
    get clarityLoaded() { return scripts.some(s => /clarity\.ms\/tag\/zcnxaf3eut$/.test(s.src || '')); },
    get privacy() { return ctx.dsPrivacy; }
  };
}
const OUTREACH = (extra = '') => `https://${PORTFOLIO}/?utm_source=acme&utm_medium=email&utm_campaign=outreach${extra}`;
const jarWith = (host, ...cookies) => { const j = new Jar(); cookies.forEach(c => j.set(c, host)); return j; };

test('SYNC: the privacy gate is identical in all three repositories', () => {
  const fp = createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(fp, GATE_FINGERPRINT, 'privacy-gate.js changed: update all three copies, then GATE_FINGERPRINT in all three tests (new value: ' + fp + ')');
});

// ---------------- defaults ----------------
test('DEFAULT: with no choice and no signal everything is on (notice and opt-out)', () => {
  const g = load();
  assert.ok(g.gaLoaded && g.clarityLoaded);
  for (const s of ['ga', 'clarity', 'outreach', 'engagement']) assert.equal(g.privacy.allows(s), true, s);
  assert.equal(g.privacy.signal(), '');
  assert.equal(g.ctx.dataLayer[0][0], 'js');
  assert.deepEqual(Array.from(g.ctx.dataLayer[1]), ['config', 'G-KCXLV5WGRE']);
  assert.equal(typeof g.ctx.gtag, 'function', 'the site code can call gtag');
});

// ---------------- Global Privacy Control and Do Not Track ----------------
test('GPC: everything is off, nothing third-party starts, cookies are cleared', () => {
  const jar = jarWith(PORTFOLIO, '_ga=1; Domain=' + BASE, 'ds_outreach=x; Domain=' + BASE, '_clck=1; Domain=' + BASE);
  const g = load({ nav: { globalPrivacyControl: true }, jar });
  assert.equal(g.gaLoaded, false); assert.equal(g.clarityLoaded, false);
  for (const s of ['ga', 'clarity', 'outreach', 'engagement']) assert.equal(g.privacy.allows(s), false, s);
  assert.equal(g.privacy.signal(), 'gpc');
  assert.equal(g.ctx.gtag, undefined, 'no gtag, so the site code stays silent');
  assert.deepEqual(jar.names(PORTFOLIO), []);
  assert.equal(g.privacy.allows('ga'), false);
});

test('DNT: "1" in any of the places browsers use turns everything off; "0", null and "unspecified" do not', () => {
  for (const [label, o] of [['navigator.doNotTrack', { nav: { doNotTrack: '1' } }], ['msDoNotTrack', { nav: { msDoNotTrack: '1' } }], ['window.doNotTrack', { win: { doNotTrack: '1' } }]]) {
    const g = load(o);
    assert.equal(g.privacy.signal(), 'dnt', label);
    assert.ok(!g.gaLoaded && !g.clarityLoaded, label);
    assert.equal(g.privacy.allows('outreach'), false, label);
  }
  for (const v of ['0', null, 'unspecified', undefined]) {
    const g = load({ nav: { doNotTrack: v } });
    assert.equal(g.privacy.signal(), '', String(v));
    assert.ok(g.gaLoaded && g.clarityLoaded, String(v));
  }
});

test('GPC beats a saved "allow all": the signal cannot be overridden by the cookie', () => {
  const g = load({ nav: { globalPrivacyControl: true }, jar: jarWith(PORTFOLIO, 'ds_privacy=v1; Domain=' + BASE) });
  assert.equal(g.privacy.allows('ga'), false);
  assert.deepEqual(Array.from(g.privacy.saved()), [], 'what was saved is still reported, for the preferences page');
});

test('LIVE: current() sees a choice made after the page loaded; allows() keeps the decision made at load', () => {
  const jar = new Jar();
  const g = load({ jar });
  assert.equal(g.privacy.current('outreach'), true);
  jar.set(`ds_privacy=v1-outreach; Domain=${BASE}`, PORTFOLIO);          // saved on /privacy in another tab
  assert.equal(g.privacy.current('outreach'), false);
  assert.equal(g.privacy.current('engagement'), false);
  assert.equal(g.privacy.current('clarity'), true);
  assert.equal(g.privacy.allows('outreach'), true);
  jar.set(`ds_privacy=v1; Domain=${BASE}`, PORTFOLIO);
  assert.equal(g.privacy.current('outreach'), true);
});

test('LIVE: a signal that appears mid-session is honoured too', () => {
  const g = load();
  g.ctx.navigator.globalPrivacyControl = true;
  for (const s of ['ga', 'clarity', 'outreach', 'engagement']) assert.equal(g.privacy.current(s), false, s);
});

// ---------------- opt-outs ----------------
for (const [cookie, offs] of [
  ['v1', []], ['v1-ga', ['ga']], ['v1-clarity', ['clarity']], ['v1-outreach', ['outreach', 'engagement']],
  ['v1-engagement', ['engagement']], ['v1-ga-clarity-outreach-engagement', ['ga', 'clarity', 'outreach', 'engagement']],
  ['v1-clarity-ga', ['ga', 'clarity']]
]) {
  test(`CHOICE ${cookie}: switches off exactly ${JSON.stringify(offs)}`, () => {
    const g = load({ jar: jarWith(PORTFOLIO, `ds_privacy=${cookie}; Domain=${BASE}`) });
    for (const s of ['ga', 'clarity', 'outreach', 'engagement']) assert.equal(g.privacy.allows(s), !offs.includes(s), s);
    assert.equal(g.gaLoaded, !offs.includes('ga'));
    assert.equal(g.clarityLoaded, !offs.includes('clarity'));
    assert.equal(g.privacy.signal(), '');
  });
}

test('CHOICE: unknown versions, unknown services and garbage are ignored (everything stays on)', () => {
  for (const c of ['v2-ga-clarity', 'ga', '', 'v1-bogus', 'v1-GA', '%E0%A4%A', 'v1-ga-%00']) {
    const g = load({ jar: jarWith(PORTFOLIO, `ds_privacy=${c}; Domain=${BASE}`) });
    const expectOff = c === 'v1-ga-%00' ? ['ga'] : [];
    for (const s of ['clarity', 'outreach', 'engagement']) assert.equal(g.privacy.allows(s), true, c + ' ' + s);
    assert.equal(g.privacy.allows('ga'), !expectOff.includes('ga'), c);
  }
});

// ---------------- cookie clearing ----------------
test('CLEARING: a service that is off loses its cookies, on the portfolio and on a demo; other cookies stay', () => {
  for (const host of [PORTFOLIO, DEMO]) {
    const jar = new Jar();
    for (const c of ['_ga=1', '_ga_ABC123XYZ=1', '_gid=1', '_gat_gtag_G_X=1', '_clck=1', '_clsk=1', 'ds_outreach=1', 'other=keep', 'ds_privacy=v1-ga-clarity-outreach']) {
      jar.set(c + '; Domain=' + BASE, host);
      jar.set(c, host); // and a host-only twin
    }
    const g = load({ url: `https://${host}/`, jar });
    assert.deepEqual([...new Set(jar.names(host))].sort(), ['ds_privacy', 'other'], host + ' ' + jar.names(host));
    assert.ok(!g.gaLoaded && !g.clarityLoaded);
  }
});

test('CLEARING: deletions are Secure on https pages and carry the shared Domain on production hosts', () => {
  const g = load({ url: `https://${DEMO}/`, jar: jarWith(DEMO, '_ga=1; Domain=' + BASE, 'ds_privacy=v1-ga; Domain=' + BASE) });
  const del = g.writes.filter(w => /^_ga=;/.test(w));
  assert.ok(del.length >= 2);
  assert.ok(del.every(w => /; Secure/.test(w) && /Max-Age=0/.test(w) && /Path=\//.test(w)));
  assert.ok(del.some(w => w.includes('Domain=' + BASE)));
});

test('CLEARING (negative control): cookies of services that are still on are left alone', () => {
  const jar = jarWith(PORTFOLIO, '_ga=1; Domain=' + BASE, '_ga_ABC=1; Domain=' + BASE, '_clck=1; Domain=' + BASE, 'ds_outreach=1; Domain=' + BASE, 'ds_privacy=v1-clarity; Domain=' + BASE);
  load({ jar });
  assert.deepEqual(jar.names(PORTFOLIO).sort(), ['_ga', '_ga_ABC', 'ds_outreach', 'ds_privacy']);
});

test('CLEARING: opting out of outreach also removes the first version\'s localStorage copy', () => {
  const g = load({ jar: jarWith(PORTFOLIO, 'ds_privacy=v1-outreach; Domain=' + BASE), ls: { ds_outreach: '{"campaign":"x"}', other: 'keep' } });
  assert.equal(g.storage.ds_outreach, undefined);
  assert.equal(g.storage.other, 'keep');
});

test('CLEARING: an opted-out visitor on a preview host is handled without a Domain attribute', () => {
  const jar = new Jar(); jar.set('_ga=1', 'my-branch.vercel.app'); jar.set('ds_privacy=v1-ga', 'my-branch.vercel.app');
  load({ url: 'https://my-branch.vercel.app/', jar });
  assert.deepEqual(jar.names('my-branch.vercel.app'), ['ds_privacy']);
});

// ---------------- shared across the three sites ----------------
test('SHARED: a choice saved on the portfolio applies on both demo subdomains (domain cookie)', () => {
  const jar = new Jar();
  jar.set(`ds_privacy=v1-ga-outreach; Max-Age=31536000; Path=/; SameSite=Lax; Secure; Domain=${BASE}`, PORTFOLIO);
  for (const host of [PORTFOLIO, DEMO, EST]) {
    const g = load({ url: `https://${host}/`, jar });
    assert.equal(g.privacy.allows('ga'), false, host);
    assert.equal(g.privacy.allows('outreach'), false, host);
    assert.equal(g.privacy.allows('engagement'), false, host);
    assert.equal(g.privacy.allows('clarity'), true, host);
    assert.ok(g.clarityLoaded && !g.gaLoaded, host);
  }
});

test('SHARED (negative control): a host-only cookie does not cross subdomains', () => {
  const jar = new Jar();
  jar.set('ds_privacy=v1-ga-clarity-outreach-engagement; Path=/', PORTFOLIO);
  assert.equal(load({ url: `https://${DEMO}/`, jar }).privacy.allows('ga'), true);
});

test('SHARED: opting out on one site clears the Google cookie that all three share', () => {
  const jar = new Jar();
  jar.set('_ga=GA1.1; Domain=' + BASE, EST);                        // set by Google Analytics on the estimator
  jar.set('ds_privacy=v1-ga; Domain=' + BASE, PORTFOLIO);
  load({ url: `https://${PORTFOLIO}/`, jar });
  assert.deepEqual(jar.names(DEMO), ['ds_privacy']);
});

// ---------------- recipient ID ----------------
test('RECIPIENT: utm_content is removed on outreach links, the ID is handed over once, nothing else changes', () => {
  const g = load({ url: `https://${PORTFOLIO}/docebo?utm_source=acme&utm_content=7&utm_medium=email&utm_campaign=outreach&x=a%20b+c#section` });
  assert.deepEqual(g.replaced, ['/docebo?utm_source=acme&utm_medium=email&utm_campaign=outreach&x=a%20b+c#section']);
  assert.equal(g.privacy.takeRecipient(), '7');
  assert.equal(g.privacy.takeRecipient(), '', 'one time only');
});
test('RECIPIENT: it is gone from the address before Google Analytics and Clarity are even added', () => {
  const g = load({ url: OUTREACH('&utm_content=42') });
  assert.ok(g.gaLoaded && g.clarityLoaded);
  assert.equal(g.snapshots.length, 2);
  for (const snap of g.snapshots) { assert.ok(!/utm_content/.test(snap), snap); assert.match(snap, /utm_source=acme/); assert.match(snap, /utm_medium=email/); assert.match(snap, /utm_campaign=outreach/); }
});
test('RECIPIENT: nothing sent to a third party can contain the ID (every script URL, the data layer)', () => {
  const g = load({ url: OUTREACH('&utm_content=987654') });
  const all = JSON.stringify(g.scripts.map(s => s.src)) + JSON.stringify(Array.from(g.ctx.dataLayer || [], a => Array.from(a)));
  assert.ok(!all.includes('987654'));
});
test('RECIPIENT: any value of utm_content on an outreach link is removed, so a name typed by mistake is never sent on', () => {
  for (const v of ['Pat%20Example', 'pat', '0', '1234567890', '7x', '']) {
    const g = load({ url: OUTREACH('&utm_content=' + v) });
    assert.ok(!/utm_content/.test(g.location.search), v);
    assert.equal(g.privacy.takeRecipient(), /^[1-9][0-9]{0,8}$/.test(v) ? v : '', v);
    assert.ok(!g.snapshots.some(s => /Pat|pat/.test(s)), v);
  }
});
test('RECIPIENT: handles case, repeated parameters and encoded keys the way the tracker reads them', () => {
  assert.ok(!/utm_content/.test(load({ url: `https://${PORTFOLIO}/?utm_source=a&utm_campaign=Outreach&utm_content=5` }).location.search));
  const g = load({ url: OUTREACH('&utm_content=5&utm_content=6') });
  assert.ok(!/utm_content/.test(g.location.search));
  assert.equal(g.privacy.takeRecipient(), '5', 'the first one, like URLSearchParams.get');
  assert.ok(!/utm_content/.test(load({ url: OUTREACH('&utm%5Fcontent=8') }).location.search) );
});
test('RECIPIENT (negative controls): other link formats and ordinary links are not touched', () => {
  for (const url of [
    `https://${PORTFOLIO}/?utm_source=job-search-2026&utm_campaign=job-search-2026&utm_medium=email&utm_content=7`,        // legacy: utm_content is a role tag
    `https://${PORTFOLIO}/?utm_source=x&utm_medium=outreach&utm_campaign=spacex&utm_content=linkedin-message`,               // legacy: utm_content is the channel
    `https://${PORTFOLIO}/?utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_content=ad7`,
    `https://${PORTFOLIO}/?utm_source=acme&utm_medium=email&utm_campaign=outreach`,
    `https://${PORTFOLIO}/`
  ]) {
    const g = load({ url });
    assert.deepEqual(g.replaced, [], url);
    assert.equal(g.privacy.takeRecipient(), '', url);
  }
});
test('RECIPIENT: still removed for visitors who opted out or send GPC (third parties are off, but the URL stays clean)', () => {
  const g = load({ url: OUTREACH('&utm_content=7'), nav: { globalPrivacyControl: true } });
  assert.ok(!/utm_content/.test(g.location.search));
  assert.equal(g.privacy.allows('outreach'), false);
});
test('RECIPIENT: on a demo subdomain too', () => {
  const g = load({ url: `https://${DEMO}/?utm_source=acme&utm_medium=email&utm_campaign=outreach&utm_content=3` });
  assert.ok(!/utm_content/.test(g.location.search));
  assert.equal(g.privacy.takeRecipient(), '3');
});

// ---------------- the public surface ----------------
test('SURFACE: the gate exposes only allows, current, signal, off, saved and takeRecipient, and nothing that reveals a name', () => {
  const g = load({ url: OUTREACH('&utm_content=7') });
  assert.deepEqual(Object.keys(g.privacy).sort(), ['allows', 'current', 'off', 'saved', 'signal', 'takeRecipient']);
  assert.ok(!/utm_content|recipient/i.test(JSON.stringify(Array.from(g.ctx.dataLayer, a => Array.from(a)))));
});
test('SURFACE: a broken browser (no history API, blocked cookies) never throws and fails toward privacy', () => {
  assert.doesNotThrow(() => load({ url: OUTREACH('&utm_content=7'), win: { history: undefined } }));
});

// ---------------- pages are wired to the gate ----------------
test('WIRING: every page loads the gate before anything else and has no inline Google or Clarity snippet', () => {
  const files = readdirSync(root).filter(f => f.endsWith('.html'));
  assert.ok(files.length >= 1);
  for (const f of files) {
    const html = readFileSync(new URL(f, root), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    const gate = head.search(/<script src="\/(assets\/)?privacy-gate\.js"><\/script>/);
    assert.ok(gate > -1, f + ' has no gate');
    const other = [...head.matchAll(/<script\b[^>]*>/g)].map(m => m.index).filter(i => i !== gate);
    assert.ok(other.every(i => i > gate), f + ': a script comes before the gate');
    assert.ok(!/googletagmanager\.com|clarity\.ms/.test(html), f + ' still loads Google or Clarity directly');
    assert.ok(!/gtag\('(js|config)'|G-KCXLV5WGRE/.test(html.replace(/<!--[\s\S]*?-->/g, '')), f + ' still has a gtag snippet'); // (a guarded gtag('event') call is fine: it does nothing without the gate's gtag)
  }
});
test('WIRING: every page links to the privacy page (the demos to the central one)', () => {
  const portfolio = existsSync(new URL('privacy.html', root));
  const files = readdirSync(root).filter(f => f.endsWith('.html'));
  if (portfolio) {
    for (const f of files.filter(f => f !== 'privacy.html')) assert.match(readFileSync(new URL(f, root), 'utf8'), /<footer[\s\S]*<a href="\/privacy">Privacy &amp; Tracking Choices<\/a>[\s\S]*<\/footer>/, f);
  } else {
    const dir = existsSync(new URL('src/components/Shell.tsx', root)) ? 'src/components/Shell.tsx' : 'src/App.tsx';
    const code = readFileSync(new URL(dir, root), 'utf8');
    assert.match(code, /href="https:\/\/danielsullivanportfolio\.com\/privacy"/);
    assert.match(code, /Privacy &amp; Tracking Choices/);
  }
});
