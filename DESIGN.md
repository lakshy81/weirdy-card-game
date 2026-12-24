# Weirdy: design

How the Weirdy card game program is built. The game itself is described in [RULES.md](RULES.md). This document describes the program as it is meant to be; it is updated as the program changes.

## Requirements

1. Weirdy is played online, on iPhone, Android and the web, by 3 to 6 players.
2. Any seat can be a person or a computer player.
3. People find each other with an invite link or a short code. A public list of open games may come in a later version, so rooms are designed to allow one.
4. No accounts: a player types a name, which their device remembers. The game stores no personal data.
5. No player can see another player's cards, even by inspecting what their own browser receives.
6. A player whose phone sleeps or loses connection can come back to their seat in the same game.
7. A game never stalls: a player who doesn't move within a minute has a computer move for them. The host can pause the clock.
8. Players can react with emoji from a fixed set of friendly ones.
9. The rules exist in one place, and are thoroughly tested.
10. The first version looks clean and simple: classic cards drawn in code on a green table, with clear text for bids and scores.

## Overview

The program is written in TypeScript, so one language serves the game server, the computer players and the screens. It has four parts, each a package in one repository (npm workspaces):

| Part | Folder | What it does |
|---|---|---|
| Rules engine | `packages/engine` | The rules of Weirdy as code: dealing, bidding, trump, legal plays, who wins a trick, scoring and the end of the game. It has no screens, network or timers, so it is quick to test. |
| Computer players | `packages/bots` | Decide a bid, a trump suit and a card to play, from what that seat is allowed to see. |
| Game server | `packages/server` | The referee for online games: holds rooms and games, deals, checks every move with the engine, runs the computer players, and sends each player only what they may see. |
| Screens | `packages/web` | The web app people play in, on phones and computers. Built with React and Vite. Later packaged as iPhone and Android apps with Capacitor. |

Everything a player can do goes through the engine. The server never decides a rule itself, and the screens use the engine's answers for hints (for example, which cards are playable), but the server checks again.

## Rules engine

The engine is a set of functions over a game state. Nothing in it changes a state in place; each move returns a new state, which makes games easy to test, replay and save.

- `newGame(players, options)`: seats the players (3 to 6, in seat order going left), picks the first dealer at random, and deals the first hand.
- `legalActions(state, seat)`: what that seat may do now. That's a bid from 0 to 11 when it's their turn to bid, a trump suit if they won the bidding, or a card from their hand when it's their turn to play (only cards of the suit led, if they have any).
- `apply(state, seat, action)`: the state after that move, or an error saying why it isn't allowed (not your turn, a card you don't hold, not following suit).
- `view(state, seat)`: what that seat may see, as described in "What each player sees".

**State.** A game state holds:
- the players, in seat order;
- the scores;
- the current hand: the dealer, each player's cards, the bids in order, the trump suit, the tricks played and who won each, and the trick in progress;
- the phase: bidding, choosing trump, playing, hand over, or game over.

**Seats and directions.** Seats are numbered in playing order, so "to the left" is the next seat and "to the right" is the previous one:
- Bidding starts at the seat after the dealer.
- The first trick is led by the seat *before* the highest bidder.
- Play goes to the next seat.
- The deal passes to the next seat after each hand.

**Cards.** Each card has a suit, a rank and a copy number (1 or 2, since two decks are used for 4 to 6 players). That way two identical cards can still be told apart. The cards for each number of players follow the table in RULES.md: keep the highest ranks needed to deal 11 each, and set the rest aside unseen.

**Winning a trick.** The highest trump wins, or else the highest card of the suit led. Rank order is J, A, K, Q, 10, 9, 8, 7, 6, 5. Between two identical cards, the one played first wins.

**Scoring and the end.** After the 11th trick, each player scores by the table in RULES.md. If anyone has 15 or more, the game is over. If several do, the highest score wins, then the higher bid in that hand, then whoever bid that number first.

**Randomness.** Shuffling uses a random number generator that can be given a seed. Real games use an unpredictable seed. Tests use fixed seeds, so the same deal comes out every time and a reported problem can be replayed.

## Computer players

A computer player is a function that is given only `view(state, seat)`, never the full state, so it can't see other players' cards. It returns one of the legal actions. The first version uses simple, explainable rules of thumb:
- **Bidding:** count the likely tricks in its hand. Jacks and Aces are strong, and so are long suits that could become trump. Scale that by the number of players: with more players a card is more likely to be beaten, and with two decks every card has a twin. Bid about that many. The values are measured from simulated games, so that computer players' bids average close to an even share of the 11 tricks and about 70% of bids are made.
- **Trump:** if it wins the bidding, choose the suit where it holds the most cards and the highest ones.
- **Play:**
  - While it still needs tricks to make its bid, win the trick as cheaply as possible, or throw away its lowest card when it can't win.
  - Once its bid is made (or when it bid 0), avoid winning.

Stronger or weaker computer players (difficulty levels) can be added later without changing the engine. [COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md) describes the computer players' strategy in full, their known weaknesses, and ideas for different strengths.

## What each player sees

The server sends each player a view of the game made for them:
- their own cards;
- how many cards each other player holds;
- all bids so far, the trump suit, the cards played in the current trick, the tricks each player has won, and the scores.

A view never includes other players' cards or the cards set aside, so they aren't in anything a player's device receives. The cards each player played earlier in a hand are part of the tricks everyone saw, so they are included.

## Online play

**Rooms.** A player creates a room and gets a short code (for example `WX7K`) and a link containing it. Others join with the link, or by typing the code. The player who created the room is its host. Before the game starts, the host can add or remove computer players and start once there are 3 to 6 seats. Rooms have a visibility setting that is always "invite only" for now; a public list of open games can use it later.

**Connection.** The web app talks to the server over a WebSocket, a connection that stays open so moves show up at once:
- The app sends moves (`bid`, `chooseTrump`, `play`) and room actions (`join`, `addComputerPlayer`, `start`).
- The server checks each move with the engine and sends every player their new view.

**Coming back.** Joining a room gives the device a secret seat key, which it keeps. If the connection drops (the phone sleeps, the browser reloads), the app reconnects with that key and gets its seat and current view back.

The server knows a player is away when their connection is gone:
- **Browser or tab closed, or the page reloaded:** the connection closes, and the server knows at once.
- **Phone locked, or another app opened:** mobile browsers usually pause the page and drop the connection within seconds.
- **Network lost:** a connection can also go silent without closing. The server checks in with each browser every 15 seconds, and one that doesn't answer within 30 seconds counts as gone.

The other players see that the seat is away, and when it's back.

**Turn timer.** Each turn (a bid, choosing trump, or playing a card) has a 1-minute clock, whether the player is connected or not.
- Everyone sees the time left for the player whose turn it is.
- When the minute runs out, a computer player makes that move for them, and the table shows it was played for them.
- The player keeps their seat and plays their next turn themselves. A player who is away while their turn comes round again is moved for at once rather than after another minute, so one absent player doesn't slow every trick; this stops as soon as they reconnect.

**Pause.** The host (the player who created the room) can pause the game at any time, for example while someone takes a call:
- While paused, the clocks stop and no turn runs out.
- Players can still make moves while paused, if they want.
- When the host resumes, every clock starts again from the full minute.
- Everyone sees that the game is paused.

**Reactions.** Players can send an emoji reaction at any time. It shows next to their seat for everyone, for a few seconds. Only these can be sent:
- 👻 ghost
- 🤯 head exploding
- 😂 laughing
- 😮 surprised
- 😬 grimacing
- 👏 clapping
- 🎉 party
- 🙈 see-no-evil monkey

The app sends only which one of these it is, never text, so there's nothing to moderate. Each player can send one reaction every 2 seconds. The set can be changed in one place in the code.

**Where the server runs.**
- **First:** on the owner's Mac. The server also serves the web app, so anyone on the same Wi-Fi opens an address like `http://192.168.1.20:3000`. The Mac must stay awake while games are played, and macOS asks once to allow incoming connections.
- **Then:** on Render's free plan, with a secure (https) address that works from anywhere (chosen 2026-12-24 over Fly.io, which needs a credit card, and Cloudflare, which would need the server rewritten). The game is live at https://weirdy.onrender.com. `render.yaml` records the service's settings; the live service was set up by hand, so Render doesn't read the file, and the two must be kept the same (New > Blueprint with this repo would make the service from the file). Render builds with `npm ci && npm run build` and starts `npm run serve` (the server with `--public`, on the port Render gives in `PORT`), using the Node version in `.node-version`. Each change merged into main is put live, which restarts the server.

**Render's free plan.**
- The server sleeps after 15 minutes with no incoming traffic, and the next visitor waits about a minute for it to wake. Moves count as traffic, and every open game page also sends a ping every 4 minutes, so a paused game or a waiting room doesn't let it sleep and lose the game.
- 750 free hours a month: enough for one service awake all month.
- Render may restart a free service at any time, which ends games in progress.
- The server answers Render's health checks at `/health`.
- Render doesn't document how it passes on each device's address, so it was checked (see "Checking a new host"). Render runs Cloudflare in front of the server.

**Checking a new host.** The limits per address only work if the server counts each device's real address, and a device must not be able to claim another one. A hosting service passes the address on in headers, and services differ, so do this check on every new host before relying on the limits, and again if the host changes how it works:
1. Deploy with `WEIRDY_TRUST_PROXY=1` and `WEIRDY_LOG_ADDRESSES=1`. The server's startup lines must say "reading addresses from X-Forwarded-For" and "Logging each connection's address headers"; if they don't, the settings weren't applied.
2. Open the game on two devices on different networks (for example a laptop on Wi-Fi and a phone on mobile data). In the server's log, each `connection:` line must be "counted as" that device's real address, and the two devices must differ. If every line shows the same address, the server is counting the host's own computers, and the limits would treat all players as one.
3. Run `npm run check:host -- <the game's address>`. It connects with fake addresses (198.51.100.x) in `X-Forwarded-For`, `X-Real-IP`, `True-Client-IP` and `CF-Connecting-IP`, one at a time. Every resulting `connection:` line must be counted as the computer's real address, never a fake one; a connection the host refuses is fine too.
4. If a check fails, change `clientAddress` in `packages/server/src/limits.ts` to read the header the host does control, and check again.
5. Remove `WEIRDY_LOG_ADDRESSES`, so the log stops recording players' addresses.

Render, checked on 2026-12-24: the address is in `X-Forwarded-For`, `True-Client-IP` and `CF-Connecting-IP` (there is no `X-Real-IP`). A laptop on Wi-Fi and a phone on mobile data counted as different addresses (the phone's changed between connections, as mobile networks' addresses often do, which only makes the limits looser for phones). A fake `X-Forwarded-For` was kept, with the real address added at the end, and the server counts only the last one, so it counted the real address; a fake `True-Client-IP` was replaced with the real address; a fake `CF-Connecting-IP` was refused by Cloudflare (403). So no change was needed.

Rooms and games are kept in the server's memory. A game in progress is lost if the server restarts, which is acceptable for the first versions.

**Fair play.** The server only accepts legal moves, made by the seat whose turn it is, from the device holding that seat's key. Names are limited in length and to printable characters, and are shown as text. Each connection can send only a limited number of messages per second (10, with bursts of 20).

**Limits per address.** So that one device, or one script, can't take up the whole server (`packages/server/src/limits.ts`):
- at most 100 games on the server;
- at most 5 games at once created from one address (not 1: friends on the same Wi-Fi share one public address);
- at most 3 new games a minute from one address;
- at most 30 connections at once from one address (each open page is one);
- at most 10 codes a minute from one address that match no game, so no one can find games by guessing codes (with 4 characters there are about a million codes, so guessing at that rate would take days).

An IPv6 address counts by its first 64 bits, since one home or phone gets a whole block of that size. A game is removed as soon as every person in it has chosen to leave (not just lost their connection), so it stops counting; otherwise it is removed after 30 minutes with no one connected. Behind a hosting service, every connection comes from the service's own computers, so the server must be started with `WEIRDY_TRUST_PROXY=1` to read each device's address from the X-Forwarded-For header the service adds (the last address in it); otherwise all players would count as one address. Check how the chosen service sets that header before relying on it. The browser tests run the server with `--no-limits`, since they all connect from one computer.

## Screens

1. **Home:** your name; "Play with friends", with Create a Game and Join Game (enter a code); and "Practice", a game on this device against computer players, with the number of players (3 to 6) and Start Practice. Below is a short "How to play" for the number of players chosen: a compact grid of this game's facts (players, decks, ranks used, the lowest card, cards used, dealt and set aside, the score to win), then the rules in brief. The name and number of players are remembered on the device. A shared link opens Home with the code filled in, and Join Game as the main button.
2. **Room:** the code in large letters, a Copy Link button (which works on the Wi-Fi server too), a Share button for the phone's share sheet where the browser offers it (only on https pages), and the link itself; the seats, marking you and the host; for the host, Add Computer Player, × to remove a computer player or someone who has left, and Start Game (from 3 players); for everyone else, "Waiting for … to start the game", and Leave.
3. **Table:**
   - your cards along the bottom;
   - the other players around the table, each with their bid, tricks won and score. Every seat, yours included, has a number fixed for the whole game (seat 1 is the room's first seat; in practice, you). Play goes up in number and from the last back to 1, and the other players are listed starting with the one after you, so the order of play is clear. The room screen numbers the seats the same way;
   - the trick in the middle and, beside it, the trump suit on a gold coin (round, so it isn't taken for a played card);
   - controls for bidding (0 to 11) and choosing trump when it's your turn;
   - the time left for the current turn;
   - the reaction emoji;
   - for the host, Pause and Resume;
   - a Rules button, which shows the same facts and rules as "How to play" (in a local game it pauses the game while open);
   - a sound switch (🔔/🔕), remembered on the device.

   Cards you can't play are dimmed, and only playable cards can be clicked. A line in the middle says what's happening ("Ada is bidding…", "Your lead"). Between tricks, the trick just won stays on the table, with the winning card marked, until the next card is led. Seats that are away, and moves a computer made for a player, are marked.
4. **End of hand:** each player's bid, tricks and points, and the new scores. Online, Next Hand marks you ready, and the next hand starts when everyone is ready, or after 30 seconds (counted down on screen).
5. **Game over:** the winner, the final scores, and Play Again (a new game with the same players; online, only the host can start it).

The layout works on a phone held upright and on a computer screen. On a phone, the cards in your hand overlap so all 11 fit; the large rank and suit in each card's corner stay visible. With 5 or 6 players, a phone shows the trick in two rows of 3, with the trump coin beside both rows. On larger screens the same layout is scaled up (text, cards, buttons), with a gap between suits in your hand.

Cards use a four-colour deck, so every suit looks different: ♠ black, ♥ red, ♦ blue, ♣ green. The rank is in a classic card typeface (Georgia), and Jacks, Queens and Kings have a picture: ♞ (a knight, the old "knave"), ♛ and ♚. Trump cards have a gold border wherever they are. When a trick is finished it is shown for a moment: no one is highlighted and the end of the hand isn't shown yet, while the winning card is lifted, with "wins" under it. Then the winner is highlighted as the next leader. A finished trick is cleared from the table 5 seconds after it ends, if no one has led the next one by then, so when you won it the empty table shows it's your lead. Cards you can't play are greyed. On narrow phones the top bar leaves out the trump suit, which the coin by the trick shows. Headings, the tagline and status lines use balanced wrapping, so a line never ends with one word left alone.

**Sounds and motion.** Two soft chimes, made in code: two rising notes when it becomes your turn, and three when a hand is over. They are on to begin with; the switch in the top bar turns them off. Phones only allow sound after the page has been touched, so sound starts with the first tap. A played card slides to the table from the player's box, and when it's your turn your box and the bid or trump buttons glow gently. Devices set to reduce motion get no sliding and a steady glow.

**Screen awake.** While a game is going, the app asks the phone to keep the screen on. Browsers only allow this on secure (https) pages and on the computer's own address, so on the Wi-Fi server the screen can still go dark; it works once the game has a secure address.

**Phone sizes.** Checked on small (320 and 375 wide), large (430 wide) and sideways phones. The layout keeps clear of the iPhone's notch and home bar, also sideways. Sideways, the cards are a little smaller and your box sits beside the reactions, so the whole table fits; the smallest phones scroll a little while you bid.

The Rules window has a × to close it, keeps clear of the screen's edges and scrolls inside if needed. On larger screens it is wider, with its facts four to a row.

**Pause.** Pause, at the top, stops the computer players until Resume. When they start again, each takes its full time for its move. In online games only the host can pause (see "Pause" above).

**Code.** The packages are:
- `engine`: the rules, as pure functions;
- `bots`: the computer players;
- `table`: one game's timing, shared by the practice game and the server: computer players' 2 seconds a move, a finished trick shown for 2 seconds before the game goes on, the turn clock, moving for a player whose time runs out, pause, and readiness for the next hand;
- `protocol`: the messages between the app and the server, and the checks on them (names, codes, the reaction set);
- `server`: rooms, WebSockets, and serving the web app;
- `web`: the screens.

The screens (`packages/web/src/components`) talk to a game through the `GameClient` interface (`packages/web/src/game/client.ts`), which has two versions: `LocalGame` (`local.ts`) runs a practice game in the browser, with the person in seat 0 and no turn clock; `OnlineGame` (`online.ts`) shows a game on the server, through an `OnlineConnection` that reconnects after a dropped connection (after 1, 2, 4, then every 8 seconds, and at once when a phone comes back to the page). The seat key is kept on the device for each room code, and the room code goes in the address, so a reloaded page gets its seat back.

## Phases

1. **Rules engine and computer players, on one device.** A browser game against computer players, with no server: the engine and computer players run in the browser. This lets the owner check how the rules feel early on. Before starting, Node.js has to be installed on the Mac (with Homebrew, or the installer from nodejs.org).
2. **Online on the owner's Wi-Fi.** The game server, rooms with codes and links, coming back after a dropped connection, computer players in any seat, the turn timer and pause, and reactions.
3. **Online anywhere, and polish.** A hosting service, a secure address, installing to the home screen, phone layouts, and simple sounds and animations.
4. **App stores.** The same app packaged for iPhone and Android with Capacitor and submitted, following the App Store steps noted for Penguin. A public list of open games could come in this phase or later.

The screens talk to the game through one interface with two versions: a local one (phase 1, engine in the browser) and an online one (phase 2 on). So moving online doesn't change the screens.

## Testing

- **Rules engine (unit tests with Vitest).** These cover:
  - the cards for 3 to 6 players;
  - bidding order and ties;
  - the trump choice;
  - the first lead going to the seat before the bidder;
  - following suit;
  - who wins a trick, including trumps and identical cards;
  - scoring, including bids of 0;
  - the end of the game with all its tie-breaks;
  - the deal passing to the left;
  - moves out of turn being refused.
- **Simulated games.** Thousands of complete games between computer players, with seeds, for every number of players. Each must finish without errors, with every card dealt once and the scores matching the bids and tricks.
- **What each player sees.** Tests check that a view never contains another player's cards or the cards set aside.
- **Server tests.** Simulated players join rooms, play whole games, disconnect and come back. With a controllable clock, tests check:
  - a turn running out and a computer moving for the player;
  - an away player being moved for at once on later turns, until they reconnect;
  - a silent connection counting as gone;
  - pause stopping the clocks, and resume restarting them from the full minute;
  - only the host being able to pause;
  - only the listed reactions being accepted, and no more than one every 2 seconds.
- **The local game (unit tests).** Computer players move on their own, after their 2 seconds, and never for the person; pause holds them and resume gives them their full time again; a finished trick is shown before the next leader moves, after the last trick too, held while paused, and ended at once when the person leads; illegal moves are refused with a reason, a whole game plays through, and closing a game stops its computer players.
- **Screens (end-to-end tests with Playwright).** A browser plays through whole games, on a computer-sized and a phone-sized screen. The tests check the end-of-hand and game-over results, Play Again, that only cards of the suit led can be played, pause and resume, the facts in "How to play" and the Rules window for different numbers of players, that Rules pauses the game and leaves an already paused game paused, that exactly the trump cards have the gold border, that no one is highlighted while a finished trick is shown, that a trick you won is cleared from the table, and that the name and number of players are remembered.
- **The table module, messages and server (unit tests).** The shared table's timing, the turn clock and moving for a player, away players, pause, and readiness for the next hand; that every kind of message is checked and anything else refused; and the server's rooms, joining, coming back with a seat key, host-only actions, reaction limits, idle rooms, the origin check, the message rate limit, the limits per address (rooms at once, new rooms a minute, connections, reading the address behind a hosting service, IPv6 blocks), removing abandoned games, the check-in with each browser, the health check, pings, and a whole game over real WebSockets.
- **Online play (end-to-end tests).** Separate browsers, each like its own phone, join one game: with a code and with a shared link, a code that doesn't exist, the host adding a computer player and starting, reactions shown to everyone, the host's pause stopping everyone's game, a computer player moving when a turn runs out, a reloaded page getting its seat back, and a player who leaves shown as away.

## Working on it

Node.js (version 22 or later) is needed. In the repository folder:
- `npm install` once, to fetch the tools;
- `npm run check` to check the types and run the unit tests (a few seconds);
- `npm run dev` to run the game server at http://localhost:3000 on this Mac, reloading as the code changes;
- `npm run dev:wifi` to also open it to phones and computers on the same Wi-Fi, at the address it prints;
- `npm start` to build the web app and serve it on the Wi-Fi, without the development tools;
- `npm run serve` to serve the built web app on a hosting service (`--public`: no Wi-Fi addresses listed, the port from `PORT`);
- `npm run check:host -- <address>` to check that a hosting service passes on devices' real addresses (see "Checking a new host");
- `npx playwright install chromium` once, then `npm run test:e2e` for the browser tests (they start their own server on port 3100), or `npm run check:all` for everything.

Two options in the address help with testing a practice game: `?seed=123` deals the same game again, and `?fast` makes computer players move at once (and clears finished tricks after 0.3 seconds), for example http://localhost:3000/?seed=123&fast. Starting the server with `WEIRDY_FAST=1` makes online games quick too: computer players move at once and a turn lasts 3 seconds.

## Questions for later

- Watching a game without playing?
