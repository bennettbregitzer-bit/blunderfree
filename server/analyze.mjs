// The engine pass on the server: core/review.mjs with native Stockfish, saved to disk.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildBook } from '../core/classify.mjs';
import { reviewGame, VERSION } from '../core/review.mjs';
import { REVIEWS } from './home.mjs';

export const ANALYSIS_DIR = REVIEWS;
export const DEPTH = Number(process.env.REVIEW_DEPTH || 16);

let bookPromise;
export function book() {
  bookPromise ??= (async () => {
    const dir = new URL('../public/openings/', import.meta.url).pathname;
    const files = (await readdir(dir)).filter((f) => f.endsWith('.tsv'));
    return buildBook(await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8'))));
  })();
  return bookPromise;
}

const cacheFile = (id) => join(ANALYSIS_DIR, `${id}.json`);
export async function cachedAnalysis(id) {
  try {
    const a = JSON.parse(await readFile(cacheFile(id), 'utf8'));
    return a.version === VERSION ? a : null;
  } catch { return null; }
}

export async function analyzeGame(game, engine, onProgress = () => {}) {
  const result = await reviewGame(game, engine, { book: await book(), depth: DEPTH, onProgress });
  result.engine = engine.label || 'Stockfish';
  await mkdir(ANALYSIS_DIR, { recursive: true });
  await writeFile(cacheFile(game.id), JSON.stringify(result));
  return result;
}
