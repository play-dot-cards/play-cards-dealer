// The whole algorithm. Normative text: spec/algorithm.md.

import { STANDARD_52 } from "./decks.js";
import { sha256, toHex } from "./sha256.js";

export const ALGORITHM = "play-cards-dealer/v1";

const MAX_U32 = 2 ** 32 - 1;

// ---- input rules -----------------------------------------------------------

export function checkHex64(s: string, what: string): void {
  if (typeof s !== "string" || !/^[0-9a-f]{64}$/.test(s)) {
    throw new Error(`${what} must be 64 lowercase hex characters`);
  }
}

export function checkAscii(s: string, what: string): void {
  if (typeof s !== "string" || s.length === 0) throw new Error(`${what} must be a non-empty string`);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) throw new Error(`${what} must be printable ASCII`);
  }
}

export function checkInt(x: number, min: number, max: number, what: string): void {
  if (!Number.isInteger(x) || x < min || x > max) {
    throw new Error(`${what} must be an integer from ${min} to ${max}`);
  }
}

export function checkDealNumber(dealNumber: number): void {
  checkInt(dealNumber, 1, MAX_U32, "deal number");
}

// ---- bytes -----------------------------------------------------------------

function u32(x: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, x);
  return b;
}

// Callers check that s is printable ASCII, so one char is one byte.
function str(s: string): Uint8Array {
  const b = new Uint8Array(4 + s.length);
  new DataView(b.buffer).setUint32(0, s.length);
  for (let i = 0; i < s.length; i++) b[4 + i] = s.charCodeAt(i);
  return b;
}

function cat(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const label = (x: "seed" | "deal" | "pick") => str(ALGORITHM + "/" + x);

// ---- commit ----------------------------------------------------------------

// The hash input is the 64-character text, as ASCII.
export function commit(serverSeed: string): string {
  checkHex64(serverSeed, "serverSeed");
  return toHex(sha256(new TextEncoder().encode(serverSeed)));
}

// ---- game seed -------------------------------------------------------------

// For printable ASCII, the default sort() equals the byte order.
export function encodeEntropy(list: readonly string[]): Uint8Array {
  list.forEach((e, i) => checkAscii(e, `outsideEntropy[${i}]`));
  return cat([...list].sort().map(str));
}

export function gameSeed(serverSeed: string, outsideEntropy: readonly string[]): string {
  checkHex64(serverSeed, "serverSeed");
  if (!Array.isArray(outsideEntropy)) throw new Error("outsideEntropy must be an array");
  return toHex(sha256(cat([label("seed"), str(serverSeed), encodeEntropy(outsideEntropy)])));
}

// ---- streams ---------------------------------------------------------------

export function dealBlock(gameSeed: string, dealNumber: number, attempt: number, k: number): Uint8Array {
  return sha256(cat([label("deal"), str(gameSeed), u32(dealNumber), u32(attempt), u32(k)]));
}

export function pickBlock(gameSeed: string, dealNumber: number, name: string, k: number): Uint8Array {
  return sha256(cat([label("pick"), str(gameSeed), u32(dealNumber), str(name), u32(k)]));
}

export const dealBlock0 = (gameSeed: string, dealNumber: number, attempt: number) =>
  dealBlock(gameSeed, dealNumber, attempt, 0);
export const pickBlock0 = (gameSeed: string, dealNumber: number, name: string) =>
  pickBlock(gameSeed, dealNumber, name, 0);

// Reads the 8 big-endian words of block(0), then block(1), and so on.
function wordReader(block: (k: number) => Uint8Array): () => number {
  let k = 0;
  let view: DataView | null = null;
  let i = 8;
  return () => {
    if (i === 8) {
      const b = block(k++);
      view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      i = 0;
    }
    return view!.getUint32(4 * i++);
  };
}

// Uniform integer in [0, m), 1 <= m <= 2^32, by rejection.
export function uniform(nextWord: () => number, m: number): number {
  if (m === 1) return 0;
  const limit = 2 ** 32 - (2 ** 32 % m);
  for (;;) {
    const w = nextWord();
    if (w < limit) return w % m;
  }
}

// ---- deal and pick ---------------------------------------------------------

// The attempt number lets a check accept unconditionally at a fixed attempt limit.
export type CasualRedealCheck = (shuffled: readonly string[], attempt: number) => boolean;

export function shuffleAt(
  gameSeed: string,
  dealNumber: number,
  attempt: number,
  sortedDeck: readonly string[],
): string[] {
  const next = wordReader((k) => dealBlock(gameSeed, dealNumber, attempt, k));
  const a = [...sortedDeck];
  for (let i = a.length - 1; i >= 1; i--) {
    const j = uniform(next, i + 1);
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a;
}

export function checkDeck(deck: readonly string[]): void {
  if (!Array.isArray(deck) || deck.length === 0) throw new Error("deck must have at least 1 card");
  deck.forEach((c, i) => checkAscii(c, `deck[${i}]`));
}

export function deal(
  gameSeed: string,
  dealNumber: number,
  opts: { deck?: readonly string[]; casualRedealCheck?: CasualRedealCheck; maxAttempts?: number } = {},
): { shuffled: string[]; attempt: number } {
  const { deck = STANDARD_52, casualRedealCheck, maxAttempts = 100 } = opts;
  checkHex64(gameSeed, "gameSeed");
  checkDealNumber(dealNumber);
  checkDeck(deck);
  checkInt(maxAttempts, 1, 2 ** 32, "maxAttempts"); // attempt must fit u32
  const sorted = [...deck].sort();
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const shuffled = shuffleAt(gameSeed, dealNumber, attempt, sorted);
    // The check gets a frozen copy, so it cannot change the result.
    if (!casualRedealCheck || casualRedealCheck(Object.freeze([...shuffled]), attempt)) return { shuffled, attempt };
  }
  throw new Error(`casual redeal check rejected all ${maxAttempts} attempts`);
}

export function pick(gameSeed: string, dealNumber: number, name: string, count: number): number {
  checkHex64(gameSeed, "gameSeed");
  checkDealNumber(dealNumber);
  checkAscii(name, "name");
  checkInt(count, 1, 2 ** 32, "count");
  return uniform(wordReader((k) => pickBlock(gameSeed, dealNumber, name, k)), count);
}
