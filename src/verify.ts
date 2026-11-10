// Recompute a game record. Never throws: every fault is one sentence in `problems`.

import {
  ALGORITHM,
  commit,
  checkAscii,
  checkDealNumber,
  checkDeck,
  checkHex64,
  checkInt,
  gameSeed,
  pick,
  shuffleAt,
  type CasualRedealCheck,
} from "./dealer.js";

export interface VerifyInput {
  algorithm: string;
  commit: string;
  serverSeed: string;
  outsideEntropy: readonly string[];
  deals: readonly { deal: number; attempt: number; shuffled: readonly string[] }[];
  picks?: readonly { deal: number; name: string; count: number; result: number }[];
  casualRedealCheck?: CasualRedealCheck;
  deck?: readonly string[];
}

// A record can claim any attempt; above this, verify() does not run the check loop.
const MAX_CHECKED_ATTEMPTS = 10_000;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function isInt(x: unknown, min: number, max: number): x is number {
  return Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
}

// Missing integers from `start` up to the largest value, as [lo, hi] ranges.
function gaps(values: Iterable<number>, start: number): [number, number][] {
  const out: [number, number][] = [];
  let next = start;
  for (const v of [...values].sort((x, y) => x - y)) {
    if (v > next) out.push([next, v - 1]);
    next = v + 1;
  }
  return out;
}

export function verify(input: VerifyInput): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const attempt = (where: string, f: () => void) => {
    try {
      f();
    } catch (e) {
      problems.push(`${where}: ${msg(e)}`);
    }
  };

  attempt("record", () => {
    if (input === null || typeof input !== "object") throw new Error("must be an object");

    if (input.algorithm !== ALGORITHM) problems.push(`algorithm: expected ${ALGORITHM}`);

    let seed: string | undefined;
    attempt("serverSeed", () => {
      checkHex64(input.serverSeed, "serverSeed");
      checkHex64(input.commit, "commit");
      if (commit(input.serverSeed) !== input.commit) {
        throw new Error("SHA-256(serverSeed) does not equal the commit");
      }
    });
    attempt("game seed", () => {
      seed = gameSeed(input.serverSeed, input.outsideEntropy);
    });

    // Card names are printable ASCII, so "\n" cannot occur in one.
    let givenDeck: string | undefined;
    if (input.deck !== undefined) {
      attempt("deck", () => {
        checkDeck(input.deck!);
        givenDeck = [...input.deck!].sort().join("\n");
      });
    }

    if (!Array.isArray(input.deals)) throw new Error("deals must be an array");
    const check = input.casualRedealCheck;
    const seen = new Set<number>();

    input.deals.forEach((d, i) => {
      attempt(`deals[${i}]`, () => {
        checkDealNumber(d?.deal);
        const where = `deal ${d.deal}`;
        try {
          if (seen.has(d.deal)) throw new Error("appears twice");
          seen.add(d.deal);

          if (!isInt(d.attempt, 0, 2 ** 32 - 1)) throw new Error("attempt must be an integer from 0 to 2^32 - 1");
          checkDeck(d.shuffled);
          const sorted = [...d.shuffled].sort();
          if (givenDeck !== undefined && sorted.join("\n") !== givenDeck) {
            throw new Error("shuffled list is not the given deck");
          }
          if (seed === undefined) return;

          const expected = shuffleAt(seed, d.deal, d.attempt, sorted);
          if (expected.join("\n") !== d.shuffled.join("\n")) throw new Error("shuffled list does not match");

          if (!check) {
            if (d.attempt > 0) throw new Error(`attempt ${d.attempt} > 0 and no casual redeal check given: cannot check`);
            return;
          }
          if (d.attempt > MAX_CHECKED_ATTEMPTS) throw new Error(`attempt ${d.attempt} is too high to check`);
          for (let a = 0; a < d.attempt; a++) {
            if (check(shuffleAt(seed, d.deal, a, sorted), a)) throw new Error(`the check accepts attempt ${a}`);
          }
          if (!check(expected, d.attempt)) throw new Error(`the check rejects the recorded attempt ${d.attempt}`);
        } catch (e) {
          problems.push(`${where}: ${msg(e)}`);
        }
      });
    });

    // One problem per gap, not per missing number: a hostile record can claim deal 2^32 - 1.
    for (const [lo, hi] of gaps(seen, 1)) {
      problems.push(lo === hi ? `deal ${lo}: missing` : `deals ${lo} to ${hi}: missing`);
    }

    const picks = input.picks ?? [];
    if (!Array.isArray(picks)) throw new Error("picks must be an array");
    const seenPicks = new Set<string>();
    picks.forEach((p, i) => {
      attempt(`picks[${i}]`, () => {
        checkDealNumber(p?.deal);
        checkAscii(p.name, "name");
        const where = `pick deal ${p.deal} "${p.name}"`;
        try {
          const id = `${p.deal}/${p.name}`;
          if (seenPicks.has(id)) throw new Error("name appears twice");
          seenPicks.add(id);
          if (!seen.has(p.deal)) problems.push(`${where}: no deal with this number`);
          checkInt(p.count, 1, 2 ** 32, "count");
          if (seed === undefined) return;
          if (pick(seed, p.deal, p.name, p.count) !== p.result) throw new Error("result does not match");
        } catch (e) {
          problems.push(`${where}: ${msg(e)}`);
        }
      });
    });
  });

  return { ok: problems.length === 0, problems };
}
