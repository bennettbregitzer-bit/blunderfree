#!/usr/bin/env node
// Builds public/puzzles/ from the Lichess puzzle database (CC0, database.lichess.org).
//   curl -s https://database.lichess.org/lichess_db_puzzle.csv.zst | zstd -dc | node scripts/build-puzzles.mjs
// Keeps well-rated, popular puzzles from 400 to 1800, up to PER_BAND per 100-point band,
// and writes one small file per band so the site loads only the band it needs.
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';

const MIN = 400, MAX = 1800, PER_BAND = 4000;
const OUT = new URL('../public/puzzles/', import.meta.url).pathname;
const bands = new Map();
let seen = 0, kept = 0;

// Deterministic sampling: a hash of the puzzle id, so rebuilding gives the same set.
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of rl) {
  if (!seen++) continue; // header
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  const f = line.split(',');
  const rating = +f[3], dev = +f[4], pop = +f[5], plays = +f[6];
  if (rating < MIN || rating >= MAX || dev > 90 || pop < 85 || plays < 300) continue;
  const band = Math.floor(rating / 100) * 100;
  if (!bands.has(band)) bands.set(band, []);
  bands.get(band).push([hash(f[0]), f[0], f[1], f[2], rating, f[7]]);
  if (seen % 1_000_000 === 0) process.stderr.write(`${seen / 1e6}M rows read\n`);
}

mkdirSync(OUT, { recursive: true });
const index = {};
for (const [band, list] of [...bands.entries()].sort((a, b) => a[0] - b[0])) {
  const pick = list.sort((a, b) => a[0] - b[0]).slice(0, PER_BAND).map(([, id, fen, moves, rating, themes]) => [id, fen, moves, rating, themes]);
  writeFileSync(`${OUT}${band}.json`, JSON.stringify(pick));
  index[band] = pick.length; kept += pick.length;
}
writeFileSync(`${OUT}index.json`, JSON.stringify({ source: 'Lichess puzzle database (CC0), database.lichess.org', built: new Date().toISOString().slice(0, 10), bands: index }));
console.log(`read ${seen - 1} puzzles, kept ${kept} in ${Object.keys(index).length} bands`);
