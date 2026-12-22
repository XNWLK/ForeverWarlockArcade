// Shard Stack: a bot picks a place for each piece (height, holes, bumpiness, rows) and gets it there with the game's
// own keys (turn, move, drop); it must break many rows. Also: every piece turned four times is back where it was, the
// square turns in place, a turn by the wall kicks off it, rows broken together score the spell's damage x rows x level,
// a well filled without care ends the game.
// Also: Space mashed when it ends does not wipe the result; a pause lets go of the held keys; IsLive; the best is kept
// while the round runs; with no round on only Enter and Space are used; two pads held at once; a frame in which nothing
// changes makes no colours and touches no cell, and what is drawn is what a full redraw would draw.
//   node tools/check-stack.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local T = A.StackRules
local function evaluate(grid)
  local heights, holes, lines = {}, 0, 0
  for q = 1, T.W do
    heights[q] = 0
    local seen = false
    for r = 1, T.H do
      if grid[r][q] then if not seen then heights[q] = T.H - r + 1; seen = true end
      elseif seen then holes = holes + 1 end
    end
  end
  for r = 1, T.H do local n = 0; for q = 1, T.W do if grid[r][q] then n = n + 1 end end; if n == T.W then lines = lines + 1 end end
  local agg, bump = 0, 0
  for q = 1, T.W do agg = agg + heights[q]; if q > 1 then bump = bump + math.abs(heights[q] - heights[q - 1]) end end
  return -0.51 * agg + 0.76 * lines - 0.36 * holes - 0.18 * bump
end
local function best(s)
  local bestScore, bestRot, bestCol
  for rot = 0, 3 do
    for col = -2, T.W do
      if T.fits(s, s.kind, rot, s.row, col) then
        local r = s.row
        while T.fits(s, s.kind, rot, r + 1, col) do r = r + 1 end
        local grid = {}
        for i = 1, T.H do grid[i] = {}; for q = 1, T.W do grid[i][q] = s.grid[i][q] end end
        local ok = true
        for _, c in ipairs(T.cells(s.kind, rot, r, col)) do if c[1] < 1 then ok = false else grid[c[1]][c[2]] = 1 end end
        if ok then
          local v = evaluate(grid)
          if not bestScore or v > bestScore then bestScore, bestRot, bestCol = v, rot, col end
        end
      end
    end
  end
  return bestRot, bestCol
end
function TPLAY(pieces)
  local g = A.games.stack.obj
  g:play()
  local s = g.s
  local placed = 0
  local expected = 0
  local lvlBefore
  while not s.done and placed < pieces do
    local rot, col = best(s)
    if not rot then break end
    for i = 1, (rot - s.rot) % 4 do g:OnKey('UP') end
    local guard = 0
    while s.col ~= col and guard < 20 do guard = guard + 1; g:OnKey(s.col < col and 'RIGHT' or 'LEFT'); g:OnKeyUp('RIGHT'); g:OnKeyUp('LEFT') end
    local before, lv = s.score, s.level
    local rowsBefore = s.lines
    g:OnKey('SPACE')
    placed = placed + 1
    g:OnUpdate(0.01)
  end
  return string.format('%s %d %d %d %d', tostring(s.done), placed, s.lines, s.level, s.score)
end
function TRULES()
  local out = {}
  local s = T.new(5)
  local ok = true
  for kind = 1, #T.PIECES do
    local a = T.cells(kind, 0, 5, 4)
    local b = T.cells(kind, 4, 5, 4)
    for i = 1, 4 do if a[i][1] ~= b[i][1] or a[i][2] ~= b[i][2] then ok = false end end
  end
  out[#out + 1] = ok and 'four turns ok' or 'four turns BAD'
  local sq = {}
  for _, c in ipairs(T.cells(2, 0, 5, 4)) do sq[c[1] * 100 + c[2]] = true end
  local same = true
  for _, c in ipairs(T.cells(2, 1, 5, 4)) do if not sq[c[1] * 100 + c[2]] then same = false end end
  out[#out + 1] = same and 'square ok' or 'square BAD'
  -- the long piece standing at the right wall: turning it lies it down, kicked off the wall
  s.kind, s.rot, s.row, s.col = 1, 1, 5, T.W - 2
  local fitsBefore = T.fits(s, 1, 1, 5, T.W - 2)
  local turned = T.rotate(s, 1)
  out[#out + 1] = (fitsBefore and turned) and 'kick ok' or ('kick BAD ' .. tostring(fitsBefore) .. ' ' .. tostring(turned))
  -- four rows at once
  local t = T.new(6)
  for r = T.H - 3, T.H do for q = 1, T.W - 1 do t.grid[r][q] = 'shadowBolt' end end
  t.kind, t.rot, t.row, t.col = 1, 1, T.H - 4, T.W - 2
  local cells = T.cells(1, 1, T.H - 4, T.W - 2)
  local hole = true
  for _, c in ipairs(cells) do if c[2] ~= T.W then hole = false end end
  if not hole then t.col = t.col + (T.W - cells[1][2]) end
  local before = t.score
  T.drop(t)
  local gained = t.score - before
  local want = T.damage('rainOfFire') * 4
  out[#out + 1] = (t.lines == 4 and gained >= want and gained <= want + 2 * T.H) and 'tetra ok' or ('tetra BAD ' .. t.lines .. ' ' .. gained .. ' ' .. want)
  -- dropping every piece in the middle fills the well
  local u = T.new(7)
  for i = 1, 60 do if not u.done then T.drop(u) end end
  out[#out + 1] = u.done and 'over ok' or 'over BAD'
  return table.concat(out, ' ')
end
`, '=tbot');
host.run('__ADDON_NS.open("stack")');
let fail = '';
for (let i = 1; i <= 2 && !host.errors.length; i++) {
  host.run('math.randomseed(' + i + ')');
  const [done, placed, lines, level, score] = String(host.call('TPLAY', 300)).split(' ');
  console.log('bot ' + i + ': ' + placed + ' pieces, ' + lines + ' rows, level ' + level + ', ' + score + ' damage' + (done === 'true' ? ' (well full)' : ''));
  if (+lines < 60) fail += 'bot ' + i + ': only ' + lines + ' rows\n';
}
const rules = String(host.call('TRULES'));
console.log('rules: ' + rules);
if (/BAD/.test(rules)) fail += rules + '\n';
host.run(`
local A = __ADDON_NS
local T = A.StackRules
function DIE(g) g:play(); local s = g.s; local n = 0; while not s.done do n = n + 1; if n > 80 then error('should be over') end; g:OnKey('SPACE'); if g.s ~= s then error('restarted') end end end
function SPAUSE()
  local g = A.games.stack.obj
  g.s = nil
  if g:IsLive() then return 'live before the start' end
  g:play()
  local s = g.s
  if g:IsLive() ~= true then return 'not live while playing' end
  s.kind, s.rot, s.row, s.col = 2, 0, 1, 8
  g:OnKey('LEFT'); g:OnKey('DOWN')
  for i = 1, 3 do g:OnPause() end
  local col, row = s.col, s.row
  for i = 1, 6 do g:OnUpdate(0.05) end
  if s.col ~= col or s.row > row + 1 then return 'a key is stuck after the pause' end
  DIE(g)
  return g:IsLive() and 'live when over' or 'ok'
end
`, '=sdie');

// the keys that are mashed when it ends: nothing for about 0.6 s, then they start again; Enter starts at once
host.run(`
function MASH(key)
  local g = __ADDON_NS.games.stack.obj
  local out = {}
  for _, k in ipairs({ 'SPACE' }) do
    DIE(g)
    local s = g.s
    local held = 0
    while held < 0.5 do
      g:OnKey(k); if g.OnKeyUp then g:OnKeyUp(k) end
      if g.board:GetScript('OnMouseDown') then g.board:GetScript('OnMouseDown')(g.board, 'LeftButton') end
      if g.s ~= s then break end
      g:OnUpdate(0.05); held = held + 0.05
    end
    if g.s ~= s then out[#out + 1] = k .. ' wiped the result after ' .. string.format('%.2f', held) .. ' s BAD' end
    for i = 1, 4 do g:OnUpdate(0.05) end
    g:OnKey(k)
    if g.s == s then out[#out + 1] = k .. ' does not start again BAD' end
  end
  DIE(g)
  local s = g.s
  g:OnKey('ENTER')
  if g.s == s then out[#out + 1] = 'Enter does not start again at once BAD' end
  return #out > 0 and table.concat(out, ', ') or 'ok'
end
`, '=mash');
const mash = String(host.call('MASH'));
console.log('keys mashed at the end: ' + mash);
if (/BAD/.test(mash)) fail += 'keys mashed at the end: ' + mash + '\n';
const sp = String(host.call('SPAUSE'));
console.log('paused with keys held: ' + sp);
if (sp !== 'ok') fail += 'paused with keys held: ' + sp + '\n';
host.run(`
local A = __ADDON_NS
local T = A.StackRules
function SBEST()
  local g = A.games.stack.obj
  g.db.best = nil; g:play()
  local s = g.s
  g:OnKey('SPACE')
  if s.done or s.score == 0 or g.db.best ~= s.score then return 'dropped for ' .. s.score .. ' points, best kept: ' .. tostring(g.db.best) end
  g:OnKey('DOWN'); for i = 1, 5 do g:OnUpdate(0.05) end; g:OnKeyUp('DOWN')
  if g.db.best ~= s.score then return 'dropped slowly to ' .. s.score .. ' points, best kept: ' .. tostring(g.db.best) end
  local n = 0
  while not s.done and n < 80 do n = n + 1; g:OnKey('SPACE') end
  if g.db.best ~= s.score or not g.idle:GetText():match('New best!') then return 'no "New best!" at the end: ' .. g.idle:GetText() end
  g.db.best = 1e6; DIE(g)
  return (g.db.best == 1e6 and not g.idle:GetText():match('New best!')) and 'ok' or 'a worse round is called a new best'
end
-- with no round on, the walking keys go on to the game
function SKEYS()
  local g = A.games.stack.obj
  local function dead(when)
    local s = g.s
    for _, k in ipairs({ 'W', 'A', 'S', 'D', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'X', 'Z' }) do
      if g:OnKey(k) then return k .. ' is taken ' .. when end
      g:OnKeyUp(k)
      if g.s ~= s then return k .. ' starts a round ' .. when end
    end
  end
  g.s, g.deadT = nil, nil; g:Show()
  local r = dead('before the start')
  if r then return r end
  if not g:OnKey('SPACE') or not g:IsLive() then return 'Space does not start' end
  if not g:OnKey('A') then return 'A is not used in a round' end
  g:OnKeyUp('A')
  DIE(g)
  r = dead('right after the end')
  for i = 1, 20 do g:OnUpdate(0.05) end
  return r or dead('after the end') or 'ok'
end
local fills, colors, shows = 0, 0, 0
local make = CreateColor
function CreateColor(...) colors = colors + 1; return make(...) end
local function hook(t)
  local grad, shown, show, hide = t.SetGradient, t.SetShown, t.Show, t.Hide
  t.SetGradient = function(...) fills = fills + 1; return grad(...) end
  t.SetShown = function(...) shows = shows + 1; return shown(...) end
  t.Show = function(...) shows = shows + 1; return show(...) end
  t.Hide = function(...) shows = shows + 1; return hide(...) end
end
-- calls and colours of a frame in a well with many settled cells: nothing moves / the piece falls a row / it settles
function SFRAME()
  local g = A.games.stack.obj
  for r = 1, T.H do for q = 1, T.W do hook(g.cells[r][q]) end end
  g:play()
  local s = g.s
  for i = 1, 7 do s.col = 1 + (i % 4) * 2; T.drop(s) end
  g:handle(); g:draw()
  s.fall, s.lock = 0, 0
  fills, colors, shows = 0, 0, 0
  for i = 1, 10 do g:OnUpdate(0.001) end
  local still = (colors + fills + shows) / 10
  local a, b = colors, fills
  s.fall = T.speed(s); g:OnUpdate(0.001)
  local falling = colors + fills + shows - still * 10
  fills, colors, shows = 0, 0, 0
  g:OnKey('SPACE')
  return string.format('%.0f %.0f %.0f %.0f', still, falling, fills, colors)
end
`, '=sround');
const sb = String(host.call('SBEST'));
console.log('best kept as it goes: ' + sb);
if (sb !== 'ok') fail += 'best kept as it goes: ' + sb + '\n';
const sk = String(host.call('SKEYS'));
console.log('keys with no round on: ' + sk);
if (sk !== 'ok') fail += 'keys with no round on: ' + sk + '\n';

// two fingers on the pads: each lets go only of its own
const button = t => [...host.nodes.values()].find(n => n.kind === 'button' && [...host.nodes.values()].some(f => f.parent === n.id && f.kind === 'font' && f.text === t) && n.vis).id;
const down = t => host.script(button(t), 'OnMouseDown', 'LeftButton'), up = t => host.script(button(t), 'OnMouseUp', 'LeftButton');
host.run(`
function SWIDE() local g = __ADDON_NS.games.stack.obj; g:play(); local s = g.s; s.kind, s.rot, s.row, s.col = 2, 0, 1, 5; g:draw() end
function SWAIT(sec) local g = __ADDON_NS.games.stack.obj; for i = 1, math.floor(sec / 0.02 + 0.5) do g:OnUpdate(0.02) end; return g.s.col end
function SHELD() local g = __ADDON_NS.games.stack.obj; local t = {}; for k in pairs(g.held) do t[#t + 1] = k end; table.sort(t); return table.concat(t, ' ') end
`, '=spads');
host.run('__ADDON_NS.open("stack")'); host.run('SWIDE()'); host.layout();
const pads = [];
down('Left'); pads.push(+host.call('SWAIT', 0.02));                       // 4
down('Right'); pads.push(+host.call('SWAIT', 0.02));                      // back to 5
up('Left'); pads.push(+host.call('SWAIT', 0.6));                          // Right still held: to the wall (9)
up('Right'); pads.push(+host.call('SWAIT', 0.3));                         // nothing moves any more
down('Left'); down('Right'); host.call('SWAIT', 0.02);
pads.push(+host.call('SWAIT', 0.4)); up('Right'); pads.push(+host.call('SWAIT', 0.4)); up('Left');
host.run('SWIDE()'); down('Down'); down('Turn'); up('Turn'); const still = String(host.call('SHELD')); down('Left'); up('Down'); const left = String(host.call('SHELD')); up('Left');
const padsay = pads.join(' ') + ' | ' + still + ' | ' + left + ' | ' + host.call('SHELD');
console.log('two pads at once: ' + padsay);
if (!(pads[0] === 4 && pads[1] === 5 && pads[2] === 9 && pads[3] === 9 && pads[4] === 9 && pads[5] <= 3) || still !== 'DOWN' || left !== 'LEFT' || host.call('SHELD') !== '') fail += 'two pads at once: ' + padsay + '\n';

// the work of one frame, and the picture against a full redraw (everything drawn before forgotten)
const work = String(host.call('SFRAME')).split(' ').map(Number);
console.log('calls on the settled cells and colours made in a frame: ' + work[0] + ' when nothing moves, ' + work[1] + ' when the piece falls a row, ' + work[2] + ' cells painted and ' + work[3] + ' colours made when it settles');
if (work[0] || work[1] || work[2] !== 4 || work[3]) fail += 'too much drawn in a frame: ' + work.join(' ') + '\n';
host.run(`
function SREDRAW() local g = __ADDON_NS.games.stack.obj; g.drawn, g.pieceKind, g.nextKind = nil, nil, nil; for _, row in ipairs(g.cells) do for _, t in ipairs(row) do t.spell = nil; t:Hide() end end; g:draw() end
function SDROP(n) local g = __ADDON_NS.games.stack.obj; g:play(); for i = 1, n do if not g.s.done then g.s.col = 1 + (i * 3) % 8; if not __ADDON_NS.StackRules.fits(g.s, g.s.kind, 0, g.s.row, g.s.col) then g.s.col = 4 end; g:OnKey('SPACE'); g:OnUpdate(0.03) end end end
`, '=sredraw');
const picture = () => [...host.nodes.values()].filter(n => n.kind === 'tex' && n.vis).map(n => [n.id, JSON.stringify(n.gradient), JSON.stringify(n.vcolor), JSON.stringify(n.points)].join()).join('\n');
for (const n of [0, 1, 5, 9, 14, 60]) {
  host.run('math.randomseed(' + n + '); SDROP(' + n + ')'); host.layout();
  const a = picture(); host.run('SREDRAW()'); host.layout();
  if (a !== picture()) fail += 'after ' + n + ' pieces the picture is not what a full redraw gives\n';
}
host.run(`
function ONE() local g = __ADDON_NS.games.stack.obj; g:play(); g.s.lines = 1; g:finish(); local a = g.idle:GetText(); g.s.lines = 2; g:finish(); return (a:match(', 1 row$') and g.idle:GetText():match(', 2 rows$')) and 'ok' or a end
`, '=texts');
{ const r = String(host.call('ONE')); console.log('one row, two rows: ' + r); if (r !== 'ok') fail += 'one row, two rows: ' + r + '\n'; }
// how much of a texture is seen: the alpha of its colour, of its tint and its own
const strength = id => { const n = host.node(id); host.layout(); return n.vis ? (n.color ? n.color[3] : 1) * (n.vcolor ? n.vcolor[3] : 1) * n.ealpha : 0; };
host.run("function SFLASH() return __ADDON_NS.games.stack.obj.flash.__id end; function SCLEAR() local g = __ADDON_NS.games.stack.obj; local T = __ADDON_NS.StackRules; g:play(); local s = g.s; for q = 1, T.W do if q < 4 or q > 7 then s.grid[T.H][q] = 'shadowBolt' end end; s.kind, s.rot, s.row, s.col = 1, 0, 1, 4; g:OnKey('SPACE'); return s.lines end");
{
  const lines = host.call('SCLEAR'); host.advance(0.04, 0.04); const lit = strength(host.call('SFLASH')); host.advance(0.5); const off = strength(host.call('SFLASH'));
  console.log('a row broken: the well lights up ' + lit.toFixed(2) + ', later ' + off.toFixed(2));
  if (lines !== 1 || !(lit > 0.05 && lit < 0.3) || off) fail += 'the well does not light up when a row breaks: ' + lines + ' ' + lit + ' ' + off + '\n';
}
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
