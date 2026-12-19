// Kits file (~/.bench/kits.json). A kit is a list of exact tool ids, as `bench scan` shows them:
//   skill:<name>            a skill in ~/.claude/skills
//   plugin:<name>@<market>  an installed plugin
// {
//   "version": 1,
//   "core": ["skill:find-skills"],                      always on
//   "kits": { "film": { "label": "Film", "tools": ["skill:shot-director", "plugin:watch@claude-video"] } },
//   "off":  ["skill:old-thing"]                         always off, unless a picked kit names it
// }
// Skills in no kit become "name-only": the agent sees the name and can still suggest them.
// Skills you set to "off" or "user-invocable-only" yourself are left alone
// (an "off" skill comes on only when a picked kit names it).
// Plugins in no kit and not in "off" are never touched.
import { readJson } from './fsutil.mjs';
import fs from 'node:fs';

export const SELF_ID = 'skill:bench';   // the switcher skill is always on
const ID_RE = /^(skill|plugin):\S+$/;

export function loadKits(file) {
  if (!fs.existsSync(file)) return { ok: false, error: `No kits file yet: ${file}` };
  const k = readJson(file, undefined);
  if (k === undefined) return { ok: false, error: `Kits file is not valid JSON: ${file}` };
  const errors = [];
  if (!k || typeof k !== 'object' || Array.isArray(k)) errors.push('Kits file must be a JSON object.');
  else {
    const list = (v, where) => {
      if (v === undefined) return [];
      if (!Array.isArray(v)) { errors.push(`${where} must be a list.`); return []; }
      for (const id of v) if (typeof id !== 'string' || !ID_RE.test(id)) errors.push(`${where}: bad tool id ${JSON.stringify(id)} (use skill:<name> or plugin:<id>).`);
      return v;
    };
    list(k.core, 'core');
    list(k.off, 'off');
    if (!k.kits || typeof k.kits !== 'object' || Array.isArray(k.kits)) errors.push('"kits" must be an object of kits.');
    else for (const [id, kit] of Object.entries(k.kits)) {
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || id === 'core' || id === 'all') errors.push(`Bad kit name "${id}".`);
      if (!kit || typeof kit !== 'object') { errors.push(`Kit "${id}" must be an object.`); continue; }
      list(kit.tools, `kits.${id}.tools`);
    }
  }
  if (errors.length) return { ok: false, error: errors.join('\n') };
  return { ok: true, kits: { core: k.core || [], off: k.off || [], kits: k.kits } };
}

// Which kit names the user asked for. "core" alone = no extra kits; "all" = every kit.
export function pickKits(kits, words) {
  const names = Object.keys(kits.kits);
  const picked = words.includes('all') ? names : words.filter(w => w !== 'core');
  const unknown = picked.filter(w => !names.includes(w));
  return { picked: [...new Set(picked)], unknown, names };
}

// Work out the wanted state of every switchable tool.
export function planKits(cat, kits, picked) {
  const wantOn = new Set([SELF_ID, ...kits.core, ...picked.flatMap(id => kits.kits[id].tools || [])]);
  const named = new Set([...kits.core, ...kits.off, ...Object.values(kits.kits).flatMap(k => k.tools || [])]);
  const offSet = new Set(kits.off.filter(id => !wantOn.has(id)));
  const skills = {};   // name -> on | name-only | off
  const plugins = {};  // plugin id -> true | false
  const known = new Set();
  const kept = [];     // settings the user made by hand that Bench leaves alone
  for (const t of cat.tools) {
    if (t.kind === 'skill' && t.source === 'user') {
      known.add(t.id);
      // "user-invocable-only" is never Bench's choice: leave it as it is.
      if (t.state === 'user-invocable-only') { kept.push(t.id); continue; }
      // A skill you switched off yourself stays off, unless a picked kit names it.
      if (t.state === 'off' && !wantOn.has(t.id)) { skills[t.name] = 'off'; continue; }
      skills[t.name] = wantOn.has(t.id) ? 'on' : offSet.has(t.id) ? 'off' : 'name-only';
    } else if (t.kind === 'plugin' && t.switchable) {
      known.add(t.id);
      if (wantOn.has(t.id)) plugins[t.id.slice(7)] = true;
      else if (named.has(t.id)) plugins[t.id.slice(7)] = false;
    }
  }
  const missing = [...named].filter(id => !known.has(id) && id !== SELF_ID).sort();
  return { skills, plugins, missing, kept };
}
