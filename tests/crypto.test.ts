/**
 * crypto.test.ts, unit tests for AES-256-GCM credential encryption
 * (`src/lib/server/crypto.ts`) and APP_SECRET key derivation
 * (`src/lib/server/env.ts`).
 */

import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { decrypt, encrypt } from "../src/lib/server/crypto.ts";
import { getAppSecretBytes } from "../src/lib/server/env.ts";

const HEX_SECRET = "ab".repeat(32);
const originalSecret = process.env.APP_SECRET;
const originalNodeEnv = process.env.NODE_ENV;

// Next.js types NODE_ENV as read-only, so tests mutate the environment through Reflect.
function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else Reflect.set(process.env, name, value);
}

process.env.APP_SECRET = HEX_SECRET;

after(() => {
  setEnv("APP_SECRET", originalSecret);
  setEnv("NODE_ENV", originalNodeEnv);
});

function flipLastByte(b64: string): string {
  const buf = Buffer.from(b64, "base64");
  buf[buf.length - 1] ^= 0x01;
  return buf.toString("base64");
}

function isMalformed(err: unknown): boolean {
  return err instanceof Error && err.message === "malformed ciphertext";
}

// ---------------------------------------------------------------------------
// encrypt / decrypt
// ---------------------------------------------------------------------------

test("encrypt/decrypt: round-trips ASCII, empty string and Unicode/Urdu", () => {
  const samples = [
    "AIzaSy-example-api-key",
    "",
    "کھانا اچھا تھا مگر سروس سست تھی",
    "café — 東京 — 🔐",
  ];
  for (const plaintext of samples) {
    const payload = encrypt(plaintext);
    assert.notEqual(payload, plaintext);
    const parts = payload.split(".");
    assert.equal(parts.length, 2);
    assert.equal(Buffer.from(parts[0], "base64").length, 12);
    assert.ok(Buffer.from(parts[1], "base64").length >= 16);
    assert.equal(decrypt(payload), plaintext);
  }
});

test("encrypt: uses a fresh random IV so identical plaintexts encrypt differently", () => {
  const first = encrypt("same secret");
  const second = encrypt("same secret");
  assert.notEqual(first, second);
  assert.notEqual(first.split(".")[0], second.split(".")[0]);
  assert.equal(decrypt(first), "same secret");
  assert.equal(decrypt(second), "same secret");
});

test("decrypt: tampered tag or ciphertext throws", () => {
  const payload = encrypt("secret token");
  const [ivB64, dataB64] = payload.split(".");

  const tamperedTag = `${ivB64}.${flipLastByte(dataB64)}`;
  assert.throws(
    () => decrypt(tamperedTag),
    (err: unknown) => err instanceof Error && !isMalformed(err),
  );

  const data = Buffer.from(dataB64, "base64");
  data[0] ^= 0x01;
  const tamperedCipher = `${ivB64}.${data.toString("base64")}`;
  assert.throws(
    () => decrypt(tamperedCipher),
    (err: unknown) => err instanceof Error && !isMalformed(err),
  );
});

test("decrypt: a different APP_SECRET fails authentication", () => {
  const payload = encrypt("secret token");
  process.env.APP_SECRET = "cd".repeat(32);
  try {
    assert.throws(
      () => decrypt(payload),
      (err: unknown) => err instanceof Error && !isMalformed(err),
    );
  } finally {
    process.env.APP_SECRET = HEX_SECRET;
  }
});

test("decrypt: malformed payloads throw 'malformed ciphertext'", () => {
  const valid = encrypt("secret token");
  const iv12 = Buffer.alloc(12, 1).toString("base64");
  const data16 = Buffer.alloc(16, 2).toString("base64");

  const malformed = [
    "not-a-payload",
    `${valid}.extra`,
    "a.b.c",
    "",
    ".",
    "abc.",
    ".abc",
    `${Buffer.alloc(11).toString("base64")}.${data16}`, // IV too short (11 bytes)
    `${Buffer.alloc(13).toString("base64")}.${data16}`, // IV too long (13 bytes)
    "AAAA." + Buffer.alloc(4).toString("base64"),
    `${iv12}.${Buffer.alloc(15).toString("base64")}`, // data shorter than tag
    `${iv12}.`,
  ];
  for (const payload of malformed) {
    assert.throws(() => decrypt(payload), isMalformed, `expected malformed: ${payload}`);
  }

  // 16 data bytes with the right IV length passes the shape check, then fails auth.
  assert.throws(
    () => decrypt(`${iv12}.${data16}`),
    (err: unknown) => err instanceof Error && !isMalformed(err),
  );
});

// ---------------------------------------------------------------------------
// getAppSecretBytes
// ---------------------------------------------------------------------------

test("getAppSecretBytes: 64 hex chars decode to 32 raw bytes", () => {
  process.env.APP_SECRET = HEX_SECRET;
  const bytes = getAppSecretBytes();
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.length, 32);
  assert.deepEqual(bytes, Buffer.from(HEX_SECRET, "hex"));

  process.env.APP_SECRET = "AB".repeat(32);
  assert.deepEqual(getAppSecretBytes(), Buffer.from("ab".repeat(32), "hex"));
  process.env.APP_SECRET = HEX_SECRET;
});

test("getAppSecretBytes: non-hex secret derives 32 bytes via SHA-256 outside production", () => {
  const secret = "dev-only-not-hex-secret-value";
  process.env.APP_SECRET = secret;
  setEnv("NODE_ENV", "test");
  try {
    const bytes = getAppSecretBytes();
    assert.equal(bytes.length, 32);
    assert.deepEqual(bytes, crypto.createHash("sha256").update(secret, "utf8").digest());
  } finally {
    process.env.APP_SECRET = HEX_SECRET;
    setEnv("NODE_ENV", originalNodeEnv);
  }
});

test("getAppSecretBytes: rejects non-hex or short secrets in production", () => {
  setEnv("NODE_ENV", "production");
  try {
    process.env.APP_SECRET = "g".repeat(64); // right length but non-hex
    assert.throws(() => getAppSecretBytes(), /64 hex characters/);

    process.env.APP_SECRET = "ab".repeat(16); // 32 chars, hex but too short
    assert.throws(() => getAppSecretBytes(), /64 hex characters/);

    process.env.APP_SECRET = "short";
    assert.throws(() => getAppSecretBytes(), /64 hex characters/);

    process.env.APP_SECRET = HEX_SECRET;
    assert.equal(getAppSecretBytes().length, 32);
  } finally {
    process.env.APP_SECRET = HEX_SECRET;
    setEnv("NODE_ENV", originalNodeEnv);
  }
});

test("getAppSecretBytes: missing APP_SECRET throws a clear error", () => {
  Reflect.deleteProperty(process.env, "APP_SECRET");
  try {
    assert.throws(() => getAppSecretBytes(), /APP_SECRET is not set/);
  } finally {
    process.env.APP_SECRET = HEX_SECRET;
  }
});
