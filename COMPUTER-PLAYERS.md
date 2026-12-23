# Weirdy: computer players

How the computer players decide what to do. This document describes the players as they are, and lists ideas for making them better and for offering different strengths. The rules they follow are in [RULES.md](RULES.md), and how they fit into the program is in [DESIGN.md](DESIGN.md).

The code is in `packages/bots/src/index.ts`.

## What a computer player knows

A computer player is given only what a person in its seat would see: its own cards, the bids, the trump suit, the cards played so far in this hand, the tricks each player has won, and the scores. It never sees other players' cards or the cards set aside, so it can't cheat. From that it must return one of the moves the rules allow.

## The standard player

This is the only player so far. It uses simple rules of thumb and remembers nothing between moves.

### How likely a card is to take a trick

Everything starts from a rough chance for each card in its hand, given a trump suit:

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

Adding up these chances for a hand gives its **value** with that suit as trump.

### Choosing trump

When it wins the bidding, it names the suit that gives its hand the highest value. In practice that's usually its longest, strongest suit.

### Bidding

1. Work out the hand's value with its best suit as trump.
2. Scale it by the number of players:

   | Players | Scale |
   |---|---|
   | 3 | 1.1 |
   | 4 | 0.7 |
   | 5 | 0.6 |
   | 6 | 0.55 |

   With more players, a card is more likely to be beaten. With two decks (4 to 6 players), every card has a twin, so even a Jack can lose.
3. Round to the nearest whole number and bid that (0 to 11).

The scales were measured by running simulated games. Without them, the players overbid by about 50% with 4 to 6 players, only about a quarter made their bids, and some games never ended. With them, over 200 simulated games for each number of players:

| Players | Average bid | An even share of 11 tricks | Bids made | Highest bidder made their bid |
|---|---|---|---|---|
| 3 | 3.45 | 3.67 | 77% | 99% |
| 4 | 2.80 | 2.75 | 69% | 98% |
| 5 | 2.20 | 2.20 | 71% | 98% |
| 6 | 1.76 | 1.83 | 73% | 97% |

### Playing a card

First it decides whether it **wants tricks**: yes if it has taken fewer tricks than it bid. A player that bid 0, or has already made its bid, doesn't want them. Extra tricks earn nothing, and for a bid of 0 they cost the point.

Cards are compared with every trump counted above every other card, and by rank within each group.

| Situation | Wants tricks | Doesn't want tricks |
|---|---|---|
| Leading the trick | Its highest card | Its lowest card |
| It can win the trick with some card | The cheapest card that wins | The highest card that doesn't win |
| It can't win the trick | Its lowest card | The highest card that doesn't win |
| Every card it may play wins | The cheapest card that wins | Its highest card |

"Can win" means the card would be winning the trick at that moment. Players still to play may beat it.

The last row, playing its highest card when every card wins anyway, gets rid of a strong card that could win an unwanted trick later.

## What the standard player doesn't do

These are known weaknesses, and the first places to improve:

1. **It doesn't count cards.** It doesn't remember which Jacks, Aces or trumps have been played. So it doesn't know when its Ace has become the highest card left, or when it's safe to lead a suit.
2. **It ignores its seat in the trick.** Playing last, it knows for certain whether a card wins. Playing second, its "cheapest winning card" is often beaten later. It treats both the same.
3. **Its leads are crude.** Needing tricks, it leads its highest card even when that's a low card that will surely lose. It never leads trump on purpose to draw out other players' trumps.
4. **It ignores the other bids.** When it bids, it values its hand as if its best suit will be trump, even when an earlier bid is clearly going to win. In play, it doesn't try to stop the highest bidder from making their bid, or to push extra tricks onto players who bid 0.
5. **It doesn't bid to win the bidding.** It never raises its bid to get to name trump, or lowers it to avoid that.
6. **It ignores the score.** It plays the same at 0 points as at 14, and doesn't consider the tie-breaks at 15 (a higher bid wins a tie).
7. **It is completely predictable.** The same cards in the same situation always get the same move.

## Ideas for different strengths

Every computer player has the same shape: it is given its view of the game and returns a legal move. So players of different strength can sit at the same table, and the engine and server don't change. A room could offer a choice when adding a computer player.

| Level | Idea |
|---|---|
| **Beginner** | The standard player with mistakes on purpose. It bids a little too high or too low at random, and some of the time it plays any legal card. Good for learning the game. |
| **Standard** | The player described above. |
| **Strong** | Fixes the weaknesses above: <ul><li>counts cards;</li><li>plays by its seat in the trick;</li><li>leads with a plan (drawing trumps, leading its sure winners);</li><li>bids with the earlier bids in mind;</li><li>defends against the highest bidder;</li><li>plays for the score near 15.</li></ul> |
| **Expert** | Imagines many possible ways the unseen cards could be divided among the other players, consistent with what's been played, plays each one out, and picks the move that does best on average. This is the usual way strong card-game programs work. It takes more computing, so it's best run on the server. |

The levels could be offered as names (Beginner, Standard, Strong) or as a slider.

## How to tell whether a change is better

Changes are checked with simulated games, which take seconds:
- **The basics:** every game must finish, with every move legal. The tests already check this over 2,000 games.
- **Bidding:** the average bid, compared with an even share of the 11 tricks, and how often bids are made, for each number of players (the table above).
- **Strength:** a new player plays many games against the standard one. With 3 players, one new player against two standard ones should win more than a third of the games. Seats are rotated, and the same deals are replayed with the players swapped, so luck evens out.

Numbers like the scales above should be measured again whenever the playing rules of thumb change, since better play takes more tricks.

## History

- First version: the standard player, with bids scaled by the number of players.
