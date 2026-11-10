# play-cards-dealer

A small, provably fair card dealer. The server commits to a secret seed before
play, outside values go into the seed, and after play anyone can recompute
every deal and check the game record.

The exact algorithm is in [`spec/algorithm.md`](spec/algorithm.md), with test
vectors for other implementations in [`spec/test-vectors.json`](spec/test-vectors.json).

## Install

As a git dependency with a fixed tag:

```sh
npm install "git+ssh://git@<host>/<owner>/play-cards-dealer.git#v0.0.2"
```

The package builds its JavaScript (`dist/`) from `src/` at install. It has no runtime
dependencies and runs in browsers, Node and Workers.

## Use

```ts
import { ALGORITHM, STANDARD_52, commit, deal, gameSeed, pick, verify } from "play-cards-dealer";

// Before play: publish commit(serverSeed) and ALGORITHM.
const seed = gameSeed(serverSeed, ["client:seat0:" + clientValue, "beacon:" + round + ":" + beaconValue]);

// Deal numbers: 1 for the first deal under a seed, then 2, 3, ...
// A deal that a game rule causes again is the next number.
const { shuffled, attempt } = deal(seed, 1, { deck: STANDARD_52 });
const first = pick(seed, 1, "first", 4);

// After play: publish serverSeed. Anyone can run:
const { ok, problems } = verify({
  algorithm: ALGORITHM, commit, serverSeed, outsideEntropy,
  deals: [{ deal: 1, attempt, shuffled }],
  picks: [{ deal: 1, name: "first", count: 4, result: first }],
  deck: STANDARD_52, // optional: every deal must use exactly this deck
});
```

**Warning:** give `deal()` and `pick()` the game seed from `gameSeed()`, never
`serverSeed`. Both are 64 hex characters, so the code cannot see the mistake,
and a deal from `serverSeed` ignores the outside entropy.

`deal()` returns the shuffled list only. Your game splits it into hands.

A casual redeal check is `(shuffled, attempt) => boolean`. It gets the attempt
number, so it can accept unconditionally at a fixed attempt limit. `verify()`
calls it with the attempt it tests.

Without `deck`, `verify()` takes the deck of each deal from its own shuffled
list. With `deck`, a deal whose cards differ from it is a problem.

`verify()` does not run the check loop for an `attempt` above 10,000. It
reports a problem instead.

## What the scheme does not prevent

- The server sees all hands during play and can leak them. The scheme proves
  only that the deals came from the committed seed.
- Collusion between players.
- Choices made after the deals are known. Fix seats, decks, deal numbers and
  pick names before the last outside entropy value arrives.
- Early reveal. Revealing `serverSeed` opens every deal and pick under that
  seed. Reveal it only when all of them are over.
- Reuse of a deal number. The same number always gives the same deal. Never
  use a number for a different deal.
- A changed `count`. `count` is not in the pick hash input, so each pick name
  must always use the same count.
- A casual redeal check that the verifier does not have. Without it,
  `verify()` reports each `attempt > 0` as a problem.

## Test

```sh
npm test
npm run typecheck
```
