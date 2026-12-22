import crypto from "node:crypto";
import { fetchAllResult } from "./fetchAll.js";
import { REFERRAL_FRIEND, REFERRAL_REWARD, RIDER_REFER_CUSTOMER, RIDER_REFER_RIDER } from "../shared/pricing.js";
import { SITE_URL } from "./site.js";

/*
 * Promo codes, refer-a-friend and tips.
 *
 * Discounts come off the delivery and service fees only (never the grocery
 * money), and always leave at least ₦100 to pay. One discount per order:
 * a code typed at checkout, otherwise the customer's oldest unused credit.
 * HOKADA pays for discounts; the rider's share is unchanged.
 */

export const TIP_PREFIX = "hokada_tip_";
const MIN_TIP = 100;
const MAX_TIP = 20000;
const MIN_LEFT_TO_PAY_KOBO = 10000;
// A claimed discount with no order after this long was left over by a
// failed checkout and is given back.
const STALE_CLAIM_MS = 30 * 60 * 1000;

// Last 10 digits, so 0803…, +234803… and 234803… match.
export function phoneKey(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

export function cleanCode(value) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 20);
}

export function isTipReference(reference) {
  return typeof reference === "string" && reference.startsWith(TIP_PREFIX);
}

// How much of `amountKobo` an order with these fees can take.
export function capDiscount(amountKobo, feeKobo) {
  const room = Math.max(0, Math.round(feeKobo) - MIN_LEFT_TO_PAY_KOBO);
  return Math.max(0, Math.min(Math.round(amountKobo), room));
}

function naira(kobo) {
  return `₦${(Number(kobo || 0) / 100).toLocaleString("en-NG")}`;
}

export function createRewards({ supabase, paystackRequest, push }) {
  async function hasPaidOrder(customerId) {
    const { count, error } = await supabase
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", customerId)
      .eq("payment_status", "paid");
    if (error) throw error;
    return (count || 0) > 0;
  }

  // What a code (or, with no code, the customer's credit) is worth on an
  // order with these fees. Doesn't claim anything.
  async function lookupDiscount(customerId, rawCode, feeKobo) {
    const code = cleanCode(rawCode);

    if (!code) {
      const { data: credit, error } = await supabase
        .from("customer_credits")
        .select("id, amount_kobo, reason")
        .eq("customer_id", customerId)
        .is("used_at", null)
        .order("created_at")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!credit) return { discountKobo: 0 };
      const discountKobo = capDiscount(credit.amount_kobo, feeKobo);
      if (!discountKobo) return { discountKobo: 0 };
      return { kind: "credit", creditId: credit.id, discountKobo, label: credit.reason || "Reward" };
    }

    const { data: promo, error: promoError } = await supabase
      .from("promo_codes")
      .select("id, code, amount_kobo, max_uses, first_order_only, expires_at, active")
      .eq("code", code)
      .maybeSingle();
    if (promoError) throw promoError;

    if (promo) {
      if (!promo.active || (promo.expires_at && Date.parse(promo.expires_at) < Date.now())) {
        return { error: "This code has ended." };
      }
      const { data: mine, error: mineError } = await supabase
        .from("promo_redemptions")
        .select("id")
        .eq("promo_id", promo.id)
        .eq("customer_id", customerId)
        .is("released_at", null)
        .limit(1);
      if (mineError) throw mineError;
      if (mine?.length) return { error: "You've already used this code." };
      if (promo.max_uses) {
        const { count, error: countError } = await supabase
          .from("promo_redemptions")
          .select("id", { count: "exact", head: true })
          .eq("promo_id", promo.id)
          .is("released_at", null);
        if (countError) throw countError;
        if ((count || 0) >= promo.max_uses) return { error: "This code has been fully used." };
      }
      if (promo.first_order_only && (await hasPaidOrder(customerId))) {
        return { error: "This code is for your first order only." };
      }
      const discountKobo = capDiscount(promo.amount_kobo, feeKobo);
      if (!discountKobo) return { error: "This order is too small for this code." };
      return { kind: "promo", promoId: promo.id, discountKobo, label: `Code ${promo.code}` };
    }

    const { data: referral, error: referralError } = await supabase
      .from("referral_codes")
      .select("customer_id, code")
      .eq("code", code)
      .maybeSingle();
    if (referralError) throw referralError;
    if (!referral) return { error: "That code isn't valid. Check it and try again." };
    if (referral.customer_id === customerId) return { error: "That's your own code. Share it with friends." };
    if (await hasPaidOrder(customerId)) return { error: "A friend's code works on your first order only." };
    const { data: earlier, error: earlierError } = await supabase
      .from("referrals")
      .select("id")
      .eq("referred_id", customerId)
      .eq("kind", "customer")
      .neq("status", "released")
      .limit(1);
    if (earlierError) throw earlierError;
    if (earlier?.length) return { error: "You've already used a friend's code." };
    const discountKobo = capDiscount(REFERRAL_FRIEND * 100, feeKobo);
    return { kind: "referral", referrerId: referral.customer_id, discountKobo, label: "Friend's code" };
  }

  // Reserve the discount for an order about to be created. Returns
  // { discountKobo, label, attach(deliveryId), release() } or { error }.
  async function claimDiscount(customerId, rawCode, feeKobo) {
    const found = await lookupDiscount(customerId, rawCode, feeKobo);
    const none = { discountKobo: 0, label: null, attach: async () => {}, release: async () => {} };
    if (found.error) return { error: found.error };
    if (!found.kind) return none;

    if (found.kind === "promo") {
      const { data, error } = await supabase
        .from("promo_redemptions")
        .insert({ promo_id: found.promoId, customer_id: customerId, amount_kobo: found.discountKobo })
        .select("id")
        .single();
      if (error) {
        if (error.code === "23505") return { error: "You've already used this code." };
        throw error;
      }
      return {
        discountKobo: found.discountKobo,
        label: found.label,
        attach: (deliveryId) => supabase.from("promo_redemptions").update({ delivery_id: deliveryId }).eq("id", data.id),
        release: () =>
          supabase.from("promo_redemptions").update({ released_at: new Date().toISOString() }).eq("id", data.id),
      };
    }

    if (found.kind === "referral") {
      const { data, error } = await supabase
        .from("referrals")
        .insert({ referrer_id: found.referrerId, referred_id: customerId })
        .select("id")
        .single();
      if (error) {
        if (error.code === "23505") return { error: "You've already used a friend's code." };
        throw error;
      }
      return {
        discountKobo: found.discountKobo,
        label: found.label,
        attach: (deliveryId) => supabase.from("referrals").update({ delivery_id: deliveryId }).eq("id", data.id),
        release: () => supabase.from("referrals").update({ status: "released" }).eq("id", data.id),
      };
    }

    // A credit: take it only if it's still unused.
    const usedAt = new Date().toISOString();
    const { data, error } = await supabase
      .from("customer_credits")
      .update({ used_at: usedAt })
      .eq("id", found.creditId)
      .is("used_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return none;
    return {
      discountKobo: found.discountKobo,
      label: found.label,
      attach: (deliveryId) => supabase.from("customer_credits").update({ used_delivery_id: deliveryId }).eq("id", data.id),
      release: () =>
        supabase.from("customer_credits").update({ used_at: null, used_delivery_id: null }).eq("id", data.id),
    };
  }

  // A cancelled order gives its code / credit back.
  async function releaseForDeliveries(deliveryIds) {
    if (!deliveryIds.length) return;
    const now = new Date().toISOString();
    const results = await Promise.all([
      supabase.from("promo_redemptions").update({ released_at: now }).in("delivery_id", deliveryIds).is("released_at", null),
      supabase.from("referrals").update({ status: "released" }).in("delivery_id", deliveryIds).eq("status", "pending"),
      supabase
        .from("customer_credits")
        .update({ used_at: null, used_delivery_id: null })
        .in("used_delivery_id", deliveryIds),
    ]);
    for (const result of results) if (result.error) throw result.error;
  }

  // Every few minutes: reward referrals whose first order was delivered, give
  // back discounts from cancelled orders, and clear claims a failed checkout
  // left behind.
  async function sweep() {
    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
    const now = new Date().toISOString();
    const stale = await Promise.all([
      supabase.from("promo_redemptions").update({ released_at: now }).is("delivery_id", null).is("released_at", null).lt("created_at", staleBefore),
      supabase.from("referrals").update({ status: "released" }).eq("kind", "customer").is("delivery_id", null).eq("status", "pending").lt("created_at", staleBefore),
      supabase.from("customer_credits").update({ used_at: null }).is("used_delivery_id", null).not("used_at", "is", null).lt("used_at", staleBefore),
    ]);
    for (const result of stale) if (result.error) throw result.error;

    // Discounts on cancelled orders.
    const linked = await Promise.all([
      supabase.from("promo_redemptions").select("delivery_id").not("delivery_id", "is", null).is("released_at", null).limit(500),
      supabase.from("customer_credits").select("used_delivery_id").not("used_delivery_id", "is", null).limit(500),
    ]);
    for (const result of linked) if (result.error) throw result.error;
    const linkedIds = [
      ...new Set([
        ...linked[0].data.map((row) => row.delivery_id),
        ...linked[1].data.map((row) => row.used_delivery_id),
      ]),
    ];
    if (linkedIds.length) {
      const { data: cancelled, error } = await supabase
        .from("deliveries")
        .select("id")
        .in("id", linkedIds)
        .eq("status", "cancelled");
      if (error) throw error;
      await releaseForDeliveries(cancelled.map((row) => row.id));
    }

    // Referrals: reward once the friend's order is delivered.
    const { data: pending, error: pendingError } = await supabase
      .from("referrals")
      .select("id, referrer_id, referred_id, delivery_id")
      .eq("kind", "customer")
      .eq("status", "pending")
      .not("delivery_id", "is", null)
      .limit(200);
    if (pendingError) throw pendingError;
    await rewardRiderReferrals();
    if (!pending.length) return;
    const { data: orders, error: ordersError } = await supabase
      .from("deliveries")
      .select("id, status, rider_id")
      .in("id", pending.map((row) => row.delivery_id));
    if (ordersError) throw ordersError;
    const statusOf = new Map(orders.map((row) => [row.id, row.status]));
    const riderOf = new Map(orders.map((row) => [row.id, row.rider_id]));

    for (const referral of pending) {
      const status = statusOf.get(referral.delivery_id);
      if (status === "cancelled" || !status) {
        await supabase.from("referrals").update({ status: "released" }).eq("id", referral.id).eq("status", "pending");
        continue;
      }
      if (status !== "delivered") continue;
      const riderInvited = await isApprovedRider(referral.referrer_id);
      // Stops a rider earning by inviting themselves with a second account.
      const problem = riderInvited ? await riderInviteProblem(referral, riderOf.get(referral.delivery_id)) : null;
      if (problem) {
        await supabase.from("referrals").update({ status: "released" }).eq("id", referral.id).eq("status", "pending");
        console.warn(`Rider invite ${referral.id} not paid: ${problem}`);
        continue;
      }
      const { data: marked, error: markError } = await supabase
        .from("referrals")
        .update({ status: "rewarded", rewarded_at: new Date().toISOString() })
        .eq("id", referral.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (markError) throw markError;
      if (!marked) continue;
      // A rider invited this customer: the rider earns Rider Change.
      if (riderInvited) {
        await addRiderBonus(referral.referrer_id, RIDER_REFER_CUSTOMER * 100, "New customer you invited", referral.id);
        continue;
      }
      const rewardKobo = REFERRAL_REWARD * 100;
      if (rewardKobo > 0) {
        const { error: creditError } = await supabase.from("customer_credits").insert({
          customer_id: referral.referrer_id,
          amount_kobo: rewardKobo,
          reason: "Friend reward",
          referral_id: referral.id,
        });
        if (creditError && creditError.code !== "23505") throw creditError;
        push.toCustomer(referral.referrer_id, {
          title: "Your friend's order arrived 🎉",
          body: `You get ${naira(rewardKobo)} off your next HOKADA order. Thanks for sharing!`,
          url: `${SITE_URL}/app/#/profile`,
          tag: `referral-${referral.id}`,
        });
      }
    }
  }

  // Why a rider shouldn't get the bonus for this invited customer, or null.
  async function riderInviteProblem(referral, deliveredBy) {
    if (deliveredBy && deliveredBy === referral.referrer_id) return "the rider delivered the order themselves";
    const [rider, customer] = await Promise.all([
      supabase.from("rider_profiles").select("phone").eq("id", referral.referrer_id).maybeSingle(),
      supabase.from("customer_profiles").select("phone").eq("id", referral.referred_id).maybeSingle(),
    ]);
    if (rider.error) throw rider.error;
    if (customer.error) throw customer.error;
    const riderPhone = phoneKey(rider.data?.phone);
    if (riderPhone && riderPhone === phoneKey(customer.data?.phone)) return "the customer has the rider's phone number";
    return null;
  }

  async function isApprovedRider(userId) {
    const { data, error } = await supabase
      .from("rider_profiles")
      .select("approval_status")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    return data?.approval_status === "approved";
  }

  async function addRiderBonus(riderId, amountKobo, reason, referralId) {
    if (!(amountKobo > 0)) return;
    const { error } = await supabase
      .from("rider_bonuses")
      .insert({ rider_id: riderId, amount_kobo: amountKobo, reason, referral_id: referralId });
    if (error) {
      if (error.code === "23505") return;
      throw error;
    }
    push.toRiders([riderId], {
      title: `You earned ${naira(amountKobo)} 🎉`,
      body: `${reason} joined HOKADA. It's in your Rider Change, ready to withdraw.`,
      url: `${SITE_URL}/rider/#/earnings`,
      tag: `rider-bonus-${referralId}`,
    });
  }

  // Riders who invited a rider HOKADA has now approved (one rider, or all).
  async function rewardRiderReferrals(referredId) {
    let query = supabase.from("referrals").select("id, referrer_id, referred_id").eq("kind", "rider").eq("status", "pending").limit(200);
    if (referredId) query = query.eq("referred_id", referredId);
    const { data: pending, error } = await query;
    if (error) throw error;
    if (!pending.length) return;
    const { data: riders, error: ridersError } = await supabase
      .from("rider_profiles")
      .select("id, approval_status, phone")
      .in("id", [...new Set(pending.flatMap((row) => [row.referred_id, row.referrer_id]))]);
    if (ridersError) throw ridersError;
    const statusOf = new Map(riders.map((row) => [row.id, row.approval_status]));
    const phoneOf = new Map(riders.map((row) => [row.id, phoneKey(row.phone)]));
    for (const referral of pending) {
      const status = statusOf.get(referral.referred_id);
      if (!status) {
        await supabase.from("referrals").update({ status: "released" }).eq("id", referral.id).eq("status", "pending");
        continue;
      }
      if (status !== "approved") continue;
      const invitedPhone = phoneOf.get(referral.referred_id);
      if (invitedPhone && invitedPhone === phoneOf.get(referral.referrer_id)) {
        await supabase.from("referrals").update({ status: "released" }).eq("id", referral.id).eq("status", "pending");
        console.warn(`Rider invite ${referral.id} not paid: both riders have the same phone number`);
        continue;
      }
      const { data: marked, error: markError } = await supabase
        .from("referrals")
        .update({ status: "rewarded", rewarded_at: new Date().toISOString() })
        .eq("id", referral.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (markError) throw markError;
      if (marked) await addRiderBonus(referral.referrer_id, RIDER_REFER_RIDER * 100, "A new rider you invited", referral.id);
    }
  }

  // Rider Change: bonuses minus withdrawals (asked for or paid).
  async function riderBonusBalanceKobo(riderId) {
    const { data, error } = await supabase.rpc("rider_bonus_balance", { p_rider_id: riderId });
    if (error) throw error;
    return Number(data || 0);
  }

  // The customer's own code (made the first time they ask).
  async function referralCodeFor(customerId, name) {
    const { data: existing, error } = await supabase
      .from("referral_codes")
      .select("code")
      .eq("customer_id", customerId)
      .maybeSingle();
    if (error) throw error;
    if (existing) return existing.code;

    const stem = cleanCode(String(name || "").split(/\s+/)[0]).replace(/[0-9]/g, "").slice(0, 5) || "HOKA";
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const code = `${stem}${crypto.randomInt(100, 1000)}${attempt > 2 ? crypto.randomInt(0, 10) : ""}`.slice(0, 12);
      const padded = code.length < 5 ? `${code}${crypto.randomInt(10, 100)}` : code;
      const { error: insertError } = await supabase
        .from("referral_codes")
        .insert({ customer_id: customerId, code: padded });
      if (!insertError) return padded;
      if (insertError.code !== "23505") throw insertError;
      const { data: raced } = await supabase.from("referral_codes").select("code").eq("customer_id", customerId).maybeSingle();
      if (raced) return raced.code;
    }
    throw new Error("Could not make a referral code.");
  }

  // Card tip confirmed by Paystack: record it once, for the right amount.
  async function recordTip(reference) {
    if (!isTipReference(reference)) return { verified: false };
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, customer_id, customer_name, rider_id, rider_name, tip_status, tip_reference, tip_pending_kobo")
      .eq("tip_reference", reference)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return { verified: false, message: "Tip not found." };
    if (delivery.tip_status === "paid") return { verified: true, delivery };

    const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (
      payment?.status !== "success" ||
      payment.currency !== "NGN" ||
      payment.reference !== reference ||
      payment.amount !== Number(delivery.tip_pending_kobo)
    ) {
      return { verified: false, status: payment?.status || "unknown", delivery };
    }

    const { data: saved, error: saveError } = await supabase
      .from("deliveries")
      .update({
        tip_amount: payment.amount / 100,
        tip_status: "paid",
        tip_paid_at: new Date().toISOString(),
      })
      .eq("id", delivery.id)
      .eq("tip_reference", reference)
      .eq("tip_status", "pending")
      .select("id")
      .maybeSingle();
    if (saveError) throw saveError;
    if (saved) notifyTip(delivery, payment.amount);
    return { verified: true, delivery };
  }

  function notifyTip(delivery, amountKobo) {
    if (!delivery.rider_id) return;
    push.toRiders([delivery.rider_id], {
      title: "You got a tip 🎉",
      body: `A customer tipped you ${naira(amountKobo)}. It's added to your earnings.`,
      url: `${SITE_URL}/rider/#/earnings`,
      tag: `tip-${delivery.id}`,
    });
    push.toAdmins({
      title: "Tip paid 💛",
      body: `${delivery.customer_name || "A customer"} tipped ${delivery.rider_name || "their rider"} ${naira(amountKobo)}.`,
      url: `${SITE_URL}/admin/#/orders/${delivery.id}`,
      tag: `tip-${delivery.id}`,
    });
    if (delivery.customer_id) {
      push.toCustomer(delivery.customer_id, {
        title: "Tip sent 💛",
        body: `Thanks! ${delivery.rider_name || "Your rider"} got your ${naira(amountKobo)} tip.`,
        url: `${SITE_URL}/app/#/orders/${delivery.id}`,
        tag: `tip-${delivery.id}`,
      });
    }
  }

  return {
    lookupDiscount,
    claimDiscount,
    releaseForDeliveries,
    sweep,
    referralCodeFor,
    recordTip,
    notifyTip,
    rewardRiderReferrals,
    riderBonusBalanceKobo,
  };
}

export function registerRewardRoutes(app, {
  supabase,
  rewards,
  requireCustomer,
  requireRider,
  admin,
  limiter,
  paystackRequest,
  callbackUrl,
  isUuid,
  push,
  adminMoneyUrl,
}) {
  // ---------- Riders: invite code and Rider Change ----------
  const MIN_RIDER_WITHDRAWAL = 500;

  app.get("/api/rider/referral", requireRider, async (req, res) => {
    try {
      const approved = req.riderProfile.approval_status === "approved";
      const [code, balanceKobo, invited, open, used] = await Promise.all([
        approved ? rewards.referralCodeFor(req.rider.id, req.riderProfile.full_name) : null,
        rewards.riderBonusBalanceKobo(req.rider.id),
        supabase.from("referrals").select("kind, status").eq("referrer_id", req.rider.id).neq("status", "released"),
        supabase
          .from("rider_bonus_withdrawals")
          .select("amount_kobo, created_at")
          .eq("rider_id", req.rider.id)
          .eq("status", "requested")
          .maybeSingle(),
        supabase.from("referrals").select("id").eq("referred_id", req.rider.id).eq("kind", "rider").neq("status", "released").limit(1),
      ]);
      for (const result of [invited, open, used]) if (result.error) throw result.error;
      const rows = invited.data || [];
      return res.json({
        code,
        approved,
        perRider: RIDER_REFER_RIDER,
        perCustomer: RIDER_REFER_CUSTOMER,
        friendDiscount: REFERRAL_FRIEND,
        balance: balanceKobo / 100,
        minWithdrawal: MIN_RIDER_WITHDRAWAL,
        withdrawing: open.data ? Number(open.data.amount_kobo) / 100 : 0,
        ridersJoined: rows.filter((row) => row.kind === "rider" && row.status === "rewarded").length,
        customersJoined: rows.filter((row) => row.kind === "customer" && row.status === "rewarded").length,
        waiting: rows.filter((row) => row.status === "pending").length,
        bankReady: Boolean(req.riderProfile.bank_checked_at),
        usedInviteCode: Boolean(used.data?.length),
      });
    } catch (error) {
      console.error("Could not load rider referral:", error.message);
      return res.status(500).json({ error: "Could not load your invite code." });
    }
  });

  // A new rider says who invited them (before they're approved).
  app.post("/api/rider/referral/use", limiter, requireRider, async (req, res) => {
    const code = cleanCode(req.body?.code);
    if (!code) return res.status(400).json({ error: "Enter the invite code." });
    if (req.riderProfile.approval_status === "approved") {
      return res.status(409).json({ error: "Invite codes can only be added before you're approved." });
    }
    try {
      const { data: owner, error } = await supabase.from("referral_codes").select("customer_id").eq("code", code).maybeSingle();
      if (error) throw error;
      if (!owner) return res.status(400).json({ error: "That code isn't valid. Check it and try again." });
      if (owner.customer_id === req.rider.id) return res.status(400).json({ error: "That's your own code." });
      const { data: inviter, error: inviterError } = await supabase
        .from("rider_profiles")
        .select("approval_status")
        .eq("id", owner.customer_id)
        .maybeSingle();
      if (inviterError) throw inviterError;
      if (inviter?.approval_status !== "approved") {
        return res.status(400).json({ error: "That code isn't from a HOKADA rider." });
      }
      const { error: insertError } = await supabase
        .from("referrals")
        .insert({ referrer_id: owner.customer_id, referred_id: req.rider.id, kind: "rider" });
      if (insertError) {
        if (insertError.code === "23505") return res.status(409).json({ error: "You've already added an invite code." });
        throw insertError;
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error("Could not add rider invite code:", error.message);
      return res.status(500).json({ error: "Could not add the code. Try again." });
    }
  });

  // Withdraw Rider Change to the rider's checked bank account. An admin pays it.
  app.post("/api/rider/bonus/withdraw", limiter, requireRider, async (req, res) => {
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < MIN_RIDER_WITHDRAWAL) {
      return res.status(400).json({ error: `You can withdraw from ₦${MIN_RIDER_WITHDRAWAL.toLocaleString("en-NG")}, in whole naira.` });
    }
    try {
      const { data: bank, error } = await supabase
        .from("rider_profiles")
        .select("full_name, bank_name, account_number, account_name, bank_checked_at")
        .eq("id", req.rider.id)
        .maybeSingle();
      if (error) throw error;
      if (!bank?.account_number || !bank.bank_checked_at) {
        return res.status(400).json({ error: "Add your bank account in Earnings first." });
      }
      const { data: id, error: requestError } = await supabase.rpc("request_rider_bonus_withdrawal", {
        p_rider_id: req.rider.id,
        p_amount_kobo: amount * 100,
        p_bank_name: bank.bank_name,
        p_account_number: bank.account_number,
        p_account_name: bank.account_name,
      });
      if (requestError) {
        if (/Not enough Rider Change/.test(requestError.message)) {
          return res.status(400).json({ error: "You don't have that much Rider Change." });
        }
        if (/already being processed|one_open/.test(requestError.message)) {
          return res.status(409).json({ error: "You already have a withdrawal waiting. HOKADA will pay it soon." });
        }
        throw requestError;
      }
      push.toAdmins({
        title: "Rider Change withdrawal 🏦",
        body: `${bank.full_name || "A rider"} asked for ₦${amount.toLocaleString("en-NG")} of Rider Change. Approve it under Money.`,
        url: `${adminMoneyUrl}/${id}`,
        tag: `rider-bonus-withdrawal-${id}`,
      });
      return res.json({ id });
    } catch (error) {
      console.error("Could not request rider withdrawal:", error.message);
      return res.status(500).json({ error: "Could not send your withdrawal request." });
    }
  });

  // Admin: Rider Change withdrawals waiting (and the last few handled).
  app.get("/api/admin/rider-bonus-withdrawals", ...admin, async (_req, res) => {
    try {
      const { data, error } = await supabase
        .from("rider_bonus_withdrawals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const ids = [...new Set(data.map((row) => row.rider_id))];
      const { data: riders, error: ridersError } = ids.length
        ? await supabase.from("rider_profiles").select("id, full_name, phone").in("id", ids)
        : { data: [], error: null };
      if (ridersError) throw ridersError;
      const byId = new Map(riders.map((row) => [row.id, row]));
      const openRiderIds = [...new Set(data.filter((row) => row.status === "requested").map((row) => row.rider_id))];
      const warningsOf = await inviteWarnings(openRiderIds, byId);
      return res.json({
        withdrawals: data.map((row) => ({
          warnings: row.status === "requested" ? warningsOf.get(row.rider_id) || [] : [],
          id: row.id,
          riderName: byId.get(row.rider_id)?.full_name || "Rider",
          riderPhone: byId.get(row.rider_id)?.phone || null,
          amount: Number(row.amount_kobo) / 100,
          bank: { bankName: row.bank_name, accountNumber: row.account_number, accountName: row.account_name },
          status: row.status,
          note: row.admin_note,
          createdAt: row.created_at,
          handledAt: row.handled_at,
        })),
      });
    } catch (error) {
      console.error("Could not load rider withdrawals:", error.message);
      return res.status(500).json({ error: "Could not load Rider Change withdrawals." });
    }
  });

  app.post("/api/admin/rider-bonus-withdrawals/:id", ...admin, async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid withdrawal." });
    const status = req.body?.status;
    if (!["paid", "rejected"].includes(status)) return res.status(400).json({ error: "Choose paid or rejected." });
    try {
      const { data, error } = await supabase.rpc("settle_rider_bonus_withdrawal", {
        p_withdrawal_id: req.params.id,
        p_status: status,
        p_admin_id: req.customer.id,
        p_note: typeof req.body?.note === "string" ? req.body.note.slice(0, 300) : null,
      });
      if (error) {
        if (/already been handled/.test(error.message)) return res.status(409).json({ error: "This withdrawal was already handled." });
        throw error;
      }
      const row = Array.isArray(data) ? data[0] : data;
      push.toRiders([row.rider_id], {
        title: status === "paid" ? "Rider Change sent 💸" : "Withdrawal not sent",
        body:
          status === "paid"
            ? `HOKADA sent ₦${(Number(row.amount_kobo) / 100).toLocaleString("en-NG")} to your ${row.bank_name} account.`
            : "HOKADA couldn't send your Rider Change withdrawal. The money is back in your Rider Change.",
        url: `${SITE_URL}/rider/#/earnings`,
        tag: `rider-bonus-withdrawal-${row.id}`,
      });
      return res.json({ ok: true });
    } catch (error) {
      console.error("Could not settle rider withdrawal:", error.message);
      return res.status(500).json({ error: "Could not update the withdrawal." });
    }
  });

  /*
   * Signs a rider may have invited themselves, shown on their withdrawal:
   * someone they invited used the same phone (device) as them, or has the
   * same phone number.
   */
  async function inviteWarnings(riderIds, riderById) {
    const warnings = new Map();
    if (!riderIds.length) return warnings;
    const { data: invites, error } = await supabase
      .from("referrals")
      .select("referrer_id, referred_id, kind")
      .in("referrer_id", riderIds)
      .eq("status", "rewarded");
    if (error) throw error;
    if (!invites.length) return warnings;
    const invitedIds = [...new Set(invites.map((row) => row.referred_id))];
    const everyone = [...new Set([...riderIds, ...invitedIds])];
    const [customers, riders, visits] = await Promise.all([
      supabase.from("customer_profiles").select("id, full_name, phone").in("id", invitedIds),
      supabase.from("rider_profiles").select("id, full_name, phone").in("id", invitedIds),
      fetchAllResult(() => supabase.from("app_visits").select("user_id, visitor_id").in("user_id", everyone).order("id")),
    ]);
    for (const result of [customers, riders, visits]) if (result.error) throw result.error;
    const people = new Map([...customers.data, ...riders.data].map((row) => [row.id, row]));
    const devicesOf = new Map();
    for (const visit of visits.data) {
      if (!devicesOf.has(visit.user_id)) devicesOf.set(visit.user_id, new Set());
      devicesOf.get(visit.user_id).add(visit.visitor_id);
    }
    for (const riderId of riderIds) {
      const riderPhone = phoneKey(riderById.get(riderId)?.phone);
      const riderDevices = devicesOf.get(riderId) || new Set();
      const list = [];
      for (const invite of invites.filter((row) => row.referrer_id === riderId)) {
        const person = people.get(invite.referred_id);
        const name = person?.full_name || "someone";
        const sameDevice = [...(devicesOf.get(invite.referred_id) || [])].some((id) => riderDevices.has(id));
        if (sameDevice) list.push(`Invited ${name} on the same phone this rider uses`);
        else if (riderPhone && riderPhone === phoneKey(person?.phone)) list.push(`Invited ${name}, who has this rider's phone number`);
      }
      if (list.length) warnings.set(riderId, list);
    }
    return warnings;
  }

  // ---------- Customers ----------
  // Check a code at checkout: what it takes off this order.
  app.post("/api/discount/check", limiter, requireCustomer, async (req, res) => {
    const feeKobo = Math.round(Number(req.body?.feeNaira) * 100);
    if (!Number.isFinite(feeKobo) || feeKobo <= 0) return res.status(400).json({ error: "Get a price first." });
    try {
      const found = await rewards.lookupDiscount(req.customer.id, req.body?.code, feeKobo);
      if (found.error) return res.status(400).json({ error: found.error });
      return res.json({ discount: found.discountKobo / 100, label: found.label || null });
    } catch (error) {
      console.error("Discount check failed:", error.message);
      return res.status(500).json({ error: "Could not check the code. Try again." });
    }
  });

  // Refer a friend: my code, and how it's going.
  app.get("/api/referral", requireCustomer, async (req, res) => {
    try {
      const code = await rewards.referralCodeFor(req.customer.id, req.customer.user_metadata?.full_name);
      const [referrals, credits] = await Promise.all([
        supabase.from("referrals").select("status").eq("referrer_id", req.customer.id).neq("status", "released"),
        supabase.from("customer_credits").select("amount_kobo").eq("customer_id", req.customer.id).is("used_at", null),
      ]);
      if (referrals.error) throw referrals.error;
      if (credits.error) throw credits.error;
      return res.json({
        code,
        friendAmount: REFERRAL_FRIEND,
        rewardAmount: REFERRAL_REWARD,
        joined: referrals.data.filter((row) => row.status === "rewarded").length,
        waiting: referrals.data.filter((row) => row.status === "pending").length,
        credit: credits.data.reduce((sum, row) => sum + Number(row.amount_kobo), 0) / 100,
      });
    } catch (error) {
      console.error("Could not load referral:", error.message);
      return res.status(500).json({ error: "Could not load your invite code." });
    }
  });

  // Tip the rider after delivery: Hokada Change or card.
  app.post("/api/deliveries/:deliveryId/tip", limiter, requireCustomer, async (req, res) => {
    if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < MIN_TIP || amount > MAX_TIP) {
      return res.status(400).json({ error: `Choose a tip from ₦${MIN_TIP} to ₦${MAX_TIP.toLocaleString("en-NG")}.` });
    }
    try {
      const { data: delivery, error } = await supabase
        .from("deliveries")
        .select("id, customer_id, customer_name, rider_id, rider_name, status, tip_status, tip_reference")
        .eq("id", req.params.deliveryId)
        .eq("customer_id", req.customer.id)
        .maybeSingle();
      if (error) throw error;
      if (!delivery) return res.status(404).json({ error: "Order not found." });
      if (delivery.status !== "delivered" || !delivery.rider_id) {
        return res.status(409).json({ error: "You can tip once the order is delivered." });
      }
      if (delivery.tip_status === "paid") return res.status(409).json({ error: "You already tipped for this order. Thank you!" });

      // An earlier card tip may have gone through: check before starting another.
      if (delivery.tip_status === "pending" && delivery.tip_reference) {
        const earlier = await rewards.recordTip(delivery.tip_reference).catch(() => ({ verified: false }));
        if (earlier.verified) return res.json({ paid: true });
      }

      if (req.body?.useWallet === true) {
        const { data: paid, error: walletError } = await supabase.rpc("tip_with_wallet", {
          p_delivery_id: delivery.id,
          p_customer_id: req.customer.id,
          p_amount_kobo: amount * 100,
        });
        if (walletError) throw walletError;
        if (paid) {
          rewards.notifyTip(delivery, amount * 100);
          return res.json({ paid: true });
        }
        return res.status(400).json({ error: "Not enough Hokada Change. Pay the tip by card instead." });
      }

      if (!req.customer.email) return res.status(400).json({ error: "Your account needs an email address to pay by card." });
      const reference = `${TIP_PREFIX}${crypto.randomUUID()}`;
      const { data: reserved, error: reserveError } = await supabase
        .from("deliveries")
        .update({ tip_status: "pending", tip_reference: reference, tip_pending_kobo: amount * 100 })
        .eq("id", delivery.id)
        .neq("tip_status", "paid")
        .select("id")
        .maybeSingle();
      if (reserveError) throw reserveError;
      if (!reserved) return res.status(409).json({ error: "You already tipped for this order. Thank you!" });

      const transaction = await paystackRequest("/transaction/initialize", {
        email: req.customer.email,
        amount: amount * 100,
        currency: "NGN",
        reference,
        metadata: { tip_delivery_id: String(delivery.id) },
        callback_url: callbackUrl(),
      });
      return res.json({ authorizationUrl: transaction.authorization_url, reference });
    } catch (error) {
      console.error("Tip failed:", error.message);
      return res.status(500).json({ error: "Could not send the tip. Try again." });
    }
  });

  // Admin: promo codes.
  app.get("/api/admin/promo-codes", ...admin, async (_req, res) => {
    try {
      const [codes, uses] = await Promise.all([
        supabase.from("promo_codes").select("*").order("created_at", { ascending: false }).limit(200),
        fetchAllResult(() => supabase.from("promo_redemptions").select("promo_id").is("released_at", null).order("id")),
      ]);
      if (codes.error) throw codes.error;
      if (uses.error) throw uses.error;
      const used = new Map();
      for (const row of uses.data) used.set(row.promo_id, (used.get(row.promo_id) || 0) + 1);
      return res.json({
        codes: codes.data.map((row) => ({
          id: row.id,
          code: row.code,
          amount: Number(row.amount_kobo) / 100,
          maxUses: row.max_uses,
          firstOrderOnly: row.first_order_only,
          expiresAt: row.expires_at,
          active: row.active,
          used: used.get(row.id) || 0,
        })),
      });
    } catch (error) {
      console.error("Could not load promo codes:", error.message);
      return res.status(500).json({ error: "Could not load promo codes." });
    }
  });

  app.post("/api/admin/promo-codes", ...admin, async (req, res) => {
    const code = cleanCode(req.body?.code);
    const amount = Number(req.body?.amount);
    const maxUses = req.body?.maxUses === "" || req.body?.maxUses == null ? null : Number(req.body.maxUses);
    const days = req.body?.days === "" || req.body?.days == null ? null : Number(req.body.days);
    if (code.length < 3) return res.status(400).json({ error: "Code: 3 to 20 letters or numbers." });
    if (!Number.isInteger(amount) || amount < 100 || amount > 10000) {
      return res.status(400).json({ error: "Amount off: ₦100 to ₦10,000." });
    }
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100000)) {
      return res.status(400).json({ error: "Total uses: a whole number, or leave empty for no limit." });
    }
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) {
      return res.status(400).json({ error: "Ends after: 1 to 365 days, or leave empty." });
    }
    try {
      const { data: clash } = await supabase.from("referral_codes").select("code").eq("code", code).maybeSingle();
      if (clash) return res.status(409).json({ error: "A customer already has this as their invite code. Pick another." });
      const { error } = await supabase.from("promo_codes").insert({
        code,
        amount_kobo: amount * 100,
        max_uses: maxUses,
        first_order_only: req.body?.firstOrderOnly === true,
        expires_at: days ? new Date(Date.now() + days * 86400000).toISOString() : null,
      });
      if (error) {
        if (error.code === "23505") return res.status(409).json({ error: "That code already exists." });
        throw error;
      }
      return res.status(201).json({ ok: true });
    } catch (error) {
      console.error("Could not create promo code:", error.message);
      return res.status(500).json({ error: "Could not create the code." });
    }
  });

  app.post("/api/admin/promo-codes/:id", ...admin, async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid code." });
    try {
      const { error } = await supabase
        .from("promo_codes")
        .update({ active: req.body?.active === true })
        .eq("id", req.params.id);
      if (error) throw error;
      return res.json({ ok: true });
    } catch (error) {
      console.error("Could not update promo code:", error.message);
      return res.status(500).json({ error: "Could not update the code." });
    }
  });
}
