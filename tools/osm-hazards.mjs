// OpenStreetMap's permanent hazards, by area: from osmium's GeoJSON-sequence
// export of the day's filtered extract (see .github/workflows/daily.yml) to
// osm/<xx>/<cell>.json, each item {lat, lon, tags} with only the tags the app
// reads (lib/services/maps/osm_hazards.dart, OsmHazards.kindOf).
//   node tools/osm-hazards.mjs hazards.geojsonseq osm
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { geohash, writeCells } from './areas.mjs';

/** The area this map covers (Geofabrik's India extract). Inside it, a cell with no file has no hazards. */
export const COVERAGE = { name: 'India', south: 6, west: 68, north: 37.5, east: 97.5, precision: 4 };

const KEEP = ['highway', 'traffic_calming', 'barrier', 'railway', 'ford', 'hazard', 'smoothness', 'maxspeed', 'name'];

/** Is this one the app warns about? The same rules as the app's own. */
export function wanted(t) {
  if (t.highway === 'speed_camera') return true;
  if (t.traffic_calming && t.traffic_calming !== 'no' && t.traffic_calming !== 'island') return true;
  if (t.barrier === 'toll_booth' || t.railway === 'level_crossing' || t.ford === 'yes' || t.hazard) return true;
  return !!t.highway && /^(very_bad|horrible|very_horrible|impassable)$/.test(t.smoothness || '');
}

/** A point for any geometry: a node's own, or the middle of a way's line. */
export function pointOf(g) {
  if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  const line = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : null;
  if (!line?.length) return null;
  return line[Math.floor(line.length / 2)];
}

export function toItem(feature) {
  const t = feature.properties || {};
  if (!wanted(t)) return null;
  const p = pointOf(feature.geometry);
  if (!p) return null;
  const tags = Object.fromEntries(KEEP.filter((k) => typeof t[k] === 'string').map((k) => [k, t[k]]));
  return { lat: Math.round(p[1] * 1e6) / 1e6, lon: Math.round(p[0] * 1e6) / 1e6, tags };
}

export async function build(input, outDir) {
  const byCell = new Map();
  let n = 0;
  const lines = createInterface({ input: createReadStream(input, 'utf8'), crlfDelay: Infinity });
  for await (const raw of lines) {
    const line = raw.replace(/^\x1e/, '').trim(); // RFC 8142 record separators
    if (!line) continue;
    const item = toItem(JSON.parse(line));
    if (!item) continue;
    const cell = geohash(item.lat, item.lon, 4);
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push(item);
    n++;
  }
  const changed = writeCells(outDir, byCell, (i) => `${i.lat},${i.lon},${JSON.stringify(i.tags)}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'coverage.json'), `${JSON.stringify(COVERAGE, null, 2)}\n`);
  return { features: n, cells: byCell.size, changed };
}

if (process.argv[1]?.endsWith('osm-hazards.mjs')) {
  const [input, out = 'osm'] = process.argv.slice(2);
  const r = await build(input, out);
  console.log(`OpenStreetMap hazards: ${r.features} in ${r.cells} areas, ${r.changed} files changed`);
}
