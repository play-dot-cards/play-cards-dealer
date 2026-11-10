import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { ALGORITHM, commit, deal, encodeEntropy, gameSeed, pick, shuffleAt, uniform } from "../src/dealer.js";
import { STANDARD_52, STANDARD_54 } from "../src/decks.js";
import { sha256, toHex } from "../src/sha256.js";

const S = "0".repeat(64);
const ascii = (s: string) => new TextEncoder().encode(s);
const str = (s: string) => {
  const b = ascii(s);
  const out = new Uint8Array(4 + b.length);
  new DataView(out.buffer).setUint32(0, b.length);
  out.set(b, 4);
  return out;
};
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
};

test("encodeEntropy sorts and length-prefixes", () => {
  expect(toHex(encodeEntropy(["b", "a"]))).toBe("00000001" + "61" + "00000001" + "62");
  expect(encodeEntropy([]).length).toBe(0);
});

test("boundaries cannot move", () => {
  expect(gameSeed(S, ["ab", "c"])).not.toBe(gameSeed(S, ["a", "bc"]));
});

test("entropy order has no effect", () => {
  expect(gameSeed(S, ["x", "y", "-", "-"])).toBe(gameSeed(S, ["-", "y", "-", "x"]));
});

test("gameSeed is 64 lowercase hex", () => {
  expect(gameSeed(S, [])).toMatch(/^[0-9a-f]{64}$/);
});

test("gameSeed equals the formula", () => {
  const expected = toHex(sha256(cat(str(ALGORITHM + "/seed"), str(S), str("e"))));
  expect(gameSeed(S, ["e"])).toBe(expected);
});

test.each([["A".repeat(64)], ["0".repeat(63)], ["g".repeat(64)]])("bad serverSeed %s throws", (bad) =>
  expect(() => gameSeed(bad, [])).toThrow(),
);

test.each([[""], ["é"], ["\u0000"], ["\ud800"], ["\x7f"]])("bad entropy string %j throws", (bad) =>
  expect(() => gameSeed(S, [bad])).toThrow(),
);

const G = gameSeed("1".repeat(64), ["x"]);

test("decks", () => {
  expect(STANDARD_52.length).toBe(52);
  expect(new Set(STANDARD_52).size).toBe(52);
  expect(STANDARD_52[0]).toBe("2h");
  expect(STANDARD_52).toContain("Tc");
  expect(STANDARD_54.slice(52)).toEqual(["LJ", "HJ"]);
  expect(Object.isFrozen(STANDARD_52) && Object.isFrozen(STANDARD_54)).toBe(true);
});

test("deal is a permutation of the deck", () => {
  const { shuffled, attempt } = deal(G, 1);
  expect(attempt).toBe(0);
  expect([...shuffled].sort()).toEqual([...STANDARD_52].sort());
});

test("deck order has no effect", () => {
  expect(deal(G, 1, { deck: [...STANDARD_52].reverse() })).toEqual(deal(G, 1));
});

test("independence: deal 4 is the same alone", () => {
  const alone = deal(G, 4);
  deal(G, 1);
  deal(G, 2);
  pick(G, 3, "first", 4);
  expect(deal(G, 4)).toEqual(alone);
});

test("the deal number changes the deal", () => {
  expect(deal(G, 1).shuffled).not.toEqual(deal(G, 2).shuffled);
});

test("casual redeal check loop returns the first accepted attempt", () => {
  let n = 0;
  const r = deal(G, 1, { casualRedealCheck: () => ++n > 3 });
  expect(r.attempt).toBe(3);
  expect(r.shuffled).toEqual(shuffleAt(G, 1, 3, [...STANDARD_52].sort()));
  expect(r.shuffled).not.toEqual(shuffleAt(G, 1, 0, [...STANDARD_52].sort()));
});

test("the check receives the attempt number, so it can accept at a fixed limit", () => {
  const seen: number[] = [];
  const r = deal(G, 1, {
    casualRedealCheck: (_s, attempt) => {
      seen.push(attempt);
      return attempt >= 4;
    },
  });
  expect(seen).toEqual([0, 1, 2, 3, 4]);
  expect(r.attempt).toBe(4);
});

test("a bad deal number says the range", () => {
  expect(() => deal(G, 0)).toThrow("deal number must be an integer from 1 to 4294967295");
  expect(() => pick(G, 2 ** 32, "n", 2)).toThrow("deal number must be an integer from 1 to 4294967295");
});

test("maxAttempts: attempts 0..max-1, then throw", () => {
  let calls = 0;
  expect(() =>
    deal(G, 1, {
      maxAttempts: 5,
      casualRedealCheck: () => {
        calls++;
        return false;
      },
    }),
  ).toThrow();
  expect(calls).toBe(5);
});

test("uniform rejects words >= limit", () => {
  const words = [0xffffffff, 5];
  expect(uniform(() => words.shift()!, 2 ** 31 + 1)).toBe(5);
  expect(
    uniform(() => {
      throw new Error("read");
    }, 1),
  ).toBe(0);
  expect(uniform(() => 0xffffffff, 2 ** 32)).toBe(0xffffffff);
});

test("top of ranges", () => {
  const r = pick(G, 2 ** 32 - 1, "n", 2 ** 32);
  expect(Number.isInteger(r) && r >= 0 && r < 2 ** 32).toBe(true);
});

test("pick names are independent streams", () => {
  let same = 0;
  for (let b = 1; b <= 50; b++) if (pick(G, b, "a", 1000) === pick(G, b, "b", 1000)) same++;
  expect(same).toBeLessThan(5);
});

test("chi-square: all 24 orders of 4 cards", () => {
  const counts = new Map<string, number>();
  const N = 24_000;
  for (let i = 0; i < N; i++) {
    const seed = gameSeed(i.toString(16).padStart(64, "0"), []);
    const key = deal(seed, 1, { deck: ["A", "B", "C", "D"] }).shuffled.join("");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  expect(counts.size).toBe(24);
  const e = N / 24;
  let chi = 0;
  for (const c of counts.values()) chi += (c - e) ** 2 / e;
  expect(chi).toBeLessThan(49.73);
});

test.each([
  ["deck empty", () => deal(G, 1, { deck: [] })],
  ["card not ASCII", () => deal(G, 1, { deck: ["A", "é"] })],
  ["empty card name", () => deal(G, 1, { deck: ["A", ""] })],
  ["deal 0", () => deal(G, 0)],
  ["deal -1", () => deal(G, -1)],
  ["deal 1.5", () => deal(G, 1.5)],
  ["deal 2^32", () => deal(G, 2 ** 32)],
  ["bad gameSeed", () => deal("x", 1)],
  ["maxAttempts 0", () => deal(G, 1, { maxAttempts: 0 })],
  ["maxAttempts 1.5", () => deal(G, 1, { maxAttempts: 1.5 })],
  ["count 0", () => pick(G, 1, "n", 0)],
  ["count 2^32+1", () => pick(G, 1, "n", 2 ** 32 + 1)],
  ["count 2.5", () => pick(G, 1, "n", 2.5)],
  ["empty name", () => pick(G, 1, "", 2)],
  ["bad gameSeed in pick", () => pick("x", 1, "n", 2)],
] as const)("%s throws", (_n, f) => expect(f).toThrow());

test("duplicate cards are allowed", () => {
  expect(deal(G, 1, { deck: ["A", "A", "B"] }).shuffled.sort()).toEqual(["A", "A", "B"]);
});

test("one-card deck", () => {
  expect(deal(G, 1, { deck: ["A"] })).toEqual({ shuffled: ["A"], attempt: 0 });
});

test("a check that changes its argument does not change the result", () => {
  const r = deal(G, 1, {
    casualRedealCheck: (s) => {
      try {
        (s as string[]).sort();
      } catch {
        // a frozen copy throws here; that is fine
      }
      return true;
    },
  });
  expect(r.shuffled).toEqual(shuffleAt(G, 1, 0, [...STANDARD_52].sort()));
});

test("commit is hex SHA-256 of the seed text", () => {
  const seed = "ab".repeat(32);
  expect(commit(seed)).toBe(createHash("sha256").update(seed, "ascii").digest("hex"));
});

test("commit rejects a seed that is not 64 lowercase hex", () => {
  expect(() => commit("AB".repeat(32))).toThrow();
});
