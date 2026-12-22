/*
 * Adding money to Hokada Change by bank transfer (Paystack "Pay with
 * Transfer"). Paystack tells us who sent the money; it is only credited when
 * the sender's name matches the customer's own name (and, if they saved a bank
 * account, comes from that account). Anything else is sent straight back.
 */
import crypto from "node:crypto";
import { accountNameMatches } from "../shared/nameMatch.js";

export const TOPUP_PREFIX = "hokada_topup_";
export const MIN_TOPUP = 500;
export const MAX_TOPUP = 200000;
// Most a customer can add in any 24 hours (waiting + added), in naira.
export const DAILY_TOPUP_LIMIT = 200000;

export function isTopupReference(reference) {
  return typeof reference === "string" && /^hokada_topup_[a-z0-9_]{8,60}$/.test(reference);
}

export function newTopupReference() {
  return `${TOPUP_PREFIX}${crypto.randomUUID().replace(/-/g, "")}`;
}

// Who sent a transfer, from Paystack's verified transaction.
export function senderFromPayment(payment) {
  const auth = payment?.authorization || {};
  const digits = String(auth.sender_bank_account_number || "").replace(/\D/g, "");
  return {
    channel: payment?.channel || auth.channel || null,
    name: String(auth.sender_name || auth.account_name || "").trim() || null,
    bank: String(auth.sender_bank || auth.bank || "").trim() || null,
    last4: digits.length >= 4 ? digits.slice(-4) : null,
  };
}

// Should this money be credited? personNames: the customer's names on HOKADA.
// savedAccount: their saved payout account ({ account_number }) or null.
export function checkTopupSender(sender, personNames, savedAccount) {
  if (sender.channel !== "bank_transfer") {
    return { ok: false, reason: "Only bank transfers from your own account can be added." };
  }
  if (!sender.name) {
    return { ok: false, reason: "We couldn't see the sender's name on this transfer." };
  }
  if (!accountNameMatches(sender.name, personNames)) {
    return { ok: false, reason: `The money came from ${sender.name}, which doesn't match the name on your profile.` };
  }
  const savedLast4 = String(savedAccount?.account_number || "").slice(-4);
  if (!savedLast4) {
    return { ok: false, reason: "Save your bank account on your profile before adding money." };
  }
  if (sender.last4 && savedLast4 !== sender.last4) {
    return { ok: false, reason: "The money didn't come from the bank account saved on your profile." };
  }
  return { ok: true };
}

export function createWalletTopups({ app, supabase, paystackRequest, paystackRefund, requireCustomer, limiter, push, callbackUrl }) {
  const naira = (kobo) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

  async function personFor(customerId) {
    const [profile, bank, user] = await Promise.all([
      supabase.from("customer_profiles").select("full_name").eq("id", customerId).maybeSingle(),
      supabase.from("customer_bank_accounts").select("account_number, account_name").eq("customer_id", customerId).maybeSingle(),
      supabase.auth.admin.getUserById(customerId),
    ]);
    if (profile.error) throw profile.error;
    if (bank.error) throw bank.error;
    const usable = (name) => typeof name === "string" && name.trim();
    const profileNames = [profile.data?.full_name, user.data?.user?.user_metadata?.full_name].filter(usable);
    const names = [...profileNames, bank.data?.account_name].filter(usable);
    return { names, profileNames, bank: bank.data || null };
  }

  // Checks a top-up with Paystack and credits or returns it, once.
  // Returns { status, amountKobo, reason }.
  async function settleTopup(reference) {
    const { data: topup, error } = await supabase
      .from("wallet_topups")
      .select("id, customer_id, amount_kobo, status, reason")
      .eq("reference", reference)
      .maybeSingle();
    if (error) throw error;
    if (!topup) return { status: "missing" };
    if (topup.status !== "pending") return { status: topup.status, amountKobo: topup.amount_kobo, reason: topup.reason };

    const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (payment.status !== "success") {
      const waiting = ["pending", "ongoing", "processing", "queued"].includes(payment.status);
      return { status: waiting ? "pending" : "unpaid", amountKobo: topup.amount_kobo };
    }
    if (Number(payment.amount) !== Number(topup.amount_kobo) || payment.currency !== "NGN") {
      return returnMoney(topup, reference, "The amount paid didn't match the top-up.", senderFromPayment(payment));
    }

    const sender = senderFromPayment(payment);
    const person = await personFor(topup.customer_id);
    const check = checkTopupSender(sender, person.names, person.bank);
    if (!check.ok) return returnMoney(topup, reference, check.reason, sender);

    const { data: credited, error: creditError } = await supabase.rpc("credit_wallet_topup", {
      p_reference: reference,
      p_sender_name: sender.name,
      p_sender_bank: sender.bank,
      p_last4: sender.last4,
    });
    if (creditError) throw creditError;
    if (Number(credited) > 0) {
      push.toCustomer(topup.customer_id, {
        title: "Money added 💰",
        body: `${naira(topup.amount_kobo)} is now in your Hokada Change.`,
        url: "/app/#/wallet",
        tag: `topup-${topup.id}`,
      });
    }
    return { status: "credited", amountKobo: topup.amount_kobo };
  }

  async function returnMoney(topup, reference, reason, sender) {
    // Claim it once, so a webhook and the app can't both refund.
    const { data: claimed, error } = await supabase
      .from("wallet_topups")
      .update({ status: "refunding", reason, sender_name: sender.name, sender_bank: sender.bank, sender_account_last4: sender.last4 })
      .eq("id", topup.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!claimed) return settleAgain(reference);

    let status = "refunded";
    try {
      await paystackRefund(reference);
    } catch (refundError) {
      console.error(`Top-up refund failed for ${reference}:`, refundError.message);
      status = "refund_failed";
      push.toAdmins({
        title: "Top-up refund failed ⚠️",
        body: `${naira(topup.amount_kobo)} top-up ${reference} needs a manual refund. ${reason}`,
        url: "/admin/#/money",
        tag: `topup-${topup.id}`,
      });
    }
    await supabase.from("wallet_topups").update({ status, settled_at: new Date().toISOString() }).eq("id", topup.id);
    push.toCustomer(topup.customer_id, {
      title: "Top-up sent back",
      body: `${reason} Your ${naira(topup.amount_kobo)} is being returned to the account it came from.`,
      url: "/app/#/wallet",
      tag: `topup-${topup.id}`,
    });
    return { status, amountKobo: topup.amount_kobo, reason };
  }

  async function settleAgain(reference) {
    const { data } = await supabase.from("wallet_topups").select("status, amount_kobo, reason").eq("reference", reference).maybeSingle();
    return { status: data?.status || "missing", amountKobo: data?.amount_kobo, reason: data?.reason };
  }

  app.post("/api/wallet/topup", limiter, requireCustomer, async (req, res) => {
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      return res.status(400).json({
        error: `Add from ₦${MIN_TOPUP.toLocaleString("en-NG")} to ₦${MAX_TOPUP.toLocaleString("en-NG")}.`,
      });
    }
    try {
      const person = await personFor(req.customer.id);
      if (!person.profileNames.length) {
        return res.status(400).json({ error: "Add your full name on your profile first. Transfers must come from an account in your name." });
      }
      // Money can only come from the customer's own saved bank account, and
      // that account's name must still pass today's check (first name and
      // surname both match the profile).
      if (!person.bank?.account_number || !accountNameMatches(person.bank.account_name, person.profileNames)) {
        return res.status(400).json({
          error: "Save your bank account first (Profile → Bank account). You can only add money from that account.",
          field: "bank",
        });
      }
      const day = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recent, error: recentError } = await supabase
        .from("wallet_topups")
        .select("amount_kobo")
        .eq("customer_id", req.customer.id)
        .in("status", ["pending", "credited"])
        .gte("created_at", day);
      if (recentError) throw recentError;
      const usedNaira = Math.round((recent || []).reduce((sum, row) => sum + Number(row.amount_kobo || 0), 0) / 100);
      if (usedNaira + amount > DAILY_TOPUP_LIMIT) {
        const left = Math.max(0, DAILY_TOPUP_LIMIT - usedNaira);
        return res.status(400).json({
          error: left >= MIN_TOPUP
            ? `You can add up to ₦${left.toLocaleString("en-NG")} more today (limit ₦${DAILY_TOPUP_LIMIT.toLocaleString("en-NG")} in 24 hours).`
            : `You've reached today's limit of ₦${DAILY_TOPUP_LIMIT.toLocaleString("en-NG")}. Try again tomorrow.`,
        });
      }
      // One open top-up at a time.
      const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const { count, error: countError } = await supabase
        .from("wallet_topups")
        .select("id", { count: "exact", head: true })
        .eq("customer_id", req.customer.id)
        .eq("status", "pending")
        .gte("created_at", since);
      if (countError) throw countError;
      if (count >= 3) {
        return res.status(429).json({ error: "You have top-ups still waiting. Finish or wait for those first." });
      }

      const reference = newTopupReference();
      const { error: insertError } = await supabase
        .from("wallet_topups")
        .insert({ customer_id: req.customer.id, reference, amount_kobo: amount * 100 });
      if (insertError) throw insertError;

      const transaction = await paystackRequest("/transaction/initialize", {
        email: req.customer.email,
        amount: amount * 100,
        currency: "NGN",
        reference,
        channels: ["bank_transfer"],
        metadata: { wallet_topup: true },
        callback_url: callbackUrl(),
      });
      return res.json({ authorizationUrl: transaction.authorization_url, reference });
    } catch (error) {
      console.error("Top-up start failed:", error.message);
      return res.status(500).json({ error: "Could not start the top-up. Try again." });
    }
  });

  // Old pending top-ups that were never paid stop counting as open.
  async function expireOldTopups() {
    const before = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data } = await supabase.from("wallet_topups").select("reference").eq("status", "pending").lt("created_at", before).limit(50);
    for (const row of data || []) {
      const result = await settleTopup(row.reference).catch(() => null);
      if (result?.status === "unpaid") {
        await supabase.from("wallet_topups").update({ status: "abandoned", settled_at: new Date().toISOString() }).eq("reference", row.reference).eq("status", "pending");
      }
    }
  }

  return { settleTopup, expireOldTopups };
}
