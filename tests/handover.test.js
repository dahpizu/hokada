import test from "node:test";
import assert from "node:assert/strict";
import { createHandover } from "../server/handover.js";
import { CODE_REQUIRED_FROM, orderNeedsCode } from "../shared/handover.js";

const id = "3fd9c9f9-04aa-46c6-b72b-82b0d502506e";
const other = "118b19d6-8150-4046-a5ce-6dfd870e48c6";

test("each order gets its own steady 4-digit code", () => {
  const h = createHandover("secret-a");
  assert.match(h.code(id), /^\d{4}$/);
  assert.equal(h.code(id), h.code(id));
  assert.notEqual(createHandover("secret-b").code(id), h.code(id));
});

test("the right code finishes; wrong codes count down and then lock", () => {
  const h = createHandover("secret-a");
  assert.equal(h.checkCode(id, h.code(id)), null);
  const wrongCode = h.code(id) === "0000" ? "1111" : "0000";
  for (let i = 0; i < 4; i += 1) assert.match(h.checkCode(id, wrongCode), /isn't right/);
  assert.match(h.checkCode(id, wrongCode), /Too many/);
  assert.match(h.checkCode(id, h.code(id)), /Too many/); // locked even with the right code
  assert.equal(h.checkCode(other, h.code(other)), null); // other orders unaffected
  assert.match(h.checkCode(other, "12"), /4-digit/);
});

test("share links only open the order they were made for", () => {
  const h = createHandover("secret-a");
  assert.equal(h.readShareToken(h.shareToken(id)), id);
  assert.equal(h.readShareToken(`${other}.${h.shareToken(id).split(".")[1]}`), null);
  assert.equal(h.readShareToken("nonsense"), null);
  assert.equal(createHandover("secret-b").readShareToken(h.shareToken(id)), null);
});

test("only orders made after the code started need it", () => {
  assert.equal(orderNeedsCode({ created_at: new Date(CODE_REQUIRED_FROM - 1000).toISOString() }), false);
  assert.equal(orderNeedsCode({ created_at: new Date(CODE_REQUIRED_FROM + 1000).toISOString() }), true);
  assert.equal(orderNeedsCode({}), false);
});

test("share token with odd characters is refused, not a crash", () => {
  const h = createHandover("test-secret");
  const id = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(h.readShareToken(`${id}.${"é".repeat(22)}`), null);
  assert.equal(h.readShareToken(`${id}.${"é".repeat(11)}`), null);
});

test("wrong codes saved before a restart still lock the order", () => {
  const before = createHandover("secret-a");
  const wrongCode = before.code(id) === "0000" ? "1111" : "0000";
  let saved = 0;
  for (let i = 0; i < 3; i += 1) before.checkCode(id, wrongCode, () => (saved += 1));
  assert.equal(saved, 3);

  const after = createHandover("secret-a"); // fresh server
  const now = Date.now();
  after.rememberWrong(id, [now - 60000, now - 30000, now - 1000]);
  assert.match(after.checkCode(id, wrongCode), /1 try left/);
  assert.match(after.checkCode(id, wrongCode), /Too many/);
  assert.match(after.checkCode(id, after.code(id)), /Too many/);

  const old = createHandover("secret-a");
  old.rememberWrong(id, [now - 11 * 60000, now - 11 * 60000]); // over 10 minutes ago
  assert.equal(old.checkCode(id, old.code(id)), null);
});
