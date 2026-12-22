import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTopupSender, isTopupReference, newTopupReference, senderFromPayment } from "../server/walletTopups.js";

const transfer = (name, account = "0123454321") => ({
  channel: "bank_transfer",
  authorization: { channel: "bank_transfer", sender_name: name, sender_bank: "OPay", sender_bank_account_number: account },
});

test("references look right", () => {
  assert.equal(isTopupReference(newTopupReference()), true);
  assert.equal(isTopupReference("hokada_tip_x"), false);
});

test("money from your own name is added", () => {
  const sender = senderFromPayment(transfer("ADEBAYO TOBI JOHN"));
  assert.equal(sender.last4, "4321");
  assert.equal(checkTopupSender(sender, ["Tobi Adebayo"], { account_number: "0123454321" }).ok, true);
});

test("money is only added once a bank account is saved", () => {
  const sender = senderFromPayment(transfer("ADEBAYO TOBI JOHN"));
  const result = checkTopupSender(sender, ["Tobi Adebayo"], null);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Save your bank account/);
});

test("money from someone else is sent back", () => {
  const result = checkTopupSender(senderFromPayment(transfer("CHIOMA OKAFOR")), ["Tobi Adebayo"], null);
  assert.equal(result.ok, false);
  assert.match(result.reason, /CHIOMA OKAFOR/);
});

test("with a saved account, it must come from that account", () => {
  const sender = senderFromPayment(transfer("TOBI ADEBAYO", "9999990000"));
  assert.equal(checkTopupSender(sender, ["Tobi Adebayo"], { account_number: "0123454321" }).ok, false);
  assert.equal(checkTopupSender(sender, ["Tobi Adebayo"], { account_number: "1111110000" }).ok, true);
});

test("cards and nameless transfers are not accepted", () => {
  assert.equal(checkTopupSender({ channel: "card", name: "Tobi Adebayo" }, ["Tobi Adebayo"], null).ok, false);
  assert.equal(checkTopupSender({ channel: "bank_transfer", name: null }, ["Tobi Adebayo"], null).ok, false);
});
