// bench skill install: copy the tiny Bench skill into ~/.claude/skills/bench.
// {{BENCH}} in the skill becomes the command that runs Bench on this machine.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAtomic } from './fsutil.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'skill', 'bench', 'SKILL.md');
const BIN = path.resolve(HERE, '..', 'bin', 'bench.mjs');

export function skillText(command) {
  return fs.readFileSync(SRC, 'utf8').replaceAll('{{BENCH}}', command);
}

export function cmdSkillInstall(P, { command, force, dry, log = console.log } = {}) {
  const cmd = command || `node "${BIN}"`;
  const dest = path.join(P.skills, 'bench', 'SKILL.md');
  const text = skillText(cmd);
  const old = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
  if (old === text) { log(`The Bench skill is already installed: ${dest}`); return 0; }
  if (old !== null && !force) { log(`A different "bench" skill is already at ${dest}.\nBench will not overwrite it. Use --force to replace it (it is backed up first).`); return 1; }
  log(`Install the Bench skill to ${dest}`);
  log(`  it runs Bench with: ${cmd}`);
  if (dry) { log('(dry run: nothing written)'); return 0; }
  if (old !== null) { fs.copyFileSync(dest, `${dest}.bak`); log(`Old skill saved as ${dest}.bak`); }
  writeAtomic(dest, text);
  log('Installed. It loads in your next new chat.');
  return 0;
}
