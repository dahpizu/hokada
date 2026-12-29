import test from "node:test";
import assert from "node:assert/strict";
import { dailyCustomerEmail, dailySenderFor, withoutEmoji } from "../server/emails.js";

test("daily email sender rotates Oladapo, Onome, Damilola", () => {
  assert.deepEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].map(dailySenderFor), ["Oladapo", "Onome", "Damilola", "Oladapo"]);
});

test("daily email is a plain note with no emoji subject", () => {
  const email = dailyCustomerEmail({ name: "Ada", date: "2026-12-30", unsubscribeUrl: "https://x.test/u?t=1" });
  assert.equal(email.senderName, "Damilola from HOKADA");
  assert.equal(email.subject, withoutEmoji(email.subject));
  assert.match(email.html, /Hi Ada,/);
  assert.match(email.html, /Damilola<br>HOKADA, Lagos/);
  assert.match(email.html, /Unsubscribe/);
  assert.equal(email.headers["List-Unsubscribe"], "<https://x.test/u?t=1>");
});

test("withoutEmoji strips emoji and variation selectors", () => {
  assert.equal(withoutEmoji("Selling online? Let HOKADA deliver 🛍️"), "Selling online? Let HOKADA deliver");
  assert.equal(withoutEmoji("Need something delivered today? 📦"), "Need something delivered today?");
});
