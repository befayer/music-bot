import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { readToken, signToken, verifyInitData } from "../server/auth";

const bot = "900001:test-token";
function data(date: string, user = JSON.stringify({ id: 123, first_name: "Test" })) {
  const p = new URLSearchParams({ auth_date: date, user, signature: "example-third-party-signature" });
  const secret = createHmac("sha256", "WebAppData").update(bot).digest();
  p.set("hash", createHmac("sha256", secret).update([...p].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n")).digest("hex"));
  return p.toString();
}
test("Telegram: valid signature, tampering, freshness and duplicate fields", () => {
  assert.equal(verifyInitData(data("100000"), bot, 100001)?.id, 123);
  assert.equal(verifyInitData(data("100000"), "other-token", 100001), null);
  assert.equal(verifyInitData(data("100000").replace("Test", "Attacker"), bot, 100001), null);
  assert.equal(verifyInitData(data("NaN"), bot, 100001), null);
  assert.equal(verifyInitData(data("100100"), bot, 100001), null);
  assert.equal(verifyInitData(data("100000"), bot, 200001), null);
  assert.equal(verifyInitData(data("100000") + "&auth_date=100000", bot, 100001), null);
  assert.equal(verifyInitData(data("100000", '{"id":-1}'), bot, 100001), null);
});
test("Tokens: reject forged, expired, malformed and extra signatures without throwing", () => {
  const token = signToken({ kind: "stream", track: 1 }, "secret", 60);
  assert.equal(readToken(token, "secret")?.track, 1);
  assert.equal(readToken(token, "wrong"), null);
  assert.equal(readToken(signToken({ track: 1 }, "secret", -1), "secret"), null);
  assert.equal(readToken(token + ".ignored", "secret"), null);
  assert.equal(readToken(token.split(".")[0] + "." + "я".repeat(32), "secret"), null);
});
