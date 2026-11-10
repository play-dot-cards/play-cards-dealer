import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import * as api from "../src/index.js";
import { dealBlock0, encodeEntropy, pickBlock0 } from "../src/dealer.js";
import { sha256, toHex } from "../src/sha256.js";
import vectors from "../spec/test-vectors.json" with { type: "json" };

test("public surface", () => {
  expect(Object.keys(api).sort()).toEqual(["ALGORITHM", "STANDARD_52", "STANDARD_54", "commit", "deal", "gameSeed", "pick", "verify"]);
});

interface Case {
  name: string;
  serverSeed: string;
  commit: string;
  outsideEntropy: string[];
  encodedEntropyHex: string;
  gameSeed: string;
  deal?: {
    deal: number;
    deck: string[];
    rejectFirst: number;
    block0Hex: string;
    shuffled: string[];
    attempt: number;
  };
  pick?: { deal: number; name: string; count: number; block0Hex: string; result: number };
}

const file = vectors as { algorithm: string; cases: Case[] };

test("vector file algorithm", () => expect(file.algorithm).toBe(api.ALGORITHM));
test("vector file has cases", () => expect(file.cases.length).toBeGreaterThanOrEqual(10));

test.each(file.cases.map((c) => [c.name, c] as const))("vector: %s", (_n, c) => {
  expect(toHex(encodeEntropy(c.outsideEntropy))).toBe(c.encodedEntropyHex);
  expect(toHex(sha256(new TextEncoder().encode(c.serverSeed)))).toBe(c.commit);
  const g = api.gameSeed(c.serverSeed, c.outsideEntropy);
  expect(g).toBe(c.gameSeed);
  if (c.deal) {
    const r = api.deal(g, c.deal.deal, { deck: c.deal.deck, casualRedealCheck: (_s, a) => a >= c.deal!.rejectFirst });
    expect(r).toEqual({ shuffled: c.deal.shuffled, attempt: c.deal.attempt });
    expect(toHex(dealBlock0(g, c.deal.deal, c.deal.attempt))).toBe(c.deal.block0Hex);
  }
  if (c.pick) {
    expect(api.pick(g, c.pick.deal, c.pick.name, c.pick.count)).toBe(c.pick.result);
    expect(toHex(pickBlock0(g, c.pick.deal, c.pick.name))).toBe(c.pick.block0Hex);
  }
});

// Builds the bytes from the spec formulas by hand, so the vectors and the code cannot share one mistake.
const u32 = (x: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(x);
  return b;
};
const str = (s: string) => Buffer.concat([u32(s.length), Buffer.from(s, "ascii")]);
const sha = (...parts: Buffer[]) => createHash("sha256").update(Buffer.concat(parts)).digest("hex");

test("block 0 of a deal stream and a pick stream, from the spec formulas", () => {
  const withDeal = file.cases.find((c) => c.deal && c.deal.deal > 1)!;
  const d = withDeal.deal!;
  const label = (x: string) => str(file.algorithm + "/" + x);
  expect(sha(label("deal"), str(withDeal.gameSeed), u32(d.deal), u32(d.attempt), u32(0))).toBe(d.block0Hex);
  const withPick = file.cases.find((c) => c.pick && c.pick.deal > 1)!;
  const p = withPick.pick!;
  expect(sha(label("pick"), str(withPick.gameSeed), u32(p.deal), str(p.name), u32(0))).toBe(p.block0Hex);
});
