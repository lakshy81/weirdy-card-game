# Weirdy: design

How the Weirdy card game program is built. The game itself is described in [RULES.md](RULES.md), and the computer players' strategy in [COMPUTER-PLAYERS.md](COMPUTER-PLAYERS.md). This document describes the program as it is, and is kept up to date as it changes.

## Requirements

1. Weirdy is played online, on iPhone, Android and the web, by 3 to 6 players.
2. Any seat can be a person or a computer player.
3. People find each other with an invite link or a short code.
4. No accounts: a player types a name, which their device remembers. The game stores no personal data.
5. No player can see another player's cards, even by inspecting what their own browser receives.
6. A player whose phone sleeps or loses connection can come back to their seat in the same game.
7. A game never stalls: a player who doesn't move within a minute has a computer move for them. The host can pause the clock.
8. Players can react with emoji from a fixed set of friendly ones.
9. The rules exist in one place, and are thoroughly tested.
10. The look is clean and simple: classic cards drawn in code on a green table, with clear text for bids and scores.

## Overview

The program is written in TypeScript, so one language serves the game server, the computer players and the screens. It is one repository with six packages (npm workspaces):

| Package | What it does |
|---|---|
| `packages/engine` | The rules of Weirdy as code: dealing, bidding, trump, legal plays, who wins a trick, scoring and the end of the game. It has no screens, network or timers, so it is quick to test. |
| `packages/bots` | The computer players: they decide a bid, a trump suit and a card to play, from what their seat is allowed to see. |
| `packages/table` | One game's timing, shared by practice games and the server: computer players' moves, showing a finished trick, the turn clock, moving for a player whose time runs out, pause, and readiness for the next hand. |
| `packages/protocol` | The messages between the app and the server, and the checks on them (names, codes, the reaction set). |
| `packages/server` | The referee for online games: holds rooms and games, checks every move with the engine, runs the computer players, sends each player only what they may see, and serves the web app. |
| `packages/web` | The web app people play in, on phones and computers, built with React and Vite. |

Everything a player can do goes through the engine. The server never decides a rule itself. The screens use the engine's answers for hints (for example, which cards are playable), but the server checks again.

## Rules engine

The engine is a set of functions over a game state. Nothing in it changes a state in place; each move returns a new state, which makes games easy to test and replay.

- `newGame(players, options)`: seats the players (3 to 6, in seat order going left), picks the first dealer at random, and deals the first hand.
- `legalActions(state, seat)`: what that seat may do now. That's a bid from 0 to 11 when it's their turn to bid, a trump suit if they won the bidding, or a card from their hand when it's their turn to play (only cards of the suit led, if they have any).
- `apply(state, seat, action)`: the state after that move, or an error saying why it isn't allowed (not your turn, a card you don't hold, not following suit).
- `view(state, seat)`: what that seat may see (see "What each player sees").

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

**Cards.** Each card has a suit, a rank and a copy number (1 or 2, since two decks are used for 4 to 6 players), so two identical cards can still be told apart. The cards for each number of players follow the table in RULES.md: keep the highest ranks needed to deal 11 each, and set the rest aside unseen.

**Winning a trick.** The highest trump wins, or else the highest card of the suit led. Rank order is J, A, K, Q, 10, 9, 8, 7, 6, 5. Between two identical cards, the one played first wins.

**Scoring and the end.** After the 11th trick, each player scores by the table in RULES.md. If anyone has 15 or more, the game is over. If several do, the highest score wins, then the higher bid in that hand, then whoever bid that number first.

**Randomness.** Shuffling uses a random number generator that can be given a seed. Real games use an unpredictable seed. Tests use fixed seeds, so the same deal comes out every time and a reported problem can be replayed.

## Computer players

A computer player is a function that is given only `view(state, seat)`, never the full state, so it can't see other players' cards. It returns one of the legal actions. There are two levels, and each game has one level for all its computer players, also used to move for a person whose time runs out:
- **Standard** uses simple rules of thumb. It bids about the tricks its hand is likely to take, scaled by the number of players. In play, it wins tricks as cheaply as it can while it needs them, then plays low; it leads its highest card outside trump.
- **Strong** counts cards: it knows which cards are unseen and who has run out of which suit, and works out how likely each card is to win against the players still to play. It bids with the earlier bids in mind, stretching a little to win the bidding and name trump. It leads trump only to draw out other players' trumps, and once its own score for the hand is settled, it spoils other players' bids.

Each computer player takes 2 seconds to bid, name trump or lead after a trick, so people can follow the game, and half a second to play any other card. Levels are added in `packages/bots` without changing the engine or the server. COMPUTER-PLAYERS.md describes both levels in full, how strong they are, what they still don't do, and ideas for other levels; `npm run measure -w @weirdy/bots` measures them in simulated games.

## What each player sees

The server sends each player a view of the game made for them:
- their own cards;
- how many cards each other player holds;
- all bids so far, the trump suit, the cards played in the current trick, the tricks each player has won, and the scores.

A view never includes other players' cards or the cards set aside, so they aren't in anything a player's device receives. The cards each player played earlier in a hand are part of the tricks everyone saw, so they are included.

## Online play

**Rooms.** A player creates a room and gets a 4-character code (for example `WX7K`, without letters and digits that look alike) and a link containing it. Others join with the link, or by typing the code. The player who created the room is its host. Before the game starts, the host can add or remove computer players, and start once there are 3 to 6 seats. Seats are numbered in the order they were taken.

**Connection.** The web app talks to the server over a WebSocket at `/ws`, a connection that stays open so moves show up at once. The app sends JSON messages: `create`, `join` and `rejoin` a room; the host's `addComputer`, `removeSeat`, `setLevel`, `start`, `pause`, `resume` and `playAgain`; and `move` (a bid, a trump suit or a card), `nextHand`, `react`, `leave` and `ping`. The server checks each message strictly (anything unexpected is refused), checks each move with the engine, and sends every player their own view of the room and game.

**Coming back.** Joining a room gives the device a secret seat key, which it keeps for that room code, and the room code goes in the page's address. If the connection drops (the phone sleeps, the page reloads), the app reconnects with that key, after 1, 2, 4, then every 8 seconds, and at once when a phone comes back to the page, and gets its seat and the current game back.

The server knows a player is away when their connection is gone:
- **Browser or tab closed, or the page reloaded:** the connection closes, and the server knows at once.
- **Phone locked, or another app opened:** mobile browsers usually pause the page and drop the connection within seconds.
- **Network lost:** a connection can also go silent without closing. The server checks in with each browser every 15 seconds, and one that doesn't answer within 30 seconds counts as gone.

The other players see that the seat is away, and when it's back. A player who leaves during a game keeps their seat, marked away, and the game goes on.

**Turn timer.** Each turn (a bid, choosing trump, or playing a card) has a 1-minute clock, whether the player is connected or not.
- Everyone sees the time left for the player whose turn it is.
- When the minute runs out, a computer player makes that move for them, and the table shows it was played for them.
- The player keeps their seat and plays their next turn themselves. A player who is away while their turn comes round again is moved for at once rather than after another minute, so one absent player doesn't slow every trick; this stops as soon as they reconnect.

**Pause.** The host can pause the game at any time, for example while someone takes a call:
- While paused, the clocks stop and no turn runs out.
- Players can still make moves while paused, if they want.
- When the host resumes, every clock starts again from the full minute.
- Everyone sees that the game is paused.

**Between hands.** Each player marks themselves ready for the next hand, and it starts when everyone is ready, or after 30 seconds.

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

**Games are kept in memory.** Rooms and games live in the server's memory, so a game in progress is lost if the server restarts. A room is removed as soon as every person in it has chosen to leave (not just lost their connection), and otherwise after 30 minutes with no one connected.

**Fair play.** The server only accepts legal moves, made by the seat whose turn it is, from the device holding that seat's key. Names are limited to 20 printable characters and are shown as text. Messages are at most 1 KB, and each connection can send at most 10 messages a second (bursts of 20). Only pages served by the server itself may connect.

**Limits per address.** So that one device, or one script, can't take up the whole server (`packages/server/src/limits.ts`):
- at most 100 games on the server;
- at most 5 games at once created from one address (not 1: friends on the same Wi-Fi share one public address);
- at most 3 new games a minute from one address;
- at most 30 connections at once from one address (each open page is one);
- at most 10 codes a minute from one address that match no game, so no one can find games by guessing codes (with 4 characters there are about a million codes, so guessing at that rate would take days).

An IPv6 address counts by its first 64 bits, since one home or phone gets a whole block of that size. Behind a hosting service, every connection comes from the service's own computers, so the server is started with `WEIRDY_TRUST_PROXY=1`: it then counts the last address in the `X-Forwarded-For` header, the one the service adds (see "Checking a new host").

## Where the server runs

The same server runs in two places. It serves the web app as well as the games, so the game's address is the server's.

**On a Mac, for the Wi-Fi.** `npm start` builds the web app and serves it to anyone on the same Wi-Fi, at an address like `http://192.168.1.20:3000` that it prints. The Mac must stay awake while games are played, and macOS asks once to allow incoming connections. The page isn't secure (http), so the phone's share sheet and keeping the screen awake don't work there.

**On Render, for everyone.** The game is live at https://weirdy.onrender.com, on Render's free plan in Oregon. Render was chosen because its free plan needs no credit card and runs the server unchanged. The service:
- builds with `npm ci && npm run build` and starts `npm run serve` (the server with `--public`, on the port Render gives in `PORT`), using the Node version in `.node-version`;
- has `WEIRDY_TRUST_PROXY=1` set, and its health check at `/health`;
- puts each change merged into main live, which restarts the server and ends games in progress.

`render.yaml` records these settings. The live service was set up by hand in Render's dashboard, so Render doesn't read the file, and the two must be kept the same; New > Blueprint with this repository would make the service from the file.

**Render's free plan.**
- The server sleeps after 15 minutes with no incoming traffic, and the next visitor waits about a minute for it to wake. Moves count as traffic, and every open game page also sends a ping every 4 minutes, so a paused game or a waiting room doesn't let it sleep and lose the game.
- 750 free hours a month: enough for one service awake all month.
- Render may restart a free service at any time, which ends games in progress.
- Render runs Cloudflare in front of the server.

**Checking a new host.** The limits per address only work if the server counts each device's real address, and a device must not be able to claim another one. A hosting service passes the address on in headers, and services differ, so do this check on every new host before relying on the limits, and again if the host changes how it works:
1. Deploy with `WEIRDY_TRUST_PROXY=1` and `WEIRDY_LOG_ADDRESSES=1`. The server's startup lines must say "reading addresses from X-Forwarded-For" and "Logging each connection's address headers"; if they don't, the settings weren't applied.
2. Open the game on two devices on different networks (for example a laptop on Wi-Fi and a phone on mobile data). In the server's log, each `connection:` line must be "counted as" that device's real address, and the two devices must differ. If every line shows the same address, the server is counting the host's own computers, and the limits would treat all players as one.
3. Run `npm run check:host -- <the game's address>`. It connects with fake addresses (198.51.100.x) in `X-Forwarded-For`, `X-Real-IP`, `True-Client-IP` and `CF-Connecting-IP`, one at a time. Every resulting `connection:` line must be counted as the computer's real address, never a fake one; a connection the host refuses is fine too.
4. If a check fails, change `clientAddress` in `packages/server/src/limits.ts` to read the header the host does control, and check again.
5. Remove `WEIRDY_LOG_ADDRESSES`, so the log stops recording players' addresses.

Render passed this check (December 2026). The address is in `X-Forwarded-For`, `True-Client-IP` and `CF-Connecting-IP` (there is no `X-Real-IP`). A laptop on Wi-Fi and a phone on mobile data counted as different addresses; the phone's address changed between connections, as mobile networks' addresses often do, which only makes the limits looser for phones. A fake `X-Forwarded-For` is kept, with the real address added at the end, and the server counts only the last one; a fake `True-Client-IP` is replaced with the real address; a fake `CF-Connecting-IP` is refused by Cloudflare.

## Screens

1. **Home:** your name; "Play with friends", with Create a Game and Join Game (enter a code); and "Practice", a game on this device against computer players, with the number of players (3 to 6), the computer players' level (Standard or Strong) and Start Practice. Below is a short "How to play" for the number of players chosen: a compact grid of this game's facts (players, decks, ranks used, the lowest card, cards used, dealt and set aside, the score to win), then the rules in brief. At the bottom, a way to install the game (see "Installing to the home screen") and the credits: who invented Weirdy, and who designed and built the web version. The name, number of players and level are remembered on the device. A shared link opens Home with the code filled in, and Join Game as the main button.
2. **Room:** the code in large letters, a Copy Link button, a Share button for the phone's share sheet where the browser offers it (only on secure pages), and the link itself; the seats, numbered, marking you and the host; for the host, the computer players' level (Standard or Strong), Add Computer Player, × to remove a computer player or someone who has left, and Start Game (from 3 players); for everyone else, the level and "Waiting for … to start the game"; and Leave.
3. **Table:**
   - your cards along the bottom;
   - the other players, each with their bid, tricks won and score;
   - the trick in the middle and, beside it, the trump suit on a gold coin (round, so it isn't taken for a played card);
   - controls for bidding (0 to 11) and choosing trump when it's your turn;
   - the time left for the current turn (online);
   - the reaction emoji (online);
   - Pause and Resume (for the host online; always in a practice game);
   - a Rules button, which shows the same facts and rules as "How to play" (in a practice game it pauses the game while open);
   - a sound switch (🔔/🔕), remembered on the device.
4. **End of hand:** each player's bid, tricks and points, and the new scores. Next Hand marks you ready; online, a countdown shows when the next hand starts anyway.
5. **Game over:** the winner, the final scores, and Play Again (a new game with the same players; online, only the host can start it).

**Order of play.** Every seat, yours included, has a number fixed for the whole game (seat 1 is the room's first seat; in practice, you). Play goes up in number and from the last back to 1, and the other players are listed starting with the one after you, so the order of play is clear.

**On the table.** A line in the middle says what's happening ("Ada is bidding…", "Your lead"). Cards you can't play are greyed, and only playable cards can be tapped. Seats that are away, and moves a computer made for a player, are marked. When a trick is finished it is shown for a moment: no one is highlighted and the end of the hand isn't shown yet, while the winning card is lifted, with "wins" under it. Then the winner is highlighted as the next leader. A finished trick is cleared from the table 5 seconds after it ends, if no one has led the next one by then, so when you won it the empty table shows it's your lead.

**Cards.** A four-colour deck, so every suit looks different: ♠ black, ♥ red, ♦ blue, ♣ green. The rank is in a classic card typeface (Georgia), and Jacks, Queens and Kings have a picture: ♞ (a knight, the old "knave"), ♛ and ♚. Trump cards have a gold border wherever they are.

**Sounds and motion.** Two soft chimes, made in code: two rising notes when it becomes your turn, and three when a hand is over. They are on to begin with; the switch in the top bar turns them off. Phones only allow sound after the page has been touched, and iPhones pause it again later (after the screen dims, a notification, or switching apps), so the sound is woken on every tap and when the page comes back into view. A played card slides to the table from the player's box, and when it's your turn your box and the bid or trump buttons glow gently. Devices set to reduce motion get no sliding and a steady glow.

**Screen awake.** While a game is going, the app asks the phone to keep the screen on. Browsers allow this only on secure (https) pages, so it works on the hosted game and not on the Wi-Fi server.

**Sizes.** The layout works on phones held upright or sideways and on computer screens:
- On a phone, the cards in your hand overlap so all 11 fit, with the large rank and suit in each card's corner visible. With 5 or 6 players, the trick shows in two rows of 3, with the trump coin beside both rows. The top bar leaves out the trump suit, which the coin shows.
- On the smallest phones (320 wide), the reaction buttons stay on one row and the bid buttons on two; these phones scroll a little while you bid.
- Sideways, the cards are a little smaller and your box sits beside the reactions, so the whole table fits.
- On larger screens the same layout is scaled up (text, cards, buttons), with a gap between suits in your hand.
- The layout keeps clear of the iPhone's notch and home bar, upright and sideways, also when installed and running under the status bar.
- Headings, the tagline and status lines use balanced wrapping, so a line never ends with one word left alone.

The Rules window has a × to close it, keeps clear of the screen's edges and scrolls inside if needed. On larger screens it is wider, with its facts four to a row.

**How the screens get a game.** The screens (`packages/web/src/components`) talk to a game through the `GameClient` interface (`packages/web/src/game/client.ts`), which has two versions: `LocalGame` (`local.ts`) runs a practice game in the browser, with the person in seat 0 and no turn clock; `OnlineGame` (`online.ts`) shows a game on the server, through an `OnlineConnection`. So the same table screen shows both. Sounds, keeping the screen awake, copying and installing are in `device.ts`.

## Installing to the home screen

The game can be put on a phone's home screen and opened like an app, full-screen, with no browser bar, on iPhone and Android, with no app store or developer account:
- `manifest.webmanifest` gives the name, the icons, the green colours and full-screen display. The icon (`icon.svg`, a card with a "W" and the four suit colours on the green table) is drawn to stay inside the circle Android may crop it to; `npm run icons -w @weirdy/web` draws the PNG sizes from it.
- A service worker (`sw.js`) shows an "offline" page when there's no network. It keeps nothing else, so a new version of the game shows up at once. Chrome needs one before it offers to install the game.
- The start screen offers an "Install Weirdy" button where the browser allows it (Chrome on Android and computers), and on iPhones says to tap Share, then Add to Home Screen. Once installed, it shows nothing.
- On iPhones, a shared link opens in Safari, not the installed game, and the installed game keeps its own storage (name, sound setting, seat keys) apart from Safari's.

## Phases

1. **A browser game against computer players** (done). The engine and computer players run in the browser, with no server, so the rules could be tried early.
2. **Online on the Wi-Fi** (done). The game server, rooms with codes and links, coming back after a dropped connection, computer players in any seat, the turn timer and pause, and reactions.
3. **Online anywhere, and polish** (done). Limits per address, sounds and animations, phone layouts, hosting on Render with a secure address, and installing to the home screen.
4. **App stores** (planned). The same app packaged for iPhone and Android with Capacitor and submitted to the stores, which needs Apple and Google developer accounts. A public list of open games could come in this phase or later.

## Testing

- **Rules engine (unit tests with Vitest):**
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
- **Simulated games.** Thousands of complete games between computer players, with seeds, for every number of players, Standard and Strong together. Each must finish without errors, with every move legal, every card dealt once and the scores matching the bids and tricks.
- **Computer players (unit tests).** Bids for weak and strong hands; the trump choice; Strong leading a Jack outside trump rather than a trump, trumping with its lowest trump early in a hand, keeping its high cards when it can't win, taking a trick from a player who needs it, leaving one to a player who bid 0, and bidding lower when someone else will name trump; Standard keeping its high cards once its bid is made.
- **What each player sees.** A view never contains another player's cards or the cards set aside.
- **Game timing (unit tests, with a controllable clock).** Computer players move after their 2 seconds (half a second for most cards), and never for a person in a practice game; a finished trick is shown before the next leader moves, after the last trick too, held while paused, and ended at once when the person leads; a turn running out and a computer moving for the player; an away player being moved for at once on later turns, until they reconnect; pause stopping the clocks, and resume restarting them in full; readiness for the next hand; closing a game stopping its computer players.
- **Messages (unit tests).** Every kind of message is checked, and anything else refused.
- **Server (unit tests, some over real WebSockets):** rooms, joining, coming back with a seat key, host-only actions, the computer players' level set by the host before the game, only the listed reactions and no more than one every 2 seconds, idle and abandoned rooms, the origin check, the message rate limit, the limits per address (rooms at once, new rooms a minute, connections, wrong codes, reading the address behind a hosting service, IPv6 blocks), a silent connection counting as gone, the health check, pings, serving the web app and nothing outside it, the files phones need to install the game, and a whole game between two people and a computer player.
- **Screens (end-to-end tests with Playwright).** A browser plays through whole practice games, on a computer-sized and a phone-sized screen, and checks: the end-of-hand and game-over results; Play Again; that only cards of the suit led can be played; pause and resume; the facts in "How to play" and the Rules window for different numbers of players; that Rules pauses the game and leaves an already paused game paused; that exactly the trump cards have the gold border; that no one is highlighted while a finished trick is shown; that a trick you won is cleared from the table; seat numbers; that the name, number of players, level and sound switch are remembered; that your box glows on your turn; that a chime plays on each of your turns, also after the phone pauses the page's sound; and the iPhone's install hint.
- **Online play (end-to-end tests).** Separate browsers, each like its own phone, join one game: with a code and with a shared link; a code that doesn't exist; the host choosing the level, adding a computer player and starting; seat numbers; Copy Link; reactions shown to everyone; the host's pause stopping everyone's game; a computer player moving when a turn runs out; a reloaded page getting its seat back; and a player who leaves shown as away.

## Working on it

Node.js is needed, the version in `.node-version`. In the repository folder:
- `npm install` once, to fetch the tools;
- `npm run check` to check the types and run the unit tests (a few seconds);
- `npm run dev` to run the game server at http://localhost:3000 on this Mac, reloading as the code changes (which ends games in progress);
- `npm run dev:wifi` to also open it to phones and computers on the same Wi-Fi, at the address it prints;
- `npm start` to build the web app and serve it on the Wi-Fi, without reloading;
- `npm run serve` to serve the built web app on a hosting service (`--public`: no Wi-Fi addresses listed, the port from `PORT`);
- `npm run check:host -- <address>` to check that a hosting service passes on devices' real addresses (see "Checking a new host");
- `npm run measure -w @weirdy/bots` to measure the computer players in simulated games (see COMPUTER-PLAYERS.md);
- `npx playwright install chromium` once, then `npm run test:e2e` for the browser tests (they start their own server on port 3100, with `--no-limits`, since all their players connect from one computer), or `npm run check:all` for everything.

Two options in the address help with testing a practice game: `?seed=123` deals the same game again, and `?fast` makes computer players move at once (and clears finished tricks after 0.3 seconds), for example http://localhost:3000/?seed=123&fast. Starting the server with `WEIRDY_FAST=1` makes online games quick too: computer players move at once and a turn lasts 3 seconds.

## Questions for later

- Watching a game without playing?
- A public list of open games?
- Other levels of computer player, such as Beginner or Expert (see COMPUTER-PLAYERS.md)?
