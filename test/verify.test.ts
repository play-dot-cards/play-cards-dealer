import { expect, test } from "vitest";
import { ALGORITHM, deal, gameSeed, pick, shuffleAt } from "../src/dealer.js";
import { STANDARD_52 } from "../src/decks.js";
import { sha256, toHex } from "../src/sha256.js";
import { verify } from "../src/verify.js";

type DealRec = { deal: number; attempt: number; shuffled: string[] };
type PickRec = { deal: number; name: string; count: number; result: number };
type Rec = {
  algorithm: string;
  commit: string;
  serverSeed: string;
  outsideEntropy: string[];
  deals: DealRec[];
  picks: PickRec[];
  casualRedealCheck?: (s: readonly string[], attempt: number) => boolean;
  deck?: readonly string[];
};

const SERVER = "2".repeat(64);
const ENTROPY = ["client:1:" + "a".repeat(64), "-"];
const G = gameSeed(SERVER, ENTROPY);
const SORTED = [...STANDARD_52].sort();

function makeRecord(): Rec {
  return {
    algorithm: ALGORITHM,
    commit: toHex(sha256(new TextEncoder().encode(SERVER))),
    serverSeed: SERVER,
    outsideEntropy: [...ENTROPY],
    deals: [1, 2, 3, 4].map((n) => ({ deal: n, ...deal(G, n) })),
    picks: [
      { deal: 1, name: "first", count: 4, result: pick(G, 1, "first", 4) },
      { deal: 1, name: "flip", count: 52, result: pick(G, 1, "flip", 52) },
    ],
  };
}

// Pure check: rejects the first two shuffles of deal 1.
const REJECTED = [0, 1].map((a) => shuffleAt(G, 1, a, SORTED).join());
const rejectFirstTwo = (s: readonly string[]) => !REJECTED.includes(s.join());

function recordWithAttempt2(): Rec {
  const r = makeRecord();
  const d = deal(G, 1, { casualRedealCheck: rejectFirstTwo });
  expect(d.attempt).toBe(2);
  r.deals[0] = { deal: 1, ...d };
  return r;
}

test("a good record passes", () => expect(verify(makeRecord())).toEqual({ ok: true, problems: [] }));

test("record order is irrelevant", () => {
  const r = makeRecord();
  r.deals.reverse();
  r.picks.reverse();
  expect(verify(r)).toEqual({ ok: true, problems: [] });
});

const idx = (r: Rec, n: number) => r.deals.findIndex((d) => d.deal === n);

test.each<[string, (r: Rec) => void]>([
  ["algorithm", (r) => (r.algorithm = "play-cards-dealer/v2")],
  ["commit", (r) => (r.commit = "f".repeat(64))],
  ["serverSeed", (r) => (r.serverSeed = "3".repeat(64))],
  ["entropy", (r) => r.outsideEntropy.push("x")],
  ["one card swapped", (r) => {
    const s = r.deals[0]!.shuffled;
    [s[0], s[1]] = [s[1]!, s[0]!];
  }],
  ["card replaced", (r) => (r.deals[0]!.shuffled[0] = "Zz")],
  ["attempt changed", (r) => (r.deals[0]!.attempt = 1)],
  ["pick result", (r) => (r.picks[0]!.result = (r.picks[0]!.result + 1) % 4)],
  ["pick count", (r) => (r.picks[0]!.count = 5)],
  ["deal gap", (r) => r.deals.splice(idx(r, 2), 2)],
  ["deals not from 1", (r) => r.deals.splice(idx(r, 1), 1)],
  ["duplicate deal number", (r) => r.deals.push(structuredClone(r.deals[0]!))],
  ["duplicate pick name", (r) => r.picks.push(structuredClone(r.picks[0]!))],
  ["non-ASCII entropy", (r) => r.outsideEntropy.push("é")],
  ["lone surrogate entropy", (r) => r.outsideEntropy.push("\ud800")],
  ["bad serverSeed form", (r) => (r.serverSeed = "xyz")],
  ["bad commit form", (r) => (r.commit = "XYZ")],
  ["deal 0", (r) => (r.deals[0]!.deal = 0)],
  ["empty shuffled", (r) => (r.deals[0]!.shuffled = [])],
  ["deals not an array", (r) => ((r as any).deals = null)],
])("%s gives a problem and no throw", (_n, change) => {
  const r = makeRecord();
  change(r);
  const out = verify(r);
  expect(out.ok).toBe(false);
  expect(out.problems.length).toBeGreaterThan(0);
});

test("garbage input gives a problem and no throw", () => {
  expect(verify(null as any).ok).toBe(false);
  expect(verify({} as any).ok).toBe(false);
});

test("attempt > 0 without the check is a problem", () => {
  const out = verify(recordWithAttempt2());
  expect(out.ok).toBe(false);
  expect(out.problems.join(" ")).toMatch(/cannot check/);
});

test("attempt > 0 with the check passes", () => {
  const r = recordWithAttempt2();
  r.casualRedealCheck = rejectFirstTwo;
  expect(verify(r)).toEqual({ ok: true, problems: [] });
});

test("check that rejects the recorded deal is a problem", () => {
  const r = recordWithAttempt2();
  r.casualRedealCheck = () => false;
  expect(verify(r).ok).toBe(false);
});

test("check that accepts an earlier attempt is a problem", () => {
  const r = recordWithAttempt2();
  r.casualRedealCheck = () => true;
  expect(verify(r).ok).toBe(false);
});

test("a check that throws is a problem, not an exception", () => {
  const r = makeRecord();
  r.casualRedealCheck = () => {
    throw new Error("boom");
  };
  expect(verify(r).ok).toBe(false);
});

test("deal at the top of the range: gaps as ranges, fast, no throw", () => {
  const r = makeRecord();
  const n = 2 ** 32 - 1;
  r.deals.push({ deal: n, ...deal(G, n) });
  const t = Date.now();
  const out = verify(r);
  expect(Date.now() - t).toBeLessThan(1000);
  expect(out.ok).toBe(false);
  expect(out.problems).toEqual(["deals 5 to 4294967294: missing"]);
});

test("a gap of one number is named", () => {
  const r = makeRecord();
  r.picks = [];
  r.deals.splice(idx(r, 3), 1);
  r.deals.splice(idx(r, 1), 1);
  expect(verify(r).problems).toEqual(["deal 1: missing", "deal 3: missing"]);
});

test("a pick whose deal number has no deal is a problem", () => {
  const r = makeRecord();
  r.picks.push({ deal: 9, name: "first", count: 4, result: pick(G, 9, "first", 4) });
  const out = verify(r);
  expect(out.ok).toBe(false);
  expect(out.problems).toEqual(['pick deal 9 "first": no deal with this number']);
});

test("problem prefixes", () => {
  const r = makeRecord();
  r.deals[1]!.shuffled = [...r.deals[1]!.shuffled].reverse();
  r.picks[0]!.result = (r.picks[0]!.result + 1) % 4;
  expect(verify(r).problems).toEqual([
    "deal 2: shuffled list does not match",
    'pick deal 1 "first": result does not match',
  ]);
});

test("a bad number is reported by array position", () => {
  const r = makeRecord();
  r.deals[0]!.deal = 0;
  r.picks[0]!.deal = 1.5;
  const out = verify(r);
  expect(out.problems).toContain("deals[0]: deal number must be an integer from 1 to 4294967295");
  expect(out.problems).toContain("picks[0]: deal number must be an integer from 1 to 4294967295");
});

test("the check receives the attempt it tests", () => {
  const r = recordWithAttempt2();
  const seen: number[] = [];
  r.casualRedealCheck = (s, attempt) => {
    seen.push(attempt);
    return rejectFirstTwo(s) || attempt >= 2;
  };
  expect(verify(r)).toEqual({ ok: true, problems: [] });
  expect(seen.slice(0, 3)).toEqual([0, 1, 2]); // deal 1 comes first
});

test("a given deck passes when every deal matches it", () => {
  const r = makeRecord();
  r.deck = [...STANDARD_52].reverse();
  expect(verify(r)).toEqual({ ok: true, problems: [] });
});

test("a given deck that differs from a deal is a problem", () => {
  const r = makeRecord();
  r.deck = STANDARD_52.slice(1);
  expect(verify(r).problems).toEqual([1, 2, 3, 4].map((n) => `deal ${n}: shuffled list is not the given deck`));
});

test("a deal with a swapped card fails against the given deck", () => {
  const key = 5;
  const r = makeRecord();
  const d = deal(G, key, { deck: [...STANDARD_52.slice(1), "Zz"] });
  r.deals.push({ deal: key, ...d });
  r.deck = STANDARD_52;
  expect(verify(r).problems).toEqual(["deal 5: shuffled list is not the given deck"]);
});

test("an invalid given deck is a problem", () => {
  const r = makeRecord();
  r.deck = [];
  expect(verify(r).problems).toEqual(["deck: deck must have at least 1 card"]);
});

test("pick count is checked when the game seed is invalid", () => {
  const r = makeRecord();
  r.serverSeed = "xyz";
  r.picks[0]!.count = 0;
  const out = verify(r);
  expect(out.problems).toContain('pick deal 1 "first": count must be an integer from 1 to 4294967296');
  expect(out.problems.filter((p) => p.startsWith("pick"))).toHaveLength(1);
});
