# Weirdy

A trick-taking card game for 3 to 6 players. Bid how many tricks you'll take, then take them. Play with friends online, on phones or computers, or practise against computer players, at Standard or Strong level.

**Play:** https://weirdy.onrender.com (on a phone, add it to the home screen to open it like an app). The first visit after a quiet spell can take about a minute while the server wakes up.

## Credits

- **Invented by** Sundar D. Lakshminarayanan.
- **Web version designed and built by** Sundar D. Lakshminarayanan, Geetha B. Lakshminarayanan, Jessica L. Jarecki and Lakshmi N. Bairavasundaram.

## The game in brief

- Each player gets 11 cards from one or two decks, depending on the number of players. The Jack is the highest card in every suit.
- Everyone bids once how many of the 11 tricks they'll take. The highest bidder names the trump suit.
- Follow suit if you can; the highest trump, or else the highest card of the suit led, wins the trick.
- Make your bid and score the bid plus 1; miss it and lose the bid. A bid of 0 made scores 1.
- The first to 15 points wins.

The full rules are in [RULES.md](RULES.md).

## Playing online

1. Type your name and choose **Create a game**.
2. Share the 4-character code or the link (**Copy link** on the room screen).
3. Friends join with the code or link; the host can fill empty seats with computer players, choose how well they play (Standard or Strong), then starts the game.

Each turn has a 1-minute clock, after which a computer player moves for that person. The host can pause the game. Players can react with a fixed set of emoji, and a player whose phone drops off can come back to their seat.

## Documents

- [RULES.md](RULES.md): the rules of the game.
- [DESIGN.md](DESIGN.md): how the program is built: the packages, online play, limits, hosting, screens, testing, and commands for working on it.
- [COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md): how the two levels of computer player (Standard and Strong) decide what to do, how strong they are, and ideas for other levels.

## The code

TypeScript throughout, in one repository with six packages:

| Package | What it does |
|---|---|
| `packages/engine` | The rules as code. |
| `packages/bots` | The computer players, Standard and Strong. |
| `packages/table` | One game's timing: computer moves, the turn clock, pause. |
| `packages/protocol` | The messages between the app and the server, and their checks. |
| `packages/server` | The game server: rooms, WebSockets, limits, and serving the web app. |
| `packages/web` | The web app (React and Vite). |

## Running it

With Node.js (the version in `.node-version`), in this folder:

```sh
npm install          # once
npm run dev          # the game at http://localhost:3000, reloading as the code changes
npm run dev:wifi     # the same, open to phones on this Wi-Fi
npm start            # build and serve on the Wi-Fi, without reloading
npm run check        # type check and unit tests
npm run test:e2e     # browser tests (once first: npx playwright install chromium)
```

The live game runs on Render's free plan, and each change merged into `main` goes live (see "Where the server runs" in DESIGN.md).
