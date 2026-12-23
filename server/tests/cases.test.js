
const test = require("node:test");
const assert = require("node:assert/strict");

const { createCaseKey, hashCaseKey } = require("../caseKey");

test("creates a unique URL-safe case key and SHA-256 hash", () => {
  const first = createCaseKey();
  const second = createCaseKey();

  assert.equal(first.rawKey.length, 43);
  assert.match(first.rawKey, /^[A-Za-z0-9_-]+$/);
  assert.match(first.keyHash, /^[a-f0-9]{64}$/);
  assert.notEqual(first.rawKey, second.rawKey);
  assert.notEqual(first.keyHash, second.keyHash);
});

test("hashes the same key consistently", () => {
  const { rawKey, keyHash } = createCaseKey();

  assert.equal(hashCaseKey(rawKey), keyHash);
});

test("rejects missing or invalid case keys", () => {
  assert.equal(hashCaseKey(undefined), null);
  assert.equal(hashCaseKey(null), null);
  assert.equal(hashCaseKey(""), null);
  assert.equal(hashCaseKey("x".repeat(101)), null);
});
