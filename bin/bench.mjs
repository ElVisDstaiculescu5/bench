#!/usr/bin/env node
// Bench: job kits for Claude Code.
import { paths } from '../src/paths.mjs';
import { scan } from '../src/scan.mjs';
import { renderPage } from '../src/page.mjs';
import { writeAtomic } from '../src/fsutil.mjs';
import { cmdUse, cmdStatus, cmdDoctor, cmdFind } from '../src/commands.mjs';
import { cmdKitsInit, cmdKitsList } from '../src/init.mjs';
import { cmdSkillInstall } from '../src/skill.mjs';
import { loadKits } from '../src/kits.mjs';

const [cmd = 'help', ...rest] = process.argv.slice(2);
const flag = (...f) => f.some(x => rest.includes(x));
const valueOf = f => { const i = rest.indexOf(f); return i >= 0 ? rest[i + 1] : undefined; };
const words = rest.filter((a, i) => !a.startsWith('-') && rest[i - 1] !== '--command');
const P = paths();

function help() {
  console.log(`bench — job kits for Claude Code

  bench scan                 list every skill, plugin and MCP server (read-only)
      --json                 print the catalog as JSON
      --no-page              do not write catalog.html
  bench use <kit…>           switch to these kits (core is always on)
      --dry-run              show the changes, write nothing
      --verbose              list every change
  bench find <words>         find a tool: its id, state and kits
  bench kits init            make a starter kits file from what you have
      --dry-run / --force    preview / replace (old file is backed up)
  bench kits list            show your kits
  bench skill install        add the tiny Bench skill to ~/.claude/skills
      --command "<cmd>"      how the skill runs Bench (default: node + this file)
      --dry-run / --force
  bench status               one line: which kit is on
  bench doctor               check settings, kits file and backups
      --restore              put back the settings from before the last change
      --restore <file>       put back a file from the backups folder (--force for others)
      --restore --original   put back the settings from before Bench's first change

Changes apply in the next new chat. Bench only edits "skillOverrides" and
"enabledPlugins" in your user settings.json, and backs it up first.
Data folder: ${P.data}`);
}

let code = 0;
try {
switch (cmd) {
  case 'scan': {
    const cat = scan(P);
    writeAtomic(P.catalog, JSON.stringify(cat, null, 1) + '\n');
    if (!flag('--no-page')) writeAtomic(P.page, renderPage(cat));
    if (flag('--json')) { console.log(JSON.stringify(cat, null, 1)); break; }
    const t = cat.totals;
    console.log(`Found ${t.skills} skills, ${t.plugins} plugins, ${t.mcp} MCP servers.`);
    console.log(`State: ${t.on} on · ${t.nameOnly} name only · ${t.off} off.`);
    console.log(`About ${t.listingTokens.toLocaleString()} tokens of skill lists load in every new chat.`);
    for (const w of cat.warnings) console.log(`Note: ${w}`);
    console.log(`Saved: ${P.catalog}`);
    if (!flag('--no-page')) console.log(`Page:  ${P.page}`);
    break;
  }
  case 'use': code = cmdUse(P, words, { dry: flag('--dry-run', '--dry'), verbose: flag('--verbose', '-v') }); break;
  case 'status': code = cmdStatus(P); break;
  case 'find': code = cmdFind(P, words); break;
  case 'kits':
    if (words[0] === 'init') code = cmdKitsInit(P, { force: flag('--force'), dry: flag('--dry-run', '--dry') });
    else if (words[0] === 'list' || !words[0]) code = cmdKitsList(P, { load: loadKits });
    else { console.error('Use: bench kits init | bench kits list'); code = 1; }
    break;
  case 'skill':
    if (words[0] === 'install') code = cmdSkillInstall(P, { command: valueOf('--command'), force: flag('--force'), dry: flag('--dry-run', '--dry') });
    else { console.error('Use: bench skill install'); code = 1; }
    break;
  case 'doctor': code = cmdDoctor(P, { restore: flag('--restore'), original: flag('--original'), force: flag('--force'), file: words[0] }); break;
  case 'help': case '--help': case '-h': help(); break;
  default: console.error(`Unknown command: ${cmd}\n`); help(); code = 1;
}
} catch (e) {
  // A clean message, not a stack trace. Bench writes nothing half-way, so nothing needs undoing.
  console.error(`bench: ${e.message}`);
  code = 1;
}
process.exitCode = code;
