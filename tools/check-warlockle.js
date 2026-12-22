// Solves many Warlockle puzzles with a bot that keeps only the talents that fit every answer so far. Fails if the
// answers ever rule out the real talent (wrong feedback) or on a Lua error; reports how often the bot solves it.
// Also clicks through the screen once (daily, a full miss, practice), and shows the text of every talent, as the hint
// after three misses and at the end: it must fit its box whole, without blank lines or a raw formula.
//   node tools/check-warlockle.js [puzzles=300]
const { boot } = require('./host.js');
const N = +process.argv[2] || 300;
const host = boot();
host.run(`
local A = __ADDON_NS
local W = A.WarlockleRules
local function fits(candidate, guess, cmp) local c = W.compare(guess, candidate); for k, v in pairs(cmp) do if c[k] ~= v then return false end end; return true end
function WSOLVE(seed)
  math.randomseed(seed)
  local target = A.TALENT_ORDER[math.random(1, #A.TALENT_ORDER)]
  local s = W.new(target, false)
  local cands = {}
  for _, k in ipairs(A.TALENT_ORDER) do cands[#cands + 1] = k end
  while not s.done do
    local g = cands[math.random(1, #cands)]
    W.guess(s, g)
    local cmp = W.compare(g, target)
    local keep = {}
    for _, k in ipairs(cands) do if k ~= g and fits(k, g, cmp) then keep[#keep + 1] = k end end
    if not s.done then
      local found = false
      for _, k in ipairs(keep) do if k == target then found = true end end
      assert(found, 'the answers ruled out the real talent ' .. target .. ' after guessing ' .. g)
    end
    cands = keep
  end
  return s.won and #s.guesses or 0
end
function WSCREEN()
  local g = A.games.warlockle.obj
  g:openDaily()
  for _, k in ipairs(A.TALENT_ORDER) do if not g.s.done and k ~= g.s.target then g:guess(k) end end
  assert(g.s.done and not g.s.won and #g.s.guesses == W.MAX, 'a daily puzzle should end after ' .. W.MAX .. ' misses')
  g:openPractice(); g:guess(g.s.target)
  assert(g.s.won, 'guessing the target should win')
  return 'ok'
end
-- every talent's text on the screen, through real guesses: how many, and what is wrong
function WHINTS()
  local g = A.games.warlockle.obj
  local bad, n = {}, 0
  for _, key in ipairs(A.TALENT_ORDER) do
    g:openPractice()
    g.s.target = key
    n = n + 1
    local function look(when)
      local text = g.hint:GetText()
      local over = g.hint:GetTop() - g.hint:GetStringHeight() - g.hintBox:GetBottom()
      if over < 3 then bad[#bad + 1] = key .. ' (' .. when .. ') is ' .. math.floor(3 - over) .. ' too high' end
      if text:find('\\n') then bad[#bad + 1] = key .. ' (' .. when .. ') has line breaks' end
      if text:find(' %* ') or text:find('%(%(') or text:find('%[') then bad[#bad + 1] = key .. ' (' .. when .. ') shows a formula: ' .. text:sub(1, 90) end
      if text:find(' %.%.%.$') then bad[#bad + 1] = key .. ' (' .. when .. ') is cut off' end
      if when == 'hint' and text:find(A.TALENTS[key].name, 1, true) then bad[#bad + 1] = key .. ' names itself' end
      if #text < 20 then bad[#bad + 1] = key .. ' (' .. when .. ') says only ' .. text end
    end
    for _, k in ipairs(A.TALENT_ORDER) do if k ~= key and #g.s.guesses < W.HINT_AFTER then g:guess(k) end end
    look('hint')
    g:guess(key)
    look('end')
  end
  return n .. '|' .. table.concat(bad, '; ')
end
-- right and wrong are said in words under the tree and the last column
function WWORDS()
  local g = A.games.warlockle.obj
  g:openPractice(); g.s.target = 'suppression'
  g:guess('wrack'); g:guess('ruin')
  local out = {}
  for r = 1, 2 do for _, i in ipairs({ 2, 6 }) do out[#out + 1] = g.rows[r].cells[i].b:GetText() end end
  return table.concat(out, ' ')
end
-- a text nothing can fit loses its end instead of running over
function WLONG() local g = A.games.warlockle.obj; g:setHint(string.rep('a long hint ', 90)); return g.hint:GetTop() - g.hint:GetStringHeight() >= g.hintBox:GetBottom() and g.hint:GetText():find('...', 1, true) and 'ok' or 'over' end
`, '=wbot');
host.run('__ADDON_NS.open("warlockle")');
let solved = 0, tries = 0;
for (let i = 0; i < N && !host.errors.length; i++) { const n = host.call('WSOLVE', 3000 + i); if (n > 0) { solved++; tries += n; } }
host.call('WSCREEN');
if (host.errors.length) { console.log('FAIL: ' + host.errors.join('\n')); process.exit(1); }
const [hn, hints] = String(host.call('WHINTS')).split('|');
const long = String(host.call('WLONG'));
if (host.errors.length) { console.log('FAIL: ' + host.errors.join('\n')); process.exit(1); }
if (hints || long !== 'ok') { console.log('FAIL: ' + hn + ' hints: ' + hints + ' / too long a text: ' + long); process.exit(1); }
const words = String(host.call('WWORDS'));
if (words !== 'correct wrong wrong correct') { console.log('FAIL: words under the answers: ' + words); process.exit(1); }
console.log(hn + ' hints fit');
console.log(N + ' puzzles: the bot solved ' + Math.round(100 * solved / N) + '% in ' + (tries / Math.max(1, solved)).toFixed(2) + ' guesses on average');
console.log('OK');
