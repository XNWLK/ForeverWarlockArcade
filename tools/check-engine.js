// Checks what is around the games: the keyboard in combat, pausing ("Paused", 3-2-1), saving (two tabs, unreadable or
// full storage), held keys, browser shortcuts, hovering, and that the layout which skips hidden objects gives exactly
// what working out everything gives. The page part (web/wow-dom.js) runs on a stand-in for the browser's page.
//   node tools/check-engine.js [folder of another copy of the project]
const fs = require('fs'), path = require('path'), vm = require('vm');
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
const violations = h => (h.violations || ['not recorded']).join(', ');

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
async function openPage(storage) {
  let clock = 0;
  const on = { window: {}, document: {}, ui: {} }, timers = [], frames = [];
  const element = () => {
    const e = { style: {}, dataset: {}, children: [], className: '', clientWidth: 1365, clientHeight: 768, offsetWidth: 100, offsetHeight: 40, _text: '',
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
  const document = { body, hidden: false, visibilityState: 'visible', focused: true, hasFocus: () => document.focused, createElement: element, getElementById: () => stage,
    addEventListener(t, f) { (on.document[t] = on.document[t] || []).push(f); } };
  const win = { document, console: { log() {}, error() {} }, performance: { now: () => clock }, fengari, Map, Set, Math, innerWidth: 1365, innerHeight: 768,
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
  ['web/wow-core.js', 'web/wow-dom.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), win, { filename: f }));
  win.WowDom.start({ addon: ADDON, version: '1' });
  for (let i = 0; i < 200 && !frames.length; i++) await new Promise(r => setImmediate(r));
  if (!frames.length) throw new Error('the page did not start: ' + page.notes());
  page.host = win.wowHost;
  page.host.run(FAKE.replace("__ADDON_NS.open('fake')", ''), '=fake');
  page.frame();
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
    ok(takeLog(h).includes('mousedown mouseup'), 'a held mouse button is let go'); p.focus();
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
