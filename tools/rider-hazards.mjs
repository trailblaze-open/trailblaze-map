// Riders' shared hazards (signed Nostr records, kind 30111, see
// watcher/relay/src/relay-core.js), collected from the relays and kept by
// area in riders/<xx>/<cell>.json, each record whole so anyone can check
// its signature. The newest record per author and "d" wins; passing kinds
// leave once they're older than they last; nothing is kept from within
// India's bounds only (the area this repository covers, for now).
//   node tools/rider-hazards.mjs riders [relay ...]
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { geohash, writeCells } from './areas.mjs';

export const KIND = 30111;
const DEFAULT_RELAYS = ['wss://nos.lol', 'wss://offchain.pub', 'wss://relay.damus.io'];
// How long passing kinds last (hours), as in the app's marker_type.dart.
const LASTS_HOURS = { roadwork: 24 * 30, flooding: 72, roadClosed: 72, accident: 6, police: 6 };
const INDIA = { s: 6, w: 68, n: 37.5, e: 97.5 };

export function valid(e) {
  try {
    const id = bytesToHex(sha256(utf8ToBytes(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
    return e.kind === KIND && id === e.id && schnorr.verify(e.sig, e.id, e.pubkey);
  } catch {
    return false;
  }
}

export function place(e) {
  try {
    const c = JSON.parse(e.content);
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return null;
    if (c.lat < INDIA.s || c.lat > INDIA.n || c.lng < INDIA.w || c.lng > INDIA.e) return null;
    return { lat: c.lat, lng: c.lng };
  } catch {
    return null;
  }
}

const tag = (e, n) => e.tags.find((t) => t[0] === n)?.[1];

/** The records to keep from [records], at [now] (seconds). */
export function merge(records, now = Math.floor(Date.now() / 1000)) {
  const latest = new Map();
  for (const e of records) {
    if (!valid(e) || !place(e)) continue;
    const key = `${e.pubkey}:${tag(e, 'd')}`;
    const had = latest.get(key);
    if (!had || e.created_at > had.created_at) latest.set(key, e);
  }
  return [...latest.values()].filter((e) => {
    const hours = LASTS_HOURS[tag(e, 'type')];
    return !hours || now - e.created_at < hours * 3600;
  });
}

function readKept(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const sub of readdirSync(dir, { withFileTypes: true })) {
    if (!sub.isDirectory()) continue;
    for (const name of readdirSync(join(dir, sub.name))) out.push(...JSON.parse(readFileSync(join(dir, sub.name, name), 'utf8')));
  }
  return out;
}

/** Every hazard record a relay has since [since], or what it gives within 20 s. */
export function fromRelay(url, since) {
  return new Promise((resolve) => {
    const got = [];
    let ws;
    const done = () => { try { ws?.close(); } catch {} resolve(got); };
    const timer = setTimeout(done, 20000);
    try {
      ws = new WebSocket(url);
    } catch {
      clearTimeout(timer);
      resolve(got);
      return;
    }
    ws.onopen = () => ws.send(JSON.stringify(['REQ', 'map', { kinds: [KIND], since, limit: 5000 }]));
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg[0] === 'EVENT' && msg[2]) got.push(msg[2]);
      if (msg[0] === 'EOSE') { clearTimeout(timer); done(); }
    };
    ws.onerror = () => { clearTimeout(timer); done(); };
  });
}

export function build(dir, records) {
  const byCell = new Map();
  for (const e of merge([...readKept(dir), ...records])) {
    const p = place(e);
    const cell = geohash(p.lat, p.lng, 4);
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push(e);
  }
  const changed = writeCells(dir, byCell, (e) => e.id);
  return { kept: [...byCell.values()].reduce((t, l) => t + l.length, 0), cells: byCell.size, changed };
}

if (process.argv[1]?.endsWith('rider-hazards.mjs')) {
  const [dir = 'riders', ...relays] = process.argv.slice(2);
  const since = Math.floor(Date.now() / 1000) - 3 * 24 * 3600; // Overlap: a missed day is caught up.
  const all = (await Promise.all((relays.length ? relays : DEFAULT_RELAYS).map((r) => fromRelay(r, since)))).flat();
  const r = build(dir, all);
  console.log(`Riders' hazards: ${all.length} records read, ${r.kept} kept in ${r.cells} areas, ${r.changed} files changed`);
}
