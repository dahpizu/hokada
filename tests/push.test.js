import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSubscription } from "../server/push.js";

const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const sub = (endpoint) => parseSubscription({ endpoint, keys });

test("real push services are accepted", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QF3x",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) assert.ok(sub(url), url);
});

test("made-up push addresses are refused", () => {
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://evil.example/push",
    "https://fcm.googleapis.com.evil.example/x",
    "https://notpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
  ]) assert.equal(sub(url), null, url);
});
