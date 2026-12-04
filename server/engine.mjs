// Talks to the native Stockfish binary over UCI (the text protocol every chess engine speaks).
// One Engine = one Stockfish process. Requests queue up and run one at a time.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseInfo, sortedLines } from '../core/uci.mjs';

const CANDIDATES = [process.env.STOCKFISH, '/opt/homebrew/bin/stockfish', '/usr/local/bin/stockfish'].filter(Boolean);
export const STOCKFISH = CANDIDATES.find((p) => existsSync(p)) || 'stockfish';

export class Engine {
  // idleMs: quit the Stockfish process after this long with nothing to do (saves memory on the mini).
  // path/label: any UCI engine works here (Stockfish by default).
  constructor({ threads = 2, hash = 64, idleMs = 120_000, path = STOCKFISH, label = 'Stockfish' } = {}) {
    this.path = path;
    this.label = label;
    this.threads = threads;
    this.hash = hash;
    this.idleMs = idleMs;
    this.idleTimer = null;
    this.pending = 0;
    this.queue = Promise.resolve();
    this.proc = null;
  }

  #start() {
    if (this.proc) return;
    this.proc = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.buffer = '';
    this.listeners = new Set();
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let nl;
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        for (const fn of [...this.listeners]) fn(line);
      }
    });
    this.proc.on('exit', () => { this.proc = null; });
    this.#send('uci');
    this.#send(`setoption name Threads value ${this.threads}`);
    this.#send(`setoption name Hash value ${this.hash}`);
  }

  #send(cmd) { this.proc.stdin.write(cmd + '\n'); }

  #waitFor(test, onLine) {
    return new Promise((resolve) => {
      const fn = (line) => {
        onLine?.(line);
        if (test(line)) { this.listeners.delete(fn); resolve(line); }
      };
      this.listeners.add(fn);
    });
  }

  // Analyse one position. Returns lines sorted best first, each scored from the side to move:
  // { cp } or { mate } plus the principal variation (pv) in UCI notation.
  analyse(fen, { depth = 16, multipv = 1, movetime } = {}) {
    clearTimeout(this.idleTimer);
    this.pending++;
    const job = this.queue.then(async () => {
      this.#start();
      this.#send('isready');
      await this.#waitFor((l) => l === 'readyok');
      this.#send(`setoption name MultiPV value ${multipv}`);
      this.#send(`position fen ${fen}`);
      const lines = new Map();
      const done = this.#waitFor((l) => l.startsWith('bestmove'), (l) => {
        const info = parseInfo(l);
        if (info) lines.set(info.multipv, info.line);
      });
      this.#send(movetime ? `go movetime ${movetime}` : `go depth ${depth}`);
      await done;
      return sortedLines(lines);
    });
    this.queue = job.catch(() => {});
    this.queue.then(() => {
      this.pending--;
      clearTimeout(this.idleTimer);
      if (this.idleMs && this.pending === 0) this.idleTimer = setTimeout(() => { if (this.pending === 0) this.quit(); }, this.idleMs).unref();
    });
    return job;
  }

  quit() { clearTimeout(this.idleTimer); if (this.proc) { this.#send('quit'); this.proc = null; } }
}
