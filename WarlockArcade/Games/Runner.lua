-- Fel Runner: run through Molten Core as far as you can. Jump over fire and Core Hounds (Space, Up, W or a click; a
-- short tap jumps lower; pressed just before landing it still counts), duck under the fire bats (Down or S). Souls float
-- along the way. It gets faster the further you run. Fixed steps, so the same keys always give the same run.
local ADDON, A = ...
local K = A.Kit
local C = K.C
local floor, min, max, abs = math.floor, math.min, math.max, math.abs

local R = {}
A.RunnerRules = R
R.W, R.H, R.GROUND = 600, 470, 64
R.X, R.SIZE = 120, 36             -- the runner: place and size (ducking: half as tall)
R.GRAVITY, R.JUMP, R.CUT = -2700, 920, 0.45
R.SPEED, R.ACCEL, R.TOP = 330, 7, 720
R.STEP = 1 / 120
R.EARLY = 0.1                     -- seconds before landing in which a jump pressed is remembered
R.KINDS = {
  fire = { w = 46, h = 26, fly = false },
  hound = { w = 54, h = 44, fly = false },
  bat = { w = 44, h = 26, fly = true },
}

local rng = A.Kit.rng
function R.new(seed)
  return { rand = rng(seed or 1), y = 0, vy = 0, duck = false, hold = false, speed = R.SPEED, dist = 0, souls = 0, things = {},
    next = 500, t = 0, acc = 0, started = false, done = false, events = {} }
end
function R.onGround(s) return s.y <= 0.001 end
-- off the ground; a runner ducking stands up for it (and ducks again on landing if Down is still held)
local function leap(s)
  if s.stand then s.duck, s.stand = false, nil end
  s.vy = R.JUMP
  s.hold, s.cutAt, s.late = true, nil, nil
  s.events[#s.events + 1] = { kind = 'jump' }
end
function R.jump(s)
  if s.done then return end
  s.started = true
  if R.onGround(s) and s.vy <= 0 then leap(s) else s.early, s.tap = s.t, nil end   -- in the air: remembered for a moment
end
-- letting go early cuts the jump short; of a remembered jump how long the key was down, so that it comes out the same
function R.release(s)
  if s.early and not s.tap then s.tap = s.t - s.early; return end
  if s.hold and s.vy > 0 then if s.late then s.cutAt = s.t + s.late else s.vy = s.vy * R.CUT end end
  s.hold = false
end
function R.setDuck(s, on)
  if s.done then return end
  s.started = s.started or on
  s.duck = on and true or false
  s.stand = nil
  if on then s.early = nil end      -- the later wish counts
end
-- is the next thing in the way a fire bat, on top of the runner or about to be?
local function batNext(s)
  for _, th in ipairs(s.things) do
    if th.kind ~= 'soul' and th.x + th.w > R.X - R.SIZE / 2 then return th.kind == 'bat' and th.x < R.X + R.SIZE / 2 + s.speed * 0.4 end
  end
  return false
end
-- play is interrupted (a pause): the keys count as let go. That must not cost the run: a jump goes on as it was, and a
-- runner ducking under a bat stands up once it is past
function R.letGo(s)
  s.hold, s.early = false, nil      -- (nor does a remembered jump come by itself after the pause)
  if s.duck then if batNext(s) then s.stand = true else s.duck, s.stand = false, nil end end
end
function R.box(s)
  local h = (s.duck and R.onGround(s)) and R.SIZE / 2 or R.SIZE
  return R.X - R.SIZE / 2 + 4, s.y, R.SIZE - 8, h - 2
end
local function spawn(s, x)
  local r = s.rand()
  local kind = r < 0.42 and 'fire' or r < 0.72 and 'hound' or 'bat'
  local k = R.KINDS[kind]
  local th = { kind = kind, x = x, w = k.w + (kind == 'fire' and floor(s.rand() * 30) or 0), h = k.h, y = k.fly and 30 or 0 }
  s.things[#s.things + 1] = th
  -- now and then a soul above it
  if s.rand() < 0.35 then s.things[#s.things + 1] = { kind = 'soul', x = x + th.w / 2 - 10, y = k.fly and 110 or 120, w = 20, h = 20 } end
  -- the gap to the next: shorter at speed, but never too short to land and jump again
  local gap = 300 + s.rand() * 260
  s.next = x + gap * (0.8 + 0.4 * s.speed / R.TOP)
end
local function hit(ax, ay, aw, ah, b) return ax < b.x + b.w and ax + aw > b.x and ay < b.y + b.h and ay + ah > b.y end
local function step(s, dt)
  s.t = s.t + dt
  if not s.started then return end
  if s.early then
    if s.t - s.early > R.EARLY + 1e-6 then s.early = nil
    elseif R.onGround(s) and s.vy <= 0 then
      leap(s)
      -- let go already; or how long the key was down before the jump, which its release then waits for
      if s.tap then s.cutAt, s.hold = s.t + s.tap, false else s.late = s.t - s.early end
      s.early = nil
    end
  end
  if s.cutAt and s.t >= s.cutAt then if s.vy > 0 then s.vy = s.vy * R.CUT end; s.cutAt = nil end
  s.speed = min(R.TOP, s.speed + R.ACCEL * dt)
  local v = s.speed * dt
  s.dist = s.dist + v
  s.vy = s.vy + R.GRAVITY * dt * (s.vy < 0 and 1.15 or 1)
  s.y = max(0, s.y + s.vy * dt)
  if s.y <= 0 then s.vy = 0 end
  for _, th in ipairs(s.things) do th.x = th.x - v end
  s.next = s.next - v
  if s.next <= R.W + 60 then spawn(s, s.next + 0) end
  while s.things[1] and s.things[1].x + s.things[1].w < -20 do table.remove(s.things, 1) end
  if s.stand and not batNext(s) then s.duck, s.stand = false, nil end
  local bx, by, bw, bh = R.box(s)
  for i = #s.things, 1, -1 do
    local th = s.things[i]
    if hit(bx, by, bw, bh, th) then
      if th.kind == 'soul' then
        table.remove(s.things, i); s.souls = s.souls + 1; s.events[#s.events + 1] = { kind = 'soul' }
      else
        s.done = true; s.events[#s.events + 1] = { kind = 'crash', what = th.kind }; return
      end
    end
  end
end
function R.update(s, dt)
  if s.done then return end
  s.acc = s.acc + min(dt, 0.25)
  while s.acc >= R.STEP and not s.done do s.acc = s.acc - R.STEP; step(s, R.STEP) end
end
-- the score: metres run plus 50 a soul
function R.score(s) return floor(s.dist / 10) + 50 * s.souls end

-- ---------------------------------------------------------------------------------------------------------------
local G = {}
G.__index = G
local GRACE = 0.6      -- seconds after the crash in which Space does nothing, so that the last jump does not wipe the result

function G.create(parent)
  local g = setmetatable({}, G)
  g.f = CreateFrame('Frame', nil, parent)
  g.f:SetAllPoints()
  g.db = A.db('runner')
  g.views, g.pool = {}, {}
  for kind in pairs(R.KINDS) do g.pool[kind] = {} end
  g.pool.soul = {}
  g:build()
  g.f:Hide()
  return g
end

function G:build()
  local f = self.f
  local board = K.box(f, R.W, R.H, { 0.06, 0.025, 0.03 }, C.line, 2, 'Button')
  board:SetPoint('TOPLEFT', 22, -14)
  board:SetClipsChildren(true)
  board:SetScript('OnMouseDown', function() self:jump() end)
  board:SetScript('OnMouseUp', function() if self.s then R.release(self.s) end end)
  self.board = board
  board.sky = K.rect(board, 'BACKGROUND', { 1, 1, 1 }, 1, 1)
  board.sky:SetPoint('TOPLEFT', 2, -2); board.sky:SetPoint('BOTTOMRIGHT', -2, 2)
  board.sky:SetGradient('VERTICAL', CreateColor(0.28, 0.07, 0.05, 1), CreateColor(0.05, 0.02, 0.06, 1))
  -- far rocks (slow) and embers
  self.rocks = {}
  for i = 1, 6 do
    local r = K.shape(board, 'BORDER', 'rr14'); r:SetSize(120 + (i * 37) % 90, 60 + (i * 23) % 70)
    r:SetVertexColor(0.12, 0.05, 0.06, 1); r.x = (i - 1) * 120; self.rocks[i] = r
  end
  self.layer = CreateFrame('Frame', nil, board)
  self.layer:SetAllPoints()
  self.layer:SetFrameLevel(board:GetFrameLevel() + 2)
  self.ground = K.rect(self.layer, 'ARTWORK', { 1, 1, 1 }, 1)
  self.ground:SetPoint('BOTTOMLEFT', 2, 2); self.ground:SetPoint('BOTTOMRIGHT', -2, 2); self.ground:SetHeight(R.GROUND)
  self.ground:SetGradient('VERTICAL', CreateColor(0.12, 0.05, 0.04, 1), CreateColor(0.32, 0.12, 0.06, 1))
  self.edge = K.rect(self.layer, 'ARTWORK', C.fire, 0.9, 1)
  self.edge:SetPoint('BOTTOMLEFT', 2, R.GROUND); self.edge:SetPoint('BOTTOMRIGHT', -2, R.GROUND); self.edge:SetHeight(2)
  self.marks = {}
  for i = 1, 8 do local m = K.rect(self.layer, 'ARTWORK', { 1, 0.5, 0.2 }, 0.25, 2); m:SetSize(26, 3); m.x = i * 80; self.marks[i] = m end
  -- the runner
  self.me = CreateFrame('Frame', nil, self.layer)
  self.me:SetFrameLevel(self.layer:GetFrameLevel() + 20)
  self.me.glow = K.shape(self.me, 'BACKGROUND', 'glow'); self.me.glow:SetSize(80, 80); self.me.glow:SetPoint('CENTER'); self.me.glow:SetVertexColor(0.6, 1, 0.35, 0.45)
  self.me.bg = K.shape(self.me, 'BORDER', 'rr6'); self.me.bg:SetAllPoints(); self.me.bg:SetVertexColor(0.1, 0.06, 0.12, 1)
  self.me.icon = self.me:CreateTexture(nil, 'ARTWORK'); self.me.icon:SetPoint('TOPLEFT', 3, -3); self.me.icon:SetPoint('BOTTOMRIGHT', -3, 3)
  self.me.icon:SetTexture(K.spellTexture(A.TALENTS.felDomination.spell)); self.me.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  self.me.line = K.shape(self.me, 'OVERLAY', 'rl6_1'); self.me.line:SetAllPoints(); self.me.line:SetVertexColor(0.6, 1, 0.4, 1)
  self.top = CreateFrame('Frame', nil, board)
  self.top:SetAllPoints()
  self.top:SetFrameLevel(board:GetFrameLevel() + 40)
  self.pop = K.popups(self.top)
  self.scoreT = K.text(self.top, 30, { 1, 1, 1 }, 'RIGHT', K.FONT_NUM, 'OUTLINE'); self.scoreT:SetPoint('TOPRIGHT', -16, -12)
  self.idle = K.text(self.top, 16, C.text, 'CENTER'); self.idle:SetPoint('CENTER', 0, 40)
  self.idle2 = K.text(self.top, 12, C.dim, 'CENTER'); self.idle2:SetPoint('TOP', self.idle, 'BOTTOM', 0, -8)
  local side = K.box(f, 290, R.H, C.panel, C.line, 1)
  side:SetPoint('TOPLEFT', board, 'TOPRIGHT', 16, 0)
  local function stat(y, label, size, color)
    local a = K.text(side, 11, C.dim, 'LEFT'); a:SetPoint('TOPLEFT', 14, y); a:SetText(label)
    local b = K.text(side, size or 22, color or C.text, 'LEFT', K.FONT_NUM); b:SetPoint('TOPLEFT', 14, y - 15)
    return b
  end
  self.distT = stat(-14, 'Distance', 26, C.gold)
  self.soulT = stat(-70, 'Souls', 20, C.fel)
  self.speedT = stat(-118, 'Speed', 16)
  self.bestT = stat(-164, 'Best score', 18, C.dim)
  local note = K.text(side, 11, C.dim, 'LEFT'); note:SetPoint('TOPLEFT', 14, -220); note:SetPoint('TOPRIGHT', -12, -220); note:SetWordWrap(true); note:SetSpacing(2)
  note:SetText('Space, Up, W or a click to jump - tap for a small jump, hold for a big one. Down or S to duck under the fire bats. Jump the fire and the Core Hounds. Souls: +50.')
  self.duckBtn = K.button(side, 126, 40, 'Duck', nil, 'normal', 13)
  self.duckBtn:SetPoint('BOTTOMLEFT', 14, 64)
  self.duckBtn:SetScript('OnMouseDown', function() if self:IsLive() then R.setDuck(self.s, true) end end)
  self.duckBtn:SetScript('OnMouseUp', function() if self.s then R.setDuck(self.s, false) end end)
  self.jumpBtn = K.button(side, 126, 40, 'Jump', nil, 'normal', 13)
  self.jumpBtn:SetPoint('BOTTOMRIGHT', -14, 64)
  self.jumpBtn:SetScript('OnMouseDown', function() self:jump() end)
  self.jumpBtn:SetScript('OnMouseUp', function() if self.s then R.release(self.s) end end)
  self.start = K.button(side, 262, 40, 'Run', function() self:play() end, 'orange', 16)
  self.start:SetPoint('BOTTOMLEFT', 14, 14)
  self:play(true)
end

-- a thing's frame: one of its kind from the pool if there is one (frames are never freed in the game); within a kind
-- only the size differs
function G:thingView(th)
  local v = self.views[th]
  if v then return v end
  v = table.remove(self.pool[th.kind])
  if v then
    v:SetSize(th.w, th.h); v.glow:SetSize(th.w * 2, th.h * 2.6)
    self.views[th] = v
    return v
  end
  v = CreateFrame('Frame', nil, self.layer)
  v:SetSize(th.w, th.h)
  v.glow = K.shape(v, 'BACKGROUND', 'glow'); v.glow:SetPoint('CENTER'); v.glow:SetSize(th.w * 2, th.h * 2.6)
  v.body = K.shape(v, 'ARTWORK', th.kind == 'soul' and 'spark' or 'rr6'); v.body:SetAllPoints()
  if th.kind == 'fire' then v.glow:SetVertexColor(1, 0.5, 0.1, 0.7); K.fill(v.body, 1, 0.42, 0.08, 1)
  elseif th.kind == 'hound' then
    v.glow:SetVertexColor(1, 0.3, 0.1, 0.4); K.fill(v.body, 0.45, 0.12, 0.08, 1)
    v.icon = v:CreateTexture(nil, 'ARTWORK', nil, 1); v.icon:SetSize(30, 30); v.icon:SetPoint('CENTER'); v.icon:SetTexture(K.spellTexture(A.SPELLS.immolate.id)); v.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  elseif th.kind == 'bat' then v.glow:SetVertexColor(1, 0.6, 0.2, 0.6); K.fill(v.body, 0.8, 0.3, 0.1, 1)
    v.wing = K.shape(v, 'ARTWORK', 'spark', 1); v.wing:SetSize(th.w * 1.3, th.h * 1.6); v.wing:SetPoint('CENTER'); v.wing:SetVertexColor(1, 0.8, 0.4, 0.9)
  else v.glow:SetVertexColor(0.5, 1, 0.4, 0.8); v.body:SetVertexColor(0.85, 1, 0.8, 1) end
  self.views[th] = v
  return v
end
function G:drop(th) local v, p = self.views[th], self.pool[th.kind]; v:Hide(); p[#p + 1] = v; self.views[th] = nil end
function G:play(quiet)
  for th in pairs(self.views) do self:drop(th) end
  self.s = R.new(math.random(1, 2000000000))
  self.deadT = nil
  self.bestBefore = self.db.best or 0   -- "New best!" at the end is against this: the best is saved as the run goes
  self.pop:clear()
  self.idle:SetText('Space, Enter or a click to start running'); self.idle2:SetText('Best: ' .. (self.db.best or 0))
  self.waiting = true
  if not quiet then A.sound('open') end
  self:draw()
  self:refresh()
end
function G:jump()
  local s = self.s
  if s.done then return end
  R.jump(s)
end
function G:Show() self.f:Show(); self:refresh() end
function G:Hide() self.f:Hide(); GameTooltip:Hide(); self:OnPause() end
function G:IsLive() return self.s.started and not self.s.done end   -- the run waits for the first jump
function G:OnPause() if self.s then R.letGo(self.s) end end

function G:draw()
  local s = self.s
  local bx, by, bw, bh = R.box(s)
  self.me:SetSize(R.SIZE, (s.duck and R.onGround(s)) and R.SIZE / 2 or R.SIZE)
  self.me:ClearAllPoints(); self.me:SetPoint('BOTTOM', self.board, 'BOTTOMLEFT', R.X, R.GROUND + s.y)
  for _, r in ipairs(self.rocks) do
    r:ClearAllPoints(); r:SetPoint('BOTTOMLEFT', self.board, 'BOTTOMLEFT', r.x, R.GROUND)
  end
  for _, m in ipairs(self.marks) do m:ClearAllPoints(); m:SetPoint('BOTTOMLEFT', self.board, 'BOTTOMLEFT', m.x, R.GROUND - 18) end
  local seen = {}
  for _, th in ipairs(s.things) do
    seen[th] = true
    local v = self:thingView(th)
    v:ClearAllPoints(); v:SetPoint('BOTTOMLEFT', self.board, 'BOTTOMLEFT', th.x, R.GROUND + th.y)
    v:Show()
  end
  for th in pairs(self.views) do if not seen[th] then self:drop(th) end end
  self.scoreT:SetText(s.started and tostring(R.score(s)) or '')
end
function G:refresh()
  local s = self.s
  self.distT:SetText(floor(s.dist / 10) .. ' m')
  self.soulT:SetText(tostring(s.souls))
  self.speedT:SetText(floor(s.speed / 10) .. ' m/s')
  self.bestT:SetText(tostring(self.db.best or 0))
  self.start:SetShown(s.done)
  self.start:SetLabel('Run again')
end

function G:OnUpdate(dt)
  self.pop:update(dt)
  if self.deadT then self.deadT = self.deadT - dt; if self.deadT <= 0 then self.deadT = nil end end
  local s = self.s
  if s.done then return end
  local before = s.dist
  R.update(s, dt)
  if self.waiting and s.started then self.waiting = nil; self.idle:SetText(''); self.idle2:SetText('') end   -- however it started
  local v = s.dist - before
  -- kept right away: a run left in the middle (or a reload) counts too
  local score = R.score(s)
  if s.started and score > (self.db.best or 0) then self.db.best = score end
  for _, r in ipairs(self.rocks) do r.x = r.x - v * 0.25; if r.x < -220 then r.x = r.x + 6 * 120 end end
  for _, m in ipairs(self.marks) do m.x = m.x - v; if m.x < -30 then m.x = m.x + 8 * 80 end end
  for _, e in ipairs(s.events) do
    if e.kind == 'jump' then A.sound('jump')
    elseif e.kind == 'soul' then self.pop:show('+50', R.X, R.GROUND + s.y + 60, C.fel, 15, 0.6); A.sound('coin')
    elseif e.kind == 'crash' then
      A.sound('crit')
      self.deadT = GRACE
      local isNew = score > (self.bestBefore or 0)
      self.idle:SetText((e.what == 'fire' and 'Burned! ' or e.what == 'hound' and 'A Core Hound got you! ' or 'A fire bat got you! ') .. score .. (score == 1 and ' point' or ' points'))
      self.idle2:SetText(isNew and 'New best!' or ('Best: ' .. (self.db.best or 0)))
      self:refresh()
    end
  end
  s.events = {}
  self:draw()
  self.tick = (self.tick or 0) + dt
  if self.tick > 0.2 then self.tick = 0; self:refresh() end
end
function G:OnKey(key)
  if self:IsLive() then
    if key == 'SPACE' or key == 'UP' or key == 'W' then self:jump(); return true end
    if key == 'DOWN' or key == 'S' then R.setDuck(self.s, true); return true end
    return false
  end
  -- no run on: only Enter and Space start one, every other key is the player's own (walking, spells)
  if key ~= 'ENTER' and key ~= 'SPACE' then return false end
  if not self.s.done then self:jump() elseif key == 'ENTER' or not self.deadT then self:play() end
  return true
end
function G:OnKeyUp(key)
  if key == 'SPACE' or key == 'UP' or key == 'W' then R.release(self.s) end
  if key == 'DOWN' or key == 'S' then R.setDuck(self.s, false) end
end

A.RegisterGame({
  key = 'runner', name = 'Fel Runner', order = 23, ready = true, kind = 'action', icon = A.TALENTS.felDomination.spell,
  tagline = 'Run through Molten Core. Jump the fire, duck the bats.',
  bestLine = function() local b = A.db('runner').best; return b and b > 0 and ('Best: ' .. b) or 'Play' end,
  help = {
    '|cffffd040Run as far as you can.|r Space, Up, W or a click to jump - a short tap jumps lower, holding jumps higher. Down or S to duck. A jump pressed just before landing still counts.',
    ' ',
    'Jump over the fire and the Core Hounds; duck under the fire bats. Souls float along the way: 50 points each. It gets faster the further you run.',
  },
  create = function(parent) return G.create(parent) end,
})
