# Chess — Practice Arena

A responsive, static chess website with an adjustable Stockfish bot.

- Choose White, Black, or a random side, then select New game.
- Drag pieces or click/tap a piece and a destination. Legal moves are highlighted.
- Adjustable approximate strength from 250 to 3200 Elo. Below Stockfish's 1320 Elo floor the bot deliberately makes weaker moves; other levels use Stockfish's UCI Elo limit. At 3200 the limit is disabled. These are estimates, not a verified equivalence to individual Chess.com bots.
- Standard chess rules (including castling, en passant, promotion, draw detection), move history, board flip, undo, resignation and PGN export.
- Board colors and piece artwork derived from the supplied reference.

## Run locally

```sh
python3 -m http.server 8000
```

Open http://localhost:8000. No backend, external API, or build step is required. Serve over HTTP(S) so the browser can load the WASM engine.

## Third-party software

- chess.js 1.4.0 (BSD-2-Clause): [source](https://github.com/jhlywa/chess.js/tree/v1.4.0), license in vendor/chess-LICENSE.txt.
- Stockfish.js 19.0.2, lite single-threaded build (GPL-3.0): [corresponding source and build instructions](https://github.com/nmrugg/stockfish.js/tree/v19.0.2), [upstream release](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2), license in vendor/stockfish-LICENSE.txt. Unmodified engine binaries from the npm package.
