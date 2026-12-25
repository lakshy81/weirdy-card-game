# Weirdy: computer players

How the computer players decide what to do. There are two levels, **Standard** and **Strong**. This document describes both, what they still don't do, and how they are measured. The rules they follow are in [RULES.md](RULES.md), and how they fit into the program is in [DESIGN.md](DESIGN.md).

The code is in `packages/bots/src`: `index.ts` (Standard, and the choice of level), `strong.ts` (Strong) and `value.ts` (how much a hand is worth, shared by both).

## What a computer player knows

A computer player is given only what a person in its seat would see: its own cards, the bids, the trump suit, the cards played so far in this hand, the tricks each player has won, and the scores. It never sees other players' cards or the cards set aside, so it can't cheat. From that it must return one of the moves the rules allow.

Each game has one level for all its computer players: chosen in Practice, or by the host of a room before the game starts. A computer player that moves for a person whose time ran out plays at the same level.

## How much a hand is worth

Both levels start from a rough chance for each card in a hand to take a trick, given a trump suit:

| Card | If it's a trump | If it isn't |
|---|---|---|
| J | 1.0 | 0.8 |
| A | 0.8 | 0.4 |
| K | 0.6 | 0.15 |
| Q down to 5 | 0.35 | 0 |

The idea behind the numbers:
- Jacks are the highest card of each suit.
- Every trump can win a trick once the other suits run out.
- Low cards outside trump almost never win.

Adding up these chances for a hand gives its **value** with that suit as trump. A player that wins the bidding names the suit that gives its hand the highest value: in practice, usually its longest, strongest suit.

## Standard

Simple rules of thumb. It remembers nothing between moves.

### Bidding

1. Work out the hand's value with its best suit as trump.
2. Scale it by the number of players:

   | Players | Scale |
   |---|---|
   | 3 | 1.1 |
   | 4 | 0.65 |
   | 5 | 0.6 |
   | 6 | 0.55 |

   With more players, a card is more likely to be beaten. With two decks (4 to 6 players), every card has a twin, so even a Jack can lose.
3. Round to the nearest whole number and bid that (0 to 11).

The scales are measured from simulated games, so that bids average close to an even share of the 11 tricks and about 70% of bids are made. Without them, the players overbid by about half with 4 to 6 players, only about a quarter made their bids, and some games never ended.

### Playing a card

First it decides whether it **wants tricks**: yes if it has taken fewer tricks than it bid.

Cards are compared with every trump counted above every other card, and by rank within each group.

| Situation | Wants tricks | Bid made | Bid 0 |
|---|---|---|---|
| Leading the trick | Its highest card outside trump | Its lowest card | Its lowest card |
| It can win the trick with some card | The cheapest card that wins | Its lowest card | The highest card that doesn't win |
| It can't win the trick | Its lowest card | Its lowest card | The highest card that doesn't win |
| Every card it may play wins | The cheapest card that wins | Its lowest card | Its highest card |

"Can win" means the card would be winning the trick at that moment. Players still to play may beat it.

Once its bid is made, extra tricks earn nothing but cost nothing either, so it keeps its high cards. With a bid of 0, any trick costs its point, so it gets rid of the high cards that could win one later.

## Strong

Strong counts cards, works out how likely each card is to win, bids with the other bids in mind, and spoils other players' bids once its own score for the hand is settled.

### What it works out

- **Unseen cards:** every card of the game that isn't in its hand and hasn't been played. These are in the other players' hands, or set aside.
- **Who has run out of a suit:** a player who didn't follow the suit led has none of it left.
- **How likely a card is to win the trick:** the card must be winning so far, and none of the players still to play may beat it. For each of them it works out the chance they hold a higher card of the suit, or have none of the suit led and hold a trump, from how many unseen cards there are, how many of them would beat it, and how many cards that player holds. It assumes each player beats it if they can.

### Bidding

1. Work out the hand's value with its best suit as trump, scaled by the number of players:

   | Players | Scale |
   |---|---|
   | 3 | 1.25 |
   | 4 | 0.8 |
   | 5 | 0.72 |
   | 6 | 0.7 |

   The scales are higher than Standard's, since Strong takes more tricks with the same cards.
2. If that bid, rounded, is higher than every bid so far, bid it.
3. If not, the hand is only worth its best suit as trump if Strong wins the bidding, which takes a bid one more than the highest so far (the first of equal bids wins). If the hand's value is within 0.6 of that, it bids that to win the bidding and name trump.
4. Otherwise someone else will name trump. That is usually their own strong suit, where Strong's hand is likely to be weak, so it counts none of its cards as trumps: only its Jacks, Aces and Kings (0.8, 0.4 and 0.15 each), scaled the same way. It bids that.

### Its aim for the hand

| Aim | When | What it tries to do |
|---|---|---|
| **Take** | It needs more tricks to make its bid | Win tricks, as cheaply as possible |
| **Avoid** | It bid 0 and has taken none | Win no tricks |
| **Spoil** | Its bid is made, or its bid of 0 is already broken | Extra tricks cost it nothing, so it takes tricks from players who still need them, and leaves tricks to players who bid 0, which breaks their bid |

### Leading a trick

- **Take**, or **Spoil** while another player still needs tricks:
  1. A Jack outside trump that will probably win (a chance of at least 1 in 2). A Jack can only be beaten by a trump, from a player with none of its suit, which is least likely early in a hand.
  2. If it named trump, still holds a trump that will probably win, and other trumps are still out: that trump, to draw out the other players' trumps so they can't later beat its other winners.
  3. Another card outside trump that will probably win: the likeliest first.
  4. Otherwise, the lowest card of its longest suit outside trump. This keeps its high cards and trumps for later, and runs it out of its short suits, so it can trump them later.

  Otherwise it leads trump only when it holds nothing else.
- **Spoil**, with no one left who needs tricks: the lowest card of its longest suit outside trump.
- **Avoid:** the card least likely to win, and of those the lowest.

### Following

- **Take:**
  - The cheapest card that will probably win (a chance of at least 1 in 2). When it has none of the suit led, that's its lowest trump, unless a player still to play is likely to trump higher.
  - If no card is likely to win: the best chance anyway when it needs every trick that's left, or when the chance is at least 3 in 10; otherwise it throws a card away and keeps its winners.
- **Spoil:** if the trick is being won by a player who needs tricks, or a player still to play needs them, it takes the trick with the cheapest card that will probably win. If a player who bid 0 is winning the trick, it leaves it to them. Otherwise it throws a card away.
- **Avoid:** the highest card that doesn't win, which gets rid of a card that could win a trick later. If every card it may play wins so far, the one most likely to be beaten by the players still to play.

**Throwing a card away** means its lowest card outside trump, from its shortest suit, so that it runs out of that suit sooner and can trump it later. It never throws away a high card while a lower one would do.

## How strong they are

Simulated games, measured with `npm run measure -w @weirdy/bots`.

**One Strong player against Standard ones** (4,000 games for each number of players, the Strong player's seat moving round):

| Players | A fair share of wins | Strong wins | Strong's points a hand | Standard's points a hand |
|---|---|---|---|---|
| 3 | 33% | 56% | 3.3 | 1.7 |
| 4 | 25% | 53% | 2.6 | 1.4 |
| 5 | 20% | 43% | 2.1 | 1.3 |
| 6 | 17% | 36% | 2.0 | 1.3 |

**Every seat the same level** (2,000 games for each number of players):

| Players | Standard: average bid | An even share of 11 tricks | Standard: bids made | Standard: hands a game | Strong: average bid | Strong: bids made | Strong: hands a game |
|---|---|---|---|---|---|---|---|
| 3 | 3.46 | 3.67 | 70% | 4.2 | 3.14 | 77% | 4.1 |
| 4 | 2.61 | 2.75 | 70% | 5.0 | 2.55 | 68% | 5.0 |
| 5 | 2.20 | 2.20 | 67% | 5.7 | 1.95 | 70% | 5.8 |
| 6 | 1.76 | 1.83 | 72% | 6.1 | 1.52 | 75% | 6.4 |

Strong players spoil each other's bids once their own are made, so between them a bid is harder to make; they bid a little lower to allow for it.

What the measurements showed while Strong was tuned:
- Bidding higher than Standard pays, mostly by winning the bidding and naming trump. Bidding much higher pays against Standard players but not against equally good ones: Strong players then outbid each other and most bids fail. The scales are a middle way that does well against both.
- Spoiling other players' bids is worth about 2 points of win rate.
- Taking a trick with the cheapest card that will probably win does better than preferring a card that is all but sure to win: about 2 points of win rate with 4 to 6 players. When trumping in the first 5 tricks of a hand, it now uses its lowest trump 93% of the time, up from 83%.
- Leading trump only to draw trumps, and leading winners in other suits otherwise, is worth about 3 points of win rate with 3 to 5 players (none measurable with 6).
- Leading Jacks outside trump before drawing trumps makes no measurable difference; it's done because it's how people play the game.
- When someone else will name trump, counting none of its cards as trumps is much better than valuing the hand with its other suits as trump, which counted its own cards in those suits as trumps. With every seat Strong, bids made rose from 56–64% to 68–76%, and games got about a hand shorter; against Standard players it wins 1 to 7 points more often.
- Near 15, bidding only what's needed to reach 15 made Strong weaker: a higher score and a higher bid also win ties at 15.

## What they still don't do

1. **No memory of how people play.** They don't notice a player who always overbids, for example.
2. **Strong only reasons about one trick at a time.** It doesn't plan a hand: for example, keeping a low card to give up the lead later, or working out exactly which cards each player can still hold.
3. **The score barely counts.** Neither level plays differently at 0 points and at 14, or tries harder to stop a player who is about to reach 15.
4. **They are completely predictable.** The same cards in the same situation always get the same move.

## Ideas for other levels

Every computer player has the same shape: it is given its view of the game and returns a legal move. So levels can be added without changing the engine or the server.

| Level | Idea |
|---|---|
| **Beginner** | Standard with mistakes on purpose. It bids a little too high or too low at random, and some of the time it plays any legal card. Good for learning the game. |
| **Expert** | Imagines many possible ways the unseen cards could be divided among the other players, consistent with what's been played and who has run out of which suits, plays each one out, and picks the move that does best on average. This is the usual way strong card-game programs work. It takes more computing, so it's best run on the server. |

## How to tell whether a change is better

Changes are checked with simulated games, which take seconds to minutes:
- **The basics:** every game must finish, with every move legal. The tests check this over 2,000 games of Standard players and 800 with Strong ones.
- **Strength:** `npm run measure -w @weirdy/bots` plays one Strong player against Standard ones, rotating seats, and reports each level's wins, points a hand, average bid and tricks, bids made, and how often it won the bidding. A level should win clearly more than its fair share. `--all strong` (or `--all standard`) makes every seat the same level, to check that bids are sensible against equally good players.
- **Settings:** `--scale 3=1.3,4=0.85` tries other bid scales for Strong, and `--tune likely=0.6` other values of its settings (`TUNING` in `strong.ts`). `--games` and `--players` choose how many games and which numbers of players. With a few thousand games, differences of 1 to 2 points of win rate can still be luck.

The scales should be measured again whenever the way a level plays changes, since better play takes more tricks.
