// kits init, find, skill install. Fake home in the temp dir only.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paths } from '../src/paths.mjs';
import { cmdKitsInit, keywordRe } from '../src/init.mjs';
import { loadKits } from '../src/kits.mjs';
import { cmdUse, cmdFind } from '../src/commands.mjs';
import { cmdSkillInstall } from '../src/skill.mjs';

let P, home, logs;
const log = m => logs.push(m);
function skill(name, desc) {
  const d = path.join(P.skills, name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\nBody.\n`);
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-init-'));
  P = paths({ BENCH_HOME: home, BENCH_MANAGED_SETTINGS: path.join(home, 'none.json') });
  logs = [];
  skill('cutter', 'Edit video clips and add captions.');
  skill('pixel', 'Make product photos.');
  skill('notes', 'Keep a daily journal.');
  skill('legacy', 'Edit video the old way.');
  fs.writeFileSync(P.settings, JSON.stringify({ skillOverrides: { legacy: 'off' } }));
});

test('keywords match whole words and plurals only', () => {
  assert.ok(keywordRe('image').test('make images'));
  assert.ok(keywordRe('ui').test('build a UI kit'));
  assert.ok(!keywordRe('ui').test('build a guide'));
  assert.ok(!keywordRe('data').test('read metadata'));
  assert.ok(keywordRe('vulnerab*').test('vulnerability scan'));
});

test('init groups skills, keeps unmatched in core, off stays off', () => {
  assert.equal(cmdKitsInit(P, { cwd: home, log }), 0);
  const K = loadKits(P.kits);
  assert.ok(K.ok);
  assert.ok(K.kits.kits.video.tools.includes('skill:cutter'));
  assert.ok(K.kits.kits.images.tools.includes('skill:pixel'));
  assert.ok(K.kits.core.includes('skill:notes'));
  assert.ok(K.kits.core.includes('skill:bench'));
  assert.deepEqual(K.kits.off, ['skill:legacy']);
});

test('init never overwrites without --force, and backs up with --force', () => {
  fs.mkdirSync(P.data, { recursive: true });
  fs.writeFileSync(P.kits, '{"mine":true}');
  assert.equal(cmdKitsInit(P, { cwd: home, log }), 1);
  assert.equal(fs.readFileSync(P.kits, 'utf8'), '{"mine":true}');
  assert.equal(cmdKitsInit(P, { force: true, cwd: home, log }), 0);
  const baks = fs.readdirSync(P.data).filter(f => f.endsWith('.bak'));
  assert.equal(baks.length, 1);
  assert.equal(fs.readFileSync(path.join(P.data, baks[0]), 'utf8'), '{"mine":true}');
});

test('starter kits then use: only the picked kit is fully on', () => {
  cmdKitsInit(P, { cwd: home, log });
  cmdUse(P, ['images'], { cwd: home, log });
  const s = JSON.parse(fs.readFileSync(P.settings, 'utf8'));
  assert.equal(s.skillOverrides.cutter, 'name-only');
  assert.equal(s.skillOverrides.pixel, undefined);
  assert.equal(s.skillOverrides.notes, undefined);
  assert.equal(s.skillOverrides.legacy, 'off');
});

test('find shows state and kits', () => {
  cmdKitsInit(P, { cwd: home, log });
  logs = [];
  assert.equal(cmdFind(P, ['video'], { cwd: home, log }), 0);
  assert.ok(logs.some(l => l.startsWith('skill:cutter') && l.includes('kits: video')));
  assert.equal(cmdFind(P, ['nothing-like-this'], { cwd: home, log }), 1);
});

test('skill install writes the command, refuses a different skill without --force', () => {
  assert.equal(cmdSkillInstall(P, { command: 'bench', log }), 0);
  const dest = path.join(P.skills, 'bench', 'SKILL.md');
  const text = fs.readFileSync(dest, 'utf8');
  assert.match(text, /^---\nname: bench/);
  assert.ok(text.includes('`bench status`'));
  assert.ok(!text.includes('{{BENCH}}'));
  assert.equal(cmdSkillInstall(P, { command: 'bench', log }), 0);            // same text: fine
  assert.equal(cmdSkillInstall(P, { command: 'other', log }), 1);            // different: refused
  assert.equal(cmdSkillInstall(P, { command: 'other', force: true, log }), 0);
  assert.ok(fs.existsSync(dest + '.bak'));
});
