// One test (or more) for each problem found in the v0.1 review. Fake home in the temp dir only.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from '../src/paths.mjs';
import { cmdUse, cmdStatus, cmdDoctor } from '../src/commands.mjs';
import { cmdKitsInit, keywordRe } from '../src/init.mjs';
import { loadKits } from '../src/kits.mjs';
import { listBackups, originalFile } from '../src/settings.mjs';
import { writeAtomic, samePath } from '../src/fsutil.mjs';

let P, home, logs;
const log = m => logs.push(m);
const win = process.platform === 'win32';
const read = () => fs.readFileSync(P.settings, 'utf8');
const settings = () => JSON.parse(read().replace(/^﻿/, ''));
function skill(name, desc = 'A tool.') {
  const d = path.join(P.skills, name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n`);
}
function kits(k) { fs.mkdirSync(P.data, { recursive: true }); fs.writeFileSync(P.kits, JSON.stringify({ version: 1, core: [], off: [], ...k })); }

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-review-'));
  P = paths({ BENCH_HOME: home, BENCH_MANAGED_SETTINGS: path.join(home, 'none.json') });
  logs = [];
  for (const n of ['a', 'b', 'manual', 'oldie']) skill(n);
  fs.mkdirSync(P.claude, { recursive: true });
  kits({ kits: { k1: { tools: ['skill:a'] }, k2: { tools: ['skill:b'] } } });
});

test('1. a BOM in settings.json is read, kept, and off skills stay off', () => {
  fs.writeFileSync(P.settings, '﻿' + JSON.stringify({ skillOverrides: { oldie: 'off' } }, null, 2) + '\n');
  assert.equal(cmdUse(P, ['k1'], { cwd: home, log }), 0);
  assert.ok(read().startsWith('﻿'));
  assert.equal(settings().skillOverrides.oldie, 'off');
});

test('2. user-invocable-only is never changed; a hand-made off stays off', () => {
  fs.writeFileSync(P.settings, JSON.stringify({ skillOverrides: { manual: 'user-invocable-only', b: 'off' } }));
  cmdUse(P, ['k1'], { cwd: home, log });
  assert.equal(settings().skillOverrides.manual, 'user-invocable-only');
  assert.equal(settings().skillOverrides.b, 'off');
  assert.ok(logs.some(l => l.includes('kept as you set them: skill:manual')));
  cmdUse(P, ['k2'], { cwd: home, log });               // a kit that names b turns it on
  assert.equal(settings().skillOverrides.b, undefined);
});

test('3. restore refuses a file outside the backups folder unless --force', () => {
  fs.writeFileSync(P.settings, JSON.stringify({ theme: 'dark' }));
  const before = read();
  assert.equal(cmdDoctor(P, { restore: true, file: P.kits, cwd: home, log }), 1);
  assert.equal(read(), before);
  const other = path.join(home, 'my-settings.json');
  fs.writeFileSync(other, JSON.stringify({ theme: 'light' }));
  assert.equal(cmdDoctor(P, { restore: true, file: other, force: true, cwd: home, log }), 0);
  assert.equal(settings().theme, 'light');
});

test('4. writeAtomic: no temp file left when the write is cancelled', () => {
  const f = path.join(home, 'x.json');
  fs.writeFileSync(f, 'old');
  assert.throws(() => writeAtomic(f, 'new', { check: () => { throw new Error('stop'); } }), /stop/);
  assert.equal(fs.readFileSync(f, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(home).filter(n => n.endsWith('.tmp')), []);
});

test('4. writeAtomic follows a symlink and keeps it a link', { skip: win && 'symlinks need admin rights on Windows' }, () => {
  const real = path.join(home, 'real.json'), link = path.join(home, 'link.json');
  fs.writeFileSync(real, 'old'); fs.symlinkSync(real, link);
  writeAtomic(link, 'new');
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.readFileSync(real, 'utf8'), 'new');
});

test('4/5. file mode kept; backups are owner-only', { skip: win && 'Windows has no Unix file modes' }, () => {
  fs.writeFileSync(P.settings, JSON.stringify({ env: { KEY: 'x' } }), { mode: 0o600 });
  fs.chmodSync(P.settings, 0o600);
  cmdUse(P, ['k1'], { cwd: home, log });
  assert.equal(fs.statSync(P.settings).mode & 0o777, 0o600);
  for (const b of listBackups(P.data)) assert.equal(fs.statSync(b).mode & 0o777, 0o600);
  assert.equal(fs.statSync(originalFile(P.data)).mode & 0o777, 0o600);
});

test('6. a project-only plugin is shown but never switched; unnamed plugins stay out of starter kits', () => {
  const pdir = path.join(home, 'pc');
  fs.mkdirSync(P.plugins, { recursive: true });
  fs.writeFileSync(path.join(P.plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: {
    'proj@m': [{ scope: 'project', projectPath: '/x', installPath: pdir }],
    'loose@m': [{ scope: 'user', installPath: pdir }],
  } }));
  fs.writeFileSync(P.settings, JSON.stringify({}));
  kits({ kits: { k1: { tools: ['skill:a'] } }, off: ['plugin:proj@m'] });
  cmdUse(P, ['k1'], { cwd: home, log });
  assert.equal(settings().enabledPlugins, undefined);
  fs.rmSync(P.kits);
  cmdKitsInit(P, { cwd: home, log });
  const K = loadKits(P.kits).kits;
  assert.ok(!K.core.includes('plugin:loose@m') && !K.core.includes('plugin:proj@m'));
});

test('7. the settings from before Bench are kept after 20+ changes, and --original brings them back', () => {
  fs.writeFileSync(P.settings, JSON.stringify({ theme: 'first' }));
  const first = read();
  for (let i = 0; i < 12; i++) { cmdUse(P, ['k1'], { cwd: home, log }); cmdUse(P, ['k2'], { cwd: home, log }); }
  assert.equal(listBackups(P.data).length, 20);
  assert.equal(fs.readFileSync(originalFile(P.data), 'utf8'), first);
  assert.equal(cmdDoctor(P, { restore: true, original: true, cwd: home, log }), 0);
  assert.equal(read(), first);
});

test('7. if settings.json did not exist, --original removes it again', () => {
  cmdUse(P, ['k1'], { cwd: home, log });
  assert.ok(fs.existsSync(P.settings));
  assert.equal(cmdDoctor(P, { restore: true, original: true, cwd: home, log }), 0);
  assert.ok(!fs.existsSync(P.settings));
});

test('8. "mod" does not match "modes"; plain plurals still match', () => {
  assert.ok(!keywordRe('mod').test('two modes'));
  assert.ok(keywordRe('mod').test('game mods'));
  assert.ok(keywordRe('image').test('images'));
});

test('9. same overrides in a different order is not a change', () => {
  fs.writeFileSync(P.settings, JSON.stringify({}));
  cmdUse(P, ['k1'], { cwd: home, log });
  const s = settings();
  s.skillOverrides = Object.fromEntries(Object.entries(s.skillOverrides).reverse());
  fs.writeFileSync(P.settings, JSON.stringify(s));
  logs = []; cmdStatus(P, { log });
  assert.doesNotMatch(logs[0], /outside/);
});

test('9. after a restore, outside changes are still spotted', () => {
  fs.writeFileSync(P.settings, JSON.stringify({}));
  cmdUse(P, ['k1'], { cwd: home, log });
  cmdDoctor(P, { restore: true, cwd: home, log });
  const s = settings(); s.skillOverrides = { a: 'off' }; fs.writeFileSync(P.settings, JSON.stringify(s));
  logs = []; cmdStatus(P, { log });
  assert.match(logs[0], /outside/);
});

test('10. a one-line file stays one line; tabs stay tabs', () => {
  fs.writeFileSync(P.settings, '{"theme":"dark"}');
  cmdUse(P, ['k1'], { cwd: home, log });
  assert.equal(read().trim().split('\n').length, 1);
  fs.writeFileSync(P.settings, '{\n\t"theme": "dark"\n}\n');
  cmdUse(P, ['k2'], { cwd: home, log });
  assert.match(read(), /\n\t"theme"/);
});

test('12. path compare ignores case only on Windows', () => {
  assert.equal(samePath('/Tmp/A', '/tmp/a'), win);
});
