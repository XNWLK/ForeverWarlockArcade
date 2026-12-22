// The web page's stand-in for the game's UI engine: runs web/wow.lua and the addon's Lua files in fengari, keeps
// every frame, texture and text (where it is anchored, its size, layer, colour) and works out where each one sits,
// the way the game does (anchors, scale, strata, frame level, draw layer). Drawing and input are done by
// web/wow-dom.js; the checks in tools/ use this file without any drawing. Not part of the addon.
(function (root) {
  'use strict';
  const FX = { TOPLEFT: 0, LEFT: 0, BOTTOMLEFT: 0, TOP: 0.5, CENTER: 0.5, BOTTOM: 0.5, TOPRIGHT: 1, RIGHT: 1, BOTTOMRIGHT: 1 };
  const FY = { TOPLEFT: 1, TOP: 1, TOPRIGHT: 1, LEFT: 0.5, CENTER: 0.5, RIGHT: 0.5, BOTTOMLEFT: 0, BOTTOM: 0, BOTTOMRIGHT: 0 };

  // WoW text: |cAARRGGBB ... |r colours, |n line breaks, || a bar. Returns [{text, color|null}] and the plain text.
  function parseText(s) {
    const runs = []; let color = null, cur = '', i = 0;
    const push = () => { if (cur) { runs.push({ text: cur, color }); cur = ''; } };
    while (i < s.length) {
      const c = s[i];
      if (c === '|' && i + 1 < s.length) {
        const n = s[i + 1];
        if ((n === 'c' || n === 'C') && /^[0-9a-fA-F]{8}$/.test(s.substr(i + 2, 8))) { push(); color = '#' + s.substr(i + 4, 6); i += 10; continue; }
        if (n === 'r' || n === 'R') { push(); color = null; i += 2; continue; }
        if (n === 'n') { cur += '\n'; i += 2; continue; }
        if (n === '|') { cur += '|'; i += 2; continue; }
      }
      cur += c; i++;
    }
    push();
    return { runs, plain: runs.map(r => r.text).join('') };
  }

  // One frame, texture or text. Where it sits (rect) and how it is drawn (vis, ealpha, clipr, estrata, z) is worked out
  // when read, once per layout pass, so what is hidden costs nothing until something asks for it.
  class Node {
    constructor(host, id, kind, parent, layer, sub) {
      this.host = host; this.id = id; this.kind = kind; this.parent = parent; this.layer = layer; this.sub = sub;
      this.kids = []; this.points = []; this.w = -1; this.h = -1; this.shown = true; this.alpha = 1; this.scale = 1; this.strata = 0; this.level = 0;
      this.mouse = false; this.v = 0; this.tex = ''; this.color = null; this.vcolor = null; this.coords = null; this.rot = 0;
      this.text = ''; this.font = null; this.tcolor = [1, 1, 1, 1]; this.jh = 'CENTER'; this.jv = 'MIDDLE'; this.wrap = true;
      this.keys = false; this.keyboard = false; this.propagate = false; this.wheel = false; this.drag = false;
      this.rectPass = this.lookPass = this.scalePass = -1; this.busy = false;
      this._rect = null; this._vis = false; this._ealpha = 1; this._clipr = null; this._estrata = 3; this._z = 0; this._scale = 1;
    }
    get rect() { return this.host.rectOf(this); }
    get vis() { return this.host.look(this)._vis; }
    get ealpha() { return this.host.look(this)._ealpha; }
    get clipr() { return this.host.look(this)._clipr; }
    get estrata() { return this.host.look(this)._estrata; }
    get z() { return this.host.look(this)._z; }
  }
  const cut = (a, b) => { if (!a) return b; const l = Math.max(a.l, b.l), bb = Math.max(a.b, b.b); return { l, b: bb, w: Math.max(0, Math.min(a.l + a.w, b.l + b.w) - l), h: Math.max(0, Math.min(a.b + a.h, b.b + b.h) - bb) }; };

  class WowHost {
    // opts: fengari, measure(plain, font, wrapWidth) -> {w, h, lines}, render(host) (optional), now() seconds,
    //       storage {get(key), set(key, value) -> false if it failed}, onError(text), onChat(text), sound(id),
    //       soundFile(path), meta {}, combat (start in combat),
    //       onSave(state): '' = saving works, 'other' = another tab has saved, 'failed' = the storage takes nothing,
    //       'unreadable' = the save could not be read (kept as this.backupKey), 'locked' = and could not be kept either
    //       page {touch, calm, canFull, full}: what the arcade may ask about the page (__webPage in web/wow.lua),
    //       onPage(what, value): what it tells the page: 'full' = full screen on or off, 'live' = a round is running
    constructor(opts) {
      this.o = opts; this.f = opts.fengari;
      this.nodes = new Map(); this.tops = new Set(); this.visible = []; this.dirty = true; this.layoutPass = 0; this.walkedPass = -1;
      this.combat = !!opts.combat; this.violations = []; this.away = false;
      this.saveState = ''; this.storedText = null; this.savedText = null;
      this.screen = { w: 1024, h: 768 }; this.cursor = { x: 0, y: 0 }; this.mods = { shift: false, ctrl: false, alt: false };
      this.hover = 0; this.tip = null; this.errors = []; this.chat = [];
      const { lua, lauxlib, lualib } = this.f;
      this.L = lauxlib.luaL_newstate();
      lualib.luaL_openlibs(this.L);
      this.installNatives();
    }
    // ---- Lua plumbing ----
    str(s) { return this.f.to_luastring(String(s)); }
    run(code, name) {
      const { lua, lauxlib } = this.f, L = this.L;
      if (lauxlib.luaL_loadbuffer(L, this.str(code), null, this.str(name || '=chunk')) !== lua.LUA_OK) {
        const msg = this.f.to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); this.error('Lua syntax: ' + msg); return false;
      }
      if (lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
        const msg = this.f.to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); this.error('Lua: ' + msg); return false;
      }
      return true;
    }
    // runs an addon file the way the game does: called with (addon name, the addon's shared table)
    runAddonFile(src, file, addon) {
      const { lua, lauxlib } = this.f, L = this.L;
      if (lauxlib.luaL_loadbuffer(L, this.str(src), null, this.str('@' + file)) !== lua.LUA_OK) {
        const msg = this.f.to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); this.error(msg); return false;
      }
      lua.lua_pushstring(L, this.str(addon));
      lua.lua_getglobal(L, this.str('__ADDON_NS'));
      if (lua.lua_pcall(L, 2, 0, 0) !== lua.LUA_OK) {
        const msg = this.f.to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); this.error(msg); return false;
      }
      return true;
    }
    // calls a global Lua function with plain arguments; returns its first result
    call(name, ...args) {
      const { lua } = this.f, L = this.L;
      lua.lua_getglobal(L, this.str(name));
      args.forEach(a => this.push(a));
      if (lua.lua_pcall(L, args.length, 1, 0) !== lua.LUA_OK) {
        const msg = this.f.to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); this.error(msg); return undefined;
      }
      const v = this.get(-1); lua.lua_pop(L, 1); return v;
    }
    push(v) {
      const { lua } = this.f, L = this.L;
      if (v === undefined || v === null) lua.lua_pushnil(L);
      else if (typeof v === 'number') lua.lua_pushnumber(L, v);
      else if (typeof v === 'boolean') lua.lua_pushboolean(L, v);
      else lua.lua_pushstring(L, this.str(v));
    }
    get(i) {
      const { lua } = this.f, L = this.L, t = lua.lua_type(L, i);
      if (t === lua.LUA_TNUMBER) return lua.lua_tonumber(L, i);
      if (t === lua.LUA_TSTRING) return this.f.to_jsstring(lua.lua_tostring(L, i));
      if (t === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, i);
      return null;
    }
    error(msg) { this.errors.push(msg); if (this.o.onError) this.o.onError(msg); }
    installNatives() {
      const { lua } = this.f, L = this.L, self = this;
      lua.lua_newtable(L);
      const def = (name, fn) => {
        lua.lua_pushjsfunction(L, LL => {
          const n = lua.lua_gettop(LL), a = [];
          for (let i = 1; i <= n; i++) a.push(self.get(i));
          let r = fn.apply(self, a);
          if (r === undefined) return 0;
          if (!Array.isArray(r)) r = [r];
          r.forEach(v => self.push(v));
          return r.length;
        });
        lua.lua_setfield(L, -2, self.str(name));
      };
      const N = this.natives();
      Object.keys(N).forEach(k => def(k, N[k]));
      lua.lua_setglobal(L, this.str('__web'));
    }
    node(id) { return this.nodes.get(id); }
    touch() { this.dirty = true; }
    natives() {
      const H = this;
      const set = (id, k, v) => { const n = H.nodes.get(id); if (n) { n[k] = v; n.v++; H.dirty = true; } };
      return {
        create(id, kind, parent, layer, sub) {
          const n = new Node(H, id, kind, parent, layer, sub), p = H.nodes.get(parent);
          H.nodes.set(id, n);
          if (p) p.kids.push(n); else H.tops.add(n);
          H.dirty = true;
        },
        parent(id, p) {
          const n = H.nodes.get(id); if (!n) return;
          const from = H.nodes.get(n.parent), to = H.nodes.get(p);
          if (from) from.kids = from.kids.filter(q => q !== n); else H.tops.delete(n);
          if (to) to.kids.push(n); else H.tops.add(n);
          set(id, 'parent', p);
        },
        point(id, p, rel, rp, x, y) {
          const n = H.nodes.get(id); if (!n) return;
          n.points = n.points.filter(q => q.p !== p); n.points.push({ p, rel, rp, x, y }); n.v++; H.dirty = true;
        },
        clear(id) { set(id, 'points', []); },
        size(id, w, h) { const n = H.nodes.get(id); if (n) { n.w = w; n.h = h; n.v++; H.dirty = true; } },
        shown(id, v) { set(id, 'shown', v); },
        alpha(id, a) { set(id, 'alpha', a); },
        scale(id, s) { set(id, 'scale', s); },
        strata(id, s) { set(id, 'strata', s); },
        level(id, l) { set(id, 'level', l); },
        layer(id, l, s) { const n = H.nodes.get(id); if (n) { n.layer = l; n.sub = s; n.v++; H.dirty = true; } },
        mouse(id, v) { set(id, 'mouse', v); },
        wheel(id, v) { set(id, 'wheel', v); },
        keyboard(id, v) { set(id, 'keyboard', v); },
        keys(id, v) { set(id, 'keys', v); },
        propagate(id, v) { set(id, 'propagate', v); },
        drag(id, v) { set(id, 'drag', v); },
        clip(id, v) { set(id, 'clip', v); },
        tex(id, path) { const n = H.nodes.get(id); if (n) { n.tex = path; n.color = null; n.gradient = null; n.v++; H.dirty = true; } },
        color(id, r, g, b, a) { const n = H.nodes.get(id); if (n) { n.color = [r, g, b, a]; n.tex = ''; n.gradient = null; n.v++; H.dirty = true; } },
        vcolor(id, r, g, b, a) { const n = H.nodes.get(id); if (n) n.gradient = null; set(id, 'vcolor', [r, g, b, a]); },   // it takes the place of a gradient
        coords(id, l, r, t, b) { set(id, 'coords', [l, r, t, b]); },
        rot(id, r) { set(id, 'rot', r); },
        slice(id, l, t, r, b) { set(id, 'slice', [l, t, r, b]); },
        desat(id, v) { set(id, 'desat', v); },
        blend(id, m) { set(id, 'blend', m); },
        gradient(id, o, r1, g1, b1, a1, r2, g2, b2, a2) { set(id, 'gradient', [o, [r1, g1, b1, a1], [r2, g2, b2, a2]]); },
        font(id, path, size, flags) { set(id, 'font', { path, size, flags }); },
        text(id, t) { const n = H.nodes.get(id); if (n) { n.text = t; n.parsed = parseText(t); n.v++; H.dirty = true; } },
        tcolor(id, r, g, b, a) { set(id, 'tcolor', [r, g, b, a]); },
        justify(id, h, v) { const n = H.nodes.get(id); if (n) { n.jh = h; n.jv = v; n.v++; H.dirty = true; } },
        wrap(id, v) { set(id, 'wrap', v); },
        maxlines(id, v) { set(id, 'maxlines', v); },
        spacing(id, v) { set(id, 'spacing', v); },
        shadow(id, x, y, r, g, b, a) { set(id, 'shadow', [x, y, r, g, b, a]); },
        rect(id) {
          const n = H.nodes.get(id); if (!n) return [null];
          H.fresh();
          const r = n.rect; if (!r) return [null];
          const s = H.effScale(n);
          return [r.l / s, r.b / s, r.w / s, r.h / s];
        },
        strw(id) {
          const n = H.nodes.get(id); if (!n || !n.font) return [0, 0];
          const m = H.measureNode(n, n.w > 0 ? n.w : 0);
          return [m.w, m.h];
        },
        over(id) {
          const n = H.nodes.get(id); H.fresh(); if (!n || !n.rect) return false;
          const r = n.rect, c = H.cursor;
          return c.x >= r.l && c.x <= r.l + r.w && c.y >= r.b && c.y <= r.b + r.h;
        },
        cursor() { return [H.cursor.x, H.cursor.y]; },
        // which frame the mouse would reach at the middle of this one (for the checks: is a button covered?)
        topAt(id) {
          const n = H.nodes.get(id); H.layout(); if (!n || !n.rect) return 0;
          return H.hitTest(n.rect.l + n.rect.w / 2, n.rect.b + n.rect.h / 2);
        },
        mod(k) { return !!H.mods[k]; },
        combat() { return H.combat; },
        typing() { return !!H.typing; },   // a text box of the game has the keyboard (the checks set it)
        violation(t) { H.violations.push(t); },
        unhover(id) { if (H.hover === id) { H.hover = 0; H.dirty = true; } },
        now() { return H.o.now(); },
        epoch() { return Date.now() / 1000; },
        tip(owner, anchor, lines) {
          H.tip = owner ? { owner, anchor, lines: lines.split('\x1e').map(l => l.split('\x1f')) } : null;
          H.dirty = true;
        },
        sound(id) { if (H.o.sound) H.o.sound(id); },
        soundFile(p) { if (H.o.soundFile) H.o.soundFile(p); },
        chat(t) { H.chat.push(t); if (H.o.onChat) H.o.onChat(t); },
        err(t) { H.error(t); },
        page(what) { return (H.o.page || {})[what] || false; },
        tellPage(what, v) { if (H.o.onPage) H.o.onPage(what, v); },
        meta(field) { return (H.o.meta || {})[field] || null; },
      };
    }
    // ---- layout ----
    effScale(n) {
      if (n.scalePass === this.layoutPass && !this.dirty) return n._scale;
      const p = n.parent ? this.nodes.get(n.parent) : null;
      const s = (p ? this.effScale(p) : 1) * (n.scale || 1);
      if (!this.dirty) { n._scale = s; n.scalePass = this.layoutPass; }
      return s;
    }
    measureNode(n, wrapWidth) {
      const k = n.text + '\x00' + (n.font && n.font.path) + (n.font && n.font.size) + '\x00' + wrapWidth + (n.wrap ? 'w' : '') + (n.spacing || 0);
      if (n.mkey === k) return n.mval;
      const m = this.o.measure ? this.o.measure(n.parsed ? n.parsed.plain : '', n.font, n.wrap ? wrapWidth : 0)
        : { w: (n.parsed ? n.parsed.plain.length : 0) * n.font.size * 0.5, h: n.font.size * 1.15, lines: 1 };
      // SetSpacing adds to every line (the page draws line-height = size * 1.15 + spacing)
      if (n.spacing) m.h += (m.lines || 1) * n.spacing;
      n.mkey = k; n.mval = m; return m;
    }
    // Something changed since the last pass: everything worked out so far is out of date (each node notices by its pass
    // numbers). Asking for single rects (GetLeft, IsMouseOver) needs no more than this.
    fresh() {
      if (!this.dirty && this.laidOut) return;
      this.layoutPass++; this.dirty = false; this.laidOut = true;
    }
    // the objects on screen, in the order they were made: only shown branches of the tree are walked
    layout() {
      this.fresh();
      if (this.walkedPass === this.layoutPass) return;
      const out = [];
      const walk = n => {
        if (!n.shown || !n.vis) return;
        out.push(n);
        this.rectOf(n);
        const k = n.kids;
        for (let i = 0; i < k.length; i++) walk(k[i]);
      };
      this.tops.forEach(walk);
      out.sort((p, q) => p.id - q.id);
      this.visible = out; this.walkedPass = this.layoutPass;
    }
    // where one object sits; what it is anchored to is worked out first, hidden or not
    rectOf(n) {
      if (n.rectPass === this.layoutPass) return n._rect;
      if (n.busy) return null;   // anchored to itself in a circle
      n._rect = this.workOutRect(n); n.rectPass = this.layoutPass;
      return n._rect;
    }
    workOutRect(n) {
      if (n.kind === 'root') return { l: 0, b: 0, w: this.screen.w, h: this.screen.h };
      if (!n.points.length) return null;
      n.busy = true;
      const s = this.effScale(n);
      let L = null, R = null, CX = null, B = null, T = null, CY = null;
      for (const q of n.points) {
        const t = this.nodes.get(q.rel || n.parent) || this.nodes.get(1);
        const tr = t && this.rectOf(t); if (!tr) continue;
        const px = tr.l + FX[q.rp] * tr.w + q.x * s, py = tr.b + FY[q.rp] * tr.h + q.y * s;
        const fx = FX[q.p], fy = FY[q.p];
        if (fx === 0) L = px; else if (fx === 1) R = px; else CX = px;
        if (fy === 0) B = py; else if (fy === 1) T = py; else CY = py;
      }
      n.busy = false;
      let w = n.w >= 0 ? n.w * s : null, h = n.h >= 0 ? n.h * s : null;
      if (n.kind === 'font' && n.font && (w === null || h === null)) {
        const ww = L !== null && R !== null ? (R - L) / s : (w !== null ? w / s : 0);
        const m = this.measureNode(n, ww);
        if (w === null && !(L !== null && R !== null)) w = m.w * s;
        if (h === null && !(B !== null && T !== null)) h = m.h * s;
      }
      let l, b;
      if (L !== null && R !== null) { l = L; w = R - L; }
      else if (L !== null && CX !== null) { l = L; w = 2 * (CX - L); }
      else if (R !== null && CX !== null) { w = 2 * (R - CX); l = R - w; }
      else { w = w || 0; l = L !== null ? L : R !== null ? R - w : CX - w / 2; }
      if (B !== null && T !== null) { b = B; h = T - B; }
      else if (B !== null && CY !== null) { b = B; h = 2 * (CY - B); }
      else if (T !== null && CY !== null) { h = 2 * (T - CY); b = T - h; }
      else { h = h || 0; b = B !== null ? B : T !== null ? T - h : CY - h / 2; }
      if (!isFinite(l) || !isFinite(b)) return null;
      return { l, b, w: Math.max(0, w), h: Math.max(0, h) };
    }
    // visibility, alpha, clipping and drawing order of one object (its parents' come first)
    look(n) {
      if (n.lookPass === this.layoutPass) return n;
      n.lookPass = this.layoutPass;
      const p = n.parent ? this.nodes.get(n.parent) : null;
      if (p) this.look(p);
      const region = n.kind === 'tex' || n.kind === 'font';
      // HIGHLIGHT layer: only while the mouse is over its frame, like the game
      n._vis = (p ? p._vis : true) && n.shown && (!region || n.layer !== 5 || this.hover === n.parent);
      n._ealpha = (p ? p._ealpha : 1) * n.alpha;
      // SetClipsChildren: everything under a clipping frame is cut to its box (and to any clipping frame above it)
      n._clipr = p ? (p.clip && p.rect ? cut(p._clipr, p.rect) : p._clipr) : null;
      // strata: the frame's own or its parent's
      n._estrata = region ? (p ? p._estrata : 3) : (n.strata || (p ? p._estrata : 3) || 3);
      const f = region ? p : n;
      n._z = n._estrata * 1000000 + (f ? f.level : 0) * 200 + (region ? n.layer * 20 + (n.sub + 8) : 199);
      return n;
    }
    // ---- driving the addon ----
    boot(addon, files, savedNames, readFile) {
      this.addon = addon; this.savedNames = savedNames || [];
      if (!this.run(readFile('web/wow.lua'), '@web/wow.lua')) return false;
      this.run('__ADDON_NS = { page = WOW_WEB and __webPage or nil }', '=ns');
      const saved = this.o.storage && this.o.storage.get('saved:' + addon);
      this.storedText = saved || null;
      if (saved && this.call('__webLoadSaved', saved) !== true) this.keepUnreadable(saved);
      files.forEach(f => this.runAddonFile(readFile(addon + '/' + f.replace(/\\/g, '/')), f, addon));
      this.event('ADDON_LOADED', addon);
      this.event('PLAYER_LOGIN');
      this.event('PLAYER_ENTERING_WORLD', true, false);
      this.savedText = this.savedNames.length ? this.call('__webSave', this.savedNames.join(',')) : null;
      return this.errors.length === 0;
    }
    setSaveState(state) { if (state !== this.saveState) { this.saveState = state; if (this.o.onSave) this.o.onSave(state); } }
    putStored(key, text) { try { return this.o.storage.set(key, text) !== false; } catch (e) { return false; } }
    // a save that cannot be read must not be lost to the empty one that follows it
    keepUnreadable(text) {
      const base = 'saved:' + this.addon + ':unreadable', had = this.o.storage.get(base);
      this.backupKey = had && had !== text ? base + ':' + Date.now() : base;
      this.setSaveState(had === text || this.putStored(this.backupKey, text) ? 'unreadable' : 'locked');
    }
    // Another tab has saved since this one loaded or saved: its progress is newer, this tab must not write over it.
    // (null: the visitor cleared the page's data, nothing there to protect.)
    checkStored() {
      if (!this.o.storage || !this.addon || this.saveState === 'other' || this.saveState === 'locked') return;
      const now = this.o.storage.get('saved:' + this.addon);
      if (now && now !== this.storedText) this.setSaveState('other');
    }
    save() {
      if (!this.savedNames || !this.savedNames.length || !this.o.storage) return;
      this.checkStored();
      if (this.saveState === 'other' || this.saveState === 'locked') return;
      const s = this.call('__webSave', this.savedNames.join(','));
      if (typeof s !== 'string' || s === this.savedText) return;
      if (!this.putStored('saved:' + this.addon, s)) { this.setSaveState('failed'); return; }
      this.storedText = this.savedText = s;
      if (this.saveState === 'failed') this.setSaveState('');
    }
    event(name, ...args) { this.call('__webEvent', name, ...args); }
    tick(elapsed) { this.call('__webTick', elapsed); }
    script(id, name, a, b) { return this.call('__webScript', id, name, a, b); }
    resize(w, h) { this.screen = { w, h }; this.dirty = true; if (this.addon) { this.event('DISPLAY_SIZE_CHANGED'); this.event('UI_SCALE_CHANGED'); } }
    // the page is hidden or lost focus (true), or is back: the arcade pauses the open game
    setAway(v) { if (v !== this.away) { this.away = v; this.event(v ? 'ARCADE_PAGE_AWAY' : 'ARCADE_PAGE_BACK'); } }
    // combat, in the order of the game: the event comes just before the lockdown, and just after it ends
    setCombat(v) {
      if (v === this.combat) return;
      if (v) this.event('PLAYER_REGEN_DISABLED');
      this.combat = v;
      if (!v) this.event('PLAYER_REGEN_ENABLED');
    }
    // the frames that take the mouse at a point, topmost first
    hitTest(x, y) {
      this.layout();
      let best = null;
      for (const n of this.visible) {
        if (!n.mouse || !n.rect || n.kind === 'root') continue;
        const r = n.rect;
        const c = n.clipr;
        if (c && !(x >= c.l && x <= c.l + c.w && y >= c.b && y <= c.b + c.h)) continue;
        if (x >= r.l && x <= r.l + r.w && y >= r.b && y <= r.b + r.h && (!best || n.z > best.z || (n.z === best.z && n.id > best.id))) best = n;
      }
      return best ? best.id : 0;
    }
    keyTargets() {
      this.layout();
      return this.visible.filter(n => n.keyboard && n.keys).sort((a, b) => b.z - a.z || b.id - a.id);
    }
    // a key from the page, in the game's names (A, 1, SPACE, ESCAPE, LEFT ...)
    key(name, down) {
      const list = this.keyTargets();
      for (const n of list) {
        this.script(n.id, down ? 'OnKeyDown' : 'OnKeyUp', name);
        if (!n.propagate) return true;
      }
      return false;
    }
  }
  WowHost.parseText = parseText;
  if (typeof module !== 'undefined' && module.exports) module.exports = { WowHost, parseText };
  else root.WowHost = WowHost;
})(typeof window !== 'undefined' ? window : globalThis);
