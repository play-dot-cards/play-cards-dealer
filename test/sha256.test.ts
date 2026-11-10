import { expect, test } from "vitest";
import { sha256, toHex } from "../src/sha256.js";

const enc = (s: string) => new TextEncoder().encode(s);

test("NIST vectors", () => {
  expect(toHex(sha256(enc("")))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(toHex(sha256(enc("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(toHex(sha256(enc("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe(
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  );
  expect(toHex(sha256(enc("a".repeat(1_000_000))))).toBe(
    "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
  );
});

test("equals Web Crypto for every length 0..300", async () => {
  for (let len = 0; len <= 300; len++) {
    const b = new Uint8Array(len);
    for (let i = 0; i < len; i++) b[i] = (i * 131 + len * 17 + 7) & 0xff;
    const expected = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", b)));
    expect(toHex(sha256(b))).toBe(expected);
  }
});
