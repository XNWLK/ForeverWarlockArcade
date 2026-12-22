// Checks what is around the games: loading (web/pack.js, what a browser keeps, fonts that never come), the keyboard in
// combat, pausing ("Paused", 3-2-1) and "Stop", saving (two tabs, unreadable or full storage), held keys, browser
// shortcuts, hovering, several fingers, touch, full screen, less motion, and that the layout which skips hidden objects gives exactly
// what working out everything gives. The page part (web/wow-dom.js) runs on a stand-in for the browser's page.
//   node tools/check-engine.js [folder of another copy of the project]
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..')), ADDON = 'WarlockArcade';
const { boot, measure } = require(path.join(ROOT, 'tools', 'host.js'));
const fengari = require(path.join(ROOT, 'tools', 'node_modules', 'fengari'));
let fails = 0, passed = 0;
const ok = (cond, what) => { if (cond) passed++; else { fails++; console.log('  FAIL: ' + what); } };
const same = (a, b, what) => ok(a === b, what + ' (is ' + JSON.stringify(a) + ', should be ' + JSON.stringify(b) + ')');
const part = async (name, fn) => {
  const before = fails;
  try { await fn(); } catch (e) { fails++; console.log('  FAIL: ' + name + ' stopped: ' + (e.stack || e).split('\n').slice(0, 3).join(' ')); }
  console.log((fails > before ? 'FAIL ' : 'ok   ') + name);
};

// a game that writes down what reaches it; LIVE switches its round on and off
const FAKE = `
LIVE, LOG, UPDATES, MAXDT = false, '', 0, 0
local A = __ADDON_NS
local function log(s) LOG = LOG .. s .. ' ' end
A.RegisterGame{ key = 'fake', name = 'Fake', order = 99, ready = true, icon = 1, help = { 'Rules' }, create = function(parent)
  local g = { f = CreateFrame('Button', nil, parent) }
  g.f:SetAllPoints()
  g.f:SetScript('OnClick', function() log('click') end)
  g.f:SetScript('OnMouseDown', function() log('mousedown') end)
  g.f:SetScript('OnMouseUp', function() log('mouseup') end)
  function g:Show() self.f:Show() end
  function g:Hide() self.f:Hide() end
  function g:IsLive() return LIVE end
  function g:OnPause() log('pause') end
  function g:OnUpdate(dt) UPDATES = UPDATES + 1; MAXDT = math.max(MAXDT, dt) end
  function g:OnKey(k) log('+' .. k); return true end
  function g:OnKeyUp(k) log('-' .. k) end
  return g
end }
function GET(name) return _G[name] end
function TAKELOG() local l = LOG; LOG = ''; return l end
function WINDOW() return WarlockArcadeFrame.__id end
function PAUSED() local p = WarlockArcadeFrame.pause; return p ~= nil and p:IsVisible() end
function COUNT() local p = WarlockArcadeFrame.pause; return p and p.count:IsVisible() and p.count:GetText() or '' end
function ID(name) local o = WarlockArcadeFrame; for k in name:gmatch('[^.]+') do o = o and o[k] end; return o and o.__id or 0 end
__ADDON_NS.open('fake')`;
const withFake = opts => { const h = boot(opts); h.run(FAKE, '=fake'); return h; };
const takeLog = h => h.call('TAKELOG').trim();
const paused = h => h.call('PAUSED');
const updates = (h, sec) => { const a = h.call('GET', 'UPDATES'); h.advance(sec); return h.call('GET', 'UPDATES') - a; };
const live = (h, v) => h.run('LIVE = ' + v);
const middle = (h, id) => { h.layout(); const r = h.node(id).rect; return { x: r.l + r.w / 2, y: r.b + r.h / 2 }; };
const topAt = (h, p) => h.hitTest(p.x, p.y);
const within = (h, id, top) => { let n = h.node(id); while (n && n.id !== top) n = h.node(n.parent); return !!n; };
const press = (h, k) => { const used = h.key(k, true); h.key(k, false); return used; };
const combat = (h, on) => {
  if (h.setCombat) { h.setCombat(on); return; }
  if (on) h.event('PLAYER_REGEN_DISABLED');
  h.run('function InCombatLockdown() return ' + on + ' end');
  if (!on) h.event('PLAYER_REGEN_ENABLED');
};
const violations = h => (h.violations || ['not recorded']).filter(v => /combat|not recorded/.test(v)).join(', ');

// ---- the page: enough of a browser for web/wow-dom.js. Pages that share a storage are tabs of one browser. ----
function makeStorage() {
  const s = { data: {}, tabs: [], full: false, quiet: false };
  s.of = tab => ({
    getItem: k => (k in s.data ? s.data[k] : null),
    setItem: (k, v) => {
      if (s.full) throw new Error('QuotaExceededError');
      s.data[k] = String(v);
      if (!s.quiet) s.tabs.forEach(t => { if (t !== tab) t.fire('window', 'storage', { key: k, newValue: String(v) }); });
    },
  });
  return s;
}
const KEY = ADDON + ':saved:' + ADDON;
// opts: size [w, h], media (q => does the media query match), full (the browser has full screen), prepare(win, page)
function makeBrowser(storage, opts) {
  opts = opts || {};
  const [W, H] = opts.size || [1365, 768];
  let clock = 0;
  const on = { window: {}, document: {}, ui: {} }, timers = [], timeouts = [], frames = [];
  const element = () => {
    const e = { style: {}, dataset: {}, children: [], className: '', clientWidth: W, clientHeight: H, offsetWidth: 100, offsetHeight: 40, _text: '',
      appendChild(c) { e.children.push(c); return c; }, getBoundingClientRect: () => ({ left: 0, top: 0 }),
      addEventListener(t, f) { (on.ui[t] = on.ui[t] || []).push(f); },
      getContext: () => ({ font: '', measureText(t) { return { width: measure(t, { size: +/(\d+(\.\d+)?)px/.exec(this.font)[1], path: '' }, 0).w }; } }),
      get firstChild() { return e.children[0] || null; },
      get textContent() { return e._text + e.children.map(c => c.textContent).join(''); }, set textContent(t) { e._text = String(t); e.children = []; },
      set innerHTML(t) { e.children = []; } };
    return e;
  };
  const stage = element(), body = element();
  body.classList = { add() {} };
  const root = element();
  if (opts.full) {
    root.requestFullscreen = () => { page.asked = (page.asked || 0) + 1; document.fullscreenElement = root; page.fire('document', 'fullscreenchange'); return Promise.resolve(); };
  }
  const document = { body, documentElement: root, fullscreenEnabled: !!opts.full, fullscreenElement: null,
    exitFullscreen() { document.fullscreenElement = null; page.fire('document', 'fullscreenchange'); return Promise.resolve(); }, hidden: false, visibilityState: 'visible', focused: true, hasFocus: () => document.focused, createElement: element, getElementById: () => stage,
    addEventListener(t, f) { (on.document[t] = on.document[t] || []).push(f); } };
  const win = { document, console: { log() {}, error() {} }, performance: { now: () => clock }, fengari, Map, Set, Math, innerWidth: W, innerHeight: H, matchMedia: q => ({ matches: !!opts.media && opts.media(q) }),
    setTimeout: (f, ms) => { timeouts.push({ f, at: clock + ms }); },
    addEventListener(t, f) { (on.window[t] = on.window[t] || []).push(f); }, requestAnimationFrame: f => frames.push(f), setInterval: (f, ms) => timers.push({ f, ms }),
    location: { reload() { page.reloaded = true; } },
    fetch: url => { const f = path.join(ROOT, url.split('?')[0]); return Promise.resolve({ ok: true, text: () => Promise.resolve(fs.readFileSync(f, 'utf8')) }); } };
  win.window = win;
  const page = {
    fire(where, type, e) {
      e = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, getModifierState: () => false }, e);
      (on[where][type] || []).forEach(f => f(e));
      return e;
    },
    win, stage, body, element, frames,
    later(ms) { clock += ms; timeouts.filter(t => t.at <= clock).forEach(t => { timeouts.splice(timeouts.indexOf(t), 1); t.f(); }); },
    // a finger: its number, and what it does ('pointerdown', 'pointermove', 'pointerup', 'pointercancel')
    finger(id, type, p) { const k = 768 / H; return page.fire(type === 'pointerup' || type === 'pointercancel' ? 'window' : 'ui', type, { clientX: p.x / k, clientY: (768 - p.y) / k, button: 0, pointerType: 'touch', pointerId: id }); },
    frame(ms) { clock += ms || 16; frames.splice(0).forEach(f => f(clock)); },
    run(sec) { for (let t = 0; t < sec; t += 1 / 30) page.frame(1000 / 30); },
    saveTimer() { timers.filter(t => t.ms === 15000).forEach(t => t.f()); },
    down(key, o) { return page.fire('window', 'keydown', Object.assign({ key, code: key }, o)); },
    up(key, o) { return page.fire('window', 'keyup', Object.assign({ key, code: key }, o)); },
    mouse(type, p) { return page.fire(type === 'pointerup' || type === 'pointercancel' ? 'window' : 'ui', type, { clientX: p.x, clientY: 768 - p.y, button: 0, pointerType: 'mouse' }); },
    blur() { document.focused = false; page.fire('window', 'blur'); }, focus() { document.focused = true; page.fire('window', 'focus'); },
    hide() { document.hidden = true; document.visibilityState = 'hidden'; page.fire('document', 'visibilitychange'); },
    show() { document.hidden = false; document.visibilityState = 'visible'; page.fire('document', 'visibilitychange'); },
    // the bars at the bottom that are on screen
    notes() { const out = []; (function walk(e) { if (e.style.display === 'none') return; if (/^wow-(note|error)$/.test(e.className) && e.style.display === 'block') out.push(e.textContent); e.children.forEach(walk); })(body); return out.join(' / '); },
    // the objects drawn right now, by id
    drawn() { return stage.children[0].children.filter(e => e.dataset.id && e.style.display === 'block').map(e => +e.dataset.id).sort((a, b) => a - b); },
    ui: () => stage.children[0],
  };
  if (storage) { win.localStorage = storage.of(page); storage.tabs.push(page); }
  vm.createContext(win);
  return page;
}
async function openPage(storage, opts) {
  const page = makeBrowser(storage, opts), { win, frames } = page;
  ['web/wow-core.js', 'web/wow-dom.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), win, { filename: f }));
  win.WowDom.start({ addon: ADDON, version: '1' });
  for (let i = 0; i < 200 && !frames.length; i++) await new Promise(r => setImmediate(r));
  if (!frames.length) { page.later(5000); await new Promise(r => setImmediate(r)); }
  if (!frames.length) throw new Error('the page did not start: ' + page.notes());
  page.host = win.wowHost;
  page.host.run(FAKE.replace("__ADDON_NS.open('fake')", ''), '=fake');
  page.frame();
  return page;
}

// ---- index.html and its loader, against a server: what is asked for, in how many steps, how much of it is sent ----
// world: what the browser keeps between visits (store: its Cache storage) and the server (files: other contents by name;
// old: files the server still hands out in the version of before; gone: missing ones)
const sha = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r/g, '');
// (an older copy's stamp.js writes as soon as it is loaded: left alone)
const stampJs = () => { const f = path.join(ROOT, 'tools', 'stamp.js'); return /module\.exports/.test(fs.readFileSync(f, 'utf8')) ? require(f) : {}; };
let madeOnce = null;
const made = () => (madeOnce = madeOnce || (stampJs().make ? stampJs().make() : {}));
const bytesOf = (world, name) => {
  if ((world.gone || []).includes(name)) return null;
  if ((world.files || {})[name] !== undefined) return Buffer.from(world.files[name]);
  if (made()[name] !== undefined) return Buffer.from(made()[name]);
  const f = path.join(ROOT, name);
  return fs.existsSync(f) ? Buffer.from(fs.readFileSync(f, 'utf8').replace(/\r/g, '')) : null;
};
async function visit(world, opts) {
  opts = Object.assign({ url: 'https://xnwlk.github.io/ForeverWarlockArcade/', fonts: 'come' }, opts);
  const page = makeBrowser(makeStorage(), opts), { win, body, element, frames } = page, here = new URL(opts.url), waiting = [];
  Object.assign(page, { asked: [], steps: 0, sent: 0, faces: [] });
  const server = (url, how) => new Promise((yes, no) => waiting.push(() => {
    const name = url.split('?')[0], stale = (world.old || {})[name], data = stale !== undefined ? Buffer.from(stale) : bytesOf(world, name);
    page.asked.push(name + (how && how.cache && how.cache !== 'default' ? ' (' + how.cache + ')' : ''));
    if (!data) { yes({ ok: false, status: 404, text: () => Promise.resolve('') }); return; }
    // GitHub Pages compresses .js, .json and .toc, but no .lua (measured on the live page, 2026-12-22)
    page.sent += /\.lua$/.test(name) ? data.length : zlib.gzipSync(data).length;
    const res = { ok: true, status: 200, data, clone: () => res, text: () => Promise.resolve(data.toString('utf8')), json: () => Promise.resolve(JSON.parse(data)),
      arrayBuffer: () => Promise.resolve(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)) };
    yes(res);
  }));
  const link = Object.assign(element(), { sheet: null }), turnBtn = element(), loading = element();
  Object.assign(win.document, {
    getElementById: id => (id === 'fonts' ? link : id === 'loading' ? loading : page.stage), querySelector: () => turnBtn,
    fonts: { load: f => new Promise(done => { page.faces.push(f); if (opts.fonts !== 'hang') done(); }), ready: Promise.resolve() },
  });
  const append = body.appendChild;
  body.appendChild = c => {
    append(c);
    if (c.src) server(c.src).then(r => (r.ok ? r.text() : Promise.reject(new Error('no ' + c.src)))).then(t => { vm.runInContext(t, win, { filename: c.src }); if (c.onload) c.onload(); }, e => (c.onerror ? c.onerror(e) : 0));
    else if (/sourceURL=/.test(c.textContent)) vm.runInContext(c.textContent, win, { filename: 'inline' });
    return c;
  };
  world.store = world.store || new Map();
  Object.assign(win, { URL, TextDecoder, Uint8Array, Array, Promise, crypto: { subtle: { digest: (kind, b) => { hashing++; return crypto.webcrypto.subtle.digest(kind, b).finally(() => { hashing--; }); } } }, fetch: server, fengari: undefined,
    location: { hostname: here.hostname, search: here.search, href: here.href },
    caches: { open: () => Promise.resolve({
      match: u => Promise.resolve(world.store.get(new URL(u, here).href)), put: (u, r) => { world.store.set(new URL(u, here).href, r); return Promise.resolve(); },
      keys: () => Promise.resolve([...world.store.keys()].map(url => ({ url }))), delete: q => { world.store.delete(q.url); return Promise.resolve(true); } }) } });
  if (!opts.crypto && opts.crypto !== undefined) { delete win.crypto; delete win.caches; }
  let hashing = 0;   // on a busy PC that takes a while
  const breathe = async () => { for (let i = 0; i < 40; i++) { if (hashing) i = 0; await new Promise(r => (hashing ? setTimeout(r, 5) : setImmediate(r))); } };
  const code = /<script>([\s\S]*?)<\/script>/.exec(INDEX)[1];
  vm.runInContext(code, win, { filename: 'index.html' });
  page.fontsCome = () => { opts.fonts = 'come'; link.sheet = {}; if (link.onload) link.onload(); };
  if (opts.fonts === 'come') page.fontsCome();
  // everything asked for at one time comes back together: one step
  for (let i = 0; i < 60 && !frames.length; i++) { await breathe(); if (!waiting.length) break; page.steps++; waiting.splice(0).forEach(f => f()); }
  page.breathe = breathe; page.link = link; page.loading = loading; page.host = win.wowHost;
  return page;
}

// ---- what the layout should give: every object worked out in turn, nothing skipped ----
const FX = { TOPLEFT: 0, LEFT: 0, BOTTOMLEFT: 0, TOP: 0.5, CENTER: 0.5, BOTTOM: 0.5, TOPRIGHT: 1, RIGHT: 1, BOTTOMRIGHT: 1 };
const FY = { TOPLEFT: 1, TOP: 1, TOPRIGHT: 1, LEFT: 0.5, CENTER: 0.5, RIGHT: 0.5, BOTTOMLEFT: 0, BOTTOM: 0, BOTTOMRIGHT: 0 };
function everything(h) {
  const rects = new Map(), looks = new Map(), busy = new Set(), get = id => h.nodes.get(id);
  const scale = n => { let s = 1; while (n) { s *= n.scale || 1; n = n.parent ? get(n.parent) : null; } return s; };
  const axis = (lo, hi, mid, size) => {
    if (lo !== null && hi !== null) return [lo, hi - lo];
    if (lo !== null && mid !== null) return [lo, 2 * (mid - lo)];
    if (hi !== null && mid !== null) return [hi - 2 * (hi - mid), 2 * (hi - mid)];
    size = size || 0;
    return [lo !== null ? lo : hi !== null ? hi - size : mid - size / 2, size];
  };
  const rect = n => {
    if (rects.has(n.id)) return rects.get(n.id);
    if (n.kind === 'root') { const r = { l: 0, b: 0, w: h.screen.w, h: h.screen.h }; rects.set(n.id, r); return r; }
    if (busy.has(n.id)) return null;
    busy.add(n.id);
    const s = scale(n), x = { 0: null, 1: null, 0.5: null }, y = { 0: null, 1: null, 0.5: null };
    n.points.forEach(q => {
      const t = rect(get(q.rel || n.parent) || get(1)); if (!t) return;
      x[FX[q.p]] = t.l + FX[q.rp] * t.w + q.x * s; y[FY[q.p]] = t.b + FY[q.rp] * t.h + q.y * s;
    });
    busy.delete(n.id);
    let r = null;
    if (n.points.length) {
      let w = n.w >= 0 ? n.w * s : null, hh = n.h >= 0 ? n.h * s : null;
      const wide = x[0] !== null && x[1] !== null, tall = y[0] !== null && y[1] !== null;
      if (n.kind === 'font' && n.font && (w === null || hh === null)) {
        const m = h.measureNode(n, wide ? (x[1] - x[0]) / s : w !== null ? w / s : 0);
        if (w === null && !wide) w = m.w * s;
        if (hh === null && !tall) hh = m.h * s;
      }
      const [l, ww] = axis(x[0], x[1], x[0.5], w), [b, h2] = axis(y[0], y[1], y[0.5], hh);
      if (isFinite(l) && isFinite(b)) r = { l, b, w: Math.max(0, ww), h: Math.max(0, h2) };
    }
    rects.set(n.id, r);
    return r;
  };
  const cut = (a, b) => { if (!a) return b; const l = Math.max(a.l, b.l), bb = Math.max(a.b, b.b); return { l, b: bb, w: Math.max(0, Math.min(a.l + a.w, b.l + b.w) - l), h: Math.max(0, Math.min(a.b + a.h, b.b + b.h) - bb) }; };
  const look = n => {
    if (looks.has(n.id)) return looks.get(n.id);
    const p = n.parent ? get(n.parent) : null, pl = p && look(p), region = n.kind === 'tex' || n.kind === 'font', pr = p && rect(p);
    const o = { vis: (pl ? pl.vis : true) && n.shown && (n.layer !== 5 || !region || h.hover === n.parent), ealpha: (pl ? pl.ealpha : 1) * n.alpha,
      clipr: p ? (p.clip && pr ? cut(pl.clipr, pr) : pl.clipr) : null, estrata: region ? (pl ? pl.estrata : 3) : (n.strata || (pl ? pl.estrata : 3) || 3) };
    const f = region ? p : n;
    o.z = o.estrata * 1000000 + (f ? f.level : 0) * 200 + (region ? n.layer * 20 + n.sub + 8 : 199);
    looks.set(n.id, o);
    return o;
  };
  return id => { const n = get(id); return Object.assign({ rect: rect(n) }, look(n)); };
}
const box = r => (r ? [r.l, r.b, r.w, r.h].map(v => Math.round(v * 1e6) / 1e6).join(' ') : 'none');
let compared = 0;
function compare(h, where) {
  h.layout();
  const ref = everything(h);
  const seen = h.visible ? h.visible.map(n => n.id) : [...h.nodes.values()].filter(n => n.vis).map(n => n.id);
  const should = [];
  let bad = null;
  // the visible ones first, the hidden ones after: those are only worked out by this asking
  for (const pass of [true, false]) for (const n of h.nodes.values()) {
    const r = ref(n.id);
    if (r.vis !== pass) continue;
    if (r.vis) should.push(n.id);
    compared++;
    if (box(n.rect) !== box(r.rect)) bad = bad || 'rect of ' + n.kind + ' ' + n.id + ': ' + box(n.rect) + ', should be ' + box(r.rect);
    if (box(n.clipr) !== box(r.clipr)) bad = bad || 'clipping of ' + n.id;
    for (const k of ['vis', 'z', 'estrata']) if (n[k] !== r[k]) bad = bad || k + ' of ' + n.kind + ' ' + n.id + ': ' + n[k] + ', should be ' + r[k];
    if (Math.abs(n.ealpha - r.ealpha) > 1e-9) bad = bad || 'alpha of ' + n.id;
  }
  ok(!bad, where + ': ' + bad);
  ok(seen.join() === should.join(), where + ': the list of visible objects is wrong (' + seen.length + ', should be ' + should.length + ')');
}

(async () => {
  await part('combat: no key stays locked in the game', () => {
    const h = withFake({ web: false });
    h.run('WarlockArcadeFrame:Show()');
    const win = h.node(h.call('WINDOW'));
    ok(press(h, 'G'), 'out of combat a game key is used by the game');
    same(takeLog(h), '+G -G', 'the game gets the key');
    combat(h, true);
    ok(win.propagate, 'when combat starts every key goes to the game again');
    takeLog(h);
    ok(!press(h, 'G'), 'a key in combat is not swallowed');
    same(takeLog(h), '', 'a key in combat does not also play');
    combat(h, false);
    ok(press(h, 'G') && takeLog(h) === '+G -G', 'after combat the game has its keys back');
    // the last key out of combat was used, the window is closed, the fight starts, the window opens again
    h.run('WarlockArcadeFrame:Hide()'); combat(h, true); h.run('WarlockArcadeFrame:Show()');
    ok(win.propagate && !press(h, 'G'), 'the window opened in combat leaves the keys alone');
    combat(h, false);
    same(violations(h), '', 'nothing forbidden in combat was called');
    // the window made in the middle of a fight (a reload)
    const r = withFake({ web: false, combat: true });
    r.run('WarlockArcadeFrame:Show()');
    ok(!press(r, 'G'), 'made in combat: keys are left alone');
    same(violations(r), '', 'made in combat: nothing forbidden was called');
    combat(r, false);
    ok(press(r, 'G'), 'made in combat: the keys work after it');
    // the stand-in itself
    const v = withFake({ web: false });
    combat(v, true); v.run('WarlockArcadeFrame:SetPropagateKeyboardInput(false)');
    ok(violations(v).includes('SetPropagateKeyboardInput') && v.node(v.call('WINDOW')).propagate, 'the stand-in reports and refuses the forbidden call');
  });
  await part('combat: every game', () => {
    const h = withFake({ web: false });
    h.run('WarlockArcadeFrame:Show(); KEYLIST = {}; for i, d in ipairs(__ADDON_NS.order) do KEYLIST[i] = d.key end; KEYLIST = table.concat(KEYLIST, " ")');
    const win = h.node(h.call('WINDOW'));
    for (const g of h.call('GET', 'KEYLIST').split(' ')) {
      h.run('__ADDON_NS.open("' + g + '")'); h.advance(0.2);
      ['ENTER', 'SPACE', '1', 'D'].forEach(k => press(h, k)); h.advance(0.5); press(h, 'LEFT');
      combat(h, true);
      let stuck = !win.propagate;
      ['1', 'W', 'SPACE', 'ESCAPE', 'LEFT'].forEach(k => { if (press(h, k)) stuck = true; h.advance(0.05); });
      ok(!stuck, g + ': a key is swallowed in combat');
      combat(h, false);
    }
    same(violations(h), '', 'nothing forbidden in combat was called');
    same(h.errors.length, 0, 'Lua errors');
  });
  await part('keybinds with Ctrl or Alt go to the game', () => {
    const h = withFake({ web: false });
    h.run('WarlockArcadeFrame:Show()');
    for (const m of ['ctrl', 'alt']) {
      h.mods = { [m]: true };
      ok(!press(h, 'G'), m + '+G is not used'); ok(!takeLog(h).includes('+G'), m + '+G does not play');
    }
    h.mods = { ctrl: true };
    press(h, 'LCTRL'); ok(takeLog(h).includes('+LCTRL'), 'Ctrl itself can still be a key of a game');
    h.mods = { shift: true };
    ok(press(h, 'G') && takeLog(h).includes('+G'), 'Shift+G still plays');
  });

  await part('pause', () => {
    const h = withFake(), help = () => h.run('__ADDON_NS.toggleHelp()');
    // not live: stands still while the help is open, goes on at once, no overlay
    ok(updates(h, 0.2) > 0, 'the game runs'); takeLog(h);
    help();
    ok(takeLog(h).includes('pause'), 'the help panel calls OnPause');
    same(updates(h, 0.3), 0, 'no time passes while the help is open');
    press(h, 'G'); same(takeLog(h), '', 'no keys reach the game while the help is open');
    const beside = { x: middle(h, h.call('ID', 'content')).x - 400, y: middle(h, h.call('ID', 'content')).y };
    ok(!within(h, topAt(h, beside), h.call('ID', 'content')) || h.node(topAt(h, beside)).level > 600, 'the game beside the help panel takes no clicks');
    help();
    ok(!paused(h) && updates(h, 0.2) > 0, 'a game that is not live goes on at once');
    // live
    live(h, true); help(); h.advance(0.2);
    ok(within(h, topAt(h, middle(h, h.call('ID', 'helpPanel'))), h.call('ID', 'helpPanel')), 'the help is above "Paused"');
    ok(press(h, 'SPACE'), 'Space closes the help');
    ok(paused(h), '"Paused" is up after the help of a live round');
    same(updates(h, 0.5), 0, 'no time passes under "Paused"');
    takeLog(h); press(h, 'G'); same(takeLog(h), '', 'no keys under "Paused"');
    const mid = middle(h, h.call('ID', 'content'));
    ok(topAt(h, mid) === h.call('ID', 'pause'), '"Paused" takes the clicks');
    for (const b of ['back', 'sound', 'help']) ok(within(h, topAt(h, middle(h, h.call('ID', b))), h.call('ID', b)), 'the ' + b + ' button can be clicked under "Paused"');
    ok(press(h, 'SPACE'), 'Space is used'); h.advance(0.1);
    let shown = ''; const add = () => { const c = h.call('COUNT'); if (c && !shown.endsWith(c)) shown += c; };
    const before = h.call('GET', 'UPDATES'); add();
    for (let i = 0; i < 12; i++) { h.advance(0.1, 0.1); add(); }
    same(shown, '321', 'counts 3, 2, 1');
    same(h.call('GET', 'UPDATES') - before, 0, 'the round stands still while counting');
    h.advance(0.4); ok(!paused(h) && updates(h, 0.2) > 0, 'then it goes on');
    // interrupted while counting, then with the mouse
    help(); help(); h.script(h.call('ID', 'pause'), 'OnMouseDown', 'LeftButton'); h.advance(0.6);
    ok(h.call('COUNT') === '2', 'a click counts in too');
    help(); help(); h.advance(2);
    ok(paused(h) && h.call('COUNT') === '', 'an interruption while counting goes back to "Paused"');
    press(h, 'ENTER'); h.advance(2); ok(!paused(h), 'Enter goes on');
    // the picker and back
    takeLog(h); h.run('__ADDON_NS.open(nil)');
    ok(takeLog(h).includes('pause') && !paused(h), 'leaving to the picker lets go of the keys and shows no overlay');
    h.run('__ADDON_NS.open("fake")'); ok(paused(h), 'back in a live round: "Paused"');
    live(h, false); h.run('__ADDON_NS.open(nil); __ADDON_NS.open("fake")'); ok(!paused(h), 'back in a game that is not live: no overlay');
    h.run('__ADDON_NS.open(nil)'); live(h, true); h.run('__ADDON_NS.open("fake")'); ok(!paused(h), 'a round that was not left running does not start paused');
    same(h.errors.length, 0, 'Lua errors');
  });
  await part('pause: a game that hides its board (pauseHides)', () => {
    for (const web of [true, false]) {
      const heard = [], h = withFake({ web, onPage: (what, v) => heard.push(what + v) }), where = web ? 'web: ' : 'game: ';
      if (!web) h.run('WarlockArcadeFrame:Show()');
      // is the game's area covered whole, by something not see-through, above the game?
      const covered = () => {
        h.layout(); const c = h.node(h.call('ID', 'content')).rect, top = Math.max(...[...h.nodes.values()].filter(n => n.vis && within(h, n.id, h.call('FAKEID'))).map(n => n.z));
        return h.visible.some(n => n.kind === 'tex' && n.color && n.color[3] * n.ealpha === 1 && n.z > top && n.rect.l <= c.l + 0.01 && n.rect.b <= c.b + 0.01 && n.rect.l + n.rect.w >= c.l + c.w - 0.01 && n.rect.b + n.rect.h >= c.b + c.h - 0.01);
      };
      h.run('function FAKEID() return __ADDON_NS.games.fake.obj.f.__id end');
      const help = () => h.run('__ADDON_NS.toggleHelp()');
      live(h, true); help(); ok(!covered(), where + 'an ordinary game can be seen behind its rules'); help(); ok(paused(h) && !covered(), where + 'and under "Paused"');
      press(h, 'SPACE'); h.advance(2);
      h.run('__ADDON_NS.games.fake.obj.pauseHides = true'); h.advance(0.1); ok(!covered(), where + 'seen while it is played');
      ok(!web || heard[heard.length - 1] === 'livefalse', where + 'zooming stays possible');
      help(); ok(covered(), where + 'covered behind the rules'); help(); ok(paused(h) && covered(), where + 'and under "Paused"');
      press(h, 'SPACE'); ok(!paused(h) && !covered() && updates(h, 0.1) > 0, where + 'goes on at once, no 3-2-1');
      h.run('__ADDON_NS.open(nil); __ADDON_NS.open("fake")'); ok(covered(), where + 'covered after a look at the picker');
      h.script(h.call('ID', 'pause'), 'OnMouseDown', 'LeftButton'); ok(!paused(h), where + 'a click goes on');
      h.run('__ADDON_NS.games.fake.obj.pauseHides = nil'); help(); ok(!covered(), where + 'the next game is not covered'); help(); ok(!covered(), where + 'nor under "Paused"');
      same(h.errors.length, 0, where + 'Lua errors ' + h.errors.join());
    }
  });
  await part('pause: hidden window and combat in the game', () => {
    const h = withFake({ web: false });
    h.run('WarlockArcadeFrame:Show()'); live(h, true); h.advance(0.1); takeLog(h);
    h.run('WarlockArcadeFrame:Hide()'); ok(takeLog(h).includes('pause'), 'closing the window calls OnPause');
    h.run('WarlockArcadeFrame:Show()'); ok(paused(h), '"Paused" when the window opens again');
    press(h, 'SPACE'); h.advance(2); ok(!paused(h), 'Space goes on'); takeLog(h);
    combat(h, true); ok(paused(h) && takeLog(h).includes('pause'), 'combat pauses a live round');
    press(h, 'SPACE'); h.advance(2); ok(paused(h), 'Space belongs to the fight');
    h.script(h.call('ID', 'pause'), 'OnMouseDown', 'LeftButton'); h.advance(2); ok(!paused(h) && updates(h, 0.2) > 0, 'a click plays on in combat');
    combat(h, false); ok(!paused(h), 'the end of combat interrupts nothing');
    same(violations(h), '', 'nothing forbidden in combat was called');
  });
  await part('no game jumps ahead after a hitch', () => {
    const h = withFake(); h.tick(5); h.tick(0.05);
    ok(h.call('GET', 'MAXDT') <= 0.1001, 'a game gets at most 0.1 s at once (got ' + h.call('GET', 'MAXDT') + ')');
  });

  await part('saving: in the checks\' own host', () => {
    const k = 'saved:' + ADDON, h = withFake();
    h.run('WarlockArcadeDB.games.fake = { best = 41 }'); h.save();
    ok((h.store[k] || '').includes('41'), 'tools/host.js saves into host.store');
    const again = withFake({ storage: h.store });
    again.run('function BEST() return WarlockArcadeDB.games.fake and WarlockArcadeDB.games.fake.best end');
    same(again.call('BEST'), 41, 'and a second start reads it back');
    const broken = { [k]: 'WarlockArcadeDB = {,' }, b = withFake({ storage: broken });
    b.run('WarlockArcadeDB.games.fake = { best = 1 }'); b.save();
    ok(broken[k].includes('best') && Object.values(broken).includes('WarlockArcadeDB = {,'), 'an unreadable save is kept there too');
    same(h.errors.concat(again.errors, b.errors).length, 0, 'Lua errors');
  });
  await part('saving: two tabs', async () => {
    const st = makeStorage(), a = await openPage(st);
    a.host.run('WarlockArcadeDB.games.fake = { best = 5, [1] = 1, [2] = 2, [10] = 3, a = {}, b = 0 / 0, c = 1 / 0, d = -1 / 0 }');
    a.saveTimer();
    const first = st.data[KEY];
    ok(first && first.includes('best'), 'progress is saved');
    ok(!/nan|inf/i.test(first || ''), 'NaN and infinities are not written');
    a.host.run('local t = WarlockArcadeDB.games.fake; WarlockArcadeDB.games.fake = nil; local n = {}; for _, k in ipairs({ "d", "a", 10, "c", "best", 2, "b", 1 }) do n[k] = t[k] end; for i = 1, 40 do n["x" .. i] = i end; for i = 1, 40 do n["x" .. i] = nil end; WarlockArcadeDB.games.fake = n');
    st.data[KEY] = 'mark'; a.host.storedText = 'mark'; a.saveTimer();
    same(st.data[KEY], 'mark', 'the same data put together in another order is not written again');
    st.data[KEY] = first; a.host.storedText = first;
    // an old tab, idle, that misses the event
    const b = await openPage(st);
    same(b.host.call('__webSave', 'WarlockArcadeDB').includes('best'), true, 'the second tab has the progress');
    b.saveTimer(); same(a.notes() + b.notes(), '', 'a tab that changed nothing writes nothing: no warning');
    st.quiet = true;
    a.host.run('WarlockArcadeDB.games.fake.best = 77'); a.saveTimer();
    ok(st.data[KEY].includes('77'), 'the first tab saves');
    b.host.run('WarlockArcadeDB.games.fake.best = 6');   // plays on with the old progress
    b.saveTimer(); b.hide(); b.fire('window', 'pagehide');
    ok(st.data[KEY].includes('77'), 'the old tab does not write over newer progress');
    ok(/another tab/.test(b.notes()) && /eload/.test(b.notes()), 'and says so: ' + b.notes());
    same(a.notes(), '', 'the tab with the newer progress has no bar');
    // the event alone is enough
    st.quiet = false;
    const c = await openPage(st);
    a.host.run('WarlockArcadeDB.games.fake.best = 78'); a.saveTimer();
    ok(/another tab/.test(c.notes()), 'the storage event shows the bar at once');
    // reload: goes on here
    const d = await openPage(st);
    d.host.run('WarlockArcadeDB.games.fake.best = 79'); d.saveTimer();
    ok(st.data[KEY].includes('79') && d.notes() === '', 'after a reload it saves again');
  });
  await part('saving: unreadable or impossible', async () => {
    const st = makeStorage(), broken = 'WarlockArcadeDB = {\n ["games"] = {\n  ["shard"] = 12,, }';
    st.data[KEY] = broken;
    const a = await openPage(st);
    ok(Object.keys(st.data).some(k => k !== KEY && st.data[k] === broken), 'an unreadable save is kept under another name');
    ok(/could not be read/.test(a.notes()), 'and the page says so');
    a.host.run('WarlockArcadeDB.games.fake = { best = 1 }'); a.saveTimer();
    ok(st.data[KEY].includes('best') && Object.values(st.data).includes(broken), 'the new save does not replace it');
    // nothing can be stored at all: the unreadable text stays where it is
    const s2 = makeStorage(); s2.data[KEY] = broken; s2.full = true;
    const b = await openPage(s2); s2.full = false;
    b.host.run('WarlockArcadeDB.games.fake = { best = 1 }'); b.saveTimer();
    same(s2.data[KEY], broken, 'without a copy the unreadable save is not written over');
    // a full storage
    const s3 = makeStorage(), c = await openPage(s3);
    c.host.run('WarlockArcadeDB.games.fake = { best = 1 }'); s3.full = true; c.saveTimer();
    ok(/cannot be saved/.test(c.notes()), 'one line says that saving fails');
    s3.full = false; c.saveTimer();
    ok(c.notes() === '' && (s3.data[KEY] || '').includes('best'), 'it goes away once saving works again');
    const e = await openPage(null);   // no localStorage at all
    e.host.run('WarlockArcadeDB.games.fake = { best = 1 }'); e.saveTimer();
    ok(/cannot be saved/.test(e.notes()), 'blocked storage is said too');
  });

  await part('the page: held keys, focus, shortcuts', async () => {
    const p = await openPage(makeStorage()), h = p.host;
    h.run('__ADDON_NS.open("fake")'); live(h, true); p.frame(); takeLog(h);
    p.down('ArrowDown'); p.down('x', { code: 'KeyX', shiftKey: true });
    p.blur();
    const l = takeLog(h);
    ok(l.includes('-DOWN') && l.includes('-X'), 'keys held when the page loses focus are let go: ' + l);
    ok(!h.mods.shift, 'Shift is let go too');
    ok(paused(h), 'a live round is paused when the page loses focus');
    const n = h.call('GET', 'UPDATES'); p.run(0.3); same(h.call('GET', 'UPDATES') - n, 0, 'no time passes without focus');
    p.up('ArrowDown'); same(takeLog(h), '', 'the late release does nothing');
    p.focus(); ok(paused(h), 'coming back does not start the round by itself');
    p.down(' ', { code: 'Space' }); p.up(' ', { code: 'Space' }); p.run(2); ok(!paused(h), 'Space goes on');
    p.hide(); p.show(); ok(paused(h), 'a hidden tab pauses');
    p.down('Enter'); p.up('Enter'); p.run(2); takeLog(h);
    // not live: no overlay, goes on with the focus
    live(h, false); p.blur(); const m = h.call('GET', 'UPDATES'); p.run(0.2); p.focus(); p.run(0.2);
    ok(!paused(h) && h.call('GET', 'UPDATES') > m, 'a game that is not live goes on when the focus is back'); takeLog(h);
    // back without a focus event: a click or a key is enough
    p.blur(); p.down('g', { code: 'KeyG' }); ok(takeLog(h).includes('+G'), 'a key press ends the pause of the page'); p.up('g', { code: 'KeyG' }); takeLog(h);
    p.down('1', { code: 'Digit1' }); p.up('!', { code: 'Digit1', shiftKey: true });
    same(takeLog(h), '+1 -1', 'press "1", let go as "!"');
    // the mouse
    const mid = middle(h, h.call('ID', 'content'));
    p.mouse('pointermove', mid); p.mouse('pointerdown', mid); p.blur();
    ok(takeLog(h).includes('mousedown pause mouseup'), 'a held mouse button is let go, and the game told first that it does not count'); p.focus();
    p.mouse('pointerup', mid); same(takeLog(h), '', 'its late release is no click');
    p.mouse('pointerdown', mid); p.mouse('pointerup', mid); same(takeLog(h), 'mousedown mouseup click', 'an ordinary click still works');
    // shortcuts
    for (const o of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      const e = p.down('r', Object.assign({ code: 'KeyR' }, o)); p.up('r', { code: 'KeyR' });
      ok(!e.defaultPrevented && takeLog(h) === '', Object.keys(o)[0] + '+R belongs to the browser');
    }
    const e = p.down('q', { code: 'KeyQ', ctrlKey: true, altKey: true, getModifierState: k => k === 'AltGraph' }); p.up('q', { code: 'KeyQ' });
    ok(e.defaultPrevented && takeLog(h) === '+Q -Q', 'AltGr types');
    p.down('Control', { code: 'ControlLeft', ctrlKey: true }); p.up('Control', { code: 'ControlLeft' });
    same(takeLog(h), '+LCTRL -LCTRL', 'Ctrl alone can still be a key of a game');
    ok(!p.down('g', { code: 'KeyG', repeat: true }).defaultPrevented && takeLog(h) === '', 'repeats are left out');
    same(h.errors.length, 0, 'Lua errors ' + h.errors.join());
  });
  await part('the page: hovering something that gets hidden', async () => {
    const p = await openPage(makeStorage()), h = p.host;
    h.run(`HOVER = ''
      local up = CreateFrame('Frame', nil, WarlockArcadeFrame); up:SetPoint('CENTER'); up:SetSize(100, 100); up:SetFrameLevel(900)
      local b = CreateFrame('Button', 'HOVERED', up); b:SetAllPoints()
      b:SetScript('OnEnter', function() HOVER = HOVER .. 'enter ' end)
      b:SetScript('OnLeave', function() HOVER = HOVER .. 'leave ' end)
      b:SetScript('OnClick', function() up:Hide() end)
      function HOVERUP(v) up:SetShown(v) end`);
    p.frame();
    const at = middle(h, h.call('ID', 'content')); at.y -= 17;
    p.mouse('pointermove', at); p.mouse('pointerdown', at); p.mouse('pointerup', at);
    same(h.call('GET', 'HOVER'), 'enter leave ', 'a click that hides the button leaves it');
    p.frame(); same(p.ui().style.cursor || '', '', 'the hand cursor goes too');
    p.mouse('pointermove', { x: 5, y: 5 }); same(h.call('GET', 'HOVER'), 'enter leave ', 'and only once');
    h.call('HOVERUP', true); p.frame(); p.mouse('pointermove', at); same(h.call('GET', 'HOVER'), 'enter leave enter ', 'shown again it can be entered again');
    p.mouse('pointermove', { x: 5, y: 5 }); same(h.call('GET', 'HOVER'), 'enter leave enter leave ', 'an ordinary leave');
    // a tile of the picker
    h.run('function TILE() local t = WarlockArcadeFrame.picker.tiles[1]; return t.__id end; function GLOW() return WarlockArcadeFrame.picker.tiles[1].hover:GetAlpha() end');
    p.run(1); const t = middle(h, h.call('TILE'));
    p.mouse('pointermove', t); p.run(0.5); ok(h.call('GLOW') > 0.4, 'the tile lights up');
    p.mouse('pointerdown', t); p.mouse('pointerup', t); p.run(1); h.run('__ADDON_NS.open(nil)'); p.run(0.5);
    ok(h.call('GLOW') < 0.01, 'back in the picker the tile is not lit any more');
  });

  await part('loading: requests and steps', async () => {
    const world = {}, p = await visit(world);
    ok(p.frames.length > 0 && p.host && !p.host.errors.length, 'the packed page starts: ' + p.notes());
    ok(p.host && p.host.call('__webVisible', 1), 'and has its window');
    console.log('     first visit: ' + p.asked.length + ' files of its own in ' + p.steps + ' steps, ' + Math.round(p.sent / 1024) + ' KB');
    same(p.asked.join(), 'web/build.json (no-store),web/fengari.js,web/icons.js,web/pack.js', 'what is asked for');
    same(p.steps, 2, 'steps, one after the other');
    ok(p.sent < 420 * 1024, 'compressed size (' + p.sent + ')');
    const again = await visit(world);
    same(again.asked.join(), 'web/build.json (no-store)', 'the second visit asks for the fingerprints only');
    ok(again.frames.length > 0, 'and starts');
    // a new version: only the pack is loaded, the old one is thrown away
    const next = Object.assign({}, made()), changed = next['web/pack.js'].replace('} };', '}, next: 1 };'), b = JSON.parse(next['web/build.json']);
    b.build = 'next'; b.files['web/pack.js'] = sha(changed);
    const w2 = { store: world.store, files: { 'web/pack.js': changed, 'web/build.json': JSON.stringify(b) } }, u = await visit(w2);
    same(u.asked.join(), 'web/build.json (no-store),web/pack.js', 'after an update');
    ok(u.win.ARCADE_PACK && u.win.ARCADE_PACK.next === 1, 'the new pack runs');
    ok(world.store.size === 3 && [...world.store.keys()].some(k => k.includes(sha(changed))), 'the browser keeps this version only');
  });
  await part('loading: never old and new files mixed, always a start', async () => {
    // the server hands out the pack of before under the new address
    const old = 'window.ARCADE_PACK = "old";', world = { old: { 'web/fengari.js': '/* old */' + fs.readFileSync(path.join(ROOT, 'web/fengari.js'), 'utf8').replace(/\r/g, '') } };
    const p = await visit(world);
    ok(old && p.asked.includes('web/fengari.js (reload)'), 'a file that is not the one meant is asked for again');
    ok(p.frames.length > 0, 'the page still starts');
    ok(![...world.store.keys()].some(k => k.includes('fengari')) && world.store.size === 2, 'and that file is not kept');
    delete world.old;
    const q = await visit(world); same(q.asked.join(), 'web/build.json (no-store),web/fengari.js', 'the right one comes with the next visit');
    // no Cache storage, no crypto (a page without https)
    const bare = await visit({}, { crypto: false }); ok(bare.frames.length > 0 && bare.asked.length === 4, 'works without Cache storage');
    // the fingerprints are missing: the single files
    const s = await visit({ gone: ['web/build.json'] }); ok(s.frames.length > 0 && s.asked.includes('web/wow-core.js') && s.asked.includes('WarlockArcade/Core.lua'), 'without web/build.json it reads the single files');
    const none = await visit({ gone: ['web/pack.js'] }); ok(!none.frames.length && /reload/.test(none.loading.textContent), 'a missing file is said: ' + none.loading.textContent);
  });
  await part('loading: this PC reads the single files, ?pack=1 the pack', async () => {
    const edited = fs.readFileSync(path.join(ROOT, ADDON, 'Core.lua'), 'utf8').replace(/\r/g, '').replace("A.NAME = 'Forever Warlock Arcade'", "A.NAME = 'Edited'");
    const world = { files: { 'WarlockArcade/Core.lua': edited } }, name = p => { p.host.run('function NAME() return __ADDON_NS.NAME end'); return p.host.call('NAME'); };
    const p = await visit(world, { url: 'http://localhost:8775/' });
    ok(p.frames.length > 0 && !p.asked.some(f => /pack|build/.test(f)), 'localhost asks for no pack');
    same(name(p), 'Edited', 'an edited Lua file shows at once');
    const q = await visit(world, { url: 'http://localhost:8775/?pack=1' });
    ok(q.asked.includes('web/pack.js') && name(q) === 'Forever Warlock Arcade', '?pack=1 runs the pack');
    // the old index.html (kept by a browser for ten minutes) starts the new page scripts on its own
    const o = await openPage(makeStorage()); same(o.host.errors.length, 0, 'start without a pack');
  });
  await part('loading: errors name the right file and line', async () => {
    const lua = fs.readFileSync(path.join(ROOT, ADDON, 'Kit.lua'), 'utf8').replace(/\r/g, ''), line = lua.split('\n').length, bad = lua.replace(/\n*$/, '\n'.repeat(3)) + 'local x = nil + 1';
    const at = bad.split('\n').length, want = 'Kit.lua:' + at + ':';
    const single = await visit({ files: { 'WarlockArcade/Kit.lua': bad } }, { url: 'http://localhost/' });
    const text = made()['web/pack.js'].replace(JSON.stringify(lua), () => JSON.stringify(bad));
    const packed = await visit({ files: { 'web/pack.js': text } });
    ok(line > 100 && single.host.errors[0].includes(want), 'single files: ' + single.host.errors[0].split('\n')[0]);
    ok(packed.host.errors[0].includes(want), 'the pack: ' + packed.host.errors[0].split('\n')[0]);
  });
  await part('loading: fonts late or never', async () => {
    ok(/<link id="fonts"[^>]*media="print"/.test(INDEX) && !/<link(?![^>]*media="print")[^>]*rel="stylesheet"/.test(INDEX), 'the font stylesheet does not hold up the page');
    const p = await visit({}, { fonts: 'never' });
    ok(!p.frames.length, 'waits a moment for the fonts');
    p.later(1600); await p.breathe(); ok(p.frames.length > 0, 'starts after 1.5 s without them');
    p.frame(); const n = [...p.host.nodes.values()].find(x => x.kind === 'font' && x.mkey && x.vis), v = n.v;
    p.fontsCome(); await p.breathe();
    ok(n.mkey === null && n.v > v && p.host.dirty, 'texts are measured and drawn again when they come late');
    same(p.link.media, 'all', 'the stylesheet is switched on');
    same(p.faces.length, 6, 'every face is asked for, not only the ones on screen');
    const q = await visit({}); ok(q.frames.length > 0, 'fonts that come in time: no waiting');
    const h = await visit({}, { fonts: 'hang' }); h.later(1600); await h.breathe(); ok(h.frames.length > 0, 'a face that never comes does not block either');
  });
  await part('the pack: up to date or the check fails', () => {
    const { execFileSync } = require('child_process'), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'arcade-'));
    try {
      ['web', ADDON].forEach(d => fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true }));
      fs.mkdirSync(path.join(dir, 'tools')); fs.copyFileSync(path.join(ROOT, 'tools', 'stamp.js'), path.join(dir, 'tools', 'stamp.js'));
      const stamp = (...a) => { try { return execFileSync('node', [path.join(dir, 'tools', 'stamp.js'), ...a], { encoding: 'utf8' }); } catch (e) { return e.stdout; } };
      const edit = (f, fn) => { const p = path.join(dir, f); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
      stamp(); ok(/^OK/.test(stamp('--check')), 'fresh: OK');
      const g = fs.readFileSync(path.join(dir, 'web', 'pack.js'), 'utf8'), b = JSON.parse(fs.readFileSync(path.join(dir, 'web', 'build.json'), 'utf8'));
      same(b.files['web/pack.js'], sha(g), 'the fingerprint in build.json is the pack\'s');
      same(fs.readFileSync(path.join(dir, 'web', 'build.txt'), 'utf8').trim(), b.build, 'build.txt says the same version');
      const w = { ARCADE_PACK: null }; vm.runInNewContext('var window = this;' + g.slice(0, g.indexOf('// ---- web/')), w);
      const toc = fs.readFileSync(path.join(dir, ADDON, ADDON + '.toc'), 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => ADDON + '/' + l.trim().replace(/\\/g, '/'));
      ok(toc.length > 25 && toc.concat('web/wow.lua', ADDON + '/' + ADDON + '.toc').every(f => w.ARCADE_PACK.files[f] === fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '')), 'every file is in it, unchanged');
      edit('WarlockArcade/Kit.lua', t => t + '\n-- x'); ok(/^FAIL.*pack\.js/.test(stamp('--check')), 'an edited Lua file: FAIL');
      stamp(); edit('web/pack.js', t => t.replace('Forever', 'Whenever')); ok(/^FAIL/.test(stamp('--check')), 'a changed pack: FAIL');
      stamp(); edit('web/build.json', t => t.replace(/fengari.js":"./, 'fengari.js":"z')); ok(/^FAIL/.test(stamp('--check')), 'a wrong fingerprint: FAIL');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  await part('link previews and the web app', () => {
    const tag = n => (new RegExp('<meta (?:property|name)="' + n + '" content="([^"]*)"').exec(INDEX) || [])[1];
    ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name', 'og:image:alt', 'theme-color', 'description'].forEach(n => ok(tag(n), n));
    same(tag('og:image'), 'https://xnwlk.github.io/ForeverWarlockArcade/art/preview.jpg', 'og:image');
    same(tag('og:image:width') + 'x' + tag('og:image:height'), '1200x630', 'its size'); same(tag('twitter:card'), 'summary_large_image', 'twitter:card');
    ok(/<html lang="en">/.test(INDEX) && /<noscript>/.test(INDEX) && /viewport-fit=cover/.test(INDEX) && !/user-scalable|maximum-scale/.test(INDEX), 'language, noscript, zooming not switched off');
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, /rel="manifest" href="([^"]+)"/.exec(INDEX)[1]), 'utf8'));
    ok(m.name && m.display === 'standalone' && m.orientation === 'landscape' && new URL(m.start_url, 'https://x/a/web/').pathname === '/a/', 'the manifest');
    m.icons.concat({ src: '../' + /apple-touch-icon" href="([^"]+)"/.exec(INDEX)[1], sizes: '400x400' }).forEach(i => {
      const f = path.join(ROOT, 'web', i.src), b = fs.readFileSync(f);
      if (/png$/.test(f)) same(b.readUInt32BE(16) + 'x' + b.readUInt32BE(20), i.sizes, i.src);
    });
  });

  // a game with four pads side by side that write down their mouse
  const PADS = `PADLOG = ''
    local top = CreateFrame('Frame', nil, WarlockArcadeFrame); top:SetAllPoints(); top:SetFrameLevel(900)
    for i = 1, 4 do
      local b = CreateFrame('Button', 'PAD' .. i, top); b:SetSize(100, 100); b:SetPoint('CENTER', (i - 2.5) * 150, 0)
      local function log(what) return function() PADLOG = PADLOG .. what .. i .. ' ' end end
      b:SetScript('OnMouseDown', log('down')); b:SetScript('OnMouseUp', log('up')); b:SetScript('OnClick', log('click'))
      b:SetScript('OnEnter', log('enter')); b:SetScript('OnLeave', log('leave'))
      if i == 4 then b:RegisterForDrag('LeftButton'); b:SetScript('OnDragStart', log('drag')); b:SetScript('OnDragStop', log('drop')) end
    end
    function PADTAKE() local l = PADLOG; PADLOG = ''; return l end
    function PADID(i) return _G['PAD' .. math.floor(i)].__id end`;
  await part('several fingers', async () => {
    const p = await openPage(makeStorage()), h = p.host;
    h.run(PADS); p.frame();
    const at = i => middle(h, h.call('PADID', i)), all = () => h.call('PADTAKE').trim(), take = () => all().split(' ').filter(x => !/enter|leave/.test(x)).join(' ');
    p.finger(1, 'pointerdown', at(1)); p.finger(2, 'pointerdown', at(2)); take();
    p.finger(1, 'pointerup', at(1)); same(take(), 'up1 click1', 'lifting the first finger releases what it pressed');
    p.finger(2, 'pointerup', at(2)); same(take(), 'up2 click2', 'and the second its own');
    p.finger(1, 'pointerdown', at(1)); p.finger(2, 'pointerdown', at(2)); p.finger(3, 'pointerdown', at(3)); take();
    p.finger(2, 'pointercancel', at(2)); same(take(), 'up2', 'a finger the browser takes away lets go of its own, without a click');
    p.finger(3, 'pointerup', at(1)); same(take(), 'up3', 'let go beside its pad: no click');
    p.blur(); same(take(), 'up1', 'losing the focus releases the rest'); p.focus();
    p.finger(1, 'pointerup', at(1)); same(take(), '', 'the late release does nothing');
    // taken away: the game hears it (OnPause) before the release, and a swipe ends where it began
    h.run('__ADDON_NS.open("fake"); PAD1:SetScript("OnMouseUp", function() local x, y = GetCursorPosition(); PADLOG = PADLOG .. "up1@" .. math.floor(x + 0.5) .. LOG .. " " end); LOG = ""');
    p.finger(1, 'pointerdown', at(1)); take(); p.finger(1, 'pointermove', { x: at(1).x + 40, y: at(1).y }); p.finger(1, 'pointercancel', { x: 0, y: 0 });
    same(take().trim(), 'up1@' + Math.round(at(1).x) + 'pause', 'a lost press does not act');
    p.finger(1, 'pointerdown', at(1)); all(); takeLog(h); p.finger(1, 'pointerup', at(1)); ok(!/pause/.test(take()), 'an ordinary release does');
    h.run('PAD1:SetScript("OnMouseUp", function() PADLOG = PADLOG .. "up1 " end); __ADDON_NS.open(nil)');
    // the real thing: Shadow Pegs aims while held and shoots on release
    h.run('__ADDON_NS.open("pegs"); local g = __ADDON_NS.games.pegs.obj; if g.overlay:IsShown() then g:overlayGo() end; for i = 1, 4 do _G["PAD" .. i]:Hide() end; function FLYING() return __ADDON_NS.games.pegs.obj.s.ball ~= nil end; function BALLS() return __ADDON_NS.games.pegs.obj.s.balls end'); p.run(0.5);
    const spot = { x: 500, y: 250 }, balls = h.call('BALLS');
    p.finger(1, 'pointerdown', spot); p.frame(); p.finger(1, 'pointercancel', spot); p.run(0.2); same(h.call('BALLS'), balls, 'Shadow Pegs: a cancelled touch does not shoot');
    p.finger(1, 'pointerdown', spot); p.frame(); p.blur(); p.focus(); p.run(0.2); same(h.call('BALLS'), balls, 'nor does losing the focus');
    p.finger(1, 'pointerdown', spot); p.frame(); p.finger(1, 'pointerup', spot); p.run(0.2); same(h.call('BALLS'), balls - 1, 'letting go does');
    h.run('__ADDON_NS.open(nil); for i = 1, 4 do _G["PAD" .. i]:Show() end'); p.frame(); all();
    // hover: lit while a finger is on it
    p.finger(1, 'pointerdown', at(1)); p.finger(2, 'pointerdown', at(2)); all();
    p.finger(1, 'pointerup', at(1)); ok(!/leave2/.test(all()), 'the pad under the other finger stays lit');
    p.finger(2, 'pointerup', at(2)); ok(/leave2/.test(all()) && h.hover === 0, 'and goes out when that one lifts');
    // dragging: the first finger only; the cursor stays with it
    p.finger(1, 'pointerdown', at(4)); p.finger(2, 'pointerdown', at(1)); all();
    const to = { x: at(4).x + 20, y: at(4).y }; p.finger(1, 'pointermove', to); same(take(), 'drag4', 'the first finger drags');
    p.finger(2, 'pointermove', at(2)); same(Math.round(h.cursor.x), Math.round(to.x), 'the cursor stays with the first finger');
    p.finger(2, 'pointerup', at(2)); take(); p.finger(1, 'pointerup', to); same(take(), 'up4 drop4', 'and drops, without a click');
    p.finger(1, 'pointerdown', at(1)); p.finger(2, 'pointerdown', at(4)); take(); p.finger(2, 'pointermove', to); same(take(), '', 'a second finger does not drag');
    p.finger(1, 'pointerup', at(1)); p.finger(2, 'pointerup', to); take();
    // a lost release: the finger comes down again
    p.finger(1, 'pointerdown', at(1)); take(); p.finger(1, 'pointerdown', at(2)); same(take(), 'up1 down2', 'a release that got lost'); p.finger(1, 'pointerup', at(2));
    same(h.errors.length, 0, 'Lua errors');
  });
  await part('A.touch', async () => {
    const TOUCH = 'function TOUCH() return __ADDON_NS.touch end; TOUCHED = 0; __ADDON_NS.open("fake"); __ADDON_NS.games.fake.obj.OnTouch = function(self) TOUCHED = TOUCHED + (self.f and 1 or 100) end';
    const p = await openPage(makeStorage()), h = p.host, mid = { x: 600, y: 300 };
    h.run(TOUCH); p.frame();
    p.mouse('pointermove', mid); p.mouse('pointerdown', mid); p.mouse('pointerup', mid); same(h.call('TOUCH'), false, 'a mouse is no finger');
    p.finger(1, 'pointerdown', mid); p.finger(1, 'pointerup', mid); same(h.call('TOUCH'), true, 'true from the first touch on');
    p.finger(1, 'pointerdown', mid); p.finger(1, 'pointerup', mid); same(h.call('GET', 'TOUCHED'), 1, 'the open game is told, once');
    h.run('function HINT() return WarlockArcadeFrame.pause.hint:GetText() end'); live(h, true); p.blur(); p.focus(); same(h.call('HINT'), 'Tap to go on', '"Paused" speaks of tapping');
    const phone = await openPage(makeStorage(), { media: q => /hover: none/.test(q) }); phone.host.run(TOUCH);
    same(phone.host.call('TOUCH'), true, 'a phone: true from the start');
    const g = withFake({ web: false }); g.run('function TOUCH() return __ADDON_NS.touch end'); same(g.call('TOUCH'), false, 'never in the game');
  });
  await part('zooming only while no round runs', async () => {
    const p = await openPage(makeStorage()), h = p.host, action = () => { p.frame(); return p.stage.style.touchAction; };
    ok(/#stage \{[^}]*touch-action: pinch-zoom/.test(INDEX), 'two fingers zoom in the picker');
    h.run('__ADDON_NS.open("fake")'); ok(action() !== 'none', 'and on a start screen');
    live(h, true); same(action(), 'none', 'not in a running round');
    h.run('__ADDON_NS.toggleHelp()'); same(action(), 'pinch-zoom', 'but in the rules'); h.run('__ADDON_NS.toggleHelp()'); same(action(), 'pinch-zoom', 'and under "Paused"');
    p.down(' ', { code: 'Space' }); p.up(' ', { code: 'Space' }); p.run(2); same(action(), 'none', 'on again: not');
    live(h, false); same(action(), 'pinch-zoom', 'and again when the round is over');
    live(h, true); action(); h.run('__ADDON_NS.open(nil)'); same(action(), 'pinch-zoom', 'and in the picker');
  });
  await part('full screen', async () => {
    const p = await openPage(makeStorage(), { full: true }), h = p.host, id = h.call('ID', 'full');
    ok(id > 0, 'a button where the browser can do it');
    const label = () => { h.run('function LABEL() return WarlockArcadeFrame.full.label:GetText() end'); return h.call('LABEL'); }, click = () => { const m = middle(h, id); p.mouse('pointerdown', m); p.mouse('pointerup', m); };
    same(label(), 'Full screen', 'its text');
    click(); same(p.asked, 1, 'asked for in the click itself'); same(label(), 'Windowed', 'the button leads back');
    click(); same(p.win.document.fullscreenElement, null, 'and does'); same(label(), 'Full screen', 'its text again');
    const no = await openPage(makeStorage()); same(no.host.call('ID', 'full'), 0, 'no button where it cannot (an iPhone)');
    const app = await openPage(makeStorage(), { full: true, media: q => /standalone/.test(q) }); same(app.host.call('ID', 'full'), 0, 'nor in the installed app');
    const g = withFake({ web: false }); same(g.call('ID', 'full'), 0, 'nor in the game');
  });
  await part('"Stop"', async () => {
    for (const web of [true, false]) {
      const h = withFake({ web }), where = web ? 'web: ' : 'game: ', vis = n => { h.layout(); const x = h.node(h.call('ID', n)); return !!x && x.vis; };
      const click = n => { const id = h.call('ID', n); h.script(id, 'OnMouseDown', 'LeftButton'); h.script(id, 'OnMouseUp', 'LeftButton'); h.script(id, 'OnClick', 'LeftButton'); };
      if (!web) h.run('WarlockArcadeFrame:Show()');
      live(h, true); h.advance(0.1); ok(!vis('stop'), where + 'no button for a game without Stop');
      h.run('local g = __ADDON_NS.games.fake.obj; STOPS = 0; function g:Stop() STOPS = STOPS + 1; LIVE = false end');
      h.advance(0.1); ok(vis('stop'), where + 'there while a round runs');
      live(h, false); h.advance(0.1); ok(!vis('stop'), where + 'gone when it is over');
      live(h, true); h.advance(0.1); takeLog(h); click('stop');
      ok(h.call('GET', 'STOPS') === 1 && takeLog(h) === 'pause' && !paused(h) && !vis('stop'), where + 'lets go of the keys, stops the round, no overlay');
      ok(updates(h, 0.2) > 0, where + 'the start screen runs');
      // under "Paused"
      live(h, true); h.run('__ADDON_NS.toggleHelp(); __ADDON_NS.toggleHelp()'); h.advance(0.1); ok(paused(h) && vis('pause.stop'), where + 'also under "Paused"');
      const r = n => { h.layout(); return h.node(h.call('ID', n)).rect; }, b = r('pause.box'), s = r('pause.stop');
      ok(b.b - (s.b + s.h) >= 25, where + 'well away from the box people click to go on (' + Math.round(b.b - s.b - s.h) + ')');
      ok(within(h, topAt(h, middle(h, h.call('ID', 'pause.stop'))), h.call('ID', 'pause.stop')), where + 'and it can be clicked');
      click('pause.stop'); h.advance(2); ok(!paused(h) && h.call('GET', 'STOPS') === 2 && updates(h, 0.2) > 0, where + 'it stops the round there too');
      live(h, true); h.run('__ADDON_NS.toggleHelp(); __ADDON_NS.toggleHelp()'); press(h, 'SPACE'); h.advance(0.2); ok(!vis('pause.stop') && h.call('COUNT') === '3', where + 'Space still goes on');
      click('stop'); h.advance(0.2); ok(!paused(h) && h.call('GET', 'STOPS') === 3, where + 'and "Stop" works while it counts');
      const near = ['sound', 'help'].map(n => r(n).l - (r('stop').l + r('stop').w)), back = r('stop').l - (r('back').l + r('back').w);
      ok(Math.min(...near) > 300 && back >= 20, where + 'far from the buttons used while playing');
      same(h.errors.length, 0, where + 'Lua errors ' + h.errors.join());
    }
  });
  await part('less motion', async () => {
    const at = 'function EMBER() local e = WarlockArcadeFrame.embers[1]; return e.x + e.y * 1000 end';
    const p = await openPage(makeStorage(), { media: q => /reduced-motion/.test(q) }), h = p.host; h.run(at); p.frame();
    const a = h.call('EMBER'); p.run(1); same(h.call('EMBER'), a, 'the embers stand still');
    h.run('function HELPALPHA() return WarlockArcadeFrame.helpPanel:GetAlpha() end; __ADDON_NS.open("fake"); __ADDON_NS.toggleHelp()'); same(h.call('HELPALPHA'), 1, 'panels are there at once');
    ok(/prefers-reduced-motion/.test(INDEX), 'the page itself too');
    const q = await openPage(makeStorage()); q.host.run(at); q.frame(); const b = q.host.call('EMBER'); q.run(1); ok(q.host.call('EMBER') !== b, 'otherwise they drift');
  });
  await part('OnShow and OnHide reach every level', () => {
    const h = boot();
    h.run(`SEEN = ''
      local a = CreateFrame('Frame', nil, WarlockArcadeFrame); a:Hide()
      local b = CreateFrame('Frame', nil, a)   -- no scripts of its own
      local c = CreateFrame('Frame', nil, b); local d = CreateFrame('Frame', nil, b); d:Hide()
      for n, f in pairs({ c = c, d = d }) do f:SetScript('OnShow', function() SEEN = SEEN .. '+' .. n end); f:SetScript('OnHide', function() SEEN = SEEN .. '-' .. n end) end
      a:Show(); a:Hide()
      a:SetScript('OnShow', function(self) SEEN = SEEN .. ' a'; self:Hide() end); a:Show()
      function GET(n) return _G[n] end`);
    same(h.call('GET', 'SEEN'), '+c-c a-c', 'a child of a child without scripts');
  });
  await part('drawing: a see-through icon stays that way', async () => {
    const p = await openPage(makeStorage()), h = p.host;
    h.run("local t = WarlockArcadeFrame:CreateTexture(nil, 'OVERLAY'); t:SetSize(20, 20); t:SetPoint('CENTER'); t:SetTexture('spell:686'); t:SetVertexColor(1, 1, 1, 0.4); function ICON() return t.__id end");
    p.frame(); p.frame(); p.frame();
    same(p.ui().children.find(e => +e.dataset.id === h.call('ICON')).style.opacity, '0.4', 'its alpha after some frames');
  });
  await part('strict like the game: alpha, disabled buttons, gradients', () => {
    const h = withFake();
    h.run(`local t = WarlockArcadeFrame:CreateTexture(); t:SetAlpha(0); t:SetVertexColor(1, 1, 1, 1); ONE = t:GetAlpha(); t:SetVertexColor(1, 1, 1, 0.3); TWO = t:GetAlpha()
      local K = __ADDON_NS.Kit
      B = K.button(WarlockArcadeFrame, 90, 30, 'Test', function() end); B:SetPoint('CENTER'); B:SetFrameLevel(990); B.tipFn = function() return { 'Tip' } end
      GLOW = B.glow:GetAlpha(); B:SetStyle('gold'); GLOW = GLOW + B.glow:GetAlpha(); B:Disable(); B:Enable(); GLOW = GLOW + B.glow:GetAlpha()
      function BID() return B.__id end; function TIP() return GameTooltip:IsShown() end; function FILL() return B.bg:GetAlpha() end; function DARK() return B.press:IsShown() end
      P = CreateFrame('Button', nil, WarlockArcadeFrame); P:SetPoint('CENTER'); P:SetSize(9, 9); PLOG = ''
      P:SetScript('OnEnter', function() PLOG = PLOG .. '+' end); P:SetScript('OnLeave', function() PLOG = PLOG .. '-' end); function PID() return P.__id end`);
    same(h.call('GET', 'ONE') + ' ' + h.call('GET', 'TWO'), '1 0.3', 'one alpha: the later call wins');
    same(h.call('GET', 'GLOW'), 0, 'a button glows only under the mouse, whatever its style');
    const b = h.call('BID');
    h.script(b, 'OnMouseDown', 'LeftButton'); ok(h.call('DARK') && h.call('FILL') === 1, 'pressed: darker, the fill keeps its alpha');
    h.script(b, 'OnMouseUp', 'LeftButton'); ok(!h.call('DARK'), 'let go: as before');
    h.run('B:Disable()'); h.script(b, 'OnEnter', false); ok(h.call('TIP'), 'a disabled button shows its tooltip'); h.script(b, 'OnLeave');
    const p = h.call('PID'); h.script(p, 'OnEnter', false); h.run('P:Disable()'); h.script(p, 'OnLeave'); h.script(p, 'OnEnter', false); h.run('P:Enable()'); h.script(p, 'OnLeave');
    same(h.call('GET', 'PLOG'), '+-+-', 'other disabled buttons are left and entered as in the game');
    h.run("local K = __ADDON_NS.Kit; K.rect(WarlockArcadeFrame, 'ARTWORK', { 1, 1, 1 }, 0):SetAlpha(0.5); local g = K.rect(WarlockArcadeFrame, 'ARTWORK', { 1, 1, 1 }, 1); K.fill(g, 1, 0, 0); g:SetAlpha(0.5); PlaySound(3081)");
    same(h.violations.filter(v => /alpha 0|gradient|whisper/.test(v)).length, 3, 'the three mistakes are noticed: ' + h.violations.join(' / '));
  });
  await part('typing in a text box of the game', () => {
    const h = withFake({ web: false }), win = h.node(h.call('WINDOW')); h.run('WarlockArcadeFrame:Show()'); h.advance(0.1);
    h.typing = true; ok(!press(h, 'G') && win.propagate && takeLog(h) === '', 'letters go to the text box, not to the arcade');
    h.typing = false; ok(press(h, 'G') && takeLog(h) === '+G -G', 'after that the arcade has its keys back');
    h.key('D', true); takeLog(h); h.typing = true; h.advance(0.1); ok(takeLog(h).startsWith('pause'), 'a key held when the box takes the keyboard is let go');
    h.key('D', false); h.typing = false; h.advance(0.1); same(takeLog(h), '', 'its late release does nothing');
    h.typing = true; h.key('F', true); h.typing = false; h.key('F', false); same(takeLog(h), '', 'nor that of a letter typed there');
  });
  await part('every game: nothing the game client would do otherwise', () => {
    const h = boot({ web: false }), found = new Map(); let seed = 11, busiest = 0, who = '';
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    h.run('math.randomseed(5); WarlockArcadeFrame:Show(); function BARITEM() return WarlockArcadeFrame.bar.__id end; function GET(n) return _G[n] end; KEYLIST = {}; for i, d in ipairs(__ADDON_NS.order) do KEYLIST[i] = d.key end; KEYLIST = table.concat(KEYLIST, " ")');
    const keys = ['1', '2', '3', '4', 'D', 'F', 'J', 'K', 'SPACE', 'SPACE', 'LEFT', 'RIGHT', 'UP', 'DOWN'];
    for (const g of h.call('GET', 'KEYLIST').split(' ')) {
      h.run('__ADDON_NS.open("' + g + '"); local g = __ADDON_NS.games["' + g + '"].obj; local f = g.play or g.start or g.newRun; if f then pcall(f, g) end'); h.advance(0.2);
      for (let i = 0; i < 60; i++) {
        h.layout();
        if (rnd() < 0.5) press(h, keys[Math.floor(rnd() * keys.length)]);
        else {
          const all = h.visible.filter(n => n.mouse && n.rect && n.rect.w > 1 && n.kind === 'button' && !within(h, n.id, h.call('BARITEM'))), n = all[Math.floor(rnd() * all.length)];
          if (n) { const m = middle(h, n.id), t = topAt(h, m); if (t && !within(h, t, h.call('BARITEM'))) ['OnEnter', 'OnMouseDown', 'OnMouseUp', 'OnClick', 'OnLeave'].forEach(s => h.script(t, s, 'LeftButton')); }
        }
        const before = h.call('GET', '__webColors'); h.advance(0.12, 1 / 60);
        if (i > 30) { const c = h.call('GET', '__webColors') - before; if (c / 0.12 > busiest) { busiest = c / 0.12; who = g; } }
      }
    }
    h.violations.filter(v => !/in combat/.test(v)).forEach(v => found.set(v.replace(/:\d+$/, ''), v));
    found.forEach(v => ok(false, v));
    ok(busiest < 1000, 'colours made in a second: ' + Math.round(busiest) + ' in ' + who);
    ok(!found.size, 'violations'); same(h.errors.length, 0, 'Lua errors ' + h.errors.join());
    console.log('     busiest with new colours: ' + who + ', ' + Math.round(busiest) + ' a second');
  });
  await part('/fwa scale', () => {
    const h = withFake({ web: false }), say = t => { h.chat.length = 0; h.run('SlashCmdList.WARLOCKARCADE("' + t + '"); SCALE = WarlockArcadeFrame:GetScale()'); return h.chat.join(); };
    for (const t of ['scale 2', 'scale 0.1', 'scale', 'scale big']) ok(/Scale goes from 0\.5 to 1\.5, for example \/fwa scale 0\.8/.test(say(t)) && h.call('GET', 'SCALE') === 1, t + ' is answered and changes nothing');
    ok(say('scale 0.8') === '' && h.call('GET', 'SCALE') === 0.8, 'scale 0.8 works');
  });
  await part('sounds in the game', () => {
    const h = withFake({ web: false });
    h.run("KITS = {}; function PlaySound(k) KITS[#KITS + 1] = k end; for _, n in ipairs({ 'click', 'select', 'open', 'close', 'coin', 'win', 'lose', 'card', 'crit', 'flip', 'place', 'pop', 'whoosh', 'levelup', 'countdown', 'go', 'jump', 'lock', 'rune1', 'rune2', 'rune3', 'rune4' }) do __ADDON_NS.sound(n) end; KITS = table.concat(KITS, ' ')");
    const kits = h.call('GET', 'KITS').split(' ');
    // sounds that tell the player something: whisper, map ping, battleground, invitation, raid warning, ready check, boss, alarm, friend online
    const tells = ['3081', '3175', '4574', '8458', '8459', '880', '8959', '8960', '12197', '12867', '12889', '18871', '15273', '17316', '17317', '17341', '18019', '7355'];
    same(kits.length, 22, 'one per name'); same(kits.filter(k => tells.includes(k)).join(), '', 'none is a whisper or a warning');
  });

  await part('the layout that skips what is hidden', async () => {
    const h = boot();
    h.run('function GET(n) return _G[n] end; KEYLIST = {}; for i, d in ipairs(__ADDON_NS.order) do KEYLIST[i] = d.key end; KEYLIST = table.concat(KEYLIST, " ")');
    const games = h.call('GET', 'KEYLIST').split(' ');
    const ms = () => { const a = []; for (let i = 0; i < 90; i++) { const s = process.hrtime.bigint(); h.advance(1 / 60, 1 / 60); h.layout(); a.push(Number(process.hrtime.bigint() - s) / 1e6); } return a.sort((x, y) => x - y)[45].toFixed(1); };
    h.advance(1); compare(h, 'picker');
    const fresh = ms();
    const show = (g, code) => h.run('__ADDON_NS.open("' + g + '"); local g = __ADDON_NS.games["' + g + '"].obj; ' + (code || ''));
    for (const g of games) {
      show(g); compare(h, g + ' just opened'); h.advance(0.5); compare(h, g + ' opened');
      ['ENTER', 'SPACE'].forEach(k => press(h, k)); show(g, 'local f = g.play or g.start; if f and f ~= g.OnKey then pcall(f, g) end');
      h.advance(1.3); compare(h, g + ' playing');
      h.run('WarlockArcadeFrame:Hide()'); compare(h, g + ' window hidden'); h.run('WarlockArcadeFrame:Show()'); compare(h, g + ' window shown again');
      if (g === 'merge') { h.run('__ADDON_NS.toggleHelp()'); compare(h, 'help open'); h.run('__ADDON_NS.toggleHelp()'); }
    }
    for (const g of games) { show(g); compare(h, g + ' again, same frame'); }
    h.run('__ADDON_NS.open(nil)'); compare(h, 'picker again');
    // an anchor to something inside a hidden branch, asked for and shown
    h.run(`local hid = CreateFrame('Frame', nil, WarlockArcadeFrame); hid:SetPoint('TOPLEFT', 30, -50); hid:SetSize(40, 40)
      local inner = CreateFrame('Frame', nil, hid); inner:SetPoint('CENTER', 7, 0); inner:SetSize(10, 10); hid:Hide()
      local out = CreateFrame('Frame', nil, WarlockArcadeFrame); out:SetPoint('LEFT', inner, 'RIGHT', 3, 0); out:SetSize(5, 5)
      function ANCHORED() return out:GetLeft() - WarlockArcadeFrame:GetLeft() end
      function HIDDENLEFT() return inner:GetLeft() - WarlockArcadeFrame:GetLeft() end
      function MOVEHID() hid:SetPoint('TOPLEFT', 60, -50) end`);
    compare(h, 'anchored into a hidden branch');
    same(Math.round(h.call('ANCHORED')), 65, 'an anchor into a hidden branch');
    same(Math.round(h.call('HIDDENLEFT')), 52, 'GetLeft of a hidden object');
    h.call('MOVEHID'); same(Math.round(h.call('ANCHORED')), 95, 'and after the hidden branch moved');
    // the work: with every game opened, a frame looks at little more than what is on screen
    h.run('__ADDON_NS.open(nil)'); h.advance(0.5); h.layout();
    const vis = [...h.nodes.values()].filter(n => n.vis).length;
    h.touch(); h.layout();
    const worked = [...h.nodes.values()].filter(n => !('rectPass' in n) || n.rectPass === h.layoutPass).length;
    ok(worked < vis * 1.5, 'a frame works out ' + worked + ' objects of ' + h.nodes.size + ', ' + vis + ' are visible');
    same(h.errors.length, 0, 'Lua errors');
    console.log('     ' + compared + ' objects compared; picker ' + fresh + ' ms a frame fresh, ' + ms() + ' ms after every game (' + h.nodes.size + ' objects)');
    // what the page draws is what is visible
    const p = await openPage(makeStorage());
    for (const g of ['merge', 'taptap', 'shard', null, 'merge', null]) {
      p.host.run('__ADDON_NS.open(' + (g ? '"' + g + '"' : 'nil') + ')'); p.run(0.4);
      const want = [...p.host.nodes.values()].filter(n => (n.kind === 'tex' || n.kind === 'font' || n.mouse) && n.vis && n.rect && n.ealpha > 0.001 && (n.kind !== 'tex' || n.tex || n.color || n.gradient) && (n.kind !== 'font' || n.text)).map(n => n.id);
      ok(p.drawn().join() === want.join(), 'the page draws what is visible in ' + (g || 'the picker'));
    }
  });
  await part('"Paused" is above every game', () => {
    const h = withFake();
    h.run('TOP, WHO = 0, ""; local function walk(f, who) for _, c in ipairs(f.__children or {}) do if c.__frame then if c.__level > TOP then TOP, WHO = c.__level, who end; walk(c, who) end end end\n' +
      'for _, d in ipairs(__ADDON_NS.order) do __ADDON_NS.open(d.key); if d.obj.f then walk(d.obj.f, d.key) end end\n' +
      'PAUSELEVEL = WarlockArcadeFrame.pause and WarlockArcadeFrame.pause:GetFrameLevel() or 0; HELPLEVEL = WarlockArcadeFrame.helpPanel:GetFrameLevel()');
    const top = h.call('GET', 'TOP');
    ok(top < h.call('GET', 'PAUSELEVEL'), 'the highest frame of a game (' + h.call('GET', 'WHO') + ', level ' + top + ') is below "Paused" (' + h.call('GET', 'PAUSELEVEL') + ')');
    ok(h.call('GET', 'PAUSELEVEL') < h.call('GET', 'HELPLEVEL') && top < h.call('GET', 'HELPLEVEL'), 'and the help panel is above both');
  });
  console.log(fails ? 'FAIL: ' + fails + ' of ' + (fails + passed) + ' tests' : 'OK: ' + passed + ' tests of the engine');
  process.exit(fails ? 1 : 0);
})();
