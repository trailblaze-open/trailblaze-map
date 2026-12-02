# TrailBlaze open map

Road hazards for motorcycle riders in India, by area, updated daily, free for anyone to use.

| Folder | What | From |
|---|---|---|
| `osm/<xx>/<cell>.json` | Permanent hazards OpenStreetMap has: speed cameras, speed breakers and other traffic calming, toll booths, railway level crossings, fords, hazard signs, very rough roads. Each `{lat, lon, tags}` with the OpenStreetMap tags that matter. | OpenStreetMap's daily India extract ([OpenStreetMap France](https://download.openstreetmap.fr/extracts/asia/) or [Geofabrik](https://download.geofabrik.de/asia/india.html)) |
| `riders/<xx>/<cell>.json` | Hazards TrailBlaze riders shared (potholes, flooding, accidents, police checks…), each the rider's whole signed record ([Nostr](https://github.com/nostr-protocol/nips/blob/master/01.md) kind 30111), so anyone can check it wasn't changed. Passing kinds leave when they're too old. | Public Nostr relays |
| `osm/coverage.json` | The area `osm/` covers and when it was last built. A cell inside it with no file has no hazards. | |

`<cell>` is a [geohash](https://en.wikipedia.org/wiki/Geohash) of 4 characters (about 40 × 20 km); `<xx>` its first two.

Every day's changes are one commit, so the history is the map's history. The TrailBlaze app reads these files directly (`raw.githubusercontent.com`), and OpenStreetMap's own servers only when this is unreachable.

## Licence and credit

- `osm/`: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Anything made from it must credit OpenStreetMap and share its database under the same licence.
- `riders/`: shared by TrailBlaze riders, also under ODbL 1.0.
- The code in `tools/`: MIT.

## Copies

Mirrored to Codeberg. Any clone is a complete copy with its history: if this repository goes, push a clone anywhere and point the app at it.

## Building it yourself

```sh
npm ci && npm test
# Needs osmium-tool and Geofabrik's india-latest.osm.pbf; see .github/workflows/daily.yml
node tools/osm-hazards.mjs hazards.geojsonseq osm
node tools/rider-hazards.mjs riders
```
