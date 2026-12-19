// use / status / doctor
import fs from 'node:fs';
import path from 'node:path';
import { scan } from './scan.mjs';
import { readJson, writeAtomic, stripBom, samePath } from './fsutil.mjs';
import { loadKits, pickKits, planKits } from './kits.mjs';
import { readSettings, applyPlan, writeSettings, overridingFiles, listBackups, makeBackup, shapeProblems,
  snapshot, keepOriginal, backupDir, originalFile, originalMissingFile } from './settings.mjs';

const k = n => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

// Rough tokens that load in every new chat if the plan is applied.
function tokensAfter(cat, plan) {
  let n = 0;
  for (const t of cat.tools) {
    if (t.kind === 'skill' && t.source === 'user' && t.name in plan.skills) {
      const w = plan.skills[t.name];
      n += w === 'on' ? t.tokens.ifOn : w === 'name-only' ? t.tokens.ifNameOnly : 0;
    } else if (t.kind === 'plugin' && t.id.slice(7) in plan.plugins) {
      n += plan.plugins[t.id.slice(7)] ? t.tokens.ifOn : 0;
    } else n += t.tokens.listing || 0;
  }
  return n;
}

function counts(plan) {
  const v = Object.values(plan.skills);
  return { on: v.filter(x => x === 'on').length, half: v.filter(x => x === 'name-only').length, off: v.filter(x => x === 'off').length };
}

export function cmdUse(P, words, { dry, verbose, cwd = process.cwd(), log = console.log } = {}) {
  const K = loadKits(P.kits);
  if (!K.ok) { log(K.error); log('Make one with: bench kits init'); return 1; }
  if (!words.length) { log(`Pick a kit: bench use <${['core', ...Object.keys(K.kits.kits), 'all'].join('|')}> [more] [--dry-run]`); return 1; }
  const { picked, unknown, names } = pickKits(K.kits, words);
  if (unknown.length) { log(`Unknown kit: ${unknown.join(', ')}. Kits: ${names.join(', ') || '(none)'}`); return 1; }

  const S = readSettings(P.settings);
  if (!S.ok) { log(S.error); return 1; }
  const cat = scan(P, { cwd });
  const plan = planKits(cat, K.kits, picked);
  const { next, changes } = applyPlan(S.data, plan);
  const c = counts(plan);

  log(`Kit: ${picked.length ? picked.join(' + ') : 'core only'}`);
  log(`  skills: ${c.on} on · ${c.half} name only · ${c.off} off`);
  const pOn = Object.entries(plan.plugins).filter(([, v]) => v).map(([id]) => id.split('@')[0]);
  if (Object.keys(plan.plugins).length) log(`  plugins on: ${pOn.join(', ') || 'none'}`);
  log(`  about ${k(cat.totals.listingTokens)} → ${k(tokensAfter(cat, plan))} tokens in every new chat`);
  if (!changes.length) log('  no changes: settings already match');
  else {
    log(`  ${changes.length} change${changes.length > 1 ? 's' : ''}:`);
    const show = verbose ? changes : changes.slice(0, 12);
    for (const ch of show) log(`    ${ch.id}: ${ch.from} → ${ch.to}`);
    if (show.length < changes.length) log(`    … and ${changes.length - show.length} more (add --verbose to see all)`);
  }
  for (const id of plan.missing) log(`  note: ${id} is in your kits but not installed`);
  if (plan.kept.length) log(`  kept as you set them: ${plan.kept.join(', ')}`);
  for (const o of overridingFiles(cwd, P.settings)) log(`  note: ${o.label} also set ${o.keys.join(', ')} (${o.file}); they can win over Bench`);

  if (dry) { log('(dry run: nothing written)'); return 0; }
  let backup = null;
  if (changes.length) backup = writeSettings(P.settings, S, next, P.data);
  writeAtomic(P.state, JSON.stringify({ kits: picked, at: new Date().toISOString(), v: 2, snapshot: snapshot(changes.length ? next : S.data) }, null, 2) + '\n');
  if (backup) log(`Backup: ${backup}`);
  log(changes.length ? 'Saved. It starts in your next new chat.' : 'Saved kit choice.');
  return 0;
}

// find: which tools match these words, their state, and which kits hold them.
export function cmdFind(P, words, { cwd = process.cwd(), log = console.log } = {}) {
  if (!words.length) { log('Use: bench find <words>'); return 1; }
  const cat = scan(P, { cwd });
  const K = loadKits(P.kits);
  const kitsOf = id => !K.ok ? [] : [
    ...(K.kits.core.includes(id) ? ['core'] : []),
    ...Object.entries(K.kits.kits).filter(([, k]) => (k.tools || []).includes(id)).map(([n]) => n),
    ...(K.kits.off.includes(id) ? ['off-list'] : []),
  ];
  const ws = words.map(w => w.toLowerCase());
  const hits = cat.tools.filter(t => ws.every(w => `${t.name} ${t.desc || t.short}`.toLowerCase().includes(w)));
  if (!hits.length) { log(`No tool matches "${words.join(' ')}".`); return 1; }
  for (const t of hits.slice(0, 25)) {
    const ks = kitsOf(t.id);
    log(`${t.id}  [${t.state}${t.switchable ? '' : ', fixed'}]${ks.length ? `  kits: ${ks.join(', ')}` : ''}`);
    if (t.short) log(`    ${t.short}`);
  }
  if (hits.length > 25) log(`… and ${hits.length - 25} more. Add more words to narrow it.`);
  return 0;
}

export function cmdStatus(P, { log = console.log } = {}) {
  const st = readJson(P.state, null);
  const S = readSettings(P.settings);
  if (!S.ok) { log('Bench: settings.json cannot be read safely. Run "bench doctor".'); return 1; }
  const over = S.data.skillOverrides || {};
  const half = Object.values(over).filter(v => v === 'name-only').length;
  const off = Object.values(over).filter(v => v === 'off').length;
  const kits = st && st.kits ? (st.kits.length ? st.kits.join(' + ') : 'core only') : 'none picked';
  const since = st && st.at ? ` since ${st.at.slice(0, 10)}` : '';
  const drift = st && st.v === 2 && st.snapshot !== snapshot(S.data) ? ' · settings changed outside Bench' : '';
  log(`Bench: kit ${kits}${since} · ${half} skills name only · ${off} off${drift}. Changes start in a new chat.`);
  return 0;
}

// Put back a backup. Only files in Bench's own backups folder are accepted, unless --force.
// --original puts back the settings from before Bench's first change.
function restoreSettings(P, { file, original, force, log }) {
  const cur = fs.existsSync(P.settings) ? fs.readFileSync(P.settings, 'utf8') : null;
  const saveState = data => writeAtomic(P.state, JSON.stringify({ kits: null, at: new Date().toISOString(), v: 2, snapshot: snapshot(data) }, null, 2) + '\n');
  const done = (what, safety) => {
    log(`Restored ${what}`);
    if (safety) log(`The settings from before the restore are saved in ${safety}`);
    log('Run "bench doctor --restore" again to undo this restore. It starts in your next new chat.');
    return 0;
  };
  if (original && fs.existsSync(originalMissingFile(P.data)) && !fs.existsSync(originalFile(P.data))) {
    if (cur === null) { log('settings.json does not exist, as before Bench. Nothing to do.'); return 0; }
    const safety = makeBackup(cur, P.data);
    fs.rmSync(P.settings);
    saveState({});
    return done('the state before Bench: no settings.json', safety);
  }
  const backups = listBackups(P.data);
  const src = original ? originalFile(P.data) : file ? path.resolve(file) : backups[backups.length - 1];
  if (!src || !fs.existsSync(src)) { log(original ? 'No original settings saved yet (Bench has not changed anything).' : 'No backup to restore.'); return 1; }
  if (file && !force && !samePath(path.dirname(src), backupDir(P.data))) {
    log(`${src} is not in Bench's backups folder (${backupDir(P.data)}).\nBench will only restore it with --force.`);
    return 1;
  }
  const raw = fs.readFileSync(src, 'utf8');
  let data;
  try { data = JSON.parse(stripBom(raw)); } catch { log(`Backup is not valid JSON: ${src}`); return 1; }
  const prob = shapeProblems(data);
  if (prob.length) { log(`Backup has an unknown shape: ${prob.join('; ')}`); return 1; }
  keepOriginal({ exists: cur !== null, raw: cur ?? '' }, P.data);
  const safety = cur !== null ? makeBackup(cur, P.data) : null;
  writeAtomic(P.settings, raw);
  saveState(data);
  return done(src, safety);
}

export function cmdDoctor(P, { restore, original, force, file, cwd = process.cwd(), log = console.log } = {}) {
  if (restore) return restoreSettings(P, { file, original, force, log });
  let bad = 0;
  const ok = m => log(`  ok    ${m}`);
  const warn = m => log(`  note  ${m}`);
  const fail = m => { bad++; log(`  FAIL  ${m}`); };
  log('Bench doctor');
  const S = readSettings(P.settings);
  if (S.ok) ok(`settings.json can be read (${P.settings})`); else fail(S.error);
  const K = loadKits(P.kits);
  if (K.ok) {
    ok(`kits file: ${Object.keys(K.kits.kits).length} kits (${P.kits})`);
    const plan = planKits(scan(P, { cwd }), K.kits, []);
    for (const id of plan.missing) warn(`${id} is in your kits but not installed`);
  } else warn(K.error);
  for (const o of overridingFiles(cwd, P.settings)) warn(`${o.label} also set ${o.keys.join(', ')}: ${o.file}`);
  const st = readJson(P.state, null);
  if (S.ok && st && st.v === 2 && st.snapshot !== snapshot(S.data)) warn('settings changed outside Bench since the last "bench use"');
  const backups = listBackups(P.data);
  if (backups.length) ok(`${backups.length} backup(s); latest ${path.basename(backups[backups.length - 1])}`);
  else warn('no backups yet (one is made before every change)');
  if (fs.existsSync(originalFile(P.data)) || fs.existsSync(originalMissingFile(P.data))) ok('settings from before Bench are kept (bench doctor --restore --original)');
  log(bad ? `${bad} problem(s). Restore the last backup with: bench doctor --restore` : 'All good.');
  return bad ? 1 : 0;
}
