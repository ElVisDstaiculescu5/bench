import fs from 'node:fs';
import path from 'node:path';

export const BOM = '﻿';
export const stripBom = s => (s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s);

export function readJson(file, fallback = null) {
  try { return JSON.parse(stripBom(fs.readFileSync(file, 'utf8'))); } catch { return fallback; }
}

// Same path? Windows paths ignore case; macOS/Linux paths may not.
export function samePath(a, b) {
  const x = path.resolve(a), y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Write to a temp file next to the target, then rename over it, so a crash never
// leaves half a file. Follows a symlink to its real file, keeps the file mode,
// retries when Windows has the file briefly locked, and always removes the temp file.
// `check` runs just before the rename; it can throw to cancel the write.
export function writeAtomic(file, text, { mode, check } = {}) {
  let target = file;
  try { target = fs.realpathSync(file); } catch { /* new file */ }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let keepMode = mode;
  if (keepMode === undefined) { try { keepMode = fs.statSync(target).mode & 0o777; } catch { /* new file */ } }
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, text, keepMode !== undefined ? { mode: keepMode } : undefined);
    if (keepMode !== undefined) { try { fs.chmodSync(tmp, keepMode); } catch { /* not supported */ } }
    if (check) check();
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, target); break; } catch (e) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || i >= 5) {
          throw new Error(`Could not save ${target} (${e.code}). Another program may have it open, or it is read-only. Nothing was changed.`);
        }
        sleep(100 * (i + 1));
      }
    }
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* already gone */ }
  }
  return target;
}

export function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

// Read "name" and "description" from a SKILL.md front matter block.
export function frontmatter(text) {
  const m = stripBom(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const out = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if (/^[>|][+-]?$/.test(val)) {
      const buf = [];
      while (i + 1 < lines.length && /^\s+\S|^\s*$/.test(lines[i + 1])) buf.push(lines[++i].trim());
      val = buf.join(' ').trim();
    } else if (/^["']/.test(val)) {
      const q = val[0];
      while (!(val.length > 1 && val.endsWith(q)) && i + 1 < lines.length) val += ' ' + lines[++i].trim();
      val = val.slice(1, -1).replace(/\\"/g, '"');
    }
    out[kv[1]] = val;
  }
  return out;
}
