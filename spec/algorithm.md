# play-cards-dealer/v1: algorithm

This is the normative text. A second implementation that follows it must give
the exact outputs in `test-vectors.json` in this folder.

## Notation

All hashes are SHA-256. `‖` is byte concatenation. `u32(x)` is a 4-byte
big-endian unsigned integer. `str(s)` is `u32(byte length) ‖ ASCII bytes`.
Hex output is lowercase.

Every text input (card names, outside entropy strings, pick names) is printable
ASCII, bytes `0x20` to `0x7E`. "Sort" means sort by bytes.

## 1. Algorithm name and labels

```
ALGORITHM = "play-cards-dealer/v1"
label(x)  = str(ALGORITHM + "/" + x)        // x is "seed", "deal" or "pick"
```

Each hash input except the commit starts with a label.

Version rule: any change to any output in the test vectors needs a new
`ALGORITHM`. The package version is separate.

## 2. Server seed and commit

`server_seed` is 32 bytes from a cryptographic random source, written as 64
lowercase hex characters. All formulas and records use this text form. Each
scope (one game, or one session of many tables) gets a new `server_seed`.

```
commit = hex(SHA-256(server_seed))    // input: the 64-character text, as ASCII
```

The server publishes the commit and `ALGORITHM` before play, and
`server_seed` after play. The test vectors show the `commit` of each
`server_seed`.

## 3. Game seed

```
encode(list) = str(e_1) ‖ … ‖ str(e_n)       // e sorted; empty list = no bytes
gameSeed     = hex(SHA-256( label("seed") ‖ str(server_seed) ‖ encode(outside_entropy) ))
```

Outside entropy is a list of strings from sources outside the server (client
values, a public beacon). The algorithm does not read their meaning.

## 4. Streams and uniform integers

```
deal stream: block(k) = SHA-256( label("deal") ‖ str(gameSeed) ‖ u32(deal) ‖ u32(attempt) ‖ u32(k) )
pick stream: block(k) = SHA-256( label("pick") ‖ str(gameSeed) ‖ u32(deal) ‖ str(name) ‖ u32(k) )
```

`deal` is the deal number: 1 for the first deal under a seed, then 2, 3, …. A
deal that a game rule causes again (for example, all players pass) is simply
the next deal number.

A stream reads the 8 big-endian 32-bit words of `block(0)`, then of
`block(1)`, and so on.

Uniform integer in `[0, m)`, for `1 ≤ m ≤ 2^32`: `limit = 2^32 − (2^32 mod m)`.
Read the next word `w`. If `w ≥ limit`, discard it and read again. Else return
`w mod m`. For `m = 1`, return 0 and read no word.

## 5. Deal

```
deal(gameSeed, deal, deck, casualRedealCheck?, maxAttempts = 100) → { shuffled, attempt }
```

1. Sort a copy of the deck.
2. Set `attempt = 0`.
3. Start the deal stream for `deal` and `attempt`. Copy the sorted deck.
   Fisher-Yates: for `i` from `n − 1` down to `1`: `j = uniform(i + 1)`, then
   exchange positions `i` and `j`.
4. If a casual redeal check is given and `check(shuffled, attempt)` returns
   false: `attempt = attempt + 1`. If `attempt = maxAttempts`, fail. Else go to
   step 3.
5. Return `{ shuffled, attempt }`.

The check gets the attempt number so that it can accept unconditionally at a
fixed attempt limit.

## 6. Pick

```
pick(gameSeed, deal, name, count) → uniform(count) on the pick stream for deal and name
```

Each `name` is unique in one deal number.

## 7. Verify

A verifier checks:

1. The algorithm name, and `commit = hex(SHA-256(server_seed))`.
2. The game seed from `server_seed` and the outside entropy.
3. Deal numbers are 1 to N with no gap. Each appears once.
4. For each deal: with `deck = sort(shuffled)`, the deal number and the
   recorded `attempt`, step 3 of section 5 gives the recorded shuffled list.
   If the verifier is given a `deck`, `sort(shuffled)` must equal `sort(deck)`
   for every deal. Else the deck is `sort(shuffled)` and nothing more is
   checked.
5. Attempts: with the casual redeal check, `check(shuffled, a)` is false for
   each attempt `a` below the recorded one, and true for the recorded one. The
   verifier passes the attempt it is testing. Without the check, an
   `attempt > 0` cannot be checked and is a problem. The reference
   implementation does not run the check loop for an `attempt` above 10,000
   and reports a problem.
6. For each pick: `pick()` gives the recorded result. Each deal number and
   name appears once. Each pick deal number is the number of a recorded deal.
   The `count` obeys section 9 even when the game seed is invalid.

## 8. Record

For the scope: `algorithm`, `commit`, `server_seed`, the outside entropy list.
For each deal: the deal number, the final `attempt`, the shuffled list (the deck is
`sort(shuffled)`). For each pick: the deal number, the name, the count, the result.

## 9. Input rules

| Input | Rule |
|---|---|
| `server_seed`, `gameSeed`, `commit` | `^[0-9a-f]{64}$` |
| deal number | Integer, 1 to `2^32 − 1` |
| deck | At least 1 card. Each name: 1 or more printable ASCII characters. Duplicates allowed. |
| Outside entropy strings | Printable ASCII, 1 or more characters. The list can be empty. |
| `name` | 1 or more printable ASCII characters |
| `count` | Integer, 1 to `2^32` |
| `maxAttempts` | Integer, 1 to `2^32` |

## 10. What the scheme does not prevent

- The server sees all hands during play and can leak them. The scheme proves
  only that the deals came from the committed seed.
- Collusion between players.
- Choices made after the deals are known. Seats, decks, deal numbers and pick
  names must be fixed before the last outside entropy value arrives.
- A casual redeal check that the verifier does not have.
- Early reveal. Revealing `server_seed` opens every deal and pick under that
  seed. Reveal it only when all of them are over.
- Reuse of a deal number. The same deal number always gives the same deal, so
  the caller must never use a number for a different deal.
- A changed `count`. `count` is not in the pick hash input, so each pick name
  must always use the same count.
