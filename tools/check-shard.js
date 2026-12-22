// Plays Shard & Mult start to finish many times, through the game's own buttons (Button:Click runs the same OnClick as
// the mouse), with a simple bot: best poker hand it can see, discards the rest, buys what it can afford.
// Fails on any Lua error, on a number printed the Lua 5.3 way ("3.0", which the game would never show) and on broken
// rules (cards that vanish, gold below zero). Prints how far the bot gets, as a rough balance check.
// First the things a player decides: cards score in the order they were clicked (numbers on the cards; Nightfall works
// with Corruption first and in no other order), a talent moves left and right and the order counts, "New run" with the
// cash-out open or in the middle of a hand starts clean, a win counts once.
//   node tools/check-shard.js [runs=40]
const { boot } = require('./host.js');
const RUNS = +process.argv[2] || 40;

const DRIVER = `
local A = __ADDON_NS
local R, K = A.ShardRules, A.Kit
BOT = {}
-- a click the way the mouse does it: fails if another frame covers the middle of the button
function CLICK(b)
  local top = __web.topAt(b.__id)
  if top ~= b.__id then error("button covered by another frame (" .. tostring(top) .. "): " .. tostring(b.label and b.label:GetText() or b.__id), 2) end
  b:Click()
end
function BOT.game() return A.games.shard.obj end
local function combos(list, k, start, cur, out)
  if #cur == k then local t = {}; for i, c in ipairs(cur) do t[i] = c end; out[#out + 1] = t; return end
  for i = start, #list do cur[#cur + 1] = list[i]; combos(list, k, i + 1, cur, out); cur[#cur] = nil end
end
-- the play the bot likes best: base chips x mult of the hand plus the scoring cards' rank chips
function BOT.best(run)
  local hand = run.blind.hand
  local best, bestV, bestHand
  for k = 1, math.min(5, #hand) do
    local all = {}
    combos(hand, k, 1, {}, all)
    for _, set in ipairs(all) do
      local h, scoring = R.evaluate(set)
      local chips, mult = R.handValues(run, h)
      for _, c in ipairs(scoring) do if not R.debuffed(run.blind, c) then chips = chips + R.rankChips(c.rank) end end
      local v = chips * mult - (#set - #scoring) * 0.5
      if not bestV or v > bestV then best, bestV, bestHand = set, v, h end
    end
  end
  return best, bestV, bestHand
end
function BOT.step()
  local g = BOT.game()
  if g:busy() then return 'busy' end
  if g.cashPanel:IsShown() then CLICK(g.cashPanel.go); return 'collect' end
  if g.confirmPanel:IsShown() then CLICK(g.confirmPanel.no); return 'confirm' end
  local run = g.run
  if run.phase == 'select' then CLICK(g.selectPanel.cols[run.blindIndex].go); return 'fight' end
  if run.phase == 'blind' then
    local set, v = BOT.best(run)
    local b = run.blind
    local need = b.info.health - b.score
    g.selected = {}
    -- discard when the best play is weak: keep a flush draw (3+ of a suit) or the best cards
    if b.discards > 0 and v * b.hands < need * 1.3 and (not b.boss or not b.boss.discardCost or run.gold >= b.boss.discardCost) then
      local keep, bySuit = {}, {}
      for _, c in ipairs(b.hand) do bySuit[c.suit] = (bySuit[c.suit] or 0) + 1 end
      local fs, fn = nil, 0
      for s, n in pairs(bySuit) do if n > fn then fs, fn = s, n end end
      if fn >= 3 and fn < 5 then for _, c in ipairs(b.hand) do if c.suit == fs then keep[c.id] = true end end
      else for _, c in ipairs(set) do keep[c.id] = true end end
      local n = 0
      for i = #b.hand, 1, -1 do local c = b.hand[i]; if not keep[c.id] and n < 5 then g.selected[c.id] = true; n = n + 1 end end
      if n > 0 then g:afterSelect(); CLICK(g.discard); return 'discard' end
    end
    for _, c in ipairs(set) do g.selected[c.id] = true end
    g:afterSelect()
    -- sometimes use a consumable on the picked cards first
    if run.items[1] then g.picked = { kind = 'item', i = 1 }; g:refreshSlots(); CLICK(g.slotAction2) end
    CLICK(g.play)
    return 'play'
  end
  if run.phase == 'shop' then
    local s = g.shopPanel
    -- talents first, then a grimoire for the hand played most, the odd consumable; keep 5+ gold for interest late on
    local most, mostN = 'pair', -1
    for k, n in pairs(run.played) do if n > mostN then most, mostN = k, n end end
    for _, o in ipairs({ s.t1, s.t2 }) do if o.buy:IsShown() and o.buy:IsEnabled() then CLICK(o.buy) end end
    for i, o in ipairs({ s.i1, s.i2 }) do
      local it = run.shop.items[i]
      if o.buy:IsShown() and o.buy:IsEnabled() and ((it.kind == 'grimoire' and it.hand == most) or (it.kind == 'item' and math.random() < 0.3)) then CLICK(o.buy) end
    end
    if #run.talents >= 5 and math.random() < 0.1 then g.picked = { kind = 'talent', i = math.random(1, 5) }; g:refreshSlots(); CLICK(g.slotAction) end
    if run.gold >= 14 and s.reroll:IsEnabled() then CLICK(s.reroll); return 'reroll' end
    CLICK(s.next)
    return 'next'
  end
  if run.phase == 'over' or run.phase == 'victory' then return run.phase end
  return 'idle'
end
function BOT.check()
  local g = BOT.game(); local run = g.run
  assert(run.gold >= 0, 'gold below zero: ' .. run.gold)
  if run.blind then
    local seen = {}
    for _, c in ipairs(run.blind.hand) do assert(not seen[c.id], 'card twice'); seen[c.id] = true end
    for _, c in ipairs(run.blind.pile) do assert(not seen[c.id], 'card twice'); seen[c.id] = true end
    local inDeck = {}
    for _, c in ipairs(run.deck) do inDeck[c.id] = true end
    for id in pairs(seen) do assert(inDeck[id], 'card not in the deck') end
    assert(#run.blind.hand <= R.handSize(run, run.blind.info), 'hand too big')
  end
  return 'ok'
end
-- ---- what the player decides ----
local function want(ok, what) if not ok then error(what, 2) end end
local function blindWith(talents, cards)
  local g = BOT.game()
  g:newRun(); g.run.talents = talents
  CLICK(g.selectPanel.cols[1].go); g.seq:finish()
  local h = g.run.blind.hand
  for i, c in ipairs(cards) do h[i].suit, h[i].rank = c[1], c[2] end
  for i = #cards + 1, #h do h[i].suit, h[i].rank = R.INCIN, i % 2 + 2 end
  g:refresh(true)
  local ids = {}
  for i = 1, #cards do ids[i] = h[i].id end
  return g, ids
end
local realPlay, lastReport = R.play, nil
function R.play(run, ids) local a, b = realPlay(run, ids); lastReport = a; return a, b end
function T_ORDER()
  for _, by in ipairs({ 'rank', 'suit' }) do
    local g, ids = blindWith({}, { { R.SB, 9 }, { R.CORR, 9 }, { R.IMMO, 13 } })
    CLICK(by == 'rank' and g.sortRank or g.sortSuit)
    -- Corruption, King, Shadow Bolt; the King out and in again: he is the last now
    for _, i in ipairs({ 2, 3, 1, 3, 3 }) do CLICK(g.cards[ids[i]]) end
    local shown = {}
    for i = 1, 3 do local fr = g.cards[ids[i]]; shown[i] = fr.order and fr.order:IsShown() and fr.orderText:GetText() or '-' end
    want(table.concat(shown, ' ') == '2 1 3', 'numbers on the clicked cards (sort ' .. by .. '): ' .. table.concat(shown, ' ') .. ' instead of 2 1 3')
    CLICK(g.play)
    local got = {}
    for _, st in ipairs(lastReport.steps) do if st.kind == 'card' then got[#got + 1] = st.card == ids[2] and 'corruption' or st.card == ids[1] and 'bolt' or '?' end end
    want(table.concat(got, ' ') == 'corruption bolt', 'cards scored (sort ' .. by .. '): ' .. table.concat(got, ' '))
    want(not g.cards[ids[1]].order:IsShown(), 'the number stays on a played card')
    g.seq:finish()
  end
  local again = {}
  for first = 1, 2 do
    again[first] = 0
    for _ = 1, 200 do
      local g, ids = blindWith({ 'nightfall' }, { { R.SB, 9 }, { R.CORR, 9 } })
      local rep = R.play(g.run, first == 1 and ids or { ids[2], ids[1] })
      for _, st in ipairs(rep.steps) do if st.again then again[first] = again[first] + 1 end end
    end
  end
  want(again[1] == 0 and again[2] > 25 and again[2] < 80, 'Nightfall in 200 pairs: ' .. again[1] .. ' with the Shadow Bolt first, ' .. again[2] .. ' with Corruption first (about 50)')
  return 'ok'
end
function T_TALENTS()
  local mult = {}
  for move = 0, 1 do
    local g, ids = blindWith({ 'malevolence', 'demonicSacrifice', 'intensity' }, { { R.SB, 9 }, { R.CORR, 9 } })
    if move == 1 then
      CLICK(g.talentSlots[1]); want(not g.slotLeft:IsShown() and g.slotRight:IsShown(), 'the first talent can only go right')
      CLICK(g.talentSlots[3]); want(g.slotLeft:IsShown() and not g.slotRight:IsShown(), 'the last talent can only go left')
      CLICK(g.slotLeft)
      want(table.concat(g.run.talents, ' ') == 'malevolence intensity demonicSacrifice', 'moved left: ' .. table.concat(g.run.talents, ' '))
      want(g.picked.i == 2 and g.slotLeft:IsShown() and g.slotRight:IsShown(), 'the moved talent stays picked')
      CLICK(g.slotRight); CLICK(g.slotLeft)
      want(table.concat(g.run.talents, ' ') == 'malevolence intensity demonicSacrifice', 'right and left again: ' .. table.concat(g.run.talents, ' '))
    end
    CLICK(g.cards[ids[1]]); CLICK(g.cards[ids[2]]); CLICK(g.play)
    mult[move] = lastReport.mult
    g.seq:finish()
  end
  want(mult[0] == 12 and mult[1] == 20, 'a pair with x2 and +8: x' .. mult[0] .. ', after the move x' .. mult[1] .. ' instead of 12 and 20')
  return 'ok'
end
local function winBlind(ante, blind)
  local g = BOT.game()
  g:newRun(); g.run.ante, g.run.blindIndex = ante, blind; g:refresh(true)
  CLICK(g.selectPanel.cols[blind].go); g.seq:finish()
  g.run.blind.score = g.run.blind.info.health - 1
  CLICK(g.cards[g.run.blind.hand[1].id]); if R.debuffed(g.run.blind, g.run.blind.hand[1]) or g.run.blind.boss then g.run.blind.info.health = 1 end
  CLICK(g.play); g.seq:finish()
  want(g.cashPanel:IsShown(), 'no cash-out after ante ' .. ante)
  return g
end
local function clean(g, what)
  want(not g.cashPanel:IsShown(), what .. ': the cash-out is still open')
  want(g.side.gold.num:GetText() == '4g', what .. ': the side shows ' .. g.side.gold.num:GetText() .. ' instead of 4g')
  CLICK(g.selectPanel.cols[1].go); g.seq:finish()
  local n = 0
  for _ in pairs(g.cards) do n = n + 1 end
  want(n == #g.run.blind.hand, what .. ': ' .. n .. ' cards on the screen, ' .. #g.run.blind.hand .. ' in the hand')
end
function T_NEWRUN()
  local g = BOT.game()
  winBlind(2, 1)
  g.db.best = { ante = 1, damage = 1 }
  CLICK(g.side.newRun); CLICK(g.confirmPanel.yes)
  clean(g, 'New run with the cash-out open')
  want(g.db.best.ante == 2 and g.db.best.damage > 1, 'the best of the abandoned run is lost')
  -- in the middle of a hand
  CLICK(g.cards[g.run.blind.hand[1].id]); CLICK(g.play); g:newRun()
  clean(g, 'New run in the middle of a hand')
  -- a win: once, collected or not
  g.db.wins = nil
  winBlind(8, 3); CLICK(g.side.newRun); want(g.db.wins == 1, 'a win not collected counts ' .. tostring(g.db.wins) .. ' times')
  clean(g, 'New run after a win')
  winBlind(8, 3); CLICK(g.cashPanel.go); CLICK(g.overPanel.again); want(g.db.wins == 2, 'the second win makes it ' .. tostring(g.db.wins))
  -- the line on its tile has room for about 20 letters
  g.db.best.ante, g.db.wins = 12, 100
  local line = A.games.shard.bestLine()
  want(#line <= 18, 'the tile says ' .. line)
  g.db.best, g.db.wins = nil, nil
  return 'ok'
end
function T_TEXTS()
  local g = winBlind(8, 1); CLICK(g.cashPanel.go)
  local note = g.shopPanel.note:GetText()
  g.run.gold = 0; g:refresh(); g:buy('talent', 1)
  want(g.shopPanel.note:GetText():find('Not enough gold'), 'no word about the gold: ' .. g.shopPanel.note:GetText())
  R.newShop(g.run); g:refresh()
  want(g.shopPanel.note:GetText() == note, 'the next shop says ' .. g.shopPanel.note:GetText())
  want(g.side.ante.num:GetText() == '8 / 8', 'ante 8: ' .. g.side.ante.num:GetText())
  g.run.ante = 9; g:refresh()
  want(g.side.ante.num:GetText() == '9', 'ante 9: ' .. g.side.ante.num:GetText())
  g.db.best, g.db.wins = nil, nil
  return 'ok'
end
function T_BANK()
  local g = BOT.game()
  -- a hand counts as soon as it is played
  g:newRun(); g.db.best, g.db.wins = nil, nil      -- (newRun still counts the run before it)
  CLICK(g.selectPanel.cols[1].go); g.seq:finish()
  g.run.blind.info.health = 1e6
  CLICK(g.cards[g.run.blind.hand[1].id]); CLICK(g.play)
  want(g.db.best and g.db.best.damage == g.run.stats.best and g.db.best.damage > 0, 'the best hand is not kept when it is played')
  g.seq:finish()
  -- the win over Ragnaros too, before the cash-out, and only once
  g:newRun(); g.run.ante, g.run.blindIndex = 8, 3; g:refresh(true)
  CLICK(g.selectPanel.cols[3].go); g.seq:finish(); g.run.blind.info.health = 0
  CLICK(g.cards[g.run.blind.hand[1].id]); CLICK(g.play)
  want(g.db.wins == 1, 'wins when the last hand is played: ' .. tostring(g.db.wins))
  g.seq:finish(); CLICK(g.cashPanel.go); want(g.db.wins == 1, 'wins after Collect: ' .. tostring(g.db.wins))
  -- the line under a picked talent
  g:newRun(); g.run.talents = { 'ruin' }; g:refresh(true)
  local p = g.talentSlots[1].pick
  want(p:GetAlpha() == 0, 'the line under a talent that is not picked')
  CLICK(g.talentSlots[1])
  want(p:GetAlpha() == 1 and not p.__clear, 'no line under the picked talent')
  g.db.best, g.db.wins = nil, nil
  return 'ok'
end
function T_CARDS()
  local g = BOT.game()
  for _, how in ipairs({ 'play', 'discard' }) do
    g:newRun()
    while #g.run.deck > 6 do table.remove(g.run.deck) end
    CLICK(g.selectPanel.cols[1].go); g.seq:finish(); g.run.blind.info.health = 1e6
    for _ = 1, 2 do
      want(g.run.phase == 'blind', 'over with cards left')
      g:refresh(true)
      local ids = {}
      for i, c in ipairs(g.run.blind.hand) do if i <= 5 then ids[#ids + 1] = c.id end end
      for _, id in ipairs(ids) do CLICK(g.cards[id]) end
      CLICK(g[how]); g.seq:finish()
    end
    want(g.run.phase == 'over' and g.overPanel:IsShown(), 'no cards left after a ' .. how .. ': ' .. g.run.phase)
    want(g.overPanel.body:GetText():find('out of cards'), 'the end does not say why')
  end
  -- far beyond what a whole number holds on the web page
  local run = R.newRun(5)
  for _, a in ipairs({ 9, 15, 20, 21, 22, 30 }) do
    run.ante = a
    for i = 1, 3 do local h = R.blindInfo(run, i).health; want(h >= R.anteBase(a) and h > 0, 'ante ' .. a .. ': health ' .. h) end
  end
  run.ante = 21; run.levels.flushFive = 400; run.levels.flush = 400
  R.startBlind(run); local b = run.blind; b.boss = nil
  local ids = {}
  for i = 1, 5 do local c = b.hand[i]; c.suit, c.rank, c.enh = R.IMMO, 14, 'supreme'; ids[i] = c.id end
  run.talents = { 'conflagrate', 'baneOfHavoc' }
  b.score = 2000000000
  local rep = R.play(run, ids)
  want(rep.damage > 2 ^ 31 and rep.damage == math.floor(rep.damage) and b.score == 2000000000 + rep.damage, 'a giant hand deals ' .. rep.damage .. ', score ' .. b.score)
  return 'ok'
end
function BOT_STEP() return BOT.step() end
function BOT_CHECK() return BOT.check() end
function BOT_INFO() local run = BOT.game().run; return run.phase .. ' ' .. run.ante .. ' ' .. run.blindIndex .. ' ' .. #run.talents .. ' ' .. run.stats.best end
`;

const host = boot({ quiet: false });
host.run(DRIVER, '=driver');
host.run('__ADDON_NS.open("shard")');
for (const t of ['T_ORDER', 'T_TALENTS', 'T_NEWRUN', 'T_TEXTS', 'T_BANK', 'T_CARDS']) if (String(host.call(t)) !== 'ok' || host.errors.length) { console.log('FAIL: ' + t + '\n' + host.errors.join('\n')); process.exit(1); }
console.log('order of cards and talents, new run: ok');
// the help of every puzzle and card game ends above its "Got it" button
for (const k of ['shard', 'gems', 'pairs', 'sweeper', 'merge', 'push', 'pegs', 'connections', 'warlockle', 'iconle', 'crack']) {
  host.run('__ADDON_NS.open("' + k + '"); __ADDON_NS.toggleHelp()'); host.advance(0.3); host.layout();
  const fonts = [...host.nodes.values()].filter(n => n.kind === 'font' && n.vis && n.rect && n.text);
  const ok = fonts.find(n => n.text === 'Got it'), body = fonts.filter(n => n.text.startsWith('|cffffd040')).sort((a, b) => b.text.length - a.text.length)[0];
  if (!ok || !body || body.rect.b < ok.rect.b + ok.rect.h) { console.log('FAIL: the help of ' + k + ' runs into its button'); process.exit(1); }
  host.run('__ADDON_NS.toggleHelp()');
}
host.run('__ADDON_NS.open("shard")');
// public files name no other games: these are spelled backwards
for (const f of ['ShardRules', 'ShardUI']) for (const w of ['ortalab', 'elggep', 'sirtet', 'eldrow']) {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'WarlockArcade', 'Games', f + '.lua'), 'utf8').toLowerCase();
  if (src.includes([...w].reverse().join(''))) { console.log('FAIL: ' + f + '.lua names another game'); process.exit(1); }
}
const results = [], badText = new Set();
function textCheck() {
  for (const n of host.nodes.values()) {
    if (n.kind !== 'font' || !n.vis || !n.text) continue;
    const t = n.parsed.plain;
    if (/\d\.0(?!\d)/.test(t) || /\bnil\b/.test(t) || /\d{5,}\.\d/.test(t)) badText.add(t);
  }
}
for (let r = 0; r < RUNS && !host.errors.length; r++) {
  host.run('math.randomseed(' + (1000 + r) + '); BOT.game():newRun()');
  let steps = 0;
  while (steps++ < 4000) {
    const what = host.call('BOT_STEP');
    host.advance(0.3);
    if (what === 'play' || what === 'discard') { host.run('BOT.game().seq:finish()'); host.advance(0.3); }
    if (host.errors.length) break;
    host.call('BOT_CHECK');
    if (steps % 5 === 0) textCheck();
    if (what === 'over' || what === 'victory') break;
  }
  const [phase, ante, blind, talents, best] = String(host.call('BOT_INFO')).split(' ');
  results.push({ phase, ante: +ante, blind: +blind, talents: +talents, best: +best, steps });
}
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
const antes = results.map(r => r.ante);
const avg = antes.reduce((a, b) => a + b, 0) / antes.length;
const hist = {};
antes.forEach(a => { hist[a] = (hist[a] || 0) + 1; });
console.log(results.length + ' runs: average ante ' + avg.toFixed(2) + ', wins ' + results.filter(r => r.phase === 'victory').length +
  ', ante reached: ' + Object.keys(hist).sort((a, b) => a - b).map(k => k + ':' + hist[k]).join(' ') + ', best hand ' + Math.max(...results.map(r => r.best)));
if (badText.size) { console.log('FAIL: text the game would not show:\n  ' + [...badText].slice(0, 12).join('\n  ')); process.exit(1); }
console.log('OK');
