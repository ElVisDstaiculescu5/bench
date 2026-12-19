// scan: read-only. Lists every Claude Code skill, plugin and MCP server it can find,
// with its current state and a rough token cost. Writes catalog.json + catalog.html
// to the Bench data folder. Never changes any Claude Code file.
//
// MCP servers: only the server NAME and transport type are read.
// Commands, args, env, headers and URLs are never read into the catalog.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, isDir, frontmatter, samePath } from './fsutil.mjs';

const tok = s => Math.ceil((s || '').length / 4);   // rough: ~4 characters per token

function short(d) {
  const s = (d || '').replace(/\s+/g, ' ').trim();
  const cut = s.match(/^(.{40,200}?[.!?])(\s|$)/);
  if (cut) return cut[1];
  return s.length > 200 ? s.slice(0, 200).replace(/\s+\S*$/, '') + '…' : s;
}

// Words that hint a tool spends money or needs a sign-in. Only a hint for the user.
const COST_RE = /\bcredits?\b|\bpaid\b|\bbilled\b|\bpricing\b|\bsubscription\b/i;
const AUTH_RE = /\boauth\b|\bsign[- ]?in\b|\blog ?in\b|\bapi key\b/i;
function flags(text) {
  const f = [];
  if (COST_RE.test(text)) f.push('credits');
  if (AUTH_RE.test(text)) f.push('sign-in');
  return f;
}

function readSkill(skillMd, fallbackName) {
  let text;
  try { text = fs.readFileSync(skillMd, 'utf8'); } catch { return null; }
  const fm = frontmatter(text);
  const name = (fm.name || fallbackName).trim();
  const desc = (fm.description || '').replace(/\s+/g, ' ').trim();
  return { name, desc, fullTokens: tok(text) };
}

// Skill folders: <dir>/<skill>/SKILL.md
function skillDirs(dir) {
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => ({ folder: e.name, file: path.join(dir, e.name, 'SKILL.md') }))
    .filter(x => fs.existsSync(x.file));
}

export function scan(P, { cwd = process.cwd() } = {}) {
  const settings = readJson(P.settings, {}) || {};
  const overrides = settings.skillOverrides || {};
  const enabled = settings.enabledPlugins || {};
  const tools = [];
  const warnings = [];

  const listingTokens = (name, desc, state) =>
    state === 'on' ? tok(`- ${name}: ${desc}`) : state === 'name-only' ? tok(`- ${name}`) : 0;

  // 1. User skills in ~/.claude/skills (switchable with skillOverrides)
  for (const { folder, file } of skillDirs(P.skills)) {
    if (folder === 'synced') continue;
    const s = readSkill(file, folder);
    if (!s) continue;
    const state = overrides[s.name] || 'on';
    tools.push({
      id: `skill:${s.name}`, kind: 'skill', name: s.name, source: 'user', switchable: true, state,
      short: short(s.desc), desc: s.desc, flags: flags(`${s.name} ${s.desc}`),
      tokens: { listing: listingTokens(s.name, s.desc, state), full: s.fullTokens, ifOn: listingTokens(s.name, s.desc, 'on'), ifNameOnly: listingTokens(s.name, s.desc, 'name-only') },
    });
  }

  // 2. claude.ai synced skills: shown, but Claude Code settings cannot switch them
  const synced = path.join(P.skills, 'synced');
  if (isDir(synced)) {
    for (const acct of fs.readdirSync(synced)) {
      for (const { folder, file } of skillDirs(path.join(synced, acct))) {
        const s = readSkill(file, folder);
        if (!s) continue;
        tools.push({
          id: `synced:${s.name}`, kind: 'skill', name: s.name, source: 'claude.ai', switchable: false, state: 'on',
          short: short(s.desc), desc: s.desc, flags: flags(`${s.name} ${s.desc}`),
          tokens: { listing: listingTokens(s.name, s.desc, 'on'), full: s.fullTokens },
        });
      }
    }
  }

  // 3. Project skills in <cwd>/.claude/skills (read only, reported for the current folder)
  const projSkills = path.join(cwd, '.claude', 'skills');
  const sameAsUser = samePath(projSkills, P.skills);
  for (const { folder, file } of sameAsUser ? [] : skillDirs(projSkills)) {
    const s = readSkill(file, folder);
    if (!s) continue;
    const state = overrides[s.name] || 'on';
    tools.push({
      id: `project-skill:${s.name}`, kind: 'skill', name: s.name, source: 'project', switchable: true, state,
      short: short(s.desc), desc: s.desc, flags: flags(`${s.name} ${s.desc}`),
      tokens: { listing: listingTokens(s.name, s.desc, state), full: s.fullTokens, ifOn: listingTokens(s.name, s.desc, 'on'), ifNameOnly: listingTokens(s.name, s.desc, 'name-only') },
    });
  }

  // 4. Installed plugins (switchable with enabledPlugins). Their skills follow the plugin.
  const installed = readJson(path.join(P.plugins, 'installed_plugins.json'), null);
  if (installed && installed.plugins && typeof installed.plugins === 'object') {
    for (const [pid, entries] of Object.entries(installed.plugins)) {
      // Use the user-wide install. A plugin installed only for a project is shown, not switched.
      const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean);
      const userInst = list.filter(e => !e.scope || e.scope === 'user').pop();
      const inst = userInst || list[list.length - 1];
      const dir = inst && inst.installPath;
      const pname = pid.split('@')[0];
      const projectOnly = !userInst;
      const state = projectOnly ? 'project' : pid in enabled ? (enabled[pid] ? 'on' : 'off') : 'unknown';
      const pskills = [];
      for (const { folder, file } of skillDirs(dir ? path.join(dir, 'skills') : '')) {
        const s = readSkill(file, folder);
        if (s) pskills.push(s);
      }
      const pj = readJson(dir ? path.join(dir, '.claude-plugin', 'plugin.json') : '', {}) || {};
      const desc = (pj.description || '').replace(/\s+/g, ' ').trim();
      const live = state === 'on' || state === 'unknown';
      const ifOn = pskills.reduce((n, s) => n + listingTokens(`${pname}:${s.name}`, s.desc, 'on'), 0);
      const allDesc = [desc, ...pskills.map(s => s.desc)].join(' ');
      tools.push({
        id: `plugin:${pid}`, kind: 'plugin', name: pname, source: projectOnly ? 'project-plugin' : 'plugin', switchable: !projectOnly, state,
        short: short(desc) || `${pskills.length} skills`, desc: allDesc, flags: flags(`${pname} ${desc}`),
        skills: pskills.map(s => s.name),
        tokens: { listing: live ? ifOn : 0, full: pskills.reduce((n, s) => n + s.fullTokens, 0), ifOn, ifNameOnly: 0 },
      });
    }
  } else if (isDir(P.plugins)) {
    warnings.push('No installed_plugins.json found; plugins skipped.');
  }

  // 5. MCP servers: names and transport type only (user scope + this project)
  const cj = readJson(P.claudeJson, null);
  const addMcp = (servers, scope) => {
    if (!servers || typeof servers !== 'object') return;
    for (const [name, cfg] of Object.entries(servers)) {
      const type = (cfg && typeof cfg.type === 'string') ? cfg.type : (cfg && cfg.command ? 'stdio' : 'unknown');
      tools.push({
        id: `mcp:${name}`, kind: 'mcp', name, source: scope, switchable: false, state: 'on',
        transport: type, short: '', flags: [], tokens: { listing: null, full: null },
      });
    }
  };
  if (cj) {
    addMcp(cj.mcpServers, 'user');
    const proj = cj.projects && (cj.projects[cwd] || cj.projects[cwd.replace(/\\/g, '/')]);
    if (proj) addMcp(proj.mcpServers, 'local');
  }
  const projMcp = readJson(path.join(cwd, '.mcp.json'), null);
  if (projMcp) addMcp(projMcp.mcpServers, 'project');

  // Same id twice (e.g. same skill name in two places): keep the first, warn.
  const seen = new Set();
  const unique = [];
  for (const t of tools) {
    if (seen.has(t.id)) { warnings.push(`Duplicate ${t.id} (kept the first one).`); continue; }
    seen.add(t.id); unique.push(t);
  }
  unique.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

  const sum = arr => arr.reduce((n, t) => n + (t.tokens.listing || 0), 0);
  const totals = {
    skills: unique.filter(t => t.kind === 'skill').length,
    plugins: unique.filter(t => t.kind === 'plugin').length,
    mcp: unique.filter(t => t.kind === 'mcp').length,
    on: unique.filter(t => t.state === 'on').length,
    nameOnly: unique.filter(t => t.state === 'name-only').length,
    off: unique.filter(t => t.state === 'off').length,
    listingTokens: sum(unique),
  };
  return { tool: 'bench', version: 1, scannedAt: new Date().toISOString(), totals, warnings, tools: unique };
}
