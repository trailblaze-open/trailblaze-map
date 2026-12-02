// Shared by the map's build scripts: geohash cells, and writing one area
// file per geohash-4 cell (about 40 x 20 km) only when its content changed,
// so the daily commit is exactly the day's changes.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const B32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export function geohash(lat, lng, precision = 4) {
  const la = [-90, 90], lo = [-180, 180];
  let hash = '', bits = 0, ch = 0, even = true;
  while (hash.length < precision) {
    const r = even ? lo : la, v = even ? lng : lat;
    const mid = (r[0] + r[1]) / 2;
    if (v >= mid) { ch = ch * 2 + 1; r[0] = mid; } else { ch *= 2; r[1] = mid; }
    even = !even;
    if (++bits === 5) { hash += B32[ch]; bits = 0; ch = 0; }
  }
  return hash;
}

/** Where a cell's file lives: <dir>/<first 2>/<cell>.json (a few hundred files per folder at most). */
export const cellPath = (dir, cell) => join(dir, cell.slice(0, 2), `${cell}.json`);

/**
 * Writes every cell's list (sorted, one item per line for readable diffs),
 * and removes cells that are now empty. Returns how many files changed.
 */
export function writeCells(dir, byCell, sortKey) {
  let changed = 0;
  const keep = new Set();
  for (const [cell, items] of byCell) {
    const file = cellPath(dir, cell);
    keep.add(file);
    items.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    const text = `[\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n]\n`;
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    changed++;
  }
  if (existsSync(dir)) {
    for (const sub of readdirSync(dir)) {
      const folder = join(dir, sub);
      if (!statSync(folder).isDirectory()) continue; // coverage.json and the like
      for (const name of readdirSync(folder)) {
        const file = join(folder, name);
        if (!keep.has(file)) { rmSync(file); changed++; }
      }
    }
  }
  return changed;
}
