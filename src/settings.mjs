// Safe access to Claude Code's user settings.json.
// Bench only ever changes two keys: "skillOverrides" and "enabledPlugins".
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic, stripBom, BOM, samePath } from './fsutil.mjs';

export const OVERRIDE_VALUES = ['on', 'off', 'name-only', 'user-invocable-only'];
const KEEP_BACKUPS = 20;
const PRIVATE = 0o600;   // backups can hold API keys from "env": owner only

// Read and check the shape. Returns { ok, raw, data, exists } or { ok:false, error }.
export function readSettings(file) {
  let raw = '';
  if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8');
  let data = {};
  if (stripBom(raw).trim()) {
    try { data = JSON.parse(stripBom(raw)); } catch (e) { return { ok: false, error: `settings.json is not valid JSON (${e.message}). Bench will not touch it.` }; }
  }
  const problems = shapeProblems(data);
  if (problems.length) return { ok: false, error: `settings.json has a shape Bench does not know, so Bench will not touch it:\n  ${problems.join('\n  ')}` };
  return { ok: true, raw, data, exists: fs.existsSync(file) };
}

export function shapeProblems(data) {
  const p = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['the top level is not an object'];
  const so = data.skillOverrides;
  if (so !== undefined) {
    if (!so || typeof so !== 'object' || Array.isArray(so)) p.push('"skillOverrides" is not an object');
    else for (const [k, v] of Object.entries(so)) if (!OVERRIDE_VALUES.includes(v)) p.push(`"skillOverrides"."${k}" has unknown value ${JSON.stringify(v)}`);
  }
  const ep = data.enabledPlugins;
  if (ep !== undefined) {
    if (!ep || typeof ep !== 'object' || Array.isArray(ep)) p.push('"enabledPlugins" is not an object');
    else for (const [k, v] of Object.entries(ep)) if (typeof v !== 'boolean') p.push(`"enabledPlugins"."${k}" is not true/false`);
  }
  return p;
}

// The two keys Bench manages, in a fixed order, to spot changes made outside Bench.
export function snapshot(data) {
  const sorted = o => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return JSON.stringify({ s: sorted(data.skillOverrides), p: sorted(data.enabledPlugins) });
}

// Apply a plan to a copy of the settings. Returns the new object and a list of changes.
export function applyPlan(data, plan) {
  const next = structuredClone(data);
  const over = { ...(next.skillOverrides || {}) };
  const ep = { ...(next.enabledPlugins || {}) };
  const changes = [];
  for (const [name, want] of Object.entries(plan.skills)) {
    const now = over[name] || 'on';
    if (now === want) continue;
    changes.push({ id: `skill:${name}`, from: now, to: want });
    if (want === 'on') delete over[name]; else over[name] = want;
  }
  for (const [id, want] of Object.entries(plan.plugins)) {
    const now = id in ep ? ep[id] : undefined;
    if (now === want) continue;
    changes.push({ id: `plugin:${id}`, from: now === undefined ? 'unset' : now ? 'on' : 'off', to: want ? 'on' : 'off' });
    ep[id] = want;
  }
  if (Object.keys(over).length || 'skillOverrides' in next) next.skillOverrides = over;
  if (Object.keys(ep).length || 'enabledPlugins' in next) next.enabledPlugins = ep;
  return { next, changes };
}

// Keep the file's own indent: tabs, N spaces, or none (one line).
function indentOf(raw) {
  const body = stripBom(raw).trim();
  if (body && !body.includes('\n')) return 0;
  const m = body.match(/\n([ \t]+)"/);
  return m ? m[1] : 2;
}

export function backupDir(dataDir) { return path.join(dataDir, 'backups'); }
export function originalFile(dataDir) { return path.join(backupDir(dataDir), 'original-settings.json'); }
export function originalMissingFile(dataDir) { return path.join(backupDir(dataDir), 'original-settings.missing'); }

// Timestamped backups only (the original is kept apart and never pruned).
export function listBackups(dataDir) {
  const d = backupDir(dataDir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => /^settings\.\d{4}-.+\.json$/.test(f)).sort().map(f => path.join(d, f));
}

function ensureBackupDir(dataDir) {
  const d = backupDir(dataDir);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

// Before Bench's very first change: keep the settings as they were, forever.
export function keepOriginal(before, dataDir) {
  ensureBackupDir(dataDir);
  const orig = originalFile(dataDir), missing = originalMissingFile(dataDir);
  if (fs.existsSync(orig) || fs.existsSync(missing)) return;
  if (before.exists) fs.writeFileSync(orig, before.raw, { mode: PRIVATE });
  else fs.writeFileSync(missing, 'settings.json did not exist before Bench changed it.\n', { mode: PRIVATE });
}

export function makeBackup(raw, dataDir) {
  const d = ensureBackupDir(dataDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let file = path.join(d, `settings.${stamp}.json`);
  for (let i = 1; fs.existsSync(file); i++) file = path.join(d, `settings.${stamp}-${i}.json`);
  fs.writeFileSync(file, raw, { mode: PRIVATE });
  const all = listBackups(dataDir);
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) fs.rmSync(old, { force: true });
  return file;
}

// Text for settings.json: same BOM, line ending and indent as before.
export function settingsText(before, next) {
  const eol = before.raw.includes('\r\n') ? '\r\n' : '\n';
  const bom = before.raw.startsWith(BOM) ? BOM : '';
  return bom + JSON.stringify(next, null, indentOf(before.raw)).replace(/\n/g, eol) + eol;
}

// Write the new settings: back up first, and stop if the file changed since we read it
// (checked again just before the final rename).
export function writeSettings(file, before, next, dataDir) {
  const changed = () => {
    const nowRaw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (nowRaw !== before.raw) throw new Error('settings.json changed while Bench was working. Nothing was written. Run the command again.');
  };
  changed();
  keepOriginal(before, dataDir);
  const backup = before.exists ? makeBackup(before.raw, dataDir) : null;
  writeAtomic(file, settingsText(before, next), { check: changed });
  return backup;
}

// Settings files that can win over the user file. We only report them.
export function overridingFiles(cwd, userSettings, env = process.env) {
  const managed = env.BENCH_MANAGED_SETTINGS || (process.platform === 'win32'
    ? path.join(env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')
    : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : '/etc/claude-code/managed-settings.json');
  const files = [
    { file: managed, label: 'managed (organisation) settings' },
    { file: path.join(cwd, '.claude', 'settings.json'), label: 'project settings' },
    { file: path.join(cwd, '.claude', 'settings.local.json'), label: 'project local settings' },
  ];
  const hits = [];
  for (const f of files) {
    if (samePath(f.file, userSettings)) continue;
    try {
      const d = JSON.parse(stripBom(fs.readFileSync(f.file, 'utf8')));
      const keys = ['skillOverrides', 'enabledPlugins'].filter(k => d && k in d);
      if (keys.length) hits.push({ ...f, keys });
    } catch { /* missing or unreadable: nothing to report */ }
  }
  return hits;
}
