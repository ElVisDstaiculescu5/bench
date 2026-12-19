// Where Bench reads and writes. Every path can be moved with an env var,
// so tests can run on a copy instead of the real ~/.claude.
import os from 'node:os';
import path from 'node:path';

export function paths(env = process.env) {
  const home = env.BENCH_HOME || os.homedir();
  const claude = env.BENCH_CLAUDE_DIR || path.join(home, '.claude');
  const data = env.BENCH_DATA_DIR || path.join(home, '.bench');
  return {
    home,
    claude,
    settings: path.join(claude, 'settings.json'),
    skills: path.join(claude, 'skills'),
    plugins: path.join(claude, 'plugins'),
    claudeJson: env.BENCH_CLAUDE_JSON || path.join(home, '.claude.json'),
    data,
    catalog: path.join(data, 'catalog.json'),
    page: path.join(data, 'catalog.html'),
    kits: env.BENCH_KITS || path.join(data, 'kits.json'),
    state: path.join(data, 'state.json'),
  };
}
