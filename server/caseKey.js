
const crypto = require("node:crypto");

function createCaseKey() {
  const rawKey = crypto.randomBytes(32).toString("base64url");

  const keyHash = crypto
    .createHash("sha256")
    .update(rawKey)
    .digest("hex");

  return { rawKey, keyHash };
}

function hashCaseKey(rawKey) {
  if (
    typeof rawKey !== "string" ||
    rawKey.length === 0 ||
    rawKey.length > 100
  ) {
    return null;
  }

  return crypto
    .createHash("sha256")
    .update(rawKey)
    .digest("hex");
}

module.exports = { createCaseKey, hashCaseKey };
