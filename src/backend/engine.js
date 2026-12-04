// Stockfish 19 compiled to WebAssembly, running in a background thread of the page (a Web Worker),
// so it never freezes the screen. Same analyse() as the native engine on a computer.
import { parseInfo, sortedLines } from '../../core/uci.mjs';

export class BrowserEngine {
  constructor({ hash = 32 } = {}) {
    this.hash = hash;
    this.label = 'Stockfish 19 lite, in your browser';
    this.queue = Promise.resolve();
    this.worker = null;
    this.listeners = new Set();
  }

  #start() {
    if (this.worker) return;
    this.worker = new Worker('/engine/stockfish-19-lite-single.js');
    this.worker.onmessage = (e) => { const l = String(e.data).trim(); for (const fn of [...this.listeners]) fn(l); };
    this.#send('uci');
    this.#send(`setoption name Hash value ${this.hash}`);
  }
  #send(cmd) { this.worker.postMessage(cmd); }
  #waitFor(test, onLine) {
    return new Promise((resolve) => {
      const fn = (l) => { onLine?.(l); if (test(l)) { this.listeners.delete(fn); resolve(l); } };
      this.listeners.add(fn);
    });
  }

  analyse(fen, { depth = 14, multipv = 1, movetime } = {}) {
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
    return job;
  }

  quit() { this.worker?.terminate(); this.worker = null; }
}
