// Plays Warlock Ware with a bot that answers right most of the time, through the game's own handlers, frame by frame.
// Fails on Lua errors and "nil" on screen; checks that every micro-game can be won and lost.
// Also: every round of every micro-game can be won by a person, however fast it gets (many seeds, 0 to 200 cleared);
// the best is kept after every one cleared, and "new best!" is right at the end; IsLive; Stop.
// A Space still mashed when the last life goes does not start a new run at once. After a wrong click the right answer is
// shown. "Pick it!" never has a channel among the answers to "instant", "cast time" and "damage over time".
//   node tools/check-ware.js [games=8]
const { boot } = require('./host.js');
const GAMES = +process.argv[2] || 8;
const host = boot();
host.run(`
local A = __ADDON_NS
local G = A.WareGame
SEEN = {}
-- the right move in each micro-game (or a wrong one, 15% of the time)
function WBOT()
  local g = A.games.ware.obj
  if g.overlay:IsShown() then g.overlay.go:Click(); return 'start' end
  local m = g.m
  if g.phase ~= 'play' or not m or m.result then return '' end
  -- a new round of a micro-game: forget the last one, decide once whether to get it wrong
  if m ~= BOT_M or m.t < (BOT_T or 0) then m.botDone = nil; m.botWrong = math.random() < 0.15 end
  BOT_M, BOT_T = m, m.t
  if m.botDone then return '' end
  local k = m.def.key
  local wrong = m.botWrong
  if k == 'tap' then for _, b in ipairs(m.parts) do if (b.key == 'lifeTap') ~= wrong then b:Click(); m.botDone = true; break end end
  elseif k == 'queue' then if m.cast - m.t <= 0.3 or wrong then g:OnKey('SPACE'); m.botDone = true end
  elseif k == 'proc' then if m.shown and m.btn:IsShown() then if not wrong then m.btn:Click() end; m.botDone = true end
  elseif k == 'refresh' then for _, b in ipairs(m.parts) do if (b == m.low) ~= wrong then b:Click(); m.botDone = true; break end end
  elseif k == 'pick' then
    for _, b in ipairs(m.parts) do
      local right = m.q.ok and m.q.ok(b.key) or (not m.q.ok and b.key == m.answer)
      if right ~= wrong then b:Click(); m.botDone = true; break end
    end
  elseif k == 'drain' then if not wrong then m.btn:Click() end
  elseif k == 'bomb' then g:OnKey(m.safe == 1 and (wrong and 'RIGHT' or 'LEFT') or (wrong and 'LEFT' or 'RIGHT')); m.botDone = true
  end
  return k
end
function WRESULT() local g = A.games.ware.obj; for k, m in pairs(g.micros) do SEEN[k] = true end; return g.cleared .. ' ' .. (g.phase or '') end
function WSEEN() local n = 0; for _ in pairs(SEEN) do n = n + 1 end; return n .. '/' .. #G.ORDER end
`, '=wbot');
host.run('__ADDON_NS.open("ware")');
const scores = [], bad = new Set();
for (let i = 0; i < GAMES && !host.errors.length; i++) {
  host.run('math.randomseed(' + (100 + i) + ')');
  host.call('WBOT');
  for (let t = 0; t < 400 && !host.errors.length; t += 0.05) {
    host.call('WBOT'); host.advance(0.05, 0.05);
    if (Math.round(t * 20) % 40 === 0) for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) bad.add(n.parsed.plain);
    if (String(host.call('WRESULT')).endsWith('over')) break;
  }
  scores.push(+String(host.call('WRESULT')).split(' ')[0]);
}
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (bad.size) { console.log('FAIL: text the game would not show:\n  ' + [...bad].join('\n  ')); process.exit(1); }
console.log(scores.length + ' games, bot (85% right) cleared ' + (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) + ' on average; micro-games seen ' + host.call('WSEEN'));
let fail = '';
host.run(`
local A = __ADDON_NS
local G = A.WareGame
-- one round of a micro-game at the speed after so many cleared, left alone: how long there is to win it
-- (seconds from the moment you can know what to do to the last moment it still counts), and what it asks for
function WTIME(key, cleared, seed)
  local g = A.games.ware.obj
  math.randomseed(seed)
  g:start()
  g.speed = 1.15 ^ math.floor(cleared / 4)
  g.bag = { key }
  g:nextMicro()
  local m = g.m
  local n = 0
  while g.phase == 'ready' do n = n + 1; if n > 999 then error('never starts') end; g:OnUpdate(1 / 200) end
  local first, last, open, dt = nil, nil, 0, 1 / 200
  while g.phase == 'play' do
    local can = not m.result
    if key == 'proc' then can = can and m.shown and m.btn:IsShown()
    elseif key == 'queue' then can = can and m.cast - m.t <= m.window end
    if can then first = first or m.t; last = m.t; open = open + dt end
    g:OnUpdate(dt)
  end
  return open, first or 99, m
end
-- the least a person needs, for each: see it, decide, move and click
local LEAST = { tap = 1.1, queue = 0.12, proc = 0.6, refresh = 0.85, pick = 1.5, drain = 1.4, bomb = 0.9 }
function WFAIR()
  local out = {}
  for _, key in ipairs(G.ORDER) do
    local least, worst
    for cleared = 0, 200, 4 do
      for seed = 1, (key == 'proc' or key == 'refresh' or key == 'pick') and 12 or 2 do
        local open, first, m = WTIME(key, cleared, seed * 31 + cleared)
        local why
        if open < LEAST[key] then why = string.format('only %.2f s', open)
        elseif key == 'queue' and first < 0.35 then why = 'the green part comes too early'
        elseif key == 'drain' and m.need / (open - 0.25) > 6.5 then why = m.need .. ' clicks in ' .. string.format('%.2f', open) .. ' s'
        elseif key == 'pick' then
          local good = 0
          for _, b in ipairs(m.parts) do if m.q.ok and m.q.ok(b.key) or (not m.q.ok and b.key == m.answer) then good = good + 1 end end
          if good ~= 1 then why = good .. ' right answers' end
          if m.q.text:find('instant') or m.q.text:find('cast time') or m.q.text:find('over time') then
            for _, b in ipairs(m.parts) do if A.SPELLS[b.key].kind == 'channel' then why = A.SPELLS[b.key].name .. ' at "' .. m.q.text .. '"' end end
          end
          if m.q.best and not m.q.text:find('mana') and not m.q.text:find('ticks included') then why = '"' .. m.q.text .. '" does not say that ticks count' end
        end
        if why and not worst then worst = key .. ' at ' .. cleared .. ' cleared: ' .. why end
        if not least or open < least then least = open end
      end
    end
    out[#out + 1] = worst and ('BAD ' .. worst) or string.format('%s %.2f', key, least)
  end
  return table.concat(out, ', ')
end
-- and a person's reaction wins them all through the game's own buttons and keys: 0.45 s to see and decide (0.8 s to read
-- a question or find an icon), 6 clicks a second
function WHUMAN()
  local g = A.games.ware.obj
  local WAIT = { tap = 0.8, refresh = 0.8, pick = 1.2, bomb = 0.6, proc = 0.5, drain = 0.3 }
  for _, key in ipairs(G.ORDER) do for cleared = 0, 200, 20 do for seed = 1, 4 do
    g:start()
    g.speed = 1.15 ^ math.floor(cleared / 4)
    math.randomseed(seed + cleared)
    g.bag = { key }; g:nextMicro()
    while g.phase == 'ready' do g:OnUpdate(1 / 30) end
    local m, seen, clicked = g.m, nil, 0
    while g.phase == 'play' do
      if key ~= 'proc' or m.shown then seen = seen or m.t end
      local t = seen and m.t - seen or -1
      if key == 'queue' then if m.t >= m.cast - 0.2 then g:OnKey('SPACE') end
      elseif t >= WAIT[key] then
        if key == 'tap' then for _, b in ipairs(m.parts) do if b.key == 'lifeTap' then b:Click(); break end end
        elseif key == 'proc' then m.btn:Click()
        elseif key == 'refresh' then m.low:Click()
        elseif key == 'pick' then for _, b in ipairs(m.parts) do if m.q.ok and m.q.ok(b.key) or (not m.q.ok and b.key == m.answer) then b:Click(); break end end
        elseif key == 'bomb' then g:OnKey(m.safe == 1 and 'LEFT' or 'RIGHT')
        elseif key == 'drain' and (t - WAIT.drain) * 6 >= clicked then clicked = clicked + 1; m.btn:Click() end
      end
      g:OnUpdate(1 / 30)
    end
    if m.result ~= 'win' then return key .. ' at ' .. cleared .. ' cleared was lost' end
  end end end
  return 'ok'
end
function WBEST()
  local g = A.games.ware.obj
  g.phase = nil
  if g:IsLive() then return 'live before the start' end
  local function run(n)
    g:start()
    for i = 1, n do g:finish(true); if (g.db.best or 0) < i then return 'cleared ' .. i .. ', best kept: ' .. tostring(g.db.best) end end
    if g:IsLive() ~= true then return 'not live while playing' end
    g.lifeLeft = 1; g:finish(false); g:OnUpdate(1)
    if g.phase ~= 'over' or g:IsLive() then return 'not over' end
    return g.overlay.body:GetText():find('new best', 1, true) and 'new' or 'old'
  end
  g.db.best = nil
  local a, b, c = run(3), run(3), run(5)
  if a .. b .. c ~= 'newoldnew' then return a .. ', ' .. b .. ', ' .. c end
  return g.db.best == 5 and 'ok' or 'best ' .. tostring(g.db.best)
end
`, '=wfair');
const fair = String(host.call('WFAIR'));
console.log('least time to win, 0 to 200 cleared: ' + fair);
if (/BAD/.test(fair) || host.errors.length) fail += 'rounds that cannot be won: ' + fair + '\n';
const human = String(host.call('WHUMAN'));
console.log('a player with a normal reaction: ' + human);
if (human !== 'ok') fail += 'a player with a normal reaction: ' + human + '\n';
host.run(`
local A = __ADDON_NS
local G = A.WareGame
function WSTOP()
  local g = A.games.ware.obj
  if not g.Stop then return 'no Stop' end
  g.db.best = 2
  for _, phase in ipairs({ 'ready', 'play', 'result' }) do
    g:start()
    for i = 1, 3 do g:finish(true) end
    g:nextMicro()
    local n = 0
    while g.phase ~= phase do n = n + 1; if n > 2000 then return 'never ' .. phase end; g:OnUpdate(1 / 30) end
    g:Stop()
    if g:IsLive() then return 'still live (' .. phase .. ')' end
    if g.db.best ~= 3 then return 'the best of the run is gone' end
    if not g.overlay:IsShown() or g.overlay.title:GetText() ~= 'Warlock Ware' or g.overlay.go.label:GetText() ~= 'Start' then return 'not the start screen (' .. phase .. ')' end
    for _, m in pairs(g.micros) do if m.f:IsShown() then return 'a micro-game is still there (' .. phase .. ')' end end
    if g.big:IsShown() or g.line:GetText() ~= '' then return 'text left over (' .. phase .. ')' end
    g:OnUpdate(0.05); g:Stop()
  end
  g:OnKey('SPACE')
  return g:IsLive() and g.cleared == 0 and g.lifeLeft == 4 and 'ok' or 'no new run'
end
-- the last life goes at "Queue it!" while Space is pressed ten times a second
function WMASH()
  local g = A.games.ware.obj
  g:start()
  g.lifeLeft = 1; g.bag = { 'queue' }; g:nextMicro()
  local t = 0
  for i = 1, 300 do
    g:OnUpdate(0.05)
    if i % 2 == 0 then g:OnKey('SPACE') end
    if g.phase == 'over' then t = t + 0.05 elseif t > 0 then return string.format('a new run %.2f s after the end', t) end
    if t > 0.5 then break end
  end
  if t == 0 then return 'never over, or a new run at once' end
  for i = 1, 5 do g:OnUpdate(0.05) end
  g:OnKey('SPACE')
  return g:IsLive() and 'ok' or 'Space does not start a new run later either'
end
-- wrong clicks: what the line says, and that there is time to read it even at high speed
function WWRONG()
  local g = A.games.ware.obj
  for _, key in ipairs({ 'tap', 'refresh', 'pick' }) do for seed = 1, 8 do
    math.randomseed(seed)
    g:start()
    g.speed = 6
    g.bag = { key }; g:nextMicro()
    while g.phase == 'ready' do g:OnUpdate(1 / 30) end
    g:OnUpdate(1 / 30)
    local m, bad, right = g.m, nil, nil
    for _, b in ipairs(m.parts) do
      local ok = key == 'tap' and b.key == 'lifeTap' or key == 'refresh' and b == m.low or key == 'pick' and (m.q.ok and m.q.ok(b.key) or (not m.q.ok and b.key == m.answer))
      if ok then right = b else bad = b end
    end
    bad:Click()
    g:OnUpdate(1 / 30)
    local want = key == 'tap' and 'That was ' .. A.SPELLS[bad.key].name .. ', not Life Tap' or 'It was ' .. A.SPELLS[right.key].name
    if g.phase ~= 'result' or g.line:GetText() ~= want then return key .. ' says "' .. g.line:GetText() .. '", not "' .. want .. '"' end
    g:OnUpdate(0.9)
    if g.phase ~= 'result' then return key .. ': gone before anyone can read it' end
  end end
  g:start(); g.bag = { 'bomb' }; g:nextMicro()
  while g.phase == 'ready' do g:OnUpdate(1 / 30) end
  local t, n = g.line:GetText(), 0
  for w in t:gmatch('%a+') do if w == 'raid' then n = n + 1 end end
  return n == 0 and t:find('red circle', 1, true) and 'ok' or 'Living Bomb! says: ' .. t
end
function WONE() local g = A.games.ware.obj; g:start(); g:finish(true); g.lifeLeft = 1; g:finish(false); g:OnUpdate(2); return g.overlay.body:GetText() end
`, '=wnew');
for (const [what, f] of [['stop', 'WSTOP'], ['Space mashed at the end', 'WMASH'], ['after a wrong click', 'WWRONG']]) {
  const r = String(host.call(f));
  console.log(what + ': ' + r);
  if (r !== 'ok') fail += what + ': ' + r + '\n';
}
const one = String(host.call('WONE'));
if (!/1 micro-game cleared/.test(one)) fail += 'one cleared: ' + one + '\n';
const wb = String(host.call('WBEST'));
console.log('best kept: ' + wb);
if (wb !== 'ok') fail += 'best kept: ' + wb + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
