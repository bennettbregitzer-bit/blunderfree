# BlunderFree

Free game review for chess.com and Lichess. Stockfish labels every move the way you are used to (brilliant, great, best, excellent, good, book, inaccuracy, mistake, miss, blunder), shows the best move and its line on the board, and explains in plain words what each mistake cost. Then it turns your mistakes into puzzles and shows the patterns across all your games. No account, no limits, no subscription.

Two ways to use it:

| | For | Engine | AI coach | Your data |
|---|---|---|---|---|
| **The website** | anyone | Stockfish 19, running in your browser | no | stays in your browser |
| **Self-hosted** (this repo on your computer) | technical users | native Stockfish, faster and deeper | yes, with your own Claude subscription | stays on your computer |

## The website

Type your chess.com and/or Lichess username. Your games come straight from chess.com's and Lichess's public APIs, Stockfish reviews them inside the page (about 10 to 30 seconds a game on a laptop, longer on a phone), and the reviews are saved on your device. Nothing is sent anywhere else, and there is no server.

## Puzzles

- **Your mistakes.** Every mistake, blunder and miss in a game you have reviewed becomes a puzzle: the position before you went wrong, and you find the move you missed. Any move Stockfish rates as good as the best one counts. Afterwards it shows what you actually played and why it failed. Puzzles come back on a schedule (a day after a miss, then 3, 7, 21 and 60 days), so the ones you keep missing keep coming back.
- **Rated.** 56,000 puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0), rated 400 to 1800, chosen near your own puzzle rating. Filter by theme: forks, pins, mate in 2, back rank and more.
- **Rush.** Three minutes, puzzles getting harder, three strikes.

Progress is saved on your device. `scripts/build-puzzles.mjs` rebuilds the puzzle set from the latest Lichess file.

## Insights

Patterns across up to six months of games, filtered by time control and period:

- Rating over time, results by color, score by opening family (as White and as Black), how your games end, and score by time of day. These come from every game, reviewed or not.
- From reviewed games: average accuracy, blunders per game, errors per 10 moves in the opening, middlegame and endgame, which piece you moved when you erred, and how many of your errors came in time trouble. When the numbers are strong enough, it names your biggest leak in one sentence.

Every chart has a table view with the same numbers.

## Self-hosted, with the AI coach

The self-hosted version adds:

- **An AI coach** (Claude, through Claude Code, on your own subscription: no API key, no per-question cost). It writes a summary and a lesson for each game, a one-line "why" for every move, and answers questions about any position, drawing its answers on the board as lines and arrows.
- **Honesty guardrails.** Language models get chess wrong. The coach never states a line from memory: it has to check every line with Stockfish and a legality checker before writing it, and the server checks every line again before showing it. A line that fails goes back to the coach once to fix; if it still fails, it is removed.
- **A Coach tab.** An open chat with the coach next to a board it drives, not tied to any game. Ask for an opening you can play every game, a plan, or what to study, and it plays the lines out on the board: the first one plays by itself, the rest are buttons. It knows the openings you actually play and how you score with them, names every opening from the Lichess opening list, and checks every line with Stockfish first. Set up any position (paste a FEN) or move pieces and ask about the board. Conversations are saved.
- **A notebook.** Say "log that" and the coach adds a lesson or pattern to `LOG.md`. It reads your recent notebook and your player profile before every game, so it can say "this is the third game in a row you threw a winning position".
- **Background reviews.** Every minute it checks for games you finished in the last 24 hours and reviews them, so a game is ready before you open it (about 2 to 4 minutes after it ends). Opening the app, coming back to it, or swiping down on the game list checks right away.

### Run it

Needs [Node.js](https://nodejs.org) 22+, [Stockfish](https://stockfishchess.org/download/) (`brew install stockfish` on a Mac), and for the coach, [Claude Code](https://claude.com/claude-code) signed in to a paid Claude plan.

```bash
git clone https://github.com/bennettbregitzer-bit/blunderfree && cd blunderfree
npm install
npm run build
npm start                      # http://127.0.0.1:5177
```

On first start it creates `player/` from `player.example/`. Edit `player/profile.json` (your name and usernames) and `player/context.md` (your rating, openings, usual mistakes: the coach reads it). To keep your files somewhere else, set `CHESS_HOME=/path/to/folder`.

The server listens on your own computer only. To use it from your phone, share it over a private network such as Tailscale. Do not expose it to the internet: the coach runs commands on your computer (only its two checking tools, but still).

Settings, as environment variables: `PORT`, `CHESS_HOME`, `STOCKFISH` (engine path), `REVIEW_DEPTH` (default 16), `COACH_MODEL` (default opus), `WATCH=off`, `WATCH_MINUTES`, `REVIEW_WINDOW_HOURS`.

## How moves are labelled

A move is judged by how much of your winning chance it gives up (expected points, 0 to 1), on a curve flattened for your rating, the method chess.com describes publicly. Best 0, Excellent up to 0.02, Good 0.05, Inaccuracy 0.10, Mistake 0.20, Blunder above. Brilliant: a sound piece sacrifice that was the best or nearly best move, when you were not already winning anyway. Great: the only move that keeps the result. Miss: your opponent just erred and you gave it back. Book: a named opening position, and only while the moves stay sound. chess.com's exact curve is not published, so labels sometimes differ from theirs by one step. Accuracy uses Lichess's published formula.

## How it is built

| Folder | What |
|---|---|
| `core/` | Shared by the website and the server: move labels (`classify.mjs`), the review pass, chess.com and Lichess fetching, board tags and the line checker |
| `src/` | The site (React, Tailwind, the Lichess chessground board). `src/backend/` picks the backend: a self-hosted server if one answers, otherwise everything in the browser (add `?browser` to force it) |
| `server/` | The self-hosted server: native Stockfish over UCI, the coach, background reviews, the coach's two tools (`check.mjs`, `log.mjs`) |
| `coach/COACH.md`, `coach/STUDY.md` | The coach's instructions for game reviews and for the Coach tab. Put your own copy of either in your home folder to override it |
| `public/engine/` | Stockfish 19 lite compiled to WebAssembly ([stockfish.js](https://github.com/nmrugg/stockfish.js), GPL-3.0) |
| `public/openings/` | Opening names from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0) |
| `public/puzzles/` | Puzzles from the Lichess puzzle database (CC0), one file per 100 rating points |

`npm test` runs the unit tests (labels, sacrifices, board tags in reviews and the Coach tab, the line checker, puzzles, insights). `npm run dev` serves the site with live reload on port 5178.

## Not affiliated

BlunderFree is not affiliated with chess.com or Lichess. It reads their public game APIs, the same data anyone can download.

## License

GPL-3.0, because it builds on Stockfish and chessground, which are GPL-3.0.
