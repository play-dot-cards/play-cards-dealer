# play-cards-dealer

The fair and random dealing mechanism used by [play.cards](https://play.cards). The server uses a private seed and random user/client input to generate the seed used for dealing. Users can verify the integrity of the deal after each game.

## How it works

1. The server creates a `private seed`, and hashes the seed. The `commit hash` is sent to every client
2. The client submits a `random input`
3. The server combines the private seed and client inputs to create the `dealer seed`
4. The deck is shuffled using the `dealer seed`
5. At the end of the game, the `private seed` and all client `random inputs` are revealed to each client.

## How to verify

### `private seed` produces the correct `commit hash`
```ts
import { commit } from "play-cards-dealer";

commit(privateSeed) === commitHash; // true
```

### `private seed` and `random inputs` produce the `dealer seed`
```ts
import { gameSeed } from "play-cards-dealer";

// The order of randomInputs does not matter.
gameSeed(privateSeed, randomInputs) === dealerSeed; // true
```

### `dealer seed` creates the random shuffle
```ts
import { STANDARD_52, STANDARD_54, deal } from "play-cards-dealer";

const WITH_JOKERS = true;
const deck = WITH_JOKERS ? STANDARD_54 : STANDARD_52;

// dealNumber is 1 for the first deal of the game, then 2, 3, ...
const { shuffled } = deal(dealerSeed, dealNumber, { deck });

// Deal all the cards one at a time, from seat 0.
const PLAYERS = 4;
const hands: string[][] = Array.from({ length: PLAYERS }, () => []);
shuffled.forEach((card, i) => hands[i % PLAYERS].push(card));

hands[mySeat].join() === myHand.join(); // true
```


### `dealer seed` with custom deck
```ts
import { deal } from "play-cards-dealer";

// Any list of card names works. The order of this list does not matter.
// For other custom decks, play.cards uses "LJ" for small joker and "HJ" for big joker
// For multiple decks, we use an `.N` suffix starting on the second deck (e.g. 2h and 2h.1 for the first and second 2 of hearts)
const EUCHRE_DECK = [
  "9h", "Th", "Jh", "Qh", "Kh", "Ah",
  "9d", "Td", "Jd", "Qd", "Kd", "Ad",
  "9s", "Ts", "Js", "Qs", "Ks", "As",
  "9c", "Tc", "Jc", "Qc", "Kc", "Ac",
];

const { shuffled } = deal(dealerSeed, dealNumber, { deck: EUCHRE_DECK });

// Deal 5 cards to each player, one at a time, from seat 0. The last 4 cards are the kitty.
// NOTE: I'm aware this isn't how an IRL deal is done in Euchre,
//       but it shouldn't matter since the deals are random.
//       If this bothers you, please reach out to hello@play.cards
const PLAYERS = 4;
const HAND_SIZE = 5;
const hands: string[][] = Array.from({ length: PLAYERS }, () => []);
shuffled.slice(0, PLAYERS * HAND_SIZE).forEach((card, i) => hands[i % PLAYERS].push(card));
const kitty = shuffled.slice(PLAYERS * HAND_SIZE);

hands[mySeat].join() === myHand.join(); // true
```

### `dealer seed` with multiple deals
```ts
import { STANDARD_52, deal } from "play-cards-dealer";

// Some games might have multiple shuffle/deals within the same game.
// For example, in Fight the Landlord (Dou Dizhu), if everyone passes,
// the hands are redealt.
// The first deal is deal number 1, the redeal is deal number 2, and so on.
const dealNumber = 2;
const { shuffled } = deal(dealerSeed, dealNumber, { deck: STANDARD_52 });
shuffled.join() === recordedShuffle.join(); // true
```

## Where to find the `private seed` and `random input`

While you're in game, you can press `` Shift + ` `` to access the technical stats overlay.

You can also find the metadata at the top of each `.pcn` file. Example:
```
# play.cards/doudizhu Notation 20261111
game = doudizhu
seed = play-cards-dealer/v1:934eb088b7ee13ecdcc3ee764161554fc7cc14d22689eef85bed442465a44cbd
commit = f7ee35492fc925eac858d62a4041a849ee6bfd2897d4b0ca6acd0cab6e728513
server-seed = f93c4681858f0bcf7276bed9a191533740fa52d975dfb44e9bbf6ef063ffa271
entropy = seat0:743dbbbabc7aa91b429441c5977153d1f7726b576334c595895e85aad5a56eb4 seat1:4cc4b29cb0d445d1dcb79d7baf247a6ea4f99980a1d9fd430ea0dd68c4135bdb seat2:-
started = 1794426127000
duration = 412000
p0 = A circle #e57373
p1 = B square #64b5f6
p2 = C triangle #81c784
```

| `.pcn` field | README name |
|---|---|
| `commit` | `commit hash` |
| `server-seed` | `private seed` |
| `entropy` | `random inputs` |
| `seed` | `dealer seed`, after the `play-cards-dealer/v1:` prefix |


## Install

Build this package once, then add it to your project by path:

```sh
npm install                              # in play-cards-dealer: builds dist/
npm install ../play-cards-dealer         # in your project
```
