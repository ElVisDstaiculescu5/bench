// Tests run on a fake home folder in the system temp dir. They never touch the real ~/.claude.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from '../src/paths.mjs';
import { scan } from '../src/scan.mjs';
import { cmdUse, cmdStatus, cmdDoctor } from '../src/commands.mjs';
import { listBackups } from '../src/settings.mjs';

let P, home, logs;
const log = m => logs.push(m);
const settings = () => JSON.parse(fs.readFileSync(P.settings, 'utf8'));

function skill(name, desc) {
  const d = path.join(P.skills, name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\nBody of ${name}.\n`);
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-test-'));
  P = paths({ BENCH_HOME: home, BENCH_MANAGED_SETTINGS: path.join(home, 'no-managed.json') });
  logs = [];
  for (const [n, d] of [['bench', 'Kit switcher.'], ['film-a', 'Film tool.'], ['web-a', 'Web tool.'], ['old', 'Old tool.'], ['loose', 'In no kit.']]) skill(n, d);
  // a plugin with one skill
  const pdir = path.join(home, 'plugin-cache', 'vid');
  fs.mkdirSync(path.join(pdir, 'skills', 'clip'), { recursive: true });
  fs.writeFileSync(path.join(pdir, 'skills', 'clip', 'SKILL.md'), '---\nname: clip\ndescription: Clip videos.\n---\n');
  fs.mkdirSync(P.plugins, { recursive: true });
  fs.writeFileSync(path.join(P.plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'vid@m': [{ installPath: pdir }] } }));
  fs.writeFileSync(P.settings, JSON.stringify({ theme: 'dark', permissions: { allow: ['Read'] }, enabledPlugins: { 'vid@m': true, 'other@m': true }, skillOverrides: { gone: 'off' } }, null, 2) + '\n');
  fs.writeFileSync(P.claudeJson, JSON.stringify({ mcpServers: { db: { command: 'x', env: { SECRET: 'shh' } } } }));
  fs.mkdirSync(P.data, { recursive: true });
  fs.writeFileSync(P.kits, JSON.stringify({
    version: 1, core: [], off: ['skill:old'],
    kits: { film: { tools: ['skill:film-a', 'plugin:vid@m'] }, web: { tools: ['skill:web-a', 'skill:not-installed'] } },
  }));
});

test('scan lists tools and never copies MCP secrets', () => {
  const cat = scan(P, { cwd: home });
  assert.equal(cat.totals.skills, 5);
  assert.equal(cat.totals.plugins, 1);
  assert.equal(cat.totals.mcp, 1);
  assert.ok(!JSON.stringify(cat).includes('shh'));
});

test('dry run writes nothing', () => {
  const before = fs.readFileSync(P.settings, 'utf8');
  assert.equal(cmdUse(P, ['web'], { dry: true, cwd: home, log }), 0);
  assert.equal(fs.readFileSync(P.settings, 'utf8'), before);
  assert.equal(listBackups(P.data).length, 0);
  assert.ok(!fs.existsSync(P.state));
});

test('use film: kit on, others name-only, off list off, self always on, other keys kept', () => {
  assert.equal(cmdUse(P, ['film'], { cwd: home, log }), 0);
  const s = settings();
  assert.equal(s.skillOverrides['film-a'], undefined);       // on = no override
  assert.equal(s.skillOverrides['bench'], undefined);        // the switcher stays on
  assert.equal(s.skillOverrides['web-a'], 'name-only');
  assert.equal(s.skillOverrides['loose'], 'name-only');
  assert.equal(s.skillOverrides['old'], 'off');
  assert.equal(s.skillOverrides['gone'], 'off');             // unknown override left alone
  assert.equal(s.enabledPlugins['vid@m'], true);
  assert.equal(s.enabledPlugins['other@m'], true);           // plugin in no kit untouched
  assert.equal(s.theme, 'dark');
  assert.deepEqual(s.permissions, { allow: ['Read'] });
  assert.equal(listBackups(P.data).length, 1);
});

test('use web turns the film plugin off and reports missing tools', () => {
  cmdUse(P, ['web'], { cwd: home, log });
  const s = settings();
  assert.equal(s.enabledPlugins['vid@m'], false);
  assert.equal(s.skillOverrides['film-a'], 'name-only');
  assert.equal(s.skillOverrides['web-a'], undefined);
  assert.ok(logs.some(l => l.includes('skill:not-installed')));
});

test('a kit can switch an "off" skill back on', () => {
  const k = JSON.parse(fs.readFileSync(P.kits, 'utf8'));
  k.kits.film.tools.push('skill:old');
  fs.writeFileSync(P.kits, JSON.stringify(k));
  cmdUse(P, ['film'], { cwd: home, log });
  assert.equal(settings().skillOverrides['old'], undefined);
});

test('refuses a settings file with an unknown shape', () => {
  fs.writeFileSync(P.settings, JSON.stringify({ skillOverrides: { x: 'sometimes' } }));
  const before = fs.readFileSync(P.settings, 'utf8');
  assert.equal(cmdUse(P, ['film'], { cwd: home, log }), 1);
  assert.equal(fs.readFileSync(P.settings, 'utf8'), before);
  fs.writeFileSync(P.settings, '{ not json');
  assert.equal(cmdUse(P, ['film'], { cwd: home, log }), 1);
  assert.equal(fs.readFileSync(P.settings, 'utf8'), '{ not json');
});

test('unknown kit is refused', () => {
  assert.equal(cmdUse(P, ['nope'], { cwd: home, log }), 1);
});

test('status shows the kit and spots changes made outside Bench', () => {
  cmdUse(P, ['film'], { cwd: home, log });
  logs = []; cmdStatus(P, { log });
  assert.match(logs[0], /kit film/);
  assert.doesNotMatch(logs[0], /outside/);
  const s = settings(); s.skillOverrides['film-a'] = 'off'; fs.writeFileSync(P.settings, JSON.stringify(s));
  logs = []; cmdStatus(P, { log });
  assert.match(logs[0], /changed outside Bench/);
});

test('doctor --restore puts back the last backup and keeps a safety copy', () => {
  const original = fs.readFileSync(P.settings, 'utf8');
  cmdUse(P, ['film'], { cwd: home, log });
  assert.notEqual(fs.readFileSync(P.settings, 'utf8'), original);
  assert.equal(cmdDoctor(P, { restore: true, cwd: home, log }), 0);
  assert.equal(fs.readFileSync(P.settings, 'utf8'), original);
  assert.equal(listBackups(P.data).length, 2);
});

test('doctor reports all good on a clean setup', () => {
  assert.equal(cmdDoctor(P, { cwd: home, log }), 0);
  assert.ok(logs.some(l => l.includes('not-installed')));
});

test('a second run with no changes writes no new backup', () => {
  cmdUse(P, ['film'], { cwd: home, log });
  cmdUse(P, ['film'], { cwd: home, log });
  assert.equal(listBackups(P.data).length, 1);
});
