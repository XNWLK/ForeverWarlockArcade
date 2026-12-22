// Checks every game function, frame method, frame template and event the arcade addon uses against the published lists
// of what the WoW: Forever client has (private/ref/*.lua: published lists of that client's functions; not in the repository).
// A name that is not on the lists is either guarded in the code (listed in GUARDED below, with the reason) or a mistake.
//   node tools/check-api.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), REF = path.join(ROOT, 'private', 'ref'), ADDON = path.join(ROOT, 'WarlockArcade');
// (the exit code stays 0, a fresh copy of the repository cannot have the lists - but nobody may take that for a pass:
// check-all.js shows a line that starts with SKIPPED in its summary)
if (!fs.existsSync(path.join(REF, 'GlobalAPI.lua'))) {
  console.log('!'.repeat(100) + '\n!!!! NOTHING WAS CHECKED. Do not release from here: a name the game does not have breaks the addon for everyone.\n' +
    '!!!! The lists of the Forever client belong in ' + REF + ' (not in the repository, see the backup).\n' + '!'.repeat(100) +
    '\n!!!! SKIPPED !!!! NOT CHECKED against the Forever client: private/ref/ is missing');
  process.exit(0);
}
const names = f => new Set((fs.readFileSync(path.join(REF, f), 'utf8').match(/"([^"\n]+)"/g) || []).map(s => s.slice(1, -1)));
const api = names('GlobalAPI.lua'), framexml = names('FrameXML.lua'), frames = names('Frames.lua'), mixins = names('Mixins.lua'),
  widget = names('WidgetAPI.lua'), templates = names('Templates.lua'), events = names('Events.lua');

// Lua-made namespaces of the game: the lists hold e.g. "TooltipUtil.GetDisplayedItem", so "TooltipUtil" itself exists.
const namespaces = new Set();
[api, framexml].forEach(set => set.forEach(n => { const i = n.indexOf('.'); if (i > 0) namespaces.add(n.slice(0, i)); }));
const LUA = new Set(('assert error getmetatable ipairs next pairs pcall xpcall print rawequal rawget rawset select setmetatable tonumber tostring type unpack ' +
  'string table math coroutine bit date time strsplit strtrim tinsert tremove floor format _G').split(' '));
const KEYWORDS = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' '));
// Not on the lists, used on purpose. Each is either the addon's own, a plain constant / font object of the game that the
// lists do not cover, or read behind an "exists?" test.
const GUARDED = {
  WarlockArcadeDB: "the addon's saved settings", WarlockArcadeFrame: "the addon's window",
  SLASH_WARLOCKARCADE1: 'slash command', SLASH_WARLOCKARCADE2: 'slash command', SlashCmdList: "the game's slash command table",
  UISpecialFrames: "the game's list of windows Escape closes (a table, the lists hold functions); used the way ItemRack and the Warlock Sim addon do",
  WOW_WEB: 'set only by the web page (web/wow-dom.js); nil in the game',
  GameTooltip: "the game's tooltip frame", UIParent: "the game's main frame",
  Minimap: 'the minimap (named in its layout file, not on the frame list); "or MinimapCluster.Minimap" fallback, tested before use; the Warlock Sim addon uses it the same way',
  WarlockArcadeMinimapButton: "the addon's minimap button",
};
const strip = src => src.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, ' ').replace(/--[^\n]*/g, ' ')
  .replace(/\[(=*)\[[\s\S]*?\]\1\]/g, m => '"' + ' '.repeat(Math.max(0, m.length - 2)) + '"');
let problems = 0, checked = { functions: 0, methods: 0, templates: 0, events: 0 };
const say = (file, what) => { problems++; console.log('  ' + file + ': ' + what); };

const files = [];
(function walk(dir) { fs.readdirSync(dir, { withFileTypes: true }).forEach(e => { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.lua') && e.name !== 'Data.lua') files.push(path.relative(ADDON, p)); }); })(ADDON);
// methods the arcade defines itself (function X:name, X.name = function, name = function(self ...): not the game's
const OWN = new Set();
files.forEach(file => {
  const src = fs.readFileSync(path.join(ADDON, file), 'utf8');
  (src.match(/function\s+[\w.]+[:.](\w+)\s*\(/g) || []).forEach(m => OWN.add(m.match(/[:.](\w+)\s*\($/)[1]));
  (src.match(/[.](\w+)\s*=\s*(function|K\.\w+)/g) || []).forEach(m => OWN.add(m.match(/^[.](\w+)/)[1]));
});
files.forEach(file => {
  const raw = strip(fs.readFileSync(path.join(ADDON, file), 'utf8'));
  // templates and events are inside strings: look at them before the strings are blanked
  (raw.match(/CreateFrame\([^)]*\)/g) || []).forEach(c => {
    const m = c.match(/,\s*(?:BackdropTemplateMixin and )?'([A-Za-z]+(?:Template|Button)[A-Za-z]*)'/);
    if (m && !m[1].startsWith('WarlockArcade')) { checked.templates++; /* a frame name of the addon's own is not a template */ if (!templates.has(m[1])) say(file, 'frame template "' + m[1] + '" is not in the Forever client'); }
  });
  (raw.match(/RegisterEvent\('([A-Z_]+)'\)/g) || []).forEach(c => { const e = c.match(/'([A-Z_]+)'/)[1]; checked.events++; if (!events.has(e)) say(file, 'event ' + e + ' is not in the Forever client'); });
  const code = raw.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");   // one pass, so an apostrophe inside "..." is not taken for the start of a text
  // names made local somewhere in the file
  const locals = new Set(['self', 'A', 'ADDON', '_']);
  (code.match(/\blocal\s+function\s+([A-Za-z_]\w*)/g) || []).forEach(m => locals.add(m.split(/\s+/)[2]));
  (code.match(/\blocal\s+([A-Za-z_][\w\s,]*?)(?==|\n|$| in\b)/g) || []).forEach(m => m.replace(/^local\s+/, '').split(',').forEach(n => locals.add(n.trim().split(/\s/)[0])));
  (code.match(/function\s*[\w.:]*\s*\(([^)]*)\)/g) || []).forEach(m => m.replace(/^[^(]*\(/, '').replace(')', '').split(',').forEach(n => locals.add(n.trim())));
  (code.match(/\bfor\s+([\w\s,]+?)\s+(?:in|=)/g) || []).forEach(m => m.replace(/^for\s+/, '').replace(/\s+(in|=)$/, '').split(',').forEach(n => locals.add(n.trim())));
  // C_Something.Function
  const seen = new Set();
  (code.match(/\bC_\w+\.\w+/g) || []).forEach(n => { if (seen.has(n)) return; seen.add(n); checked.functions++; if (!api.has(n)) say(file, n + ' is not in the Forever client'); });
  (code.match(/\bTooltipUtil\.\w+/g) || []).forEach(n => { if (seen.has(n)) return; seen.add(n); checked.functions++; if (!framexml.has(n)) say(file, n + ' is not in the Forever client'); });
  // plain globals: an identifier that is not a field, not a table key, not local
  const re = /([.:]?)\s*\b([A-Za-z_]\w*)\b(\s*=(?!=))?/g;
  let m;
  while ((m = re.exec(code))) {
    const [, dot, name, assign] = m;
    if (dot || KEYWORDS.has(name) || locals.has(name) || LUA.has(name) || seen.has(name) || /^C_\w+$/.test(name)) continue;
    if (assign) { const before = code.slice(0, m.index).replace(/\s+$/, '').slice(-1); if (before === '{' || before === ',') continue; }   // a table key
    seen.add(name); checked.functions++;
    if (api.has(name) || framexml.has(name) || frames.has(name) || mixins.has(name) || GUARDED[name] || namespaces.has(name)) continue;
    say(file, 'global "' + name + '" is not in the Forever client (line ' + code.slice(0, m.index).split('\n').length + ')');
  }
  // methods called on frames, font strings and textures
  const own = new Set(['gsub', 'find', 'match', 'sub', 'lower', 'upper', 'gmatch', 'format', 'rep', 'byte', 'reverse', 'len', 'AddMessage', ...OWN,
    'SetBackdrop', 'SetBackdropColor', 'SetBackdropBorderColor']);   // from BackdropTemplate (a Lua mixin, on the Mixins list); only called behind 'if frame.SetBackdrop'
  const ms = new Set();
  (code.match(/:([A-Za-z_]\w*)\s*\(/g) || []).forEach(c => ms.add(c.slice(1).replace(/\s*\($/, '')));
  ms.forEach(n => { if (own.has(n)) return; checked.methods++; if (!widget.has(n)) say(file, 'method :' + n + '() is not in the Forever client'); });
});
console.log((problems ? 'FAIL: ' + problems + ' names are not on the Forever lists' : 'OK: everything the addon uses exists in the Forever client') +
  ' (' + checked.functions + ' functions and globals, ' + checked.methods + ' frame methods, ' + checked.templates + ' templates, ' + checked.events + ' events checked)');
process.exit(problems ? 1 : 0);
