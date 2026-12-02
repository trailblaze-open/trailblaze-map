import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { geohash, writeCells, cellPath } from '../tools/areas.mjs';
import { build as buildOsm, toItem, wanted } from '../tools/osm-hazards.mjs';
import { build as buildRiders, merge, KIND } from '../tools/rider-hazards.mjs';

test('geohash cells match the app (Victoria Memorial, Kolkata)', () => {
  assert.equal(geohash(22.5448, 88.3426, 5), 'tunb6');
  assert.equal(geohash(22.5448, 88.3426, 4), 'tunb');
});

test('only what the app warns about, with only the tags it reads', () => {
  assert.ok(wanted({ highway: 'speed_camera' }));
  assert.ok(wanted({ traffic_calming: 'bump' }));
  assert.ok(!wanted({ traffic_calming: 'island' }));
  assert.ok(wanted({ highway: 'track', smoothness: 'very_bad' }));
  assert.ok(!wanted({ highway: 'primary', smoothness: 'bad' }));
  assert.ok(!wanted({ amenity: 'cafe' }));
  const item = toItem({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[88.1, 22.1], [88.2, 22.2], [88.3, 22.3]] },
    properties: { highway: 'track', smoothness: 'horrible', surface: 'dirt', note: 'secret' } });
  assert.deepEqual(item, { lat: 22.2, lon: 88.2, tags: { highway: 'track', smoothness: 'horrible' } });
});

test('area files: written once, unchanged files left alone, emptied cells removed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tbmap-'));
  const input = join(dir, 'h.geojsonseq');
  const f = (lng, lat, props) => `\x1e${JSON.stringify({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: props })}`;
  writeFileSync(input, [f(88.3426, 22.5448, { highway: 'speed_camera', maxspeed: '50' }), f(77.2, 28.6, { barrier: 'toll_booth' }), f(77.21, 28.61, { amenity: 'cafe' })].join('\n'));
  const out = join(dir, 'osm');
  let r = await buildOsm(input, out);
  assert.deepEqual(r, { features: 2, cells: 2, changed: 2 });
  assert.deepEqual(JSON.parse(readFileSync(cellPath(out, 'tunb'), 'utf8')), [{ lat: 22.5448, lon: 88.3426, tags: { highway: 'speed_camera', maxspeed: '50' } }]);
  assert.ok(existsSync(join(out, 'coverage.json')));
  r = await buildOsm(input, out);
  assert.equal(r.changed, 0, 'the same day again: nothing to commit');
  writeFileSync(input, f(88.3426, 22.5448, { highway: 'speed_camera', maxspeed: '50' }));
  r = await buildOsm(input, out);
  assert.equal(r.changed, 1, 'the toll booth went: its file goes');
  assert.ok(!existsSync(cellPath(out, geohash(28.6, 77.2))));
});

const KEY = '0000000000000000000000000000000000000000000000000000000000000007';
function signed({ d, type, lat, lng, at }) {
  const e = { pubkey: bytesToHex(schnorr.getPublicKey(KEY)), created_at: at, kind: KIND, tags: [['d', d], ['type', type], ['g', geohash(lat, lng, 4)]], content: JSON.stringify({ lat, lng }) };
  e.id = bytesToHex(sha256(utf8ToBytes(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
  e.sig = bytesToHex(schnorr.sign(e.id, KEY));
  return e;
}

test("riders' hazards: signed ones only, newest per spot, passing ones leave, India only", () => {
  const now = 1_800_000_000;
  const old = signed({ d: 'a', type: 'pothole', lat: 22.5, lng: 88.3, at: now - 100 });
  const newer = signed({ d: 'a', type: 'pothole', lat: 22.5001, lng: 88.3, at: now - 10 });
  const accident = signed({ d: 'b', type: 'accident', lat: 22.6, lng: 88.3, at: now - 7 * 3600 });
  const abroad = signed({ d: 'c', type: 'pothole', lat: 51.5, lng: -0.1, at: now });
  const forged = { ...signed({ d: 'e', type: 'pothole', lat: 22.7, lng: 88.3, at: now }), content: JSON.stringify({ lat: 22.8, lng: 88.3 }) };
  const kept = merge([old, newer, accident, abroad, forged], now);
  assert.deepEqual(kept.map((e) => e.id), [newer.id]);

  const dir = mkdtempSync(join(tmpdir(), 'tbriders-'));
  assert.equal(buildRiders(dir, [old, newer]).changed, 1);
  // Kept records stay without the relays having them any more.
  assert.equal(buildRiders(dir, []).kept, 1);
});
