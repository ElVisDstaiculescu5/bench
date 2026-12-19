// bench kits init: make a starter kits.json from what is installed now.
// - Each user skill goes to the first matching group (keyword list in groups.json).
// - Skills that match no group go to core, so nothing you use now gets hidden by surprise.
// - Skills that are "off" now go to the off list; "user-invocable-only" skills stay out.
// - Plugins your settings turn on go to core, ones turned off go to the off list.
//   Plugins your settings do not name, and project-only plugins, stay out.
// - Never overwrites an existing kits file unless --force (and then backs it up first).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from './scan.mjs';
import { writeAtomic } from './fsutil.mjs';
import { SELF_ID } from './kits.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function keywordRe(kw) {
  const k = kw.trim().toLowerCase();
  const prefix = k.endsWith('*');
  const body = esc(prefix ? k.slice(0, -1) : k);
  return new RegExp(`(^|[^a-z0-9])${body}${prefix ? '' : 's?(?![a-z0-9])'}`, 'i');
}

export function loadGroups(file = path.join(HERE, 'groups.json')) {
  const g = JSON.parse(fs.readFileSync(file, 'utf8')).groups;
  return g.map(x => ({ ...x, res: x.keywords.map(keywordRe) }));
}

export function groupFor(groups, name, desc) {
  const hay = `${name.replace(/[-_]/g, ' ')} ${desc || ''}`;
  return groups.find(g => g.res.some(r => r.test(hay))) || null;
}

export function buildStarterKits(cat, groups) {
  const core = new Set([SELF_ID]);
  const off = new Set();
  const kits = {};
  for (const t of cat.tools) {
    if (t.kind === 'skill' && t.source === 'user') {
      if (t.state === 'off') { off.add(t.id); continue; }
      if (t.state === 'user-invocable-only') continue;      // Bench leaves these alone
      const g = groupFor(groups, t.name, t.desc || t.short);
      if (!g) { core.add(t.id); continue; }
      (kits[g.id] ||= { label: g.label, tools: [] }).tools.push(t.id);
    } else if (t.kind === 'plugin' && t.switchable) {
      // Only plugins your settings already name. Others stay untouched.
      if (t.state === 'off') off.add(t.id); else if (t.state === 'on') core.add(t.id);
    }
  }
  const order = groups.map(g => g.id).filter(id => kits[id]);
  return {
    version: 1,
    _help: 'Kits are lists of exact tool ids from "bench scan". core is always on. off stays off unless a picked kit names it. Skills in no kit show as name only. Move ids between lists freely; Bench never rewrites this file unless you run "bench kits init --force".',
    core: [...core].sort(),
    kits: Object.fromEntries(order.map(id => [id, { label: kits[id].label, tools: kits[id].tools.sort() }])),
    off: [...off].sort(),
  };
}

export function cmdKitsInit(P, { force, dry, cwd = process.cwd(), log = console.log } = {}) {
  const exists = fs.existsSync(P.kits);
  if (exists && !force && !dry) { log(`A kits file already exists: ${P.kits}\nBench will not overwrite it. Use --force to replace it (it is backed up first), or --dry-run to preview.`); return 1; }
  const out = buildStarterKits(scan(P, { cwd }), loadGroups());
  const text = JSON.stringify(out, null, 2) + '\n';
  log(`Starter kits: core ${out.core.length} · ` + (Object.entries(out.kits).map(([id, k]) => `${id} ${k.tools.length}`).join(' · ') || 'no kits') + ` · off ${out.off.length}`);
  if (dry) { log('(dry run: nothing written)'); return 0; }
  if (exists) {
    const bak = `${P.kits}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
    fs.copyFileSync(P.kits, bak);
    log(`Old kits file saved as ${bak}`);
  }
  writeAtomic(P.kits, text);
  log(`Saved ${P.kits}. Check it, then try: bench use <kit> --dry-run`);
  return 0;
}

export function cmdKitsList(P, { log = console.log, load } = {}) {
  const K = load(P.kits);
  if (!K.ok) { log(K.error); return 1; }
  log(`core (always on): ${K.kits.core.length} tools`);
  for (const [id, k] of Object.entries(K.kits.kits)) log(`${id}${k.label ? ` — ${k.label}` : ''}: ${(k.tools || []).length} tools`);
  log(`off: ${K.kits.off.length} tools`);
  return 0;
}
