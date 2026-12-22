// Plays Tap Tap DPS at every speed with a bot that presses each note on time (and holds casts to the end), sometimes
// late, sometimes letting go early. Checks: a perfect run deals exactly the rotation's damage, misses and interrupted
// casts cost damage, no Lua errors, no "nil" on screen. Also prints the rotation (what the chart is made of).
// Also: letting go at the end of each cast and pressing again for the next one is as good as holding through the chain;
// a pause in the middle of a held cast costs nothing and leaves no key stuck; Ctrl and Alt cannot be bound (a saved one
// falls back); two lanes held at once; Stop ends a song without a result or record; the picker's line is the highest best.
//   node tools/check-taptap.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local T = A.TapTapRules
function TROT()
  local c = { shadowBolt = 0, corruption = 0, baneOfAgony = 0, immolate = 0, lifeTap = 0 }
  for _, x in ipairs(T.rotation()) do c[x.key] = c[x.key] + 1 end
  local s = T.newSong(2)
  return string.format('casts: %d Shadow Bolt, %d Corruption, %d Agony, %d Immolate, %d Life Tap; perfect DPS %.0f; %d notes in %.0f s at Normal', c.shadowBolt, c.corruption, c.baneOfAgony, c.immolate, c.lifeTap, T.perfectDps(s), #s.notes, s.length)
end
-- mistakes: 0 = perfect, else the share of notes pressed late (good), missed, or let go early
function TPLAY(speed, mistakes)
  local g = A.games.taptap.obj
  g.speedIndex = speed
  g:play()
  local s = g.s
  local plan = {}
  for i, n in ipairs(s.notes) do
    local r = math.random()
    plan[i] = mistakes == 0 and 'ok' or (r < mistakes and 'miss' or r < mistakes * 2 and 'late' or r < mistakes * 3 and 'early' or 'ok')
  end
  local step = 1 / 120
  local guard = 0
  while not s.done and guard < 100000 do
    guard = guard + 1
    for i, n in ipairs(s.notes) do
      if n.t > s.t + 0.2 then break end
      local p = plan[i]
      local at = n.t + (p == 'late' and 0.1 or 0)
      -- a note chained to a held one starts by itself: no press
      if not n.botDown and n.judged and s.held[n.lane] == n then n.botDown = true end
      if not n.botDown and p ~= 'miss' and s.t >= at - step / 2 then n.botDown = true; g:press(n.lane) end
      if n.botDown and n.hold and not n.botUp then
        local upAt = n.t + n.len * (p == 'early' and 0.4 or 1) + step
        -- let go at the end, unless the next cast of the lane has chained on (then that one is held now)
        if s.t >= upAt then n.botUp = true; if s.held[n.lane] == n or not s.held[n.lane] then g:release(n.lane) end end
      end
    end
    g:OnUpdate(step)
  end
  return string.format('%.3f %.3f %d %d %d %d', s.damage, s.perfect, s.counts.perfect, s.counts.good, s.counts.miss, s.counts.interrupted)
end
`, '=tbot');
host.run('__ADDON_NS.open("taptap")');
console.log(host.call('TROT'));
let fail = '';
for (let sp = 1; sp <= 3 && !host.errors.length; sp++) {
  host.run('math.randomseed(' + sp + ')');
  const [dmg, perfect, p, g, m, i] = String(host.call('TPLAY', sp, 0)).split(' ').map(Number);
  if (Math.abs(dmg - perfect) > 0.01 || g + m + i > 0) fail += 'speed ' + sp + ': a perfect run dealt ' + dmg + ' of ' + perfect + ' (' + p + '/' + g + '/' + m + '/' + i + ')\n';
  const r = String(host.call('TPLAY', sp, 0.08)).split(' ').map(Number);
  if (!(r[0] < r[1] && r[4] + r[5] > 0)) fail += 'speed ' + sp + ': mistakes did not cost anything ' + r.join(' ') + '\n';
  console.log('speed ' + sp + ': perfect ' + Math.round(dmg / 120) + ' DPS; with mistakes ' + Math.round(r[0] / 120) + ' DPS (' + r[2] + ' perfect, ' + r[3] + ' good, ' + r[4] + ' miss, ' + r[5] + ' interrupted)');
}
// changing keys: through the real screen (Change keys, click a row, press a key), saved, swapped when taken, used in play
host.run(`
local g = __ADDON_NS.games.taptap.obj
g.s.done = true
function KEYSTATE() return table.concat(g.keys, ',') .. '|' .. (g.db.keys and table.concat(g.db.keys, ',') or 'none') .. '|' .. g.lanes[1].key:GetText() .. '|' .. g.tapBtn.label:GetText() end
function CLICK(b)
  local top = __web.topAt(b.__id)
  if top ~= b.__id then error('button covered by another frame: ' .. tostring(b.label and b.label:GetText() or b.__id), 2) end
  b:Click()
end
function KCLICK(w) if w == 'open' then CLICK(g.keysBtn) else CLICK(g.keysPanel.rows[tonumber(w)]) end end
function KSHOWN() return g.keysPanel:IsShown() and 'yes' or 'no' end
function KEYPLAY(key)
  g:play()
  local s = g.s
  local n
  for _, m in ipairs(s.notes) do if m.lane == 1 then n = m; break end end
  while s.t < n.t - 0.01 do g:OnUpdate(1 / 120) end
  for _, m in ipairs(s.notes) do if not m.judged and m.t < n.t - 0.2 then m.judged = 'miss' end end
  local used = g:OnKey(key)
  local r = (used and 'used' or 'unused') .. ' lane ' .. n.lane .. ' ' .. tostring(n.judged)
  g:OnKeyUp(key)
  s.done = true
  return r
end
`, '=tkeys');
const press = k => { host.key(k, true); host.key(k, false); };
let ks = '';
host.layout(); host.call('KCLICK', 'open'); host.layout(); host.call('KCLICK', '1');
press('Q');
ks = String(host.call('KEYSTATE'));
if (!ks.startsWith('Q,F,J,K,SPACE|Q,F,J,K,SPACE|Q|')) fail += 'binding Q to lane 1: ' + ks + '\n';
host.call('KCLICK', '5');
press('F');
ks = String(host.call('KEYSTATE'));
if (!ks.startsWith('Q,SPACE,J,K,F|') || !ks.endsWith('(F)')) fail += 'binding F (taken by lane 2) to Life Tap should swap: ' + ks + '\n';
host.call('KCLICK', '3');
press('ESCAPE');
ks = String(host.call('KEYSTATE'));
if (!ks.startsWith('Q,SPACE,J,K,F|')) fail += 'Escape should keep the key: ' + ks + '\n';
press('ESCAPE');
if (host.call('KSHOWN') !== 'no') fail += 'Escape should close the keys panel\n';
let r = String(host.call('KEYPLAY', 'Q'));
console.log('keys: ' + ks + '; first lane 1 note with Q: ' + r);
if (!/^used lane 1 (perfect|good)/.test(r)) fail += 'Q should play lane 1: ' + r + '\n';
r = String(host.call('KEYPLAY', 'D'));
if (!/^unused/.test(r)) fail += 'D should do nothing once moved: ' + r + '\n';
// saved: a new game object reads the keys back
host.run('local A = __ADDON_NS; local g2 = A.games.taptap.create(UIParent); KEYS2 = table.concat(g2.keys, ",")');
host.run('function K2() return KEYS2 end');
if (String(host.call('K2')) !== 'Q,SPACE,J,K,F') fail += 'keys not saved: ' + host.call('K2') + '\n';
host.run('local g = __ADDON_NS.games.taptap.obj; g:openKeys(); g.db.keys = nil; g:loadKeys(); g:closeKeys()');
if (!String(host.call('KEYSTATE')).startsWith('D,F,J,K,SPACE|none|D|Life Tap  (Space)')) fail += 'defaults: ' + host.call('KEYSTATE') + '\n';
host.run(`
local A = __ADDON_NS
local T = A.TapTapRules
-- a player who lets go 20 ms after each tail and presses again 40 ms later, where the next cast follows directly
function RELEASER(speed)
  local g = A.games.taptap.obj
  g.speedIndex = speed
  g:play()
  local s = g.s
  local acts, last = {}, {}
  for _, n in ipairs(s.notes) do
    local down = n.t
    if last[n.lane] and n.t < last[n.lane] + 0.06 then down = last[n.lane] + 0.06 end
    acts[#acts + 1] = { down, n.lane, true }
    acts[#acts + 1] = { n.t + n.len + 0.02, n.lane, false }
    last[n.lane] = n.t + n.len
  end
  table.sort(acts, function(a, b) return a[1] < b[1] end)
  local i = 1
  while not s.done do
    while acts[i] and acts[i][1] <= s.t do if acts[i][3] then g:press(acts[i][2]) else g:release(acts[i][2]) end; i = i + 1 end
    g:OnUpdate(1 / 240)
  end
  return string.format('%.1f %d %d %d %d', 100 * s.damage / s.perfect, s.counts.miss, s.counts.interrupted, s.counts.perfect + s.counts.good - #s.notes, s.maxCombo - #s.notes)
end
local function chain(s) for i, n in ipairs(s.notes) do local m = s.notes[i + 1]; if n.hold and m and m.hold and m.lane == n.lane and math.abs(m.t - n.t - n.len) < 0.01 then return n, m end end end
local function hold(g)   -- plays up to the first chain and holds its first cast
  g.speedIndex = 2; g:play()
  local s = g.s
  local n, m = chain(s)
  for _, x in ipairs(s.notes) do if x.t < n.t then x.judged = 'miss' end end
  while s.t < n.t do g:OnUpdate(1 / 120) end
  g:press(n.lane)
  return s, n, m
end
function TAKEBACK()
  local g = A.games.taptap.obj
  local s, n, m = hold(g)
  while s.t < m.t + 0.02 do g:OnUpdate(1 / 120) end
  if m.judged ~= 'perfect' then return 'the chain does not start by itself' end
  g:release(n.lane)
  local r = string.format('%s %d %d %d %d', tostring(m.judged), s.counts.perfect, s.combo, s.maxCombo, s.counts.interrupted)
  if r ~= 'nil 1 1 1 0' then return 'let go right after the chain started: ' .. r end
  if math.abs(s.damage - n.dmg) > 0.01 then return 'damage' end
  while s.t < m.t + 0.2 do g:OnUpdate(1 / 120) end
  return m.judged == 'miss' and 'ok' or 'never pressed again should be a miss'
end
function TPAUSE()
  local g = A.games.taptap.obj
  g.s = nil
  if g:IsLive() then return 'live before a song' end
  local s, n, m = hold(g)
  if g:IsLive() ~= true then return 'not live in a song' end
  while s.t < n.t + n.len * 0.3 do g:OnUpdate(1 / 120) end
  local before = s.damage
  for i = 1, 3 do g:OnPause() end
  g:release(n.lane)                       -- the key coming up late changes nothing
  while s.t < n.t + n.len + 0.2 do g:OnUpdate(1 / 120) end
  if s.counts.interrupted > 0 or math.abs(s.damage - before - n.dmg) > 0.01 then return 'the pause cost the cast' end
  if m.judged ~= 'miss' or s.held[n.lane] then return 'the next cast started with no key down' end
  -- taken up again after the pause: the chain goes on as if nothing had happened
  s, n, m = hold(g)
  while s.t < n.t + n.len * 0.3 do g:OnUpdate(1 / 120) end
  g:OnPause(); g:press(n.lane)
  while s.t < m.t + 0.2 do g:OnUpdate(1 / 120) end
  if m.judged ~= 'perfect' or s.held[n.lane] ~= m then return 'taking the cast up again does not chain' end
  s.done = true
  return g:IsLive() and 'live when over' or 'ok'
end
`, '=trelease');
for (let sp = 1; sp <= 3 && !host.errors.length; sp++) {
  const [pct, miss, inter, hits, combo] = String(host.call('RELEASER', sp)).split(' ').map(Number);
  console.log('speed ' + sp + ', letting go after every cast: ' + pct + '%, ' + miss + ' miss, ' + inter + ' interrupted');
  if (pct < 90 || miss || inter || hits || combo) fail += 'speed ' + sp + ': letting go after every cast: ' + [pct, miss, inter, hits, combo].join(' ') + '\n';
}
const tb = String(host.call('TAKEBACK'));
console.log('a chained cast let go at its start: ' + tb);
if (tb !== 'ok') fail += 'a chained cast let go at its start: ' + tb + '\n';
const tp = String(host.call('TPAUSE'));
console.log('paused in a held cast: ' + tp);
if (tp !== 'ok') fail += 'paused in a held cast: ' + tp + '\n';
host.run(`
local A = __ADDON_NS
local T = A.TapTapRules
function BESTLINE()
  local def, db = __ADDON_NS.games.taptap, __ADDON_NS.db('taptap')
  local keep, out = db.best, {}
  for _, b in ipairs({ { nil, 900, 25 }, { 300, 200, 100 }, { [3] = 1234.4 }, { 100, 100 }, {} }) do db.best = b; out[#out + 1] = def.bestLine() end
  db.best = nil; out[#out + 1] = def.bestLine()
  db.best = keep
  local r = table.concat(out, ' | ')
  return r == 'Best: 900 (Normal) | Best: 300 (Easy) | Best: 1,234 (Hard) | Best: 100 (Normal) | Play | Play' and 'ok' or r
end

function NOCTRL()
  local g = A.games.taptap.obj
  g.s = nil; g.db.keys = nil; g:loadKeys(); g:openKeys(); g:startBinding(2)
  for _, k in ipairs({ 'LCTRL', 'RCTRL', 'LALT', 'RALT' }) do
    if not g:OnKey(k) or g.keys[2] ~= 'F' or g.db.keys then return k .. ' was bound' end
    if g.binding ~= 2 or not g.keysPanel.msg:GetText():match('Ctrl and Alt') then return 'no message, or no longer waiting for a key' end
  end
  g:OnKey('LSHIFT')
  if g.keys[2] ~= 'LSHIFT' or g.keysPanel.msg:GetText() ~= '' then return 'Shift is not bound after it' end
  -- saved by an older version
  local function saved(...) g.db.keys = { ... }; g:loadKeys(); return table.concat(g.keys, ',') end
  local a, b = saved('LCTRL', 'F', 'J', 'K', 'SPACE'), saved('LALT', 'D', 'LSHIFT', 'RCTRL', 'Q')
  local c = saved('Q', 'SPACE', 'J', 'K', 'F')
  g.db.keys = nil; g:loadKeys(); g:closeKeys()
  if a ~= 'D,F,J,K,SPACE' then return 'a saved Ctrl: ' .. a end
  if b ~= 'F,D,LSHIFT,K,Q' then return 'saved Alt and Ctrl, D on lane 2: ' .. b end
  return c == 'Q,SPACE,J,K,F' and 'ok' or 'good saved keys changed: ' .. c
end
function STOP()
  local g = A.games.taptap.obj
  g.db.best = { 1, 1, 1 }; g.speedIndex = 2; g:play()
  local s = g.s
  while s.t < 12 do for _, n in ipairs(s.notes) do if not n.judged and math.abs(n.t - s.t) < 0.02 then g:press(n.lane) end end; g:OnUpdate(1 / 60) end
  if s.damage / T.FIGHT < 2 or not next(g.used) then return 'the test song went wrong' end
  g:Stop()
  if g:IsLive() or g.s then return 'still on' end
  if g.db.best[2] ~= 1 then return 'a stopped song was recorded' end
  if next(g.used) or not g.start:IsShown() or g.start.label:GetText() ~= 'Play' or not g.keysBtn:IsEnabled() or not g.speedBtns[1]:IsEnabled() then return 'not back at the start screen' end
  for _, p in ipairs(g.pop.list) do if p.on then return 'a text is left on the board' end end
  for _, l in ipairs(g.lanes) do g:release(l.lane) end
  g:Stop(); g:OnUpdate(0.05)
  g:play(); if not g:IsLive() or g.s.t ~= 0 or next(g.s.held) then return 'the next song does not start fresh' end
  g.s.done = true; local d = g.s; g:Stop()
  return g.s == d and 'ok' or 'Stop throws a finished result away'
end
-- two casts held in two lanes with two fingers: press A, press B, let go A, let go B
function TWOLANES()
  local g = A.games.taptap.obj
  g.speedIndex = 1; g:play()
  local s = g.s
  local function note(lane, t) return { key = T.LANES[lane], lane = lane, t = t, len = 1, dmg = 100, hold = true } end
  s.notes = { note(1, 0.5), note(4, 1), note(1, 3), note(4, 3.5) }
  s.length = 9
  local function down(l) local b = g.lanes[l]; b:GetScript('OnMouseDown')(b, 'LeftButton') end
  local function up(l) local b = g.lanes[l]; b:GetScript('OnMouseUp')(b, 'LeftButton') end
  local function to(t) while s.t < t do g:OnUpdate(1 / 120) end end
  to(0.5); down(1); to(1); down(4); to(1.49); up(1); to(1.7)
  if s.held[4] ~= s.notes[2] or s.held[1] or s.counts.interrupted > 0 or s.damage ~= 100 then return 'letting go of lane 1 touched lane 4' end
  to(1.99); up(4); to(2.5)
  if s.damage ~= 200 or s.counts.interrupted > 0 then return 'lane 4 was not cast' end
  to(3); down(1); to(3.5); down(4); to(3.6); up(4); to(4.2); up(1)
  if s.counts.interrupted ~= 1 or s.damage ~= 300 then return 'the lanes get mixed up' end
  s.done = true
  return 'ok'
end
`, '=tround');
{ const r = String(host.call('BESTLINE')); console.log('line in the picker: ' + r); if (r !== 'ok') fail += 'line in the picker: ' + r + '\n'; }
{ const r = String(host.call('NOCTRL')); console.log('Ctrl and Alt: ' + r); if (r !== 'ok') fail += 'Ctrl and Alt: ' + r + '\n'; }
{ const r = String(host.call('STOP')); console.log('Stop: ' + r); if (r !== 'ok') fail += 'Stop: ' + r + '\n'; }
{ const r = String(host.call('TWOLANES')); console.log('two lanes at once: ' + r); if (r !== 'ok') fail += 'two lanes at once: ' + r + '\n'; }
// how much of a texture is seen: the alpha of its colour, of its tint and its own
const strength = id => { const n = host.node(id); host.layout(); return n.vis ? (n.color ? n.color[3] : 1) * (n.vcolor ? n.vcolor[3] : 1) * n.ealpha : 0; };
host.run("function LFLASH(i) return __ADDON_NS.games.taptap.obj.lanes[i].flash.__id end; function LPRESS() local g = __ADDON_NS.games.taptap.obj; g:play(); for i = 1, 10 do g:OnUpdate(0.05) end; g:OnKey('D'); g:OnUpdate(0.01) end; function LWAIT() __ADDON_NS.games.taptap.obj:OnUpdate(0.2) end");
host.run('__ADDON_NS.open("taptap")'); host.advance(0.5); host.run('LPRESS()');      // (the board fades in first)
{
  const lit = [1, 2].map(i => strength(host.call('LFLASH', i))); host.run('LWAIT()'); const off = strength(host.call('LFLASH', 1));
  console.log('lane 1 pressed: lights up ' + lit[0].toFixed(2) + ' (lane 2: ' + lit[1].toFixed(2) + '), later ' + off.toFixed(2));
  if (!(lit[0] > 0.15 && lit[0] < 0.5) || lit[1] || off) fail += 'the lane does not light up on a press: ' + lit.join(' ') + ', later ' + off + '\n';
}
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
