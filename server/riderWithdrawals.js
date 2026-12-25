// Instant rider withdrawals: a rider sends their earnings to their own
// bank-checked account whenever they like, and HOKADA pays it straight away
// through Paystack Transfers (HOKADA pays Paystack's transfer fee).
// Big amounts (over the daily automatic limit) and anything Paystack refuses
// wait for an admin instead. Riders never see the limit itself.
import crypto from "node:crypto";

export const WITHDRAW_MIN = 500;
export const WITHDRAW_DAILY_AUTO_MAX = 50000;
// Statuses that take money out of the rider's earnings.
export const COUNTED_STATUSES = ["sending", "paid", "review"];
const OPEN_STATUSES = ["sending", "review"];
const REFERENCE_PREFIX = "hokada-wd-";

// Midnight in Lagos (UTC+1, no daylight saving), as a timestamp.
export function lagosDayStart(now = Date.now()) {
  const lagos = new Date(now + 60 * 60 * 1000);
  lagos.setUTCHours(0, 0, 0, 0);
  return lagos.getTime() - 60 * 60 * 1000;
}

// What happens to a withdrawal: an error for the rider, or the status it starts in.
export function withdrawalPlan({ amount, available, sentToday }) {
  if (!Number.isInteger(amount) || amount < WITHDRAW_MIN) {
    return { error: `You can withdraw from ₦${WITHDRAW_MIN.toLocaleString("en-NG")}, in whole naira.` };
  }
  if (amount > Math.floor(available)) {
    return available >= WITHDRAW_MIN
      ? { error: `You can withdraw up to ₦${Math.floor(available).toLocaleString("en-NG")} right now.` }
      : { error: "You don't have enough earnings to withdraw yet." };
  }
  return { status: sentToday + amount > WITHDRAW_DAILY_AUTO_MAX ? "review" : "sending" };
}

// Paystack's transfer status → ours.
export function statusFromPaystack(status) {
  if (status === "success") return "paid";
  if (status === "failed" || status === "reversed" || status === "rejected" || status === "abandoned") return "failed";
  if (status === "otp") return "review";
  return "sending"; // pending, received, queued, processing
}

export function isWithdrawalReference(reference) {
  return typeof reference === "string" && reference.startsWith(REFERENCE_PREFIX);
}

// Withdrawals as payout lines, so every balance (rider, admin, account
// deletion) counts them the same way as a payout HOKADA recorded.
export function withdrawalsAsPayments(rows) {
  return (rows || [])
    .filter((row) => COUNTED_STATUSES.includes(row.status))
    .map((row) => ({
      id: row.id,
      rider_id: row.rider_id,
      kind: "payout",
      amount: row.amount,
      note: row.status === "paid" ? "Instant withdrawal" : "Instant withdrawal (on its way)",
      created_at: row.created_at,
      withdrawal_status: row.status,
    }));
}

const naira = (amount) => `₦${Number(amount || 0).toLocaleString("en-NG")}`;

export function registerRiderWithdrawals(app, {
  supabase,
  paystackRequest,
  push,
  requireRider,
  admin,
  isUuid,
  limiter,
  lockRider,
  loadRiderMoney,
  computeRiderBalance,
  nigerianBanks,
  logActivity,
  riderAppUrl,
  adminMoneyUrl,
  runSweep = true,
}) {
  const SELECT = "id, rider_id, amount, status, reference, bank_code, bank_name, account_number, account_name, transfer_code, reason, created_at, updated_at, paid_at";

  async function bankCodeFor(profile) {
    if (profile.bank_code) return profile.bank_code;
    // Accounts saved before HOKADA kept the bank's code: find it by name.
    const banks = await nigerianBanks();
    const match = banks.find((bank) => bank.name.toLowerCase() === String(profile.bank_name || "").toLowerCase());
    if (!match) return null;
    await supabase.from("rider_profiles").update({ bank_code: match.code }).eq("id", profile.id);
    return match.code;
  }

  // Move a withdrawal on, only from the statuses given (so two updates can't clash).
  async function setStatus(row, status, fields = {}, from = OPEN_STATUSES) {
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("rider_withdrawals")
      .update({ status, updated_at: now, ...(status === "paid" ? { paid_at: now } : {}), ...fields })
      .eq("id", row.id)
      .in("status", from)
      .select(SELECT)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    await announce(data);
    return data;
  }

  async function announce(row) {
    if (row.status === "paid") {
      push.toRiders([row.rider_id], {
        title: "Money sent 💸",
        body: `${naira(row.amount)} is on its way to your ${row.bank_name} account.`,
        url: `${riderAppUrl}#/earnings`,
        tag: `withdrawal-${row.id}`,
      });
      push.toAdmins({
        title: "Rider withdrawal paid 💸",
        body: `${naira(row.amount)} sent to ${row.account_name || "a rider"} (${row.bank_name}) through Paystack.`,
        url: `${adminMoneyUrl}/${row.id}`,
        tag: `withdrawal-${row.id}`,
      });
    } else if (row.status === "failed") {
      push.toRiders([row.rider_id], {
        title: "Withdrawal didn't go through",
        body: `${naira(row.amount)} is back in your earnings. Try again, or check your bank account in Earnings.`,
        url: `${riderAppUrl}#/earnings`,
        tag: `withdrawal-${row.id}`,
      });
      push.toAdmins({
        title: "Rider withdrawal failed ⚠️",
        body: `${naira(row.amount)} to ${row.account_name || "a rider"} failed${row.reason ? `: ${row.reason}` : ""}. The money is back in their earnings.`,
        url: `${adminMoneyUrl}/${row.id}`,
        tag: `withdrawal-${row.id}`,
      });
    } else if (row.status === "review") {
      push.toAdmins({
        title: "Rider withdrawal needs you 🏦",
        body: `${row.account_name || "A rider"} wants ${naira(row.amount)}. ${row.reason || ""} Open Money to send it.`.trim(),
        url: `${adminMoneyUrl}/${row.id}`,
        tag: `withdrawal-${row.id}`,
      });
    }
  }

  // Ask Paystack what happened to a transfer. null = Paystack doesn't have it.
  async function paystackStatus(reference) {
    try {
      const data = await paystackRequest(`/transfer/verify/${encodeURIComponent(reference)}`);
      return data?.status ? { status: data.status, transferCode: data.transfer_code || null } : null;
    } catch {
      return null;
    }
  }

  async function applyPaystack(row, status, transferCode, reason) {
    const next = statusFromPaystack(status);
    const fields = { ...(transferCode ? { transfer_code: transferCode } : {}) };
    if (next === "review") {
      fields.reason = "Paystack wants an OTP for each transfer. Turn off OTP for transfers in Paystack settings, or pay it yourself.";
    } else if (next === "failed") {
      fields.reason = reason || "Paystack couldn't send it.";
    }
    if (next === row.status) {
      if (fields.transfer_code) await supabase.from("rider_withdrawals").update(fields).eq("id", row.id);
      return { ...row, ...fields };
    }
    return (await setStatus(row, next, fields)) || row;
  }

  // Send a withdrawal (status "sending") through Paystack.
  async function send(row) {
    try {
      const recipient = await paystackRequest("/transferrecipient", {
        type: "nuban",
        name: row.account_name || "HOKADA rider",
        account_number: row.account_number,
        bank_code: row.bank_code,
        currency: "NGN",
      });
      const transfer = await paystackRequest("/transfer", {
        source: "balance",
        amount: row.amount * 100,
        recipient: recipient.recipient_code,
        reference: row.reference,
        reason: "HOKADA rider earnings",
      });
      return await applyPaystack(row, transfer?.status, transfer?.transfer_code);
    } catch (error) {
      // A timeout can hide a transfer Paystack did take: check before asking an admin.
      const found = await paystackStatus(row.reference);
      if (found) return applyPaystack(row, found.status, found.transferCode);
      const reason = `Paystack said: ${String(error.message || "no answer").slice(0, 200)}`;
      return (await setStatus(row, "review", { reason }, ["sending"])) || row;
    }
  }

  async function riderAvailable(riderId) {
    const money = (await loadRiderMoney([riderId])).get(riderId) || { deliveries: [], payments: [] };
    return computeRiderBalance(money).netToPay;
  }

  // ---------- Rider ----------
  app.post("/api/rider/withdraw", limiter, requireRider, async (req, res) => {
    if (req.riderProfile.approval_status !== "approved") {
      return res.status(403).json({ error: "Your rider account isn't active, so you can't withdraw right now. Contact HOKADA." });
    }
    const amount = Number(req.body?.amount);
    const release = await lockRider(req.rider.id);
    let row;
    try {
      const { data: profile, error } = await supabase
        .from("rider_profiles")
        .select("id, bank_code, bank_name, account_number, account_name, bank_checked_at")
        .eq("id", req.rider.id)
        .maybeSingle();
      if (error) throw error;
      if (!profile?.account_number || !profile.bank_checked_at) {
        return res.status(400).json({ error: "Add your bank account below first. HOKADA checks it with your bank." });
      }
      const bankCode = await bankCodeFor(profile);
      if (!bankCode) return res.status(400).json({ error: "Please add your bank account again below, then withdraw." });

      const since = new Date(lagosDayStart()).toISOString();
      const [available, today] = await Promise.all([
        riderAvailable(req.rider.id),
        supabase
          .from("rider_withdrawals")
          .select("amount")
          .eq("rider_id", req.rider.id)
          .in("status", ["sending", "paid"])
          .gte("created_at", since),
      ]);
      if (today.error) throw today.error;
      const sentToday = today.data.reduce((sum, item) => sum + Number(item.amount), 0);
      const plan = withdrawalPlan({ amount, available, sentToday });
      if (plan.error) return res.status(400).json({ error: plan.error });

      const { data, error: insertError } = await supabase
        .from("rider_withdrawals")
        .insert({
          rider_id: req.rider.id,
          amount,
          status: plan.status,
          reference: `${REFERENCE_PREFIX}${crypto.randomUUID()}`,
          bank_code: bankCode,
          bank_name: profile.bank_name,
          account_number: profile.account_number,
          account_name: profile.account_name,
          reason: plan.status === "review" ? "Over the daily automatic amount." : null,
        })
        .select(SELECT)
        .single();
      if (insertError?.code === "23505") {
        return res.status(409).json({ error: "You already have a withdrawal on its way. Wait for it to arrive first." });
      }
      if (insertError) throw insertError;
      row = data;
    } catch (error) {
      console.error("Could not start rider withdrawal:", error.message);
      return res.status(500).json({ error: "Could not start your withdrawal. Try again." });
    } finally {
      release();
    }

    logActivity({
      userId: row.rider_id,
      role: "rider",
      name: row.account_name,
      kind: "rider_withdrawal",
      summary: `Withdrew ${naira(row.amount)} to ${row.bank_name} ${String(row.account_number).slice(-4)}`,
    });
    if (row.status === "review") {
      await announce(row);
      return res.json({ withdrawal: publicView(row) });
    }
    const result = await send(row);
    return res.json({ withdrawal: publicView(result) });
  });

  // ---------- Admin ----------
  app.get("/api/admin/rider-withdrawals", ...admin, async (_req, res) => {
    try {
      const [open, recent] = await Promise.all([
        supabase.from("rider_withdrawals").select(SELECT).in("status", OPEN_STATUSES).order("created_at", { ascending: true }),
        supabase.from("rider_withdrawals").select(SELECT).not("status", "in", `(${OPEN_STATUSES.join(",")})`).order("created_at", { ascending: false }).limit(30),
      ]);
      if (open.error) throw open.error;
      if (recent.error) throw recent.error;
      const rows = [...open.data, ...recent.data];
      const ids = [...new Set(rows.map((row) => row.rider_id))];
      const { data: riders, error } = ids.length
        ? await supabase.from("rider_profiles").select("id, full_name, phone").in("id", ids)
        : { data: [], error: null };
      if (error) throw error;
      const byId = new Map(riders.map((rider) => [rider.id, rider]));
      res.json({
        withdrawals: rows.map((row) => ({
          ...publicView(row),
          riderName: byId.get(row.rider_id)?.full_name || row.account_name || "Rider",
          riderPhone: byId.get(row.rider_id)?.phone || null,
          reason: row.reason,
        })),
      });
    } catch (error) {
      console.error("Could not load rider withdrawals:", error.message);
      res.status(500).json({ error: "Could not load rider withdrawals." });
    }
  });

  // send = approve and send through Paystack; paid = "I paid it myself"; reject = give the money back.
  app.post("/api/admin/rider-withdrawals/:id", ...admin, async (req, res) => {
    const action = req.body?.action;
    if (!isUuid(req.params.id) || !["send", "paid", "reject"].includes(action)) {
      return res.status(400).json({ error: "Invalid request." });
    }
    try {
      const { data: row, error } = await supabase.from("rider_withdrawals").select(SELECT).eq("id", req.params.id).maybeSingle();
      if (error) throw error;
      if (!row) return res.status(404).json({ error: "Withdrawal not found." });
      if (row.status !== "review") return res.status(409).json({ error: "This withdrawal isn't waiting for you any more. Refresh." });

      // Whatever the button, first make sure Paystack didn't already send it.
      const found = await paystackStatus(row.reference);
      if (found && statusFromPaystack(found.status) !== "review") {
        const updated = await applyPaystack(row, found.status, found.transferCode);
        return res.json({ withdrawal: publicView(updated), note: "Paystack already had this one, so HOKADA used Paystack's answer." });
      }

      let updated;
      if (action === "send") {
        const sending = await setStatus(row, "sending", { reason: null, handled_by: req.customer.id }, ["review"]);
        if (!sending) return res.status(409).json({ error: "This withdrawal changed. Refresh." });
        updated = await send(sending);
      } else if (action === "paid") {
        updated = await setStatus(row, "paid", { reason: "Paid by HOKADA directly", handled_by: req.customer.id }, ["review"]);
      } else {
        const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 200) : "";
        updated = await setStatus(row, "failed", { reason: note || "Not approved by HOKADA", handled_by: req.customer.id }, ["review"]);
      }
      if (!updated) return res.status(409).json({ error: "This withdrawal changed. Refresh." });
      return res.json({ withdrawal: publicView(updated) });
    } catch (error) {
      console.error("Could not handle rider withdrawal:", error.message);
      return res.status(500).json({ error: "Could not update this withdrawal." });
    }
  });

  // ---------- Paystack's answer (webhook) and a safety sweep ----------
  async function handleTransferEvent(event) {
    const reference = event?.data?.reference;
    if (!isWithdrawalReference(reference)) return false;
    const { data: row, error } = await supabase.from("rider_withdrawals").select(SELECT).eq("reference", reference).maybeSingle();
    if (error) throw error;
    if (!row) return true;
    const status = event.event === "transfer.success" ? "success" : event.event === "transfer.reversed" ? "reversed" : "failed";
    // A reversal can come after "paid": the money came back to HOKADA, so it's the rider's again.
    if (status === "reversed" && row.status === "paid") {
      await setStatus(row, "failed", { reason: "The bank sent the money back." }, ["paid"]);
      return true;
    }
    if (!OPEN_STATUSES.includes(row.status)) return true;
    await applyPaystack(row, status, event.data?.transfer_code, event.data?.reason || event.data?.gateway_response);
    return true;
  }

  async function sweep() {
    try {
      const { data, error } = await supabase
        .from("rider_withdrawals")
        .select(SELECT)
        .eq("status", "sending")
        .lt("updated_at", new Date(Date.now() - 3 * 60 * 1000).toISOString())
        .limit(20);
      if (error) throw error;
      for (const row of data) {
        const found = await paystackStatus(row.reference);
        if (found) {
          await applyPaystack(row, found.status, found.transferCode);
        } else if (Date.now() - Date.parse(row.updated_at) > 30 * 60 * 1000) {
          await setStatus(row, "review", { reason: "Paystack has no record of this transfer. Send it again or pay it yourself." }, ["sending"]);
        }
      }
    } catch (error) {
      console.error("Rider withdrawal sweep failed:", error.message);
    }
  }
  if (runSweep) setInterval(sweep, 5 * 60 * 1000).unref();

  return { handleTransferEvent, sweep };
}

// What the rider app (and the admin list) gets: no Paystack codes.
function publicView(row) {
  return {
    id: row.id,
    amount: row.amount,
    status: row.status,
    bankName: row.bank_name,
    accountLast4: String(row.account_number || "").slice(-4),
    accountName: row.account_name,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  };
}
