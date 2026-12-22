// Plays DoT Juggler rounds with a simple bot (refresh whatever runs out soonest, Life Tap when low) through the game's
// own cast function, frame by frame. Fails on Lua errors, "nil" and raw long decimals on screen (timers show one
// decimal on purpose, so "15.0" is fine here); reports the DPS.
// Also: a pause blocks nothing afterwards; IsLive; Stop; Bane of Agony's ticks build up to the same total; the tooltips
// say what the round does (Life Tap's one number, not the game's text for another level); times come from the data.
//   node tools/check-juggler.js [rounds=10]
const { boot } = require('./host.js');
const ROUNDS = +process.argv[2] || 10;
const host = boot();
host.run(`
local A = __ADDON_NS
local J = A.JugglerRules
function JBOT()
  local g = A.games.juggler.obj
  local s = g.s
  if not s or s.over or not J.ready(s) then return end
  if s.mana < 450 and s.health > A.CHARACTER.tapHealth then g:castOn('lifeTap'); return end
  local best, bestLeft, bestSlot
  for _, d in ipairs(s.dummies) do
    if d.alive and d.hp > 400 then
      for _, key in ipairs(J.SPELLS) do
        local dot = d.dots[key]
        local left = dot and (dot.ends - s.t) or -1
        if left < A.CAST[key].every * 0.9 and (not bestLeft or left < bestLeft) and s.mana >= A.CAST[key].cost then best, bestLeft, bestSlot = key, left, d.slot end
      end
    end
  end
  if best then g:castOn(best, bestSlot) end
end
function JRESULT() local s = A.games.juggler.obj.s; return string.format('%.0f %.0f %d %d %d %d', J.dps(s), s.damage, s.kills, s.clipped, s.fell, s.taps) end
`, '=jbot');
host.run('__ADDON_NS.open("juggler")');
const bad = new Set(), out = [];
for (let r = 0; r < ROUNDS && !host.errors.length; r++) {
  host.run('math.randomseed(' + (500 + r) + '); __ADDON_NS.games.juggler.obj:start()');
  for (let t = 0; t < 92 && !host.errors.length; t += 0.1) {
    host.run('JBOT()');
    host.advance(0.1, 0.05);
    if (Math.round(t * 10) % 25 === 0) for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && (/\d\.\d{4,}/.test(n.parsed.plain) || /\bnil\b/.test(n.parsed.plain))) bad.add(n.parsed.plain);
  }
  out.push(host.call('JRESULT').split(' ').map(Number));
}
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
const avg = i => out.reduce((a, r) => a + r[i], 0) / out.length;
console.log(out.length + ' rounds: bot DPS ' + avg(0).toFixed(0) + ' (damage ' + avg(1).toFixed(0) + ', destroyed ' + avg(2).toFixed(1) +
  ', clipped ticks ' + avg(3).toFixed(1) + ', fell off ' + avg(4).toFixed(1) + ', Life Taps ' + avg(5).toFixed(1) + ')');
if (bad.size) { console.log('FAIL: text the game would not show:\n  ' + [...bad].slice(0, 10).join('\n  ')); process.exit(1); }
host.run(`
local A = __ADDON_NS
function LIVE()
  local g = A.games.juggler.obj
  g.s = nil
  if g:IsLive() then return 'live before the start' end
  g:start()
  for i = 1, 10 do g:OnUpdate(0.05) end
  if g:IsLive() ~= true then return 'not live while playing' end
  g:OnPause()
  local casts = g.s.casts
  g:castOn('baneOfAgony', 1)
  if g.s.casts ~= casts + 1 then return 'the first cast after a pause does nothing' end
  g.s.over = true
  return g:IsLive() and 'live when over' or 'ok'
end
`, '=jlive');
host.run(`
local A = __ADDON_NS
local J = A.JugglerRules
-- one Bane of Agony left alone on a dummy: what each tick deals
function AGONY()
  local s = J.new(1)
  J.update(s, 0.05)
  s.dummies[1].hp, s.dummies[1].maxHp = 1e6, 1e6
  J.cast(s, 'baneOfAgony', 1)
  local out, sum, want = {}, 0, {}
  for _ = 1, 500 do J.update(s, 0.05); for _, e in ipairs(s.events) do if e.kind == 'tick' then out[#out + 1] = string.format('%.0f', e.amount); sum = sum + e.amount end end; s.events = {} end
  local c, r = A.CAST.baneOfAgony, A.SPELLS.baneOfAgony.ramp
  for k = 1, c.ticks do want[k] = string.format('%.0f', c.tick * (r and r[k] or 0)) end
  return table.concat(out, ' ') .. ' | ' .. (table.concat(out, ' ') == table.concat(want, ' ') and '' or 'instead of ' .. table.concat(want, ' ') .. ', ') .. (math.abs(sum - c.tick * c.ticks) < 0.01 and math.abs(s.damage - sum) < 0.01 and 'full' or 'NOT the full damage: ' .. sum)
end
function TIPS()
  local g, out, old = A.games.juggler.obj, {}, A.Kit.showTip
  A.Kit.showTip = function(_, lines) local t = {}; for _, l in ipairs(lines) do t[#t + 1] = l[1] end; out[#out + 1] = table.concat(t, ' / ') end
  g:spellTip(g.f, 'lifeTap'); g:spellTip(g.f, 'baneOfAgony'); g:spellTip(g.f, 'corruption')
  A.Kit.showTip = old
  local K, ch, b, c, bad = A.Kit, A.CHARACTER, A.CAST.baneOfAgony, A.CAST.corruption, ''
  local r = b.ramp or { 0 }
  local function has(i, what) if not out[i]:find(what, 1, true) then bad = bad .. '\\n"' .. what .. '" is not in: ' .. out[i] end end
  has(1, '+' .. ch.tapMana .. ' mana for ' .. ch.tapHealth .. ' health')
  if out[1]:find('Converts') then bad = bad .. '\\nLife Tap has two different numbers: ' .. out[1] end
  has(2, K.num(b.tick * r[1]) .. ' damage at first, ' .. K.num(b.tick * r[#r]) .. ' at the end, every ' .. b.every .. ' s for ' .. b.duration .. ' s (' .. K.num(b.tick * b.ticks) .. ' in all)')
  has(3, K.dec(c.tick, 1) .. ' damage every ' .. c.every .. ' s for ' .. c.duration .. ' s (' .. K.num(c.tick * c.ticks) .. ' in all)')
  return bad
end

-- spells queued in the last moments of a cast: with mana for one only, with mana for both, and for a dummy that dies
function QUEUE()
  local g, out = A.games.juggler.obj, {}
  local im, co = A.CAST.immolate, A.CAST.corruption
  local function try(mana, kill)
    g:start()
    g:OnUpdate(0.05)
    local s = g.s
    s.mana = im.cost + mana
    g:castOn('immolate', 1)
    while J.busyLeft(s) > 0.3 do g:OnUpdate(0.05) end
    g.msg:SetText('')
    g:castOn('corruption', kill and 2 or 1)
    local queued = s.queued ~= nil
    if kill then s.dummies[2].alive = false; s.dummies[2].at = nil end
    local n = s.casts
    for i = 1, 8 do g:OnUpdate(0.05) end
    return (queued and 'queued' or 'refused') .. ' ' .. (s.casts > n and 'cast' or 'not cast') .. ' "' .. (g.msg:GetText() or '') .. '"'
  end
  g:start()
  while not g.s.dummies[2].alive and g.s.t < 60 do g:OnUpdate(0.05) end
  return table.concat({ try(co.cost - 20), try(co.cost + 5), try(5000, true) }, ' | ')
end
function STOP()
  local g = A.games.juggler.obj
  if not g.Stop then return 'no Stop' end
  g:start()
  for i = 1, 100 do g:OnUpdate(0.05) end
  g.s.damage = 1e7
  local best, plays = g.db.best, g.db.plays
  g:Stop()
  if g:IsLive() then return 'still live' end
  if g.db.best ~= best or g.db.plays ~= plays then return 'the stopped round was recorded' end
  if not g.overlay:IsShown() or g.overlay.title:GetText() ~= 'DoT Juggler' or g.overlay.go.label:GetText() ~= 'Start' then return 'not the start screen: ' .. g.overlay.title:GetText() end
  g:OnUpdate(0.05); g:castOn('baneOfAgony', 1); g:Stop()
  g:start()
  return g:IsLive() and g.s.t == 0 and g.s.damage == 0 and 'ok' or 'no new round'
end
`, '=jnew');
let fail = '';
const agony = String(host.call('AGONY'));
console.log('Bane of Agony, tick by tick: ' + agony);
if (!/\| full$/.test(agony)) fail += 'Bane of Agony: ' + agony + '\n';
const tips = String(host.call('TIPS'));
if (tips) fail += 'tooltips:' + tips + '\n';
// the texts follow the data: the game file again, with another global cooldown and cast time
{
  const h = boot({ quiet: true });
  h.run(require('fs').readFileSync(require('path').join(__dirname, '..', 'WarlockArcade', 'Games', 'Juggler.lua'), 'utf8').replace('local ADDON, A = ...', 'local ADDON, A = "x", __ADDON_NS; A.CAST.immolate.cast = 1.7; A.CHARACTER.gcd = 1.4; A.RegisterGame = function(d) A.JHELP = table.concat(d.help, " ") end'), '=again');
  h.run('function H2() return __ADDON_NS.JHELP end');
  if (h.errors.length || !/Immolate takes 1\.7 s, .*1\.4 s global cooldown/.test(h.call('H2'))) fail += 'the help does not follow the data: ' + (h.errors[0] || h.call('H2')) + '\n';
}
const queue = String(host.call('QUEUE'));
console.log('queued spells: ' + queue);
if (queue !== 'refused not cast "Not enough mana - Life Tap!" | queued cast "" | queued not cast "No target there"') fail += 'queued spells: ' + queue + '\n';
const stop = String(host.call('STOP'));
console.log('stop: ' + stop);
if (stop !== 'ok') fail += 'stop: ' + stop + '\n';
const live = String(host.call('LIVE'));
console.log('live and paused: ' + live);
if (live !== 'ok') fail += 'live and paused: ' + live + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
