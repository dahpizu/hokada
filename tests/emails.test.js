import test from "node:test";
import assert from "node:assert/strict";
import { createEmailService, firstName, TEMPLATES } from "../server/emails.js";

test("emails greet people by first name", () => {
  assert.equal(firstName({ user_metadata: { full_name: "  Ade  Bello " } }), "Ade");
  assert.equal(firstName({ user_metadata: { name: "Imo" } }), "Imo");
  assert.equal(firstName({ user_metadata: {} }), "");
  assert.match(TEMPLATES.customer_welcome("Ade").html, /Hi Ade,/);
  assert.match(TEMPLATES.rider_received("").html, /Hi there,/);
});

test("names can't inject HTML into an email", () => {
  const { html } = TEMPLATES.rider_approved('<img src=x onerror="alert(1)">');
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});

test("emails stay off without a key and sender", async () => {
  const service = createEmailService({ supabase: {}, apiKey: "", senderEmail: "" });
  assert.equal(service.enabled, false);
  assert.equal(await service.sendOnce("someone", "customer_welcome"), false);
});

test("admin new-rider email names the rider safely", async () => {
  const { adminNewRiderEmail } = await import("../server/emails.js");
  const fresh = adminNewRiderEmail({ riderName: "Ade <b>Bello</b>", vehicle: "Bicycle", phone: "08012345678" });
  assert.match(fresh.subject, /^New rider to review/);
  assert.match(fresh.html, /Ade &lt;b&gt;Bello/);
  assert.match(fresh.html, /Open HOKADA Admin/);
  assert.doesNotMatch(fresh.html, /href=/);
  assert.match(adminNewRiderEmail({ riderName: "Ade", addedId: true }).subject, /added NIN and ID/);
});
