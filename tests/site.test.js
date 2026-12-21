import test from "node:test";
import assert from "node:assert/strict";
import { SITE_ORIGINS, SITE_URL, currentUrl } from "../server/site.js";

test("site: new address, old settings moved to it", () => {
  assert.equal(SITE_URL, "https://hokada.ng");
  assert.equal(currentUrl("https://dahpizu.github.io/hokada/app/payment-callback"), "https://hokada.ng/app/payment-callback");
  assert.equal(currentUrl("https://dahpizu.github.io/hokada/"), "https://hokada.ng/");
  assert.equal(currentUrl("https://example.com/x"), "https://example.com/x");
  assert.equal(currentUrl(undefined), undefined);
  assert.ok(SITE_ORIGINS.includes("https://dahpizu.github.io"));
});
