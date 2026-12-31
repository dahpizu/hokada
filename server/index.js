import express from "express";
import cors from "cors";
import compression from "compression";
import dotenv from "dotenv";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { isChatAvailableStatus } from "../shared/deliveryState.js";
import { computeRiderBalance } from "../shared/riderMoney.js";
import { CUSTOMER_CHOICES, itemsLeftToCheck, lineLabel, markLine, nothingFound } from "../shared/errandItems.js";
import { canRateDelivery, parseRating } from "../shared/ratings.js";
import {
  ID_TYPES,
  KYC_DOCUMENTS,
  isFullKyc,
  maskNin,
  missingFullCheck,
  normalizeNigerianPhone,
  parseKyc,
} from "../shared/riderKyc.js";
import {
  canBookAhead,
  describeSchedule,
  findSlot,
  isLateDrop,
  isNoShow,
  isReleasedToRiders,
  MAX_BOOKINGS,
  NO_SHOW_AFTER_MS,
  priceParcel,
  RELEASE_BEFORE_MS,
  slotAvailable,
  slotOptions,
  slotWindow,
} from "../shared/deliverySlots.js";
import { fetchAllResult } from "./fetchAll.js";
import { checkUploadedPhoto } from "./photoCheck.js";
import { createPushService, parseSubscription, PUSH_APPS } from "./push.js";
import { registerPasskeyRoutes } from "./passkeys.js";
import { createRewards, isTipReference, registerRewardRoutes } from "./rewards.js";
import { browserFrom, deviceFrom, registerVisitRoutes } from "./visits.js";
import { SHARE_STATUS_TEXT, createHandover } from "./handover.js";
import { addressProblem } from "../shared/addressCheck.js";
import { WITHDRAW_MIN, isWithdrawalReference, registerRiderWithdrawals, withdrawalsAsPayments } from "./riderWithdrawals.js";
import { adminNewDeviceEmail, adminNewRiderEmail, createEmailService, customerUpdateEmail, dailyCustomerEmail, dailyEmailFor, firstName, riderJobWaitingEmail, isLagosDaytime, riderReminderDue, sentCount } from "./emails.js";
import { accountNameMatches, hasFirstAndSurname } from "../shared/nameMatch.js";
import { storeStatus, timeToMinutes } from "../shared/storeHours.js";
import { hasAdultItems, isAdultCategory, looksAdultName } from "../shared/adultItems.js";
import { createWalletTopups, isTopupReference } from "./walletTopups.js";
import {
  currentStopIndex,
  errandStops,
  lineStop,
  linesLeftAtStop,
  MAX_ERRAND_STOPS,
  nothingFoundAtStop,
  spentAtStops,
  visitOrder,
} from "../shared/errandStops.js";
import { inServiceArea, SERVICE_AREA_MESSAGE } from "../shared/serviceArea.js";
import { RIDER_LEVELS, riderLevel } from "../shared/riderTrust.js";
import { distanceToTrip, MAX_TRIP_JOBS, tripBlockReason } from "../shared/trips.js";
import { bagMoney, biggerSize, suggestedShoppingSize } from "../shared/shoppingSize.js";
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  canCancelWithFee,
  canRefundCancel,
  cancellationFeeFor,
} from "../shared/cancellation.js";
import {
  DELIVERY_TYPES,
  PACKAGE_TYPES,
  PARCEL_PACKAGE_TYPES,
  isPet,
  packageLabel,
  RATE_FIELDS,
  cleanRates,
  currentRates,
  riderShareFor,
  setRates,
  estimateRoadRoute,
  MAX_BASKET_LINES,
  MAX_CUSTOM_ITEM_PRICE,
  MAX_GOODS_TOTAL,
  MIN_CUSTOM_ITEM_PRICE,
  MIN_GOODS_TOTAL,
  BAG_PRICE,
  describeBasketLine,
  haversineKm,
  isValidQuantity,
  priceBasket,
  priceErrand,
} from "../shared/pricing.js";
import { createRiderLocations, findStays, summarisePlaces, summariseStays, validPoint } from "./riderLocations.js";
import { SITE_ORIGINS, SITE_URL, currentUrl } from "./site.js";
import {
  DEFAULT_VEHICLE_TYPE,
  VEHICLE_TYPES,
  isVehicleType,
  vehicleCanTake,
} from "../shared/vehicles.js";

dotenv.config();

const app = express();

// Behind Render's proxy, req.ip must come from X-Forwarded-For or every
// user shares one rate-limit bucket. TRUST_PROXY is the number of proxy hops.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY ?? "1", 10);
app.set("trust proxy", Number.isInteger(trustProxyHops) ? trustProxyHops : 1);
const PORT = process.env.PORT || 4242;

// Timed jobs (alerts, reminders, refund checks…). Set BACKGROUND_JOBS=off on a
// server that shouldn't run them, e.g. while moving to a new server, so two
// servers never send the same notification twice.
const BACKGROUND_JOBS_ON = String(process.env.BACKGROUND_JOBS || "").trim().toLowerCase() !== "off";
if (!BACKGROUND_JOBS_ON) console.log("Background jobs are OFF on this server (BACKGROUND_JOBS=off).");
function everyMs(job, ms) {
  if (BACKGROUND_JOBS_ON) setInterval(job, ms).unref();
}
function afterMs(job, ms) {
  if (BACKGROUND_JOBS_ON) setTimeout(job, ms).unref();
}
const PAYSTACK_SECRET_KEY = (process.env.PAYSTACK_SECRET_KEY || "").trim();
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const allowedOrigins = [
  ...new Set([
    ...SITE_ORIGINS,
    ...(process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean),
  ]),
];

const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
        realtime: {
          transport: WebSocket,
        },
      })
    : null;

const authClient =
  SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null;

// Web push. Generate keys once with `npx web-push generate-vapid-keys`.
const push = createPushService({
  supabase,
  publicKey: (process.env.VAPID_PUBLIC_KEY || "").trim(),
  privateKey: (process.env.VAPID_PRIVATE_KEY || "").trim(),
  subject: currentUrl((process.env.VAPID_SUBJECT || `${SITE_URL}/`).trim()),
});

// Where riders have been while working (see riderLocations.js).
const riderLocations = createRiderLocations({ supabase });

// Delivery codes and share-tracking links (see handover.js).
const handover = createHandover(process.env.HANDOVER_SECRET || SUPABASE_SERVICE_ROLE_KEY || "hokada-local-only");
const SHARE_PAGE_URL = `${SITE_URL}/track.html`;

// Promo codes, refer-a-friend and tips (see rewards.js).
const rewards = createRewards({ supabase, paystackRequest, push });

// Welcome and status emails through Brevo (off until the key and sender are set).
const emails = createEmailService({
  supabase,
  apiKey: (process.env.BREVO_API_KEY || "").trim(),
  senderEmail: (process.env.BREVO_SENDER_EMAIL || "").trim(),
  senderName: (process.env.BREVO_SENDER_NAME || "HOKADA").trim(),
});

app.use(helmet());
app.use(cors({ origin: allowedOrigins }));
// Squeeze answers before sending (about 70% less data for riders and customers).
app.use(compression());
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 900,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

const quoteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many quote requests. Please try again later." },
});

// Address search fires as the customer types, so it gets its own budget.
const placesLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many address searches. Please wait a moment." },
});

const deliveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many delivery requests. Please try again later." },
});

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many payment requests. Please try again later." },
});

const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many verification requests. Please try again later." },
});

const riderLocationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Location updates are arriving too quickly. Try again shortly." },
});

const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Chat is receiving requests too quickly." },
});

// Bank account look-ups (Paystack limits these).
const bankLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many account checks. Wait a few minutes and try again." },
});

const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many webhook requests." },
});
const PAYMENT_RESERVATION_GRACE_MS = 2 * 60 * 1000;
const RECEIPT_BUCKET = "errand-receipts";
const RECEIPT_PATH_PATTERN =
  /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i;

// Statuses in which each kind of delivery accepts its Paystack payment.
// Every order is paid when booked ("awaiting_payment"). Parcels booked before
// that change were paid at the drop-off ("arrived_at_dropoff").
function payableStatusesFor(delivery) {
  return delivery.delivery_kind === "errand"
    ? ["awaiting_payment"]
    : ["awaiting_payment", "arrived_at_dropoff"];
}

// Delivery fee, plus the grocery budget and service fee on errands.
// What the customer pays: fees (less any discount), plus the grocery money.
function paymentAmountNaira(delivery) {
  const fee = Number(delivery.delivery_fee);
  const serviceFee = Number(delivery.service_fee || 0);
  const discount = Number(delivery.discount_kobo || 0) / 100;
  return delivery.delivery_kind === "errand"
    ? fee + Number(delivery.goods_budget) + serviceFee - discount
    : fee + serviceFee - discount;
}

async function requireCustomer(req, res, next) {
  const authorization = req.headers.authorization || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!authClient || !match) {
    return res.status(401).json({ error: "Please sign in again." });
  }

  try {
    const { data, error } = await authClient.auth.getUser(match[1]);

    if (error || !data?.user) {
      return res.status(401).json({
        error: "Your session is invalid or expired.",
      });
    }

    req.customer = data.user;
    return next();
  } catch (error) {
    console.error("Customer authentication failed:", error.message);
    return res.status(401).json({
      error: "Could not validate your session.",
    });
  }
}

const RIDER_PROFILE_COLUMNS =
  "id, full_name, approval_status, is_online, rating, rating_count, vehicle_type, phone, bike_model, plate_number, total_deliveries, created_at, identity_verified, bank_checked_at, name_changed_at, last_seen_at";

function pendingRiderProfileRow(user) {
  return {
    id: user.id,
    full_name: String(user.user_metadata?.full_name || "HOKADA Rider").trim().slice(0, 150) || "HOKADA Rider",
    approval_status: "pending",
    rating: 5,
    total_deliveries: 0,
    total_earnings: 0,
    is_online: false,
    vehicle_type: isVehicleType(user.user_metadata?.vehicle_type) ? user.user_metadata.vehicle_type : DEFAULT_VEHICLE_TYPE,
  };
}

async function createPendingRiderProfile(user) {
  const { error } = await supabase
    .from("rider_profiles")
    .upsert(pendingRiderProfileRow(user), { onConflict: "id", ignoreDuplicates: true });
  if (error) return { data: null, error };
  return supabase.from("rider_profiles").select(RIDER_PROFILE_COLUMNS).eq("id", user.id).maybeSingle();
}

async function requireRider(req, res, next) {
  const authorization = req.headers.authorization || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!supabase || !authClient || !match) {
    return res.status(401).json({ error: "Please sign in with a rider account." });
  }

  try {
    const { data, error } = await authClient.auth.getUser(match[1]);

    if (error || !data?.user) {
      return res.status(401).json({ error: "Your session is invalid or expired." });
    }

    let { data: profile, error: profileError } = await supabase
      .from("rider_profiles")
      .select(RIDER_PROFILE_COLUMNS)
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileError) throw profileError;
    // Someone who signed up in the rider app and arrived from the email
    // link has no profile yet: create it (pending approval) right away.
    if (!profile && data.user.user_metadata?.role === "rider") {
      ({ data: profile, error: profileError } = await createPendingRiderProfile(data.user));
      if (profileError) throw profileError;
    }
    if (!profile) {
      return res.status(403).json({ error: "No rider profile exists for this account." });
    }

    req.rider = data.user;
    req.riderProfile = profile;
    return next();
  } catch (error) {
    console.error("Rider authentication failed:", error.message);
    return res.status(401).json({ error: "Could not verify this rider account." });
  }
}

function requireConfiguration(_req, res, next) {
  if (!supabase || !PAYSTACK_SECRET_KEY) {
    return res.status(500).json({
      error: "Payment server configuration is incomplete.",
    });
  }

  return next();
}

app.get("/api/health", async (req, res) => {
  // ?db=1 also touches the database (used by the keep-awake ping, so the
  // Supabase free project sees regular activity).
  if (req.query.db === "1" && supabase) {
    const { error } = await supabase
      .from("supermarkets")
      .select("id", { count: "exact", head: true });
    if (error) {
      console.error("Health check database query failed:", error.message);
      return res.status(503).json({ ok: false, service: "HOKADA API", database: "unavailable" });
    }
    return res.json({ ok: true, service: "HOKADA API", database: "ok", jobs: BACKGROUND_JOBS_ON ? "on" : "off" });
  }

  return res.json({
    ok: true,
    service: "HOKADA API",
  });
});

async function paystackRequest(path, body) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  });

  const result = await response.json();

  if (!response.ok || !result.status) {
    throw new Error(result.message || "Paystack request failed.");
  }

  return result.data;
}

// Refund all (amountKobo omitted) or part of a Paystack transaction.
async function paystackRefund(reference, amountKobo) {
  return paystackRequest("/refund", {
    transaction: reference,
    ...(amountKobo ? { amount: amountKobo } : {}),
  });
}

// Inspect Paystack's authoritative status before releasing a pending payment.
// Only a missing, abandoned, or failed transaction may be retried.
async function inspectPaystackReference(reference) {
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      },
      signal: AbortSignal.timeout(20000),
    }
  );

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Could not safely verify the existing Paystack reference.");
  }

  if (
    response.status === 400 &&
    result.status === false &&
    /^transaction reference not found\.?$/i.test(
      String(result.message || "").trim()
    )
  ) {
    return "missing";
  }

  if (response.ok && result.status === true && result.data) {
    const status = String(result.data.status || "").toLowerCase();

    if (["abandoned", "failed"].includes(status)) {
      return status;
    }

    if (status === "success") {
      return "success";
    }

    // Ongoing, pending, processing, queued, and unknown states are
    // conservatively treated as potentially active transactions.
    return "active";
  }

  throw new Error(
    `Paystack reference check inconclusive (HTTP ${response.status}): ${
      String(result.message || "No response message").slice(0, 180)
    }`
  );
}

// Read the delivery fee from Supabase, never from the browser.
async function getDelivery(deliveryId) {
  const { data, error } = await supabase
    .from("deliveries")
    .select(
      "id, customer_id, customer_name, rider_id, rider_name, status, delivery_kind, delivery_fee, goods_budget, service_fee, payment_status, payment_provider, payment_reference, payment_amount_kobo, paid_at, updated_at, wallet_paid_kobo, refund_status, pickup_address, dropoff_address, scheduled_start, scheduled_end, delivery_type, discount_kobo, rider_found_at"
    )
    .eq("id", deliveryId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

// A payment that lands after its order was cancelled (e.g. a late bank
// transfer) goes straight back to the payer. Returns true when handled.
async function refundPaymentForCancelledOrder(reference) {
  const { data: delivery, error } = await supabase
    .from("deliveries")
    .select("id, customer_id, status, paid_at, refund_status, payment_amount_kobo")
    .eq("payment_reference", reference)
    .maybeSingle();
  if (error) throw error;
  if (!delivery || delivery.status !== "cancelled" || delivery.paid_at || delivery.refund_status) {
    return false;
  }

  const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (String(payment.status || "").toLowerCase() !== "success") return false;
  const amountKobo = Number(payment.amount);

  // Claim the refund once, so repeated webhooks can't refund twice.
  const { data: claimed, error: claimError } = await supabase
    .from("deliveries")
    .update({ refund_status: "pending", refund_amount_kobo: amountKobo })
    .eq("id", delivery.id)
    .eq("status", "cancelled")
    .is("refund_status", null)
    .is("paid_at", null)
    .select("id")
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return true;

  const refundStatus = await settleRefund(delivery.id, reference, amountKobo);
  alertCustomer(delivery.customer_id, {
    title: "Payment returned",
    body: `You paid ${nairaText(amountKobo / 100)} for an order you had cancelled. ${
      refundStatus === "failed" ? "HOKADA will refund it shortly." : "It's being sent back to you."
    }`,
    url: customerOrderUrl(delivery.id),
    tag: `order-${delivery.id}`,
  });
  if (refundStatus === "failed") {
    push.toAdmins({
      title: "Refund failed ⚠️",
      body: `Late payment ${reference} on a cancelled order could not be refunded automatically.`,
      url: adminOrderUrl(delivery.id),
      tag: `payment-${reference}`,
    });
  }
  return true;
}

// Verify directly with Paystack before recording a payment as paid.
async function verifyAndRecordPayment(reference) {
  const { data: delivery, error } = await supabase
    .from("deliveries")
    .select(
      "id, customer_id, status, delivery_kind, payment_status, payment_provider, payment_reference, payment_amount_kobo, paid_at, scheduled_start, scheduled_end, delivery_type, delivery_fee"
    )
    .eq("payment_reference", reference)
    .maybeSingle();

  if (error) throw error;

  if (!delivery) {
    return {
      verified: false,
      message: "Payment reference not found.",
    };
  }

  const payment = await paystackRequest(
    `/transaction/verify/${encodeURIComponent(reference)}`
  );

  // PostgreSQL BIGINT values may arrive as strings, so convert explicitly.
  const expectedAmountKobo = Number(delivery.payment_amount_kobo);

  const valid =
    payment.status === "success" &&
    payment.currency === "NGN" &&
    payment.reference === reference &&
    Number.isSafeInteger(expectedAmountKobo) &&
    expectedAmountKobo >= 100 &&
    payment.amount === expectedAmountKobo &&
    String(payment.metadata?.delivery_id || "") === String(delivery.id);

  const transactionStatus = String(payment.status || "").toLowerCase();

  if (transactionStatus !== "success") {
    if (
      ["pending", "ongoing", "processing", "queued"].includes(
        transactionStatus
      )
    ) {
      return {
        verified: false,
        status: "pending",
        message:
          "Paystack has not confirmed this payment yet. Your delivery remains protected. Check the payment status again shortly.",
      };
    }

    if (["abandoned", "failed"].includes(transactionStatus)) {
      return {
        verified: false,
        status: transactionStatus,
        message:
          "Paystack reports that this payment was not completed. HOKADA will check the previous transaction before allowing another checkout.",
      };
    }
  }

  if (!valid) {
    return {
      verified: false,
      status: "unverified",
      message:
        "Payment could not be matched to the expected delivery and amount. Do not pay again until this transaction has been checked.",
    };
  }

  // Paid at booking (every errand, and every parcel booked since prepayment
  // started). Only older parcels still pay at the drop-off.
  // Repeated callbacks/webhooks for a payment already recorded.
  if (delivery.payment_status === "paid" && delivery.payment_reference === reference) {
    return { verified: true, delivery };
  }
  const payAtDropoff = delivery.delivery_kind !== "errand" && delivery.status !== "awaiting_payment";
  if (!payAtDropoff) {
    return recordPrepayment(delivery, reference, expectedAmountKobo);
  }

  if (!["arrived_at_dropoff", "delivered"].includes(delivery.status)) {
    return {
      verified: false,
      status: "unverified",
      message: "Payment cannot be completed because the delivery is not at drop-off.",
    };
  }

  // Repeated callbacks/webhooks must not reset the original paid timestamp.
  if (
    delivery.payment_status === "paid" &&
    delivery.payment_reference === reference
  ) {
    if (delivery.status === "delivered") return { verified: true, delivery };

    const { data: completed, error: completionError } = await supabase
      .from("deliveries")
      .update({ status: "delivered", updated_at: new Date().toISOString() })
      .eq("id", delivery.id)
      .eq("payment_status", "paid")
      .eq("payment_reference", reference)
      .eq("status", "arrived_at_dropoff")
      .select("id, customer_id, status, payment_status, payment_reference, paid_at")
      .maybeSingle();

    if (completionError) throw completionError;
    if (completed) return { verified: true, delivery: completed };

    const { data: current, error: readError } = await supabase
      .from("deliveries")
      .select("id, customer_id, status, payment_status, payment_reference, paid_at")
      .eq("id", delivery.id)
      .maybeSingle();

    if (readError) throw readError;
    if (current?.payment_status === "paid" && current?.payment_reference === reference && current?.status === "delivered") {
      return { verified: true, delivery: current };
    }

    return { verified: false, message: "Could not complete the paid delivery." };
  }

  const paidAt = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("deliveries")
    .update({
      payment_status: "paid",
      payment_provider: "paystack",
      paid_at: paidAt,
      status: "delivered",
      updated_at: paidAt,
    })
    .eq("id", delivery.id)
    .eq("payment_reference", reference)
    .eq("payment_amount_kobo", expectedAmountKobo)
    .in("payment_status", ["unpaid", "pending"])
    .in("status", ["arrived_at_dropoff", "delivered"])
    .select("id, customer_id, status, payment_status, payment_reference, paid_at")
    .maybeSingle();

  if (updateError) throw updateError;

  if (updated) {
    return { verified: true, delivery: updated };
  }

  // Another callback/webhook may have recorded this payment concurrently.
  const { data: current, error: readError } = await supabase
    .from("deliveries")
    .select("id, customer_id, status, payment_status, payment_reference, paid_at")
    .eq("id", delivery.id)
    .maybeSingle();

  if (readError) throw readError;

  if (
    current?.payment_status === "paid" &&
    current?.payment_reference === reference &&
    current?.status === "delivered"
  ) {
    return { verified: true, delivery: current };
  }

  return {
    verified: false,
    message: "Could not record payment.",
  };
}

// A paid order is released to riders: now, or (scheduled parcels) when its
// time window is near.
function releasePaidOrder(delivery) {
  if (delivery.scheduled_start) {
    push.toAdmins({
      title: "New scheduled delivery 🗓️",
      body: `${describeSchedule(delivery.delivery_type, delivery.scheduled_start, delivery.scheduled_end)} · ${nairaText(Number(delivery.delivery_fee))} paid`,
      url: adminOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
  } else {
    announceNewOrder(delivery.id);
  }
}

// An order paid entirely with Hokada Change: same follow-ups as a card payment.
function afterWalletPayment(delivery) {
  if (delivery.status === "awaiting_payment") {
    releasePaidOrder(delivery);
  } else if (delivery.rider_id) {
    alertRiders([delivery.rider_id], {
      title: "Paid ✅",
      body: "The customer paid with Hokada Change. Delivery complete!",
      url: riderJobUrl(delivery.id),
      tag: `job-${delivery.id}`,
    });
  }
}

// The customer paid for an order a rider is holding: the job starts. The
// rider is told to go; the order is not announced to other riders.
function startHeldJob(delivery) {
  const errand = delivery.delivery_kind === "errand";
  if (delivery.rider_id) {
    alertRiders([delivery.rider_id], {
      title: "Paid ✅ You can go",
      body: errand
        ? `The customer paid. Head to ${shortPlace(delivery.pickup_address)} to shop.`
        : `The customer paid. Head to the pickup at ${shortPlace(delivery.pickup_address)}.`,
      url: riderJobUrl(delivery.id),
      tag: `job-${delivery.id}`,
    });
  }
  if (delivery.customer_id) {
    push.toCustomer(delivery.customer_id, {
      title: "Payment received ✅",
      body: `${delivery.rider_name || "Your rider"} is on the way${errand ? " to the shop" : " to the pickup"}.`,
      url: customerOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
  }
  push.toAdmins({
    title: errand ? "Shopping order paid 🛒" : "Delivery order paid 📦",
    body: `${delivery.customer_name || "A customer"} · ${shortPlace(delivery.pickup_address)} → ${shortPlace(delivery.dropoff_address)} · ${delivery.rider_name || "a rider"} is going`,
    url: adminOrderUrl(delivery.id),
    tag: `order-${delivery.id}`,
  });
  if (errand) {
    push.toAdmins({
      title: "Send grocery money 💸",
      body: `${delivery.rider_name || "The rider"} is doing a paid shopping order. Send ${nairaText(delivery.goods_budget)} so they can buy it.`,
      url: adminOrderUrl(delivery.id),
      tag: `float-${delivery.id}`,
    });
  }
}

// A verified prepayment releases the order to riders, or, if a rider is
// already holding it, starts the job. Payment does not complete the delivery.
async function recordPrepayment(delivery, reference, expectedAmountKobo) {
  const select = "id, customer_id, customer_name, rider_id, rider_name, status, delivery_kind, payment_status, payment_reference, paid_at, scheduled_start, scheduled_end, delivery_type, delivery_fee, goods_budget, pickup_address, dropoff_address";

  if (delivery.payment_status === "paid" && delivery.payment_reference === reference) {
    return { verified: true, delivery };
  }

  if (delivery.status !== "awaiting_payment") {
    return {
      verified: false,
      status: "unverified",
      message: "This order is no longer waiting for payment. Contact support before paying again.",
    };
  }

  // Read the rider afresh: they may have taken (or let go of) the order
  // while the customer was on the Paystack page.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: fresh, error: freshError } = await supabase
      .from("deliveries")
      .select("rider_id")
      .eq("id", delivery.id)
      .maybeSingle();
    if (freshError) throw freshError;
    const riderId = fresh?.rider_id || null;

    const paidAt = new Date().toISOString();
    let update = supabase
      .from("deliveries")
      .update({
        payment_status: "paid",
        payment_provider: "paystack",
        paid_at: paidAt,
        status: riderId ? "accepted" : "searching",
        updated_at: paidAt,
      })
      .eq("id", delivery.id)
      .eq("status", "awaiting_payment")
      .eq("payment_reference", reference)
      .eq("payment_amount_kobo", expectedAmountKobo)
      .in("payment_status", ["unpaid", "pending"]);
    update = riderId ? update.eq("rider_id", riderId) : update.is("rider_id", null);
    const { data: updated, error } = await update.select(select).maybeSingle();

    if (error) throw error;
    if (updated) {
      if (updated.rider_id) startHeldJob(updated);
      else releasePaidOrder(updated);
      return { verified: true, delivery: updated };
    }
  }

  // Another callback or webhook may have recorded it concurrently.
  const { data: current, error: readError } = await supabase
    .from("deliveries")
    .select(select)
    .eq("id", delivery.id)
    .maybeSingle();

  if (readError) throw readError;
  if (current?.payment_status === "paid" && current?.payment_reference === reference) {
    return { verified: true, delivery: current };
  }

  return { verified: false, message: "Could not record payment." };
}

// Register the raw-body webhook before express.json().
app.post(
  "/api/payments/webhook",
  webhookLimiter,
  express.raw({ type: "application/json" }),
  requireConfiguration,
  async (req, res) => {
    const signature = req.headers["x-paystack-signature"];

    if (!Buffer.isBuffer(req.body) || typeof signature !== "string") {
      return res.sendStatus(401);
    }

    const expected = crypto
      .createHmac("sha512", PAYSTACK_SECRET_KEY)
      .update(req.body)
      .digest("hex");

    const suppliedBuffer = Buffer.from(signature, "utf8");
    const expectedBuffer = Buffer.from(expected, "utf8");

    if (
      suppliedBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)
    ) {
      return res.sendStatus(401);
    }

    try {
      const event = JSON.parse(req.body.toString("utf8"));

      if (/^refund\.(processed|failed|needs-attention)$/.test(event.event) && event.data?.transaction_reference) {
        await finishCardRefund(
          event.data.transaction_reference,
          event.event === "refund.processed" ? "processed" : "failed"
        );
        return res.sendStatus(200);
      }

      if (/^transfer\.(success|failed|reversed)$/.test(event.event) && isWithdrawalReference(event.data?.reference)) {
        await riderWithdrawals.handleTransferEvent(event);
        return res.sendStatus(200);
      }

      if (event.event === "charge.success" && isTopupReference(event.data?.reference)) {
        const topup = await walletTopups.settleTopup(event.data.reference);
        return res.sendStatus(topup.status === "missing" ? 400 : 200);
      }

      if (event.event === "charge.success" && isTipReference(event.data?.reference)) {
        const tip = await rewards.recordTip(event.data.reference);
        if (!tip.verified) console.error("Tip webhook not matched:", event.data.reference);
        return res.sendStatus(tip.verified ? 200 : 400);
      }

      if (event.event === "charge.success" && event.data?.reference) {
        if (await refundPaymentForCancelledOrder(event.data.reference)) {
          return res.sendStatus(200);
        }
        const result = await verifyAndRecordPayment(event.data.reference);

        if (!result.verified) {
          console.error("Payment webhook not matched:", result.message);
          push.toAdmins({
            title: "Payment needs checking ⚠️",
            body: `Paystack payment ${event.data.reference} could not be matched to an open order. It may need a refund.`,
            url: ADMIN_ORDERS_URL,
            tag: `payment-${event.data.reference}`,
          });
          return res.sendStatus(400);
        }
      }

      return res.sendStatus(200);
    } catch (error) {
      console.error("Webhook processing failed:", error.message);
      return res.sendStatus(500);
    }
  }
);

app.use("/api", apiLimiter);

app.use(express.json({ limit: "32kb" }));

/*
 * Activity log for the Admin "Activity" page: what customers, riders and
 * admins change on accounts. Never NIN, photos or full account numbers.
 * Never blocks or fails the action it records.
 */
function lastFour(accountNumber) {
  return `••••${String(accountNumber || "").slice(-4)}`;
}

async function personName(userId, role) {
  if (!userId) return null;
  const table = role === "rider" ? "rider_profiles" : "customer_profiles";
  const { data } = await supabase.from(table).select("full_name").eq("id", userId).maybeSingle();
  return data?.full_name || null;
}

// Wrong delivery codes are saved in the activity log too, so the lock still
// holds after the server restarts.
const WRONG_CODE_KIND = "delivery_code_wrong";
async function checkDeliveryCode(delivery, riderId, typed) {
  try {
    const { data } = await supabase
      .from("activity_log")
      .select("created_at")
      .eq("user_id", riderId)
      .eq("kind", WRONG_CODE_KIND)
      .like("summary", `%(order ${delivery.id})`)
      .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .limit(20);
    handover.rememberWrong(delivery.id, (data || []).map((row) => Date.parse(row.created_at)));
  } catch (error) {
    console.error("Wrong-code history failed:", error.message);
  }
  let counted = false;
  const problem = handover.checkCode(delivery.id, typed, () => {
    counted = true;
  });
  if (counted) {
    const { error } = await supabase.from("activity_log").insert({
      user_id: riderId,
      user_role: "rider",
      user_name: delivery.rider_name || null,
      kind: WRONG_CODE_KIND,
      summary: `Typed a wrong delivery code (order ${delivery.id})`,
    });
    if (error) console.error("Wrong-code log failed:", error.message);
  }
  return problem;
}

function logActivity({ userId, role, name, byAdmin = false, kind, summary }) {
  if (!supabase) return;
  (async () => {
    const userName = name ?? (await personName(userId, role));
    const { error } = await supabase.from("activity_log").insert({
      user_id: userId || null,
      user_role: role,
      user_name: userName ? String(userName).slice(0, 150) : null,
      by_admin: byAdmin,
      kind,
      summary: String(summary).slice(0, 400),
    });
    if (error) throw error;
  })().catch((error) => console.error("Could not log activity:", error.message));
}

// Keep a year of activity.
async function purgeOldActivity() {
  if (!supabase) return;
  const { error } = await supabase
    .from("activity_log")
    .delete()
    .lt("created_at", new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString());
  if (error) console.error("Could not purge old activity:", error.message);
}
everyMs(purgeOldActivity, 24 * 60 * 60 * 1000);

/*
 * Every change customers and riders make (sign-ups, profile, bank, name,
 * account deletion…) also goes to HOKADA Admin's phones, within ~30 seconds.
 * Some of these are written by the database itself, so we watch the log.
 * Kinds that already send their own admin alert are skipped.
 */
const ACTIVITY_PUSH_EMOJI = {
  signed_up: "👋",
  profile_changed: "✏️",
  name_changed: "✏️",
  bank_changed: "🏦",
  id_form_reviewed: "🪪",
  withdrawal_settled: "💸",
  account_deleted: "🗑️",
};
const ACTIVITY_ALREADY_ALERTED = new Set(["id_form_sent", "withdrawal_requested", "rider_withdrawal"]);
let lastRelayedActivityId = null;

// Customers who signed up but haven't tapped the link in their email yet.
// HOKADA admins hear about them once they do (checked every 30 seconds,
// for 3 days). After a restart, the last 3 days are looked at again.
const signupsWaitingForEmail = new Map();
const WAIT_FOR_EMAIL_MS = 3 * 24 * 60 * 60 * 1000;
let waitingListLoaded = false;

async function emailConfirmed(userId) {
  if (!userId) return true;
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user) return false;
  return Boolean(data.user.email_confirmed_at);
}

async function announceConfirmedSignups() {
  if (!waitingListLoaded) {
    waitingListLoaded = true;
    const { data } = await supabase
      .from("activity_log")
      .select("id, user_id, user_name, user_role, by_admin, kind, summary, created_at")
      .eq("kind", "signed_up")
      .eq("user_role", "customer")
      .gte("created_at", new Date(Date.now() - WAIT_FOR_EMAIL_MS).toISOString());
    for (const row of data || []) {
      if (!(await emailConfirmed(row.user_id))) signupsWaitingForEmail.set(row.user_id, { row, since: Date.parse(row.created_at) });
    }
    return;
  }
  for (const [userId, { row, since }] of signupsWaitingForEmail) {
    if (Date.now() - since > WAIT_FOR_EMAIL_MS) {
      signupsWaitingForEmail.delete(userId);
      continue;
    }
    if (!(await emailConfirmed(userId))) continue;
    signupsWaitingForEmail.delete(userId);
    push.toAdmins({
      title: `${ACTIVITY_PUSH_EMOJI.signed_up} ${row.user_name || "A customer"} (customer)`,
      body: "Created a customer account and confirmed their email",
      url: adminActivityUrl(row),
      tag: `activity-${row.id}`,
    });
  }
}

async function relayActivityToAdmins() {
  if (!supabase || !push.enabled) return;
  await announceConfirmedSignups().catch((error) => console.error("Could not check new sign-ups:", error.message));
  try {
    if (lastRelayedActivityId === null) {
      const { data, error } = await supabase.from("activity_log").select("id").order("id", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      lastRelayedActivityId = data?.id || 0;
      return;
    }
    const { data: rows, error } = await supabase
      .from("activity_log")
      .select("id, user_id, user_name, user_role, by_admin, kind, summary")
      .gt("id", lastRelayedActivityId)
      .order("id", { ascending: true })
      .limit(50);
    if (error) throw error;
    if (!rows.length) return;
    lastRelayedActivityId = rows[rows.length - 1].id;
    const fresh = rows.filter(
      (row) =>
        !row.by_admin &&
        !ACTIVITY_ALREADY_ALERTED.has(row.kind) &&
        !(row.kind === "signed_up" && row.user_role === "rider")
    );
    // A new customer is announced only once they've confirmed their email.
    const confirmedNow = [];
    for (const row of fresh) {
      if (row.kind !== "signed_up") {
        confirmedNow.push(row);
      } else if (await emailConfirmed(row.user_id)) {
        confirmedNow.push(row);
      } else {
        signupsWaitingForEmail.set(row.user_id, { row, since: Date.now() });
      }
    }
    fresh.length = 0;
    fresh.push(...confirmedNow);
    for (const row of fresh.slice(0, 6)) {
      const who = row.user_name || (row.user_role === "rider" ? "A rider" : "A customer");
      push.toAdmins({
        title: `${ACTIVITY_PUSH_EMOJI[row.kind] || "🔔"} ${who} (${row.user_role === "rider" ? "rider" : "customer"})`,
        body: row.summary,
        url: adminActivityUrl(row),
        tag: `activity-${row.id}`,
      });
    }
    if (fresh.length > 6) {
      push.toAdmins({
        title: `🔔 ${fresh.length - 6} more changes`,
        body: "Open Activity in HOKADA Admin to see them all.",
        url: `${SITE_URL}/admin/#/activity/changes`,
        tag: "activity-more",
      });
    }
  } catch (error) {
    console.error("Could not send activity to admins:", error.message);
  }
}
everyMs(relayActivityToAdmins, 30 * 1000);
void relayActivityToAdmins();

app.post("/api/rider/profile", requireCustomer, async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: "Rider service configuration is incomplete." });
  }

  const requestedVehicle = req.body?.vehicleType ?? req.customer.user_metadata?.vehicle_type;
  const vehicleType = isVehicleType(requestedVehicle) ? requestedVehicle : DEFAULT_VEHICLE_TYPE;
  const requestedName = req.body?.fullName;
  const fullName = String(
    requestedName || req.customer.user_metadata?.full_name || "HOKADA Rider"
  ).trim().slice(0, 150);

  try {
    const { data: existing, error: readError } = await supabase
      .from("rider_profiles")
      .select(RIDER_PROFILE_COLUMNS)
      .eq("id", req.customer.id)
      .maybeSingle();

    if (readError) throw readError;
    if (existing) return res.json({ profile: existing });

    const { data: profile, error: insertError } = await supabase
      .from("rider_profiles")
      .insert({
        id: req.customer.id,
        full_name: fullName || "HOKADA Rider",
        approval_status: "pending",
        rating: 5,
        total_deliveries: 0,
        total_earnings: 0,
        is_online: false,
        vehicle_type: vehicleType,
      })
      .select(RIDER_PROFILE_COLUMNS)
      .single();

    if (insertError?.code === "23505") {
      const { data: concurrentProfile, error: concurrentReadError } = await supabase
        .from("rider_profiles")
        .select(RIDER_PROFILE_COLUMNS)
        .eq("id", req.customer.id)
        .maybeSingle();

      if (concurrentReadError) throw concurrentReadError;
      if (concurrentProfile) return res.json({ profile: concurrentProfile });
    }
    if (insertError) throw insertError;
    const vehicle = VEHICLE_TYPES[profile.vehicle_type];
    logActivity({
      userId: profile.id,
      role: "rider",
      name: profile.full_name,
      kind: "signed_up",
      summary: `Signed up as a rider (${vehicle?.label || profile.vehicle_type})`,
    });
    // With checks on, HOKADA is told once the rider has sent their details form.
    // With checks off there's no form, so the new rider is ready now.
    const { riderVerificationRequired } = await refreshSettings();
    if (!riderVerificationRequired) {
      push.toAdmins({
        title: "New rider ready: approve or reject 🏍️",
        body: `${profile.full_name} (${vehicle?.label || profile.vehicle_type}) signed up.`,
        url: adminRiderUrl(profile.id),
        tag: `rider-${profile.id}`,
      });
    }
    return res.status(201).json({ profile });
  } catch (error) {
    console.error("Could not ensure rider profile:", error.message);
    return res.status(500).json({ error: "Could not prepare the rider profile." });
  }
});


// Server-owned delivery pricing. Rates live in shared/pricing.js.
// Parcels: priced by delivery time slot (Express or a cheaper window).
async function calculateParcelFee(pickupLat, pickupLng, dropoffLat, dropoffLng, packageType, slotId) {
  await refreshSettings();
  let route;
  let estimated = false;
  try {
    route = await fetchRoadRoute(pickupLat, pickupLng, dropoffLat, dropoffLng);
  } catch (error) {
    console.warn("Road routing failed, using distance estimate:", error.message);
    route = estimateRoadRoute(pickupLat, pickupLng, dropoffLat, dropoffLng);
    estimated = true;
  }
  return {
    ...priceParcel(route.distanceKm, packageType, slotId),
    slots: slotOptions(route.distanceKm, packageType),
    durationMinutes: route.durationMinutes,
    estimated,
  };
}

async function fetchRoadRoute(pickupLat, pickupLng, dropoffLat, dropoffLng) {
  const coordinates =
    `${pickupLng},${pickupLat};${dropoffLng},${dropoffLat}`;

  const routingUrl =
    `https://router.project-osrm.org/route/v1/driving/${coordinates}` +
    "?overview=false&alternatives=false&steps=false";

  const response = await fetch(routingUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error("Road routing service is unavailable.");
  }

  const result = await response.json();
  const route = result.routes?.[0];

  if (
    result.code !== "Ok" ||
    !route ||
    !Number.isFinite(route.distance) ||
    route.distance <= 0 ||
    !Number.isFinite(route.duration)
  ) {
    throw new Error("Could not calculate a road route for these addresses.");
  }

  return {
    distanceKm: route.distance / 1000,
    durationMinutes: Math.ceil(route.duration / 60),
  };
}

// "awaiting_payment" with a rider: the rider said yes and the customer is
// paying (find the rider first, then pay). The rider holds it but can't set off.
const RIDER_ACTIVE_STATUSES = [
  "awaiting_payment",
  "accepted",
  "in_transit",
  "arrived",
  "collected",
  "going_to_dropoff",
  "arrived_at_dropoff",
];
const RIDER_AVAILABLE_STATUSES = ["searching", "pending"];
const DELIVERY_SELECT =
  "id, customer_id, customer_name, rider_id, rider_name, pickup_address, dropoff_address, recipient_name, recipient_phone, package_type, delivery_type, notes, status, payment_status, delivery_fee, rider_earnings, created_at, updated_at, delivery_kind, shopping_list, goods_budget, goods_spent, goods_estimate, errand_items, receipt_path, distance_km, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, float_sent, float_sent_at, scheduled_start, scheduled_end, wallet_paid_kobo, service_fee, errand_stops, rider_share, is_gift, gift_message, rider_found_at";

// The rider's share saved on the delivery (80% on older ones).
function riderShareOf(delivery) {
  const share = Number(delivery?.rider_share);
  return share > 0 && share <= 1 ? share : riderShareFor(delivery?.package_type);
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeChatMessage(value) {
  if (typeof value !== "string") return null;
  const message = value.trim();
  return message.length > 0 && message.length <= 1000 ? message : null;
}

// Payments are normally recorded by the Paystack callback page or webhook.
// If both were missed (customer closed the tab, webhook not reachable), the
// delivery would stay "pending" forever and block its rider. Re-check with
// Paystack when the job is loaded, at most every 30 seconds per delivery.
const paymentRecheckTimes = new Map();

async function recheckPendingPayment(deliveryId) {
  const now = Date.now();
  if (now - (paymentRecheckTimes.get(deliveryId) || 0) < 30000) return false;
  if (paymentRecheckTimes.size > 1000) paymentRecheckTimes.clear();
  paymentRecheckTimes.set(deliveryId, now);

  try {
    const { data, error } = await supabase
      .from("deliveries")
      .select("payment_status, payment_reference")
      .eq("id", deliveryId)
      .maybeSingle();
    if (error) throw error;
    if (data?.payment_status !== "pending" || !data.payment_reference) return false;

    const result = await verifyAndRecordPayment(data.payment_reference);
    if (result.verified) console.log(`Recovered missed Paystack payment for delivery ${deliveryId}`);
    return Boolean(result.verified);
  } catch (error) {
    console.error(`Payment re-check failed for delivery ${deliveryId}:`, error.message);
    return false;
  }
}

// Unpaid parcel requests that no rider took within this window are stale
// (the customer has long gone), so riders are not offered them.
const PARCEL_REQUEST_MAX_AGE_MS = 6 * 60 * 60 * 1000;

// Trip distance for vehicle matching: recorded at pricing time, or estimated
// from coordinates for older deliveries.
function deliveryDistanceKm(delivery) {
  const recorded = Number(delivery.distance_km);
  if (Number.isFinite(recorded) && recorded > 0) return recorded;
  const coords = [delivery.pickup_lat, delivery.pickup_lng, delivery.dropoff_lat, delivery.dropoff_lng].map(Number);
  if (coords.every(Number.isFinite)) return estimateRoadRoute(...coords).distanceKm;
  return null;
}

/*
 * Admin switches (app_settings). Cached briefly; if the table can't be read
 * the last known value is kept, and the ID check defaults to off.
 *
 * rider_verification_required holds the rider check level:
 *   false  → off (testing): approve riders without a check
 *   true   → basic check before approval; shopping jobs need the full check
 *   "full" → everyone needs the full check (NIN, ID…) to get any job
 */
const settings = { riderVerificationRequired: false, riderFullCheckRequired: false, riderLevelOverrides: {}, petRiders: {}, loadedAt: 0 };
const RIDER_CHECK_LEVELS = { off: false, basic: true, full: "full" };
const SETTINGS_TTL_MS = 15_000;

async function refreshSettings(force = false) {
  if (!force && Date.now() - settings.loadedAt < SETTINGS_TTL_MS) return settings;
  try {
    const { data, error } = await supabase.from("app_settings").select("key, value");
    if (error) throw error;
    const byKey = new Map((data || []).map((row) => [row.key, row.value]));
    const level = byKey.get("rider_verification_required");
    settings.riderVerificationRequired = level === true || level === "full";
    settings.riderFullCheckRequired = level === "full";
    // Rider levels HOKADA set by hand: { riderId: "starter" | "trusted" | "top" }.
    const overrides = byKey.get("rider_level_overrides");
    settings.riderLevelOverrides = overrides && typeof overrides === "object" ? overrides : {};
    // Prices HOKADA set in Admin (missing ones keep the defaults).
    setRates(byKey.get("pricing"));
    // Riders who chose to carry pets: { riderId: true }.
    const petRiders = byKey.get("pet_riders");
    settings.petRiders = petRiders && typeof petRiders === "object" ? petRiders : {};
    settings.loadedAt = Date.now();
  } catch (error) {
    console.error("Could not load app settings:", error.message);
  }
  return settings;
}

// With the basic check, riders get a few trial deliveries before NIN and ID are needed.
const TRIAL_DELIVERIES = 3;

// Jobs each rider has taken (anything not cancelled), as { riderId: count }.
async function jobsTakenByRiders(riderIds) {
  const counts = new Map();
  await Promise.all(
    [...new Set(riderIds)].map(async (riderId) => {
      const { count, error } = await supabase
        .from("deliveries")
        .select("id", { count: "exact", head: true })
        .eq("rider_id", riderId)
        .neq("status", "cancelled");
      if (error) throw error;
      counts.set(riderId, count || 0);
    })
  );
  return counts;
}

// Finished (delivered) jobs per rider, for rider levels.
async function jobsDoneByRiders(riderIds) {
  const counts = new Map();
  await Promise.all(
    [...new Set(riderIds)].map(async (riderId) => {
      const { count, error } = await supabase
        .from("deliveries")
        .select("id", { count: "exact", head: true })
        .eq("rider_id", riderId)
        .eq("status", "delivered");
      if (error) throw error;
      counts.set(riderId, count || 0);
    })
  );
  return counts;
}

// Adds jobs_taken (trial count) and the rider's level to each profile.
async function withJobsTaken(riderProfiles) {
  const list = riderProfiles || [];
  const [taken, done] = await Promise.all([
    settings.riderVerificationRequired
      ? jobsTakenByRiders(list.filter((rider) => !rider.identity_verified).map((rider) => rider.id))
      : new Map(),
    jobsDoneByRiders(list.map((rider) => rider.id)),
  ]);
  return list.map((rider) => {
    const jobsDone = done.get(rider.id) || 0;
    return {
      ...rider,
      jobs_taken: taken.get(rider.id) || 0,
      jobs_done: jobsDone,
      rider_level: riderLevel({
        completed: jobsDone,
        rating: rider.rating,
        ratingCount: rider.rating_count,
        override: settings.riderLevelOverrides[rider.id],
      }),
    };
  });
}

// Pet jobs go only to riders who switched on "I carry pets".
function needsPetRider(riderProfile, delivery) {
  return isPet(delivery.package_type) && !settings.petRiders[riderProfile.id];
}

// Shopping money the rider holds for this job.
function goodsAtRisk(delivery) {
  return delivery.delivery_kind === "errand" ? Number(delivery.goods_budget) || 0 : 0;
}

// Bigger shopping goes only to riders whose level allows it.
function aboveRiderLevel(riderProfile, delivery) {
  const level = riderProfile.rider_level;
  if (!level) return false;
  return goodsAtRisk(delivery) > level.limit;
}

// Riders aren't told about levels or money limits; just that it's not theirs yet.
function riderLevelMessage() {
  return "This job isn't available to you yet. Check again in a few minutes.";
}

// Big shopping: riders whose level fits get a head start. If none of them
// takes it in time (or none is online), every rider can. In memory only.
const LEVEL_HEAD_START_MS = 3 * 60 * 1000;
const levelHeadStarts = new Map();

function heldForHigherLevel(riderProfile, delivery) {
  if (!aboveRiderLevel(riderProfile, delivery)) return false;
  const until = levelHeadStarts.get(delivery.id);
  if (!until) return false;
  if (Date.now() >= until) {
    levelHeadStarts.delete(delivery.id);
    return false;
  }
  return true;
}

function trialUsedUp(riderProfile) {
  return (riderProfile.jobs_taken || 0) >= TRIAL_DELIVERIES;
}

// Whether this rider must now add NIN and ID (the full check) to keep getting jobs.
function fullCheckRequiredFor(riderProfile) {
  if (!settings.riderVerificationRequired || riderProfile?.identity_verified) return false;
  return settings.riderFullCheckRequired || trialUsedUp(riderProfile || {});
}

// identity_verified = HOKADA verified the rider's full check (NIN, ID photo…).
function needsVerifiedIdentity(riderProfile, delivery) {
  if (!settings.riderVerificationRequired || riderProfile.identity_verified) return false;
  return fullCheckRequiredFor(riderProfile) || delivery.delivery_kind === "errand";
}

// HOKADA sends the grocery money to the rider's bank, so shopping needs a
// bank account the bank has confirmed is in the rider's name.
function needsCheckedBank(riderProfile, delivery) {
  return delivery.delivery_kind === "errand" && !riderProfile.bank_checked_at;
}

/*
 * Nearby riders first. Online riders send where they are each time the
 * app checks for jobs (every 10 seconds). When a job opens, riders within
 * NEARBY_KM of where it starts (the shop, for shopping) see it and get the
 * alert first. If none of them takes it within the head start, every
 * rider can. Positions live only in memory: after a restart everyone
 * sees new jobs as before.
 */
const NEARBY_KM = 5;
const NEARBY_HEAD_START_MS = 2 * 60 * 1000;
const POSITION_FRESH_MS = 3 * 60 * 1000;
const riderPositions = new Map();
const nearbyHeadStarts = new Map();

function rememberRiderPosition(riderId, query) {
  const lat = Number(query?.lat);
  const lng = Number(query?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inServiceArea(lat, lng)) return null;
  const position = { lat, lng, at: Date.now() };
  riderPositions.set(riderId, position);
  return position;
}

function knownRiderPosition(riderId) {
  const position = riderPositions.get(riderId);
  return position && Date.now() - position.at < POSITION_FRESH_MS ? position : null;
}

function kmToJobStart(position, delivery) {
  const lat = Number(delivery.pickup_lat);
  const lng = Number(delivery.pickup_lng);
  if (!position || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return haversineKm(position.lat, position.lng, lat, lng);
}

function ridersNearJob(riderIds, delivery) {
  return riderIds.filter((id) => {
    const km = kmToJobStart(knownRiderPosition(id), delivery);
    return km !== null && km <= NEARBY_KM;
  });
}

// False while nearby riders have the job to themselves and this rider isn't one.
function riderInLineFor(riderId, delivery) {
  const headStart = nearbyHeadStarts.get(delivery.id);
  if (!headStart) return true;
  if (Date.now() >= headStart.until) {
    nearbyHeadStarts.delete(delivery.id);
    return true;
  }
  return headStart.riderIds.has(riderId);
}

function riderCanTake(riderProfile, delivery) {
  // Riders never get (or deliver) their own orders.
  if (delivery.customer_id && delivery.customer_id === riderProfile.id) return false;
  // Scheduled jobs wait until shortly before their window.
  if (!isReleasedToRiders(delivery)) return false;
  // With the check on, shopping (holding the customer's money) needs the full check;
  // once the full check is required for everyone, every job does.
  if (needsVerifiedIdentity(riderProfile, delivery)) return false;
  if (needsCheckedBank(riderProfile, delivery)) return false;
  if (heldForHigherLevel(riderProfile, delivery)) return false;
  if (needsPetRider(riderProfile, delivery)) return false;
  return vehicleCanTake(riderProfile.vehicle_type, deliveryDistanceKm(delivery), delivery.package_type);
}

/*
 * =========================================================
 * NOTIFICATIONS
 * =========================================================
 */
const RIDER_APP_URL = `${SITE_URL}/rider/`;
const ADMIN_ORDERS_URL = `${SITE_URL}/admin/#/orders`;
const ADMIN_MONEY_URL = `${SITE_URL}/admin/#/money`;

// Tapping a notification opens what it is about: the customer's live order
// (or its details once finished), the rider's job, the admin's order.
function customerOrderUrl(deliveryId) {
  return `${SITE_URL}/app/#/track/${deliveryId}`;
}

function riderJobUrl(deliveryId) {
  return `${RIDER_APP_URL}#/jobs/${deliveryId}`;
}

function adminOrderUrl(deliveryId) {
  return `${SITE_URL}/admin/#/orders/${deliveryId}`;
}

// Admin links that open the exact rider card, customer card or activity line.
function adminRiderUrl(riderId) {
  return `${SITE_URL}/admin/#/riders/${riderId}`;
}

function adminActivityUrl(row) {
  if (row.kind === "bank_changed" && row.user_id) {
    return `${SITE_URL}/admin/#/money/banks/${row.user_role === "rider" ? "rider" : "customer"}-${row.user_id}`;
  }
  if (row.kind === "signed_up" && row.user_role === "customer" && row.user_id) {
    return `${SITE_URL}/admin/#/customers/${row.user_id}`;
  }
  return `${SITE_URL}/admin/#/activity/changes/${row.id}`;
}

// The area of an address, for places where the full address shouldn't show:
// "No 8 Igbile Street, Mende, Maryland, Lagos" → "Maryland".
function areaOf(address) {
  const parts = String(address || "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !/^(lagos( state)?|nigeria|\d{5,6})$/i.test(part) && !/\blagos state\b/i.test(part));
  if (parts.length < 2) return "Lagos";
  const raw = parts[parts.length - 1].replace(/\s+\d{5,6}$/, "");
  const area = raw === raw.toLowerCase() ? raw.replace(/\b\w/g, (c) => c.toUpperCase()) : raw;
  return area.length > 30 ? `${area.slice(0, 29)}…` : area;
}

function shortPlace(address) {
  const first = String(address || "").split(",")[0].trim();
  return first.length > 40 ? `${first.slice(0, 39)}…` : first || "pickup";
}

function nairaText(amount) {
  return `₦${Math.round(Number(amount) || 0).toLocaleString("en-NG")}`;
}

// A new job is ready for riders: a parcel was booked or an errand was paid.
// Scheduled parcels: tell riders when the window is about to open.
async function releaseScheduledDeliveries() {
  if (!supabase) return;
  try {
    const releaseBy = new Date(Date.now() + RELEASE_BEFORE_MS).toISOString();
    const { data, error } = await supabase
      .from("deliveries")
      .update({ riders_notified_at: new Date().toISOString() })
      .eq("status", "searching")
      .is("riders_notified_at", null)
      .not("scheduled_start", "is", null)
      .lte("scheduled_start", releaseBy)
      .select("id");
    if (error) throw error;
    for (const row of data || []) announceNewOrder(row.id);

    // Booked jobs about to open: remind their rider.
    const { data: due, error: dueError } = await supabase
      .from("deliveries")
      .update({ riders_notified_at: new Date().toISOString() })
      .eq("status", "booked")
      .is("riders_notified_at", null)
      .lte("scheduled_start", releaseBy)
      .select("id, rider_id, pickup_address, scheduled_start, scheduled_end, delivery_type");
    if (dueError) throw dueError;
    for (const job of due || []) {
      alertRiders([job.rider_id], {
        title: "Your booked job starts soon ⏰",
        body: `Pickup at ${shortPlace(job.pickup_address)}, ${describeSchedule(job.delivery_type, job.scheduled_start, job.scheduled_end)}. Open HOKADA and tap Start job.`,
        url: riderJobUrl(job.id),
        tag: `booked-${job.id}`,
      });
    }

    await releaseNoShows();
  } catch (error) {
    console.error("Could not release scheduled deliveries:", error.message);
  }
}

// A booked rider who hasn't started an hour into the window loses the job:
// it goes back to all riders, and the rider gets a strike.
async function releaseNoShows() {
  const cutoff = new Date(Date.now() - NO_SHOW_AFTER_MS).toISOString();
  const { data: late, error } = await supabase
    .from("deliveries")
    .select("id, rider_id, customer_id, status, scheduled_start")
    .eq("status", "booked")
    .lte("scheduled_start", cutoff);
  if (error) throw error;
  for (const job of late || []) {
    if (!isNoShow(job)) continue;
    const released = await releaseBooking(job, { strike: true });
    if (!released) continue;
    alertRiders([job.rider_id], {
      title: "Booked job given to another rider",
      body: "You didn't start your booked job within an hour of its time, so it went back to other riders.",
      url: riderJobUrl(job.id),
      tag: `booked-${job.id}`,
    });
    alertCustomer(job.customer_id, {
      title: "Finding you a new rider",
      body: "Your booked rider didn't show up, so we're finding another rider for your delivery now.",
      url: customerOrderUrl(job.id),
      tag: `order-${job.id}`,
    });
  }
}

// Put a booked job back to all riders (rider dropped it, or no-show).
async function releaseBooking(job, { strike }) {
  const released = isReleasedToRiders(job);
  const { data, error } = await supabase
    .from("deliveries")
    .update({
      status: "searching",
      rider_id: null,
      rider_name: null,
      // Already inside its window: announce now; otherwise at release time.
      riders_notified_at: released ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", job.id)
    .eq("status", "booked")
    .eq("rider_id", job.rider_id)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  if (strike) await addBookingStrike(job.rider_id);
  if (released) announceNewOrder(job.id);
  return true;
}

async function addBookingStrike(riderId) {
  const { data, error } = await supabase
    .from("rider_profiles")
    .select("booking_strikes, full_name")
    .eq("id", riderId)
    .maybeSingle();
  if (error || !data) return;
  const strikes = Number(data.booking_strikes || 0) + 1;
  await supabase.from("rider_profiles").update({ booking_strikes: strikes }).eq("id", riderId);
  if (strikes >= 2) {
    push.toAdmins({
      title: "Rider keeps dropping bookings ⚠️",
      body: `${data.full_name || "A rider"} now has ${strikes} late drops or no-shows on booked jobs.`,
      url: adminRiderUrl(riderId),
      tag: `strikes-${riderId}`,
    });
  }
}
everyMs(releaseScheduledDeliveries, 2 * 60 * 1000);

// Paid orders nobody took are cancelled and refunded in full to Hokada
// Change: instant orders 60 minutes after payment (admins are alerted at 30),
// scheduled ones when their time window ends. Orders never paid are closed
// after 2 hours.
const NO_RIDER_REFUND_MS = 60 * 60 * 1000;
const UNPAID_EXPIRY_MS = 2 * 60 * 60 * 1000;
// Find the rider first: the customer has this long to pay once a rider
// accepts (longer if a card checkout is open), and an unpaid order nobody
// accepts closes after NO_RIDER_UNPAID_MS. Nobody is charged either way.
const HOLD_FOR_PAYMENT_MS = 10 * 60 * 1000;
const HOLD_CHECKOUT_GRACE_MS = 10 * 60 * 1000;
const NO_RIDER_UNPAID_MS = 30 * 60 * 1000;
const ABANDONED_CHECKOUT_MS = 60 * 60 * 1000;
const SWEEP_COLUMNS =
  "id, customer_id, rider_id, status, delivery_kind, delivery_fee, goods_budget, service_fee, payment_status, payment_provider, payment_reference, payment_amount_kobo, paid_at, wallet_paid_kobo, refund_status, pickup_address, scheduled_start, scheduled_end";

// Find the rider first: close what wasn't paid in time. Nothing was charged.
async function closeUnpaidOrders(now) {
  // A rider accepted but the customer didn't pay in time.
  const { data: held, error: heldError } = await supabase
    .from("deliveries")
    .select("id")
    .eq("status", "awaiting_payment")
    .not("rider_id", "is", null)
    .in("payment_status", ["unpaid", "pending"])
    .lt("rider_found_at", new Date(now - HOLD_FOR_PAYMENT_MS).toISOString())
    .limit(20);
  if (heldError) throw heldError;
  for (const { id } of held || []) {
    try {
      const order = await getDelivery(id);
      if (!order || order.status !== "awaiting_payment" || !order.rider_id) continue;
      if (order.payment_status === "pending") {
        // A card checkout is open: give it a little longer, then ask Paystack.
        if (now - Date.parse(order.rider_found_at) < HOLD_FOR_PAYMENT_MS + HOLD_CHECKOUT_GRACE_MS) continue;
        const released = await releaseUnfinishedCheckout(order);
        if (!released.ok) continue;
      }
      const { data: closed, error } = await supabase
        .from("deliveries")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "awaiting_payment")
        .eq("rider_id", order.rider_id)
        .eq("payment_status", "unpaid")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!closed) continue;
      await rewards.releaseForDeliveries([id]).catch(() => null);
      alertRiders([order.rider_id], {
        title: "Job closed",
        body: "The customer didn't pay in time, so this job is closed. You're free for the next one.",
        url: riderJobUrl(id),
        tag: `job-${id}`,
      });
      alertCustomer(order.customer_id, {
        title: "Order closed",
        body: "Your rider waited 10 minutes but the order wasn't paid, so we closed it. You haven't been charged. Book again any time.",
        url: customerOrderUrl(id),
        tag: `order-${id}`,
      });
    } catch (holdError) {
      console.error(`Could not close unpaid held order ${id}:`, holdError.message);
    }
  }

  // Nobody accepted: close it so the customer isn't left waiting.
  const { data: unclaimed, error: unclaimedError } = await supabase
    .from("deliveries")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("status", "searching")
    .eq("payment_status", "unpaid")
    .is("rider_id", null)
    .is("scheduled_start", null)
    .lt("riders_notified_at", new Date(now - NO_RIDER_UNPAID_MS).toISOString())
    .select("id, customer_id, delivery_kind");
  if (unclaimedError) throw unclaimedError;
  if ((unclaimed || []).length > 0) {
    await rewards.releaseForDeliveries(unclaimed.map((order) => order.id)).catch(() => null);
  }
  for (const order of unclaimed || []) {
    alertCustomer(order.customer_id, {
      title: "No rider free right now",
      body: `Sorry, no rider could take your ${order.delivery_kind === "errand" ? "shopping" : "delivery"} in time. You haven't been charged. Please try again a bit later.`,
      url: customerOrderUrl(order.id),
      tag: `order-${order.id}`,
    });
  }
}

async function sweepStaleOrders() {
  if (!supabase) return;
  try {
    const now = Date.now();
    const { data: waiting, error } = await supabase
      .from("deliveries")
      .select(SWEEP_COLUMNS)
      .eq("status", "searching")
      .eq("payment_status", "paid")
      .is("rider_id", null)
      .is("refund_status", null)
      .limit(50);
    if (error) throw error;
    for (const order of waiting || []) {
      const giveUpAt = order.scheduled_end
        ? Date.parse(order.scheduled_end)
        : Date.parse(order.paid_at) + NO_RIDER_REFUND_MS;
      if (!(giveUpAt <= now)) continue;
      await cancelPaidOrder(order, null, { reason: "no_rider" }).catch((cancelError) =>
        console.error(`Could not auto-cancel order ${order.id}:`, cancelError.message)
      );
    }

    const { error: expiryError } = await supabase
      .from("deliveries")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("status", "awaiting_payment")
      .eq("payment_status", "unpaid")
      .is("rider_id", null)
      .lt("created_at", new Date(now - UNPAID_EXPIRY_MS).toISOString());
    if (expiryError) throw expiryError;

    // Checkouts the customer opened on Paystack and then walked away from.
    // After an hour ask Paystack; if no money came in, close the order so it
    // stops showing as "payment pending" (a very late payment is refunded by
    // the webhook, as with any cancelled order).
    const { data: abandoned, error: abandonedError } = await supabase
      .from("deliveries")
      .select("id")
      .eq("status", "awaiting_payment")
      .eq("payment_status", "pending")
      .is("rider_id", null)
      .lt("created_at", new Date(now - ABANDONED_CHECKOUT_MS).toISOString())
      .limit(20);
    if (abandonedError) throw abandonedError;
    for (const { id } of abandoned || []) {
      try {
        const order = await getDelivery(id);
        if (!order) continue;
        const released = await releaseUnfinishedCheckout(order);
        if (!released.ok) continue;
        await supabase
          .from("deliveries")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("status", "awaiting_payment")
          .eq("payment_status", "unpaid");
      } catch (abandonError) {
        console.error(`Could not close abandoned checkout ${id}:`, abandonError.message);
      }
    }
  } catch (error) {
    console.error("Order sweep failed:", error.message);
  }
  // The bell keeps two months of notifications.
  await supabase
    .from("notifications")
    .delete()
    .lt("created_at", new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString())
    .then(({ error }) => error && console.error("Could not tidy notifications:", error.message));
  try {
    await rewards.sweep();
    await remindUnfinishedRiders();
    await sendAppInviteEmails();
  } catch (error) {
    console.error("Rewards sweep failed:", error.message);
  }
}
everyMs(sweepStaleOrders, 5 * 60 * 1000);
// Unpaid orders are checked every minute, so a 10-minute hold ends on time.
everyMs(() => {
  if (!supabase) return;
  closeUnpaidOrders(Date.now()).catch((error) => console.error("Unpaid order check failed:", error.message));
}, 60 * 1000);

// A paid order nobody has accepted after 5 minutes: tell approved riders who
// are offline (and whose vehicle suits the job) to go online. Once per order.
// Instant orders don't wake riders between 10pm and 6am Lagos time.
// Offline riders hear about a waiting job about a minute after online riders.
const OFFLINE_NUDGE_AFTER_MS = 60 * 1000;

function isLagosQuietHours(now = Date.now()) {
  const hour = new Date(now + 60 * 60 * 1000).getUTCHours(); // Lagos is UTC+1
  return hour >= 22 || hour < 6;
}

async function nudgeOfflineRiders() {
  if (!supabase || !push.enabled) return;
  try {
    const now = Date.now();
    const { data: waiting, error } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT + ", paid_at, riders_notified_at")
      .eq("status", "searching")
      .in("payment_status", ["paid", "unpaid"])
      .is("rider_id", null)
      .is("offline_nudged_at", null)
      .not("riders_notified_at", "is", null)
      .limit(20);
    if (error) throw error;

    const due = (waiting || []).filter((order) => {
      const since = Math.max(Date.parse(order.paid_at) || 0, Date.parse(order.riders_notified_at) || 0);
      if (now - since < OFFLINE_NUDGE_AFTER_MS) return false;
      return Boolean(order.scheduled_start) || !isLagosQuietHours(now);
    });
    if (due.length === 0) return;

    await refreshSettings();
    const { data: riders, error: ridersError } = await supabase
      .from("rider_profiles")
      .select(RIDER_PROFILE_COLUMNS)
      .eq("approval_status", "approved")
      .eq("is_online", false);
    if (ridersError) throw ridersError;

    for (const order of due) {
      // Claim it first so two server instances never both send it.
      const { data: claimed, error: claimError } = await supabase
        .from("deliveries")
        .update({ offline_nudged_at: new Date().toISOString() })
        .eq("id", order.id)
        .is("offline_nudged_at", null)
        .select("id")
        .maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) continue;

      const { data: declined } = await supabase
        .from("rider_declined_deliveries")
        .select("rider_id")
        .eq("delivery_id", order.id);
      const declinedIds = new Set((declined || []).map((row) => row.rider_id));
      const riderIds = (await withJobsTaken(riders))
        .filter((rider) => !declinedIds.has(rider.id) && riderCanTake(rider, order))
        .map((rider) => rider.id);
      if (riderIds.length === 0) continue;

      const errand = order.delivery_kind === "errand";
      push.toRiders(riderIds, {
        title: errand ? "🛒 Shopping job waiting" : "🛵 Delivery waiting",
        body: `${shortPlace(order.pickup_address)} → ${shortPlace(order.dropoff_address)} · you earn about ${nairaText(Number(order.delivery_fee) * riderShareOf(order))}. Go online to accept it.`,
        url: riderJobUrl(order.id),
        tag: `job-${order.id}`,
      });
    }
  } catch (error) {
    console.error("Offline rider alert failed:", error.message);
  }
}
everyMs(nudgeOfflineRiders, 30 * 1000);

// The rider app checks in every few seconds while it's open: remember when
// (at most every 2 minutes, to keep writes low).
function touchRiderSeen(profile) {
  const last = profile?.last_seen_at ? Date.parse(profile.last_seen_at) : 0;
  if (Date.now() - last < 2 * 60 * 1000) return;
  supabase
    .from("rider_profiles")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", profile.id)
    .then(({ error }) => {
      if (error) console.error("Could not save rider last seen:", error.message);
    });
}

function seenLabel(value, now = Date.now()) {
  const at = value ? Date.parse(value) : 0;
  if (!at) return "not seen yet";
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 2) return "in the app now";
  if (minutes < 60) return `seen ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `seen ${hours}h ago` : `seen ${Math.round(hours / 24)}d ago`;
}

// A job nobody has taken: a louder reminder to riders after 5 minutes, and
// at 10 minutes HOKADA admins are told who to phone before the order closes.
const RIDER_REMINDER_AFTER_MS = 5 * 60 * 1000;
const ADMIN_NO_RIDER_AFTER_MS = 10 * 60 * 1000;

async function followUpWaitingJobs() {
  if (!supabase || !push.enabled) return;
  try {
    const now = Date.now();
    const { data: waiting, error } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT + ", paid_at, riders_notified_at, rider_reminded_at, admin_no_rider_at")
      .eq("status", "searching")
      .in("payment_status", ["paid", "unpaid"])
      .is("rider_id", null)
      .not("riders_notified_at", "is", null)
      .or("rider_reminded_at.is.null,admin_no_rider_at.is.null")
      .limit(20);
    if (error) throw error;
    if (!waiting?.length) return;

    await refreshSettings();
    const { data: riders, error: ridersError } = await supabase
      .from("rider_profiles")
      .select(RIDER_PROFILE_COLUMNS)
      .eq("approval_status", "approved");
    if (ridersError) throw ridersError;
    const ready = await withJobsTaken(riders || []);

    for (const order of waiting) {
      const since = Math.max(Date.parse(order.paid_at) || 0, Date.parse(order.riders_notified_at) || 0);
      const waited = now - since;
      const { data: declined } = await supabase
        .from("rider_declined_deliveries")
        .select("rider_id")
        .eq("delivery_id", order.id);
      const declinedIds = new Set((declined || []).map((row) => row.rider_id));
      const able = ready.filter((rider) => !declinedIds.has(rider.id) && riderCanTake(rider, order));
      const errand = order.delivery_kind === "errand";
      const route = `${shortPlace(order.pickup_address)} → ${shortPlace(order.dropoff_address)}`;

      if (
        !order.rider_reminded_at &&
        waited >= RIDER_REMINDER_AFTER_MS &&
        (Boolean(order.scheduled_start) || !isLagosQuietHours(now))
      ) {
        const { data: claimed, error: claimError } = await supabase
          .from("deliveries")
          .update({ rider_reminded_at: new Date().toISOString() })
          .eq("id", order.id)
          .is("rider_reminded_at", null)
          .select("id")
          .maybeSingle();
        if (claimError) throw claimError;
        if (claimed && able.length > 0) {
          push.toRiders(able.map((rider) => rider.id), {
            title: errand ? "⏰ Shopping job still waiting" : "⏰ Delivery still waiting",
            body: `${route} · you earn about ${nairaText(Number(order.delivery_fee) * riderShareOf(order))}. Nobody has taken it yet. Tap to accept before it closes.`,
            url: riderJobUrl(order.id),
            tag: `job-${order.id}`,
          });
        }
      }

      if (!order.admin_no_rider_at && waited >= ADMIN_NO_RIDER_AFTER_MS) {
        const { data: claimed, error: claimError } = await supabase
          .from("deliveries")
          .update({ admin_no_rider_at: new Date().toISOString() })
          .eq("id", order.id)
          .is("admin_no_rider_at", null)
          .select("id")
          .maybeSingle();
        if (claimError) throw claimError;
        if (!claimed) continue;
        const list = [...able]
          .sort((a, b) => Number(b.is_online) - Number(a.is_online) || (Date.parse(b.last_seen_at || 0) || 0) - (Date.parse(a.last_seen_at || 0) || 0))
          .slice(0, 4)
          .map((rider) => `${rider.full_name || "Rider"} (${rider.is_online ? "online" : "offline"}, ${seenLabel(rider.last_seen_at, now)})`);
        push.toAdmins({
          title: `No rider yet ⏳ ${Math.round(waited / 60000)} min`,
          body: `${order.customer_name || "A customer"} · ${route} · ${nairaText(paymentAmountNaira(order))}. ${
            list.length ? `Call: ${list.join(", ")}.` : "No rider can take it right now."
          }`,
          url: adminOrderUrl(order.id),
          tag: `no-rider-${order.id}`,
        });
      }
    }
  } catch (error) {
    console.error("Waiting job follow-up failed:", error.message);
  }
}
everyMs(followUpWaitingJobs, 30 * 1000);

// "Online" riders who haven't opened the app for 2 hours aren't really
// there: switch them offline so online counts are true. Riders on a job stay.
const AWAY_OFFLINE_AFTER_MS = 2 * 60 * 60 * 1000;

async function switchOffAwayRiders() {
  if (!supabase) return;
  try {
    const cutoff = new Date(Date.now() - AWAY_OFFLINE_AFTER_MS).toISOString();
    const { data: away, error } = await supabase
      .from("rider_profiles")
      .select("id")
      .eq("is_online", true)
      .lt("last_seen_at", cutoff)
      .limit(50);
    if (error) throw error;
    if (!away?.length) return;
    const { data: busy, error: busyError } = await supabase
      .from("deliveries")
      .select("rider_id")
      .in("rider_id", away.map((rider) => rider.id))
      .in("status", RIDER_ACTIVE_STATUSES);
    if (busyError) throw busyError;
    const busyIds = new Set((busy || []).map((row) => row.rider_id));
    for (const { id } of away) {
      if (busyIds.has(id)) continue;
      const { data: switched, error: switchError } = await supabase
        .from("rider_profiles")
        .update({ is_online: false, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("is_online", true)
        .lt("last_seen_at", cutoff)
        .select("id")
        .maybeSingle();
      if (switchError) throw switchError;
      if (!switched) continue;
      push.toRiders([id], {
        title: "You were set offline",
        body: "You haven't opened HOKADA Rider for 2 hours. Open it and go online when you're ready for jobs.",
        url: `${RIDER_APP_URL}#/jobs`,
        tag: "away-offline",
      });
    }
  } catch (error) {
    console.error("Could not switch off away riders:", error.message);
  }
}
everyMs(switchOffAwayRiders, 5 * 60 * 1000);
afterMs(releaseScheduledDeliveries, 15 * 1000);

// Email every approved rider (online or not) that a job is waiting, so
// offline riders go online. At most one email an hour per rider, so a busy
// spell doesn't flood their inbox (and stays inside Brevo's daily limit).
const JOB_EMAIL_GAP_MS = 60 * 60 * 1000;
const lastJobEmail = new Map();

async function emailRidersAboutJob(delivery, route, errand) {
  if (!emails.enabled) return;
  try {
    const { data: riders, error } = await supabase.from("rider_profiles").select("id, full_name").eq("approval_status", "approved");
    if (error) throw error;
    const due = riders.filter((rider) => Date.now() - (lastJobEmail.get(rider.id) || 0) >= JOB_EMAIL_GAP_MS);
    if (!due.length) return;
    const users = new Map((await listAllAuthUsers()).map((user) => [user.id, user]));
    // The same "you earn about" figure as the job notification.
    const earn = Number(delivery.delivery_fee) * riderShareOf(delivery);
    for (const rider of due) {
      const user = users.get(rider.id);
      if (!user?.email || !user.email_confirmed_at) continue;
      lastJobEmail.set(rider.id, Date.now());
      const name = firstName(user) || String(rider.full_name || "").split(/\s+/)[0];
      await emails.sendTo(
        user.email,
        riderJobWaitingEmail({
          name,
          fromArea: areaOf(delivery.pickup_address),
          toArea: areaOf(delivery.dropoff_address),
          errand,
          earn: earn > 0 ? nairaText(earn) : "",
        })
      );
    }
  } catch (error) {
    console.error("Could not email riders about a job:", error.message);
  }
}

async function announceNewOrder(deliveryId) {
  if (!push.enabled) return;
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select(`${DELIVERY_SELECT}, discount_kobo`)
      .eq("id", deliveryId)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return;

    const errand = delivery.delivery_kind === "errand";
    const route = `${shortPlace(delivery.pickup_address)} → ${shortPlace(delivery.dropoff_address)}`;
    const total = paymentAmountNaira(delivery);
    const paid = delivery.payment_status === "paid";

    push.toAdmins({
      title: errand ? "New shopping order 🛒" : "New delivery order 📦",
      body: `${delivery.customer_name || "A customer"} · ${route} · ${nairaText(total)} ${paid ? "paid" : "· finding a rider, pays when one accepts"}`,
      url: adminOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
    // Unpaid (find the rider first): the customer is watching the
    // "Finding your rider" screen, so no message yet.
    if (delivery.customer_id && paid) {
      const later = delivery.scheduled_start && Date.parse(delivery.scheduled_start) > Date.now() + 60 * 60 * 1000;
      push.toCustomer(delivery.customer_id, {
        title: "Payment received ✅",
        body: later
          ? `Your ${errand ? "shopping" : "delivery"} is booked. We'll find a rider before your time.`
          : `We're finding you a rider now for your ${errand ? "shopping" : "delivery"}.`,
        url: customerOrderUrl(delivery.id),
        tag: `order-${delivery.id}`,
      });
    }

    void emailRidersAboutJob(delivery, route, errand);

    await refreshSettings();
    const { data: riders, error: ridersError } = await supabase
      .from("rider_profiles")
      .select(RIDER_PROFILE_COLUMNS)
      .eq("approval_status", "approved")
      .eq("is_online", true);
    if (ridersError) throw ridersError;

    const able = (await withJobsTaken(riders)).filter((rider) => riderCanTake(rider, delivery));
    // Big shopping: riders whose level fits hear first; the rest after a head start.
    const fitting = able.filter((rider) => !aboveRiderLevel(rider, delivery)).map((rider) => rider.id);
    const later = able.filter((rider) => aboveRiderLevel(rider, delivery)).map((rider) => rider.id);
    const levelGated = fitting.length > 0 && later.length > 0;
    const riderIds = levelGated ? fitting : able.map((rider) => rider.id);
    const alert = {
      title: errand ? "New shopping job 🛒" : isPet(delivery.package_type) ? "New pet delivery 🐾" : "New delivery job 📦",
      body: `${route} · you earn about ${nairaText(Number(delivery.delivery_fee) * riderShareOf(delivery))}`,
      url: riderJobUrl(delivery.id),
      tag: `job-${delivery.id}`,
    };
    if (levelGated) {
      levelHeadStarts.set(delivery.id, Date.now() + LEVEL_HEAD_START_MS);
      setTimeout(() => {
        levelHeadStarts.delete(delivery.id);
        void alertRestIfStillOpen(delivery.id, later, alert, false);
      }, LEVEL_HEAD_START_MS).unref();
    }
    const nearby = ridersNearJob(riderIds, delivery);
    if (nearby.length === 0) {
      push.toRiders(riderIds, alert);
      return;
    }
    nearbyHeadStarts.set(delivery.id, { riderIds: new Set(nearby), until: Date.now() + NEARBY_HEAD_START_MS });
    push.toRiders(nearby, { ...alert, title: errand ? "Shopping job near you 🛒" : "Delivery job near you 📦" });
    setTimeout(() => {
      void alertRestIfStillOpen(delivery.id, riderIds.filter((id) => !nearby.includes(id)), alert);
    }, NEARBY_HEAD_START_MS).unref();
  } catch (error) {
    console.error("Could not announce new order:", error.message);
  }
}

// Nobody nearby took it in time: now every rider who can take it hears.
async function alertRestIfStillOpen(deliveryId, riderIds, alert, endsNearbyHeadStart = true) {
  if (endsNearbyHeadStart) nearbyHeadStarts.delete(deliveryId);
  if (riderIds.length === 0) return;
  try {
    const { data, error } = await supabase
      .from("deliveries")
      .select("id")
      .eq("id", deliveryId)
      .is("rider_id", null)
      .in("status", RIDER_AVAILABLE_STATUSES)
      .maybeSingle();
    if (error) throw error;
    if (data) push.toRiders(riderIds, alert);
  } catch (error) {
    console.error("Could not alert more riders:", error.message);
  }
}

// Tell the customer what just happened to their order.
function customerStatusMessage(delivery) {
  const errand = delivery.delivery_kind === "errand";
  const rider = delivery.rider_name || "Your rider";
  switch (delivery.status) {
    case "booked":
      return {
        title: "Rider booked 📅",
        body: `${rider} will do your delivery ${describeSchedule(delivery.delivery_type, delivery.scheduled_start, delivery.scheduled_end).replace(/^(\w)/, (c) => c.toLowerCase())}.`,
      };
    case "accepted":
      return errand
        ? { title: "Rider found 🛒", body: `${rider} accepted your shopping and will head to the shop.` }
        : { title: "Rider found 🏍️", body: `${rider} accepted your delivery and is heading to pickup.` };
    case "arrived":
      return errand
        ? { title: "Rider is at the shop", body: `${rider} is shopping for you now. Check the chat for questions.` }
        : { title: "Rider is at pickup", body: `${rider} has arrived to collect the package.` };
    case "collected":
      return errand
        ? {
            title: "Shopping done ✅",
            body: `${rider} bought your groceries${delivery.goods_spent != null ? ` for ${nairaText(delivery.goods_spent)}` : ""} and is on the way.`,
          }
        : { title: "Package picked up 📦", body: `${rider} has your package and is on the way.` };
    case "arrived_at_dropoff":
      return errand
        ? { title: "Your shopping has arrived 🛍️", body: `${rider} is at the drop-off with your groceries.` }
        : delivery.payment_status === "paid"
          ? { title: "Rider has arrived 📍", body: `${rider} is at the drop-off with your package.` }
          : { title: "Rider has arrived 📍", body: `${rider} is at the drop-off. Pay ${nairaText(delivery.delivery_fee)} to complete the delivery.` };
    case "delivered":
      return errand
        ? {
            title: "Delivered ✅",
            body:
              Number(delivery.refund_amount_kobo) > 0
                ? `${nairaText(Number(delivery.refund_amount_kobo) / 100)} change was added to your Hokada Change. Tap to rate your rider.`
                : "Enjoy your shopping! Tap to rate your rider.",
          }
        : { title: "Delivered ✅", body: "Your package was delivered. Tap to rate your rider." };
    default:
      return null;
  }
}

// HOKADA Admin hears every step of every order (one notification per order,
// updated in place).
const ADMIN_STEP_TEXT = {
  booked: "Rider booked it for later",
  accepted: "Rider accepted",
  in_transit: "Rider heading to pickup",
  arrived: "Rider at the pickup / shop",
  collected: "Picked up",
  going_to_dropoff: "On the way to drop-off",
  arrived_at_dropoff: "Rider at the drop-off",
  delivered: "Delivered ✅",
  cancelled: "Cancelled",
};

function notifyAdminsOfStatus(delivery, extra = "") {
  const step = ADMIN_STEP_TEXT[delivery.status];
  if (!step) return;
  const errand = delivery.delivery_kind === "errand";
  push.toAdmins({
    title: `${errand ? "🛒" : "📦"} ${step}`,
    body: [
      delivery.rider_name ? `Rider: ${delivery.rider_name}` : null,
      delivery.customer_name ? `Customer: ${delivery.customer_name}` : null,
      delivery.pickup_address && delivery.dropoff_address
        ? `${shortPlace(delivery.pickup_address)} → ${shortPlace(delivery.dropoff_address)}`
        : null,
      extra || null,
    ]
      .filter(Boolean)
      .join(" · "),
    url: adminOrderUrl(delivery.id),
    tag: `order-${delivery.id}`,
  });
}

// Urgent customer updates go by email as well as notification, to
// customers with a confirmed email. The same message twice within 10
// minutes is sent once.
const sentCustomerEmails = new Map();

async function emailCustomer(customerId, message, rider = false) {
  if (!emails.enabled || !customerId || !message?.title) return false;
  const key = `${customerId}:${message.tag || ""}:${message.title}`;
  if (Date.now() - (sentCustomerEmails.get(key) || 0) < 10 * 60 * 1000) return false;
  sentCustomerEmails.set(key, Date.now());
  if (sentCustomerEmails.size > 5000) sentCustomerEmails.clear();
  try {
    const { data, error } = await supabase.auth.admin.getUserById(customerId);
    const user = data?.user;
    if (error || !user?.email || !user.email_confirmed_at) return false;
    return await emails.sendTo(user.email, customerUpdateEmail({ name: firstName(user), title: message.title, body: message.body, url: message.url, rider }));
  } catch (error) {
    console.error("Could not email the customer:", error.message);
    return false;
  }
}

// Notification + email, for the updates a customer mustn't miss.
function alertCustomer(customerId, message) {
  push.toCustomer(customerId, message);
  void emailCustomer(customerId, message);
}

// Same for riders: the updates about their own jobs, pay and account.
function alertRiders(riderIds, message) {
  push.toRiders(riderIds, message);
  for (const id of riderIds || []) void emailCustomer(id, message, true);
}

// Order steps that are also emailed.
const EMAILED_STEPS = new Set(["booked", "accepted", "arrived_at_dropoff", "delivered"]);

function notifyCustomerOfStatus(delivery) {
  notifyAdminsOfStatus(delivery);
  const message = customerStatusMessage(delivery);
  if (!message || !delivery.customer_id) return;
  // On the way and at the door: remind them of the delivery code.
  if (["collected", "arrived_at_dropoff"].includes(delivery.status) && handover.needsCode(delivery)) {
    message.body = `${message.body} Delivery code: ${handover.code(delivery.id)}. Give it to the rider when you get it.`;
  }
  const full = { ...message, url: customerOrderUrl(delivery.id), tag: `order-${delivery.id}` };
  if (EMAILED_STEPS.has(delivery.status)) alertCustomer(delivery.customer_id, full);
  else push.toCustomer(delivery.customer_id, full);
}

// The rider's own jobs in progress get the booking customer's phone, so they
// can call (same rule as the customer seeing the rider's: only during the trip).
async function addCustomerPhones(deliveries) {
  const ids = [...new Set(deliveries.filter((d) => isChatAvailableStatus(d.status)).map((d) => d.customer_id).filter(Boolean))];
  if (ids.length === 0) return;
  const { data, error } = await supabase.from("customer_profiles").select("id, phone").in("id", ids);
  if (error) {
    console.error("Could not load customer phones for rider:", error.message);
    return;
  }
  const phoneOf = new Map((data || []).map((row) => [row.id, row.phone]));
  for (const delivery of deliveries) {
    delivery.customer_phone = isChatAvailableStatus(delivery.status) ? phoneOf.get(delivery.customer_id) || null : null;
  }
}

app.get("/api/rider/deliveries", requireRider, async (req, res) => {
  try {
    if (req.riderProfile.approval_status !== "approved") {
      return res.status(403).json({ error: "Your rider account is awaiting approval." });
    }
    touchRiderSeen(req.riderProfile);
    await refreshSettings();
    [req.riderProfile] = await withJobsTaken([req.riderProfile]);
    const riderPosition = rememberRiderPosition(req.rider.id, req.query) || knownRiderPosition(req.rider.id);

    const { data: assignedRows, error: assignedError } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT)
      .eq("rider_id", req.rider.id)
      .in("status", RIDER_ACTIVE_STATUSES)
      .order("updated_at", { ascending: false })
      .limit(10);

    if (assignedError) throw assignedError;
    const activeDeliveries = [];
    for (const delivery of assignedRows || []) {
      // A confirmed payment completes the delivery, so it leaves the list.
      if (delivery.payment_status === "pending" && (await recheckPendingPayment(delivery.id))) {
        if (delivery.status !== "awaiting_payment") continue;
        // A held job whose payment just came in: it has started.
        delivery.status = "accepted";
        delivery.payment_status = "paid";
      }
      activeDeliveries.push(delivery);
    }
    await addCustomerPhones(activeDeliveries);
    const activeDelivery = activeDeliveries[0] || null;

    if (activeDelivery && !req.riderProfile.is_online) {
      return res.json({ activeDelivery, activeDeliveries, availableDelivery: null, tripSuggestions: [] });
    }
    if (activeDelivery) {
      // On a scheduled trip: suggest nearby jobs from the same window.
      let tripSuggestions = [];
      if (activeDeliveries.length < MAX_TRIP_JOBS && activeDeliveries.every((d) => d.scheduled_start)) {
        const [{ data: openRows, error: openError }, { data: declined, error: declinedErr }] = await Promise.all([
          supabase
            .from("deliveries")
            .select(DELIVERY_SELECT)
            .is("rider_id", null)
            .in("status", RIDER_AVAILABLE_STATUSES)
            .eq("delivery_type", activeDelivery.delivery_type)
            .eq("scheduled_start", activeDelivery.scheduled_start)
            .limit(40),
          supabase.from("rider_declined_deliveries").select("delivery_id").eq("rider_id", req.rider.id),
        ]);
        if (openError) throw openError;
        if (declinedErr) throw declinedErr;
        await refreshSettings();
        const skip = new Set((declined || []).map((row) => row.delivery_id));
        tripSuggestions = (openRows || [])
          .filter(
            (job) =>
              !skip.has(job.id) &&
              isReleasedToRiders(job) &&
              riderCanTake(req.riderProfile, job) &&
              !tripBlockReason(activeDeliveries, job)
          )
          .map((job) => ({ ...job, km_from_trip: Number(distanceToTrip(activeDeliveries, job).toFixed(1)) }))
          .sort((a, b) => a.km_from_trip - b.km_from_trip)
          .slice(0, 3);
      }
      return res.json({ activeDelivery, activeDeliveries, availableDelivery: null, tripSuggestions });
    }
    if (!req.riderProfile.is_online) {
      return res.json({ activeDelivery: null, activeDeliveries: [], availableDelivery: null, tripSuggestions: [] });
    }

    const { data: declinedRows, error: declinedError } = await supabase
      .from("rider_declined_deliveries")
      .select("delivery_id")
      .eq("rider_id", req.rider.id);

    if (declinedError) throw declinedError;

    const declinedIds = new Set((declinedRows || []).map((row) => row.delivery_id));
    const { data: availableRows, error: availableError } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT)
      .is("rider_id", null)
      .in("status", RIDER_AVAILABLE_STATUSES)
      .order("created_at", { ascending: false })
      .limit(50);

    if (availableError) throw availableError;
    await refreshSettings();
    const oldestParcel = Date.now() - PARCEL_REQUEST_MAX_AGE_MS;
    const open = (availableRows || []).filter(
      (delivery) =>
        !declinedIds.has(delivery.id) &&
        riderCanTake(req.riderProfile, delivery) &&
        riderInLineFor(req.rider.id, delivery) &&
        (delivery.delivery_kind === "errand" ||
          new Date(delivery.scheduled_start || delivery.created_at).getTime() >= oldestParcel)
    );
    // The job that starts nearest the rider comes first; newest when we don't know where they are.
    const withKm = open.map((delivery) => ({ delivery, km: kmToJobStart(riderPosition, delivery) }));
    withKm.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
    // Opened from a notification about a job: that job first, if it's still open to them.
    const preferred = withKm.findIndex(({ delivery }) => delivery.id === req.query.prefer);
    if (preferred > 0) withKm.unshift(...withKm.splice(preferred, 1));
    const availableDelivery = withKm[0]
      ? { ...withKm[0].delivery, km_from_rider: withKm[0].km === null ? null : Number(withKm[0].km.toFixed(1)) }
      : null;

    return res.json({
      activeDelivery: null,
      activeDeliveries: [],
      availableDelivery,
      tripSuggestions: [],
    });
  } catch (error) {
    console.error("Could not load rider deliveries:", error.message);
    return res.status(500).json({ error: "Could not load rider deliveries." });
  }
});


// Riders keep their own name, phone and bike details up to date. The
// vehicle type is not editable here because it decides which jobs they get.
app.post("/api/rider/profile/details", requireRider, async (req, res) => {
  const fullName = cleanText(req.body?.fullName, 150);
  const phone = normalizeNigerianPhone(req.body?.phone);
  const bikeModel = cleanText(req.body?.bikeModel, 80) || null;
  const plateNumber = cleanText(req.body?.plateNumber, 20).toUpperCase() || null;

  if (fullName.length < 2) return res.status(400).json({ error: "Enter your full name." });
  if (!phone) return res.status(400).json({ error: "Enter a valid Nigerian phone number, e.g. 08012345678." });

  try {
    const nameChanged = fullName !== String(req.riderProfile?.full_name || "").trim();
    if (nameChanged && (await riderNameLocked(req.riderProfile))) {
      return res.status(400).json({ error: "To change your name, contact HOKADA support." });
    }
    const { data, error } = await supabase
      .from("rider_profiles")
      .update({
        full_name: nameChanged ? fullName : req.riderProfile.full_name,
        ...(nameChanged ? { name_changed_at: new Date().toISOString() } : {}),
        phone,
        bike_model: bikeModel,
        plate_number: plateNumber,
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.rider.id)
      .select(RIDER_PROFILE_COLUMNS)
      .single();
    if (error) throw error;
    const before = req.riderProfile || {};
    const changes = [
      ["name", before.full_name, data.full_name],
      ["phone", before.phone, data.phone],
      ["bike model", before.bike_model, data.bike_model],
      ["plate number", before.plate_number, data.plate_number],
    ]
      .filter(([, from, to]) => (from || "") !== (to || ""))
      .map(([field, from, to]) => `${field} from "${from || "none"}" to "${to || "none"}"`);
    if (changes.length) {
      logActivity({ userId: data.id, role: "rider", name: data.full_name, kind: "profile_changed", summary: `Changed ${changes.join(", ")}` });
    }
    res.json({ profile: data });
  } catch (error) {
    console.error("Could not save rider details:", error.message);
    res.status(500).json({ error: "Could not save your details." });
  }
});

app.get("/api/rider/profile", requireRider, async (req, res) => {
  try {
    const { riderVerificationRequired } = await refreshSettings();
    const [profile] = await withJobsTaken([req.riderProfile]);
    const kyc = await loadKyc(profile.id);
    // Riders aren't shown their level or shopping limit (Admin only).
    const { rider_level: _level, ...shown } = profile;
    res.json({
      profile: {
        ...shown,
        verification_required: riderVerificationRequired,
        full_check_required: fullCheckRequiredFor(profile),
        name_locked: await riderNameLocked(profile, kyc),
        kyc_status: kyc?.status || null,
        carries_pets: Boolean(settings.petRiders[profile.id]),
        can_carry_pets: vehicleCanTake(profile.vehicle_type, null, "Small pet"),
      },
    });
  } catch (error) {
    console.error("Could not load rider profile:", error.message);
    res.status(500).json({ error: "Could not load your profile." });
  }
});

// Riders choose whether they carry pets.
app.post("/api/rider/pets", requireRider, async (req, res) => {
  const carries = req.body?.carries === true;
  if (carries && !vehicleCanTake(req.riderProfile.vehicle_type, null, "Small pet")) {
    return res.status(400).json({ error: "Pets need a scooter or motorcycle." });
  }
  try {
    await refreshSettings(true);
    const petRiders = { ...settings.petRiders };
    if (carries) petRiders[req.rider.id] = true;
    else delete petRiders[req.rider.id];
    const { error } = await supabase.from("app_settings").upsert({
      key: "pet_riders",
      value: petRiders,
      updated_at: new Date().toISOString(),
      updated_by: req.rider.id,
    });
    if (error) throw error;
    await refreshSettings(true);
    logActivity({
      userId: req.rider.id,
      role: "rider",
      name: req.riderProfile.full_name,
      kind: "pets_setting",
      summary: carries ? "Switched on “I carry pets”" : "Switched off “I carry pets”",
    });
    res.json({ carries_pets: carries });
  } catch (error) {
    console.error("Could not save pet setting:", error.message);
    res.status(500).json({ error: "Could not save. Try again." });
  }
});

app.get("/api/rider/history", requireRider, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("deliveries")
      .select("id, pickup_address, dropoff_address, rider_earnings, updated_at, status")
      .eq("rider_id", req.rider.id)
      .eq("status", "delivered")
      .order("updated_at", { ascending: false })
      .limit(20);

    if (error) throw error;
    return res.json({ deliveries: data || [] });
  } catch (error) {
    console.error("Could not load rider history:", error.message);
    return res.status(500).json({ error: "Could not load delivery history." });
  }
});

app.get("/api/rider/today-stats", requireRider, async (req, res) => {
  const start = req.query.start;
  const startDate = typeof start === "string" ? new Date(start) : null;
  if (!startDate || !Number.isFinite(startDate.getTime())) {
    return res.status(400).json({ error: "A valid start of day is required." });
  }

  try {
    const { data, error } = await supabase
      .from("deliveries")
      .select("rider_earnings, status")
      .eq("rider_id", req.rider.id)
      // Cancelled jobs can carry a cancellation fee paid to the rider.
      .in("status", ["delivered", "cancelled"])
      .gte("updated_at", startDate.toISOString());

    if (error) throw error;
    const rows = data || [];
    const earnings = rows.reduce(
      (total, delivery) => total + Number(delivery.rider_earnings || 0),
      0
    );

    return res.json({ deliveries: rows.filter((row) => row.status === "delivered").length, earnings });
  } catch (error) {
    console.error("Could not load rider stats:", error.message);
    return res.status(500).json({ error: "Could not load today's rider stats." });
  }
});

app.get("/api/rider/deliveries/:deliveryId/messages", chatLimiter, requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is awaiting approval." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error: deliveryError } = await supabase
      .from("deliveries")
      .select("id, status")
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();

    if (deliveryError) throw deliveryError;
    if (!delivery || !isChatAvailableStatus(delivery.status)) {
      return res.status(403).json({ error: "Chat is unavailable for this delivery." });
    }

    const { data: messages, error } = await supabase
      .from("delivery_messages")
      .select("id, delivery_id, sender_id, sender_type, message, created_at")
      .eq("delivery_id", delivery.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;
    return res.json({ messages: (messages || []).reverse() });
  } catch (error) {
    console.error("Could not load rider chat:", error.message);
    return res.status(500).json({ error: "Could not load chat messages." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/messages", chatLimiter, requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is awaiting approval." });
  }
  const message = normalizeChatMessage(req.body?.message);
  if (!message) {
    return res.status(400).json({ error: "Messages must be between 1 and 1,000 characters." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error: deliveryError } = await supabase
      .from("deliveries")
      .select("id, status, customer_id")
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();

    if (deliveryError) throw deliveryError;
    if (!delivery || !isChatAvailableStatus(delivery.status)) {
      return res.status(403).json({ error: "Chat is unavailable for this delivery." });
    }

    const { data, error } = await supabase
      .from("delivery_messages")
      .insert({
        delivery_id: delivery.id,
        sender_id: req.rider.id,
        sender_type: "rider",
        message,
      })
      .select("id, delivery_id, sender_id, sender_type, message, created_at")
      .single();

    if (error) throw error;
    push.toCustomer(delivery.customer_id, {
      title: "New message from your rider 💬",
      body: message.length > 120 ? `${message.slice(0, 119)}…` : message,
      url: customerOrderUrl(delivery.id),
      tag: `chat-${delivery.id}`,
    });
    return res.status(201).json({ message: data });
  } catch (error) {
    console.error("Could not send rider chat message:", error.message);
    return res.status(500).json({ error: "Could not send your message." });
  }
});

app.post("/api/rider/online-status", requireRider, async (req, res) => {
  const { isOnline } = req.body ?? {};
  if (typeof isOnline !== "boolean") {
    return res.status(400).json({ error: "Online status must be true or false." });
  }

  if (isOnline && req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account must be approved before going online." });
  }

  try {
    let update = supabase
      .from("rider_profiles")
      .update({ is_online: isOnline, updated_at: new Date().toISOString(), last_seen_at: new Date().toISOString() })
      .eq("id", req.rider.id);

    if (isOnline) update = update.eq("approval_status", "approved");

    const { data, error } = await update
      .select("id, is_online, approval_status")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(409).json({ error: "Rider approval changed. Refresh and try again." });
    }

    return res.json({ isOnline: data.is_online });
  } catch (error) {
    console.error("Could not update rider online status:", error.message);
    return res.status(500).json({ error: "Could not update your online status." });
  }
});

// While a rider is online (app open), the app sends where they are every few
// minutes. Kept for safety, admin only (riders are told in the app).
app.post("/api/rider/location", riderLocationLimiter, requireRider, async (req, res) => {
  const point = validPoint(req.body);
  if (!point) return res.status(400).json({ error: "Invalid location." });
  if (req.riderProfile.approval_status !== "approved" || !req.riderProfile.is_online) return res.json({ saved: false });
  try {
    const saved = await riderLocations.record(req.rider.id, point);
    return res.json({ saved });
  } catch (error) {
    console.error("Could not save rider location point:", error.message);
    return res.status(500).json({ error: "Could not save your location." });
  }
});

/*
 * Booking scheduled jobs ahead. "booked" = reserved by a rider, not started.
 */
const UPCOMING_SELECT = `${DELIVERY_SELECT}, riders_notified_at`;
const TRIP_COLUMNS =
  "id, status, delivery_kind, delivery_type, scheduled_start, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng";

// The rider's deliveries in progress (one, or a combined scheduled trip).
async function riderActiveTrip(riderId) {
  const { data, error } = await supabase
    .from("deliveries")
    .select(TRIP_COLUMNS)
    .eq("rider_id", riderId)
    .in("status", RIDER_ACTIVE_STATUSES);
  if (error) throw error;
  return data || [];
}

function riderCanBook(riderProfile, delivery) {
  if (!canBookAhead(delivery)) return false;
  if (needsVerifiedIdentity(riderProfile, delivery)) return false;
  if (needsCheckedBank(riderProfile, delivery)) return false;
  if (heldForHigherLevel(riderProfile, delivery)) return false;
  if (needsPetRider(riderProfile, delivery)) return false;
  return vehicleCanTake(riderProfile.vehicle_type, deliveryDistanceKm(delivery), delivery.package_type);
}

app.get("/api/rider/upcoming", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is awaiting approval." });
  }
  try {
    const [mine, open] = await Promise.all([
      supabase
        .from("deliveries")
        .select(UPCOMING_SELECT)
        .eq("rider_id", req.rider.id)
        .eq("status", "booked")
        .order("scheduled_start"),
      supabase
        .from("deliveries")
        .select(UPCOMING_SELECT)
        .is("rider_id", null)
        .eq("status", "searching")
        .gt("scheduled_start", new Date().toISOString())
        .order("scheduled_start")
        .limit(40),
    ]);
    if (mine.error) throw mine.error;
    if (open.error) throw open.error;
    await refreshSettings();
    [req.riderProfile] = await withJobsTaken([req.riderProfile]);
    res.json({
      booked: (mine.data || []).map((job) => ({ ...job, canStart: isReleasedToRiders(job) })),
      open: (open.data || []).filter((job) => riderCanBook(req.riderProfile, job)),
      maxBookings: MAX_BOOKINGS,
    });
  } catch (error) {
    console.error("Could not load upcoming jobs:", error.message);
    res.status(500).json({ error: "Could not load upcoming jobs." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/book", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account must be approved before booking jobs." });
  }
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { count, error: countError } = await supabase
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("rider_id", req.rider.id)
      .eq("status", "booked");
    if (countError) throw countError;
    if ((count || 0) >= MAX_BOOKINGS) {
      return res.status(409).json({ error: `You can book up to ${MAX_BOOKINGS} upcoming jobs at a time.` });
    }

    const { data: job, error: jobError } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT)
      .eq("id", req.params.deliveryId)
      .maybeSingle();
    if (jobError) throw jobError;
    if (!job || job.rider_id || job.status !== "searching") {
      return res.status(409).json({ error: "This job is no longer available." });
    }
    await refreshSettings();
    [req.riderProfile] = await withJobsTaken([req.riderProfile]);
    if (heldForHigherLevel(req.riderProfile, job)) {
      return res.status(403).json({ error: riderLevelMessage(req.riderProfile, job) });
    }
    if (!riderCanBook(req.riderProfile, job)) {
      return res.status(409).json({
        error: canBookAhead(job)
          ? "This job is too far or too large for your vehicle."
          : "This job is open now. Accept it from your jobs screen instead.",
      });
    }

    const riderName = String(req.riderProfile.full_name || "HOKADA Rider").trim().slice(0, 150);
    const { data, error } = await supabase
      .from("deliveries")
      .update({ rider_id: req.rider.id, rider_name: riderName, status: "booked", updated_at: new Date().toISOString() })
      .eq("id", job.id)
      .is("rider_id", null)
      .eq("status", "searching")
      .select(DELIVERY_SELECT)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(409).json({ error: "Another rider just booked this job." });

    notifyCustomerOfStatus(data);
    res.json({ delivery: data });
  } catch (error) {
    console.error("Could not book job:", error.message);
    res.status(500).json({ error: "Could not book this job." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/unbook", requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: job, error } = await supabase
      .from("deliveries")
      .select("id, rider_id, customer_id, status, scheduled_start")
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();
    if (error) throw error;
    if (!job || job.status !== "booked") return res.status(409).json({ error: "This booking can't be dropped now." });

    const late = isLateDrop(job);
    const released = await releaseBooking(job, { strike: late });
    if (!released) return res.status(409).json({ error: "This booking changed. Refresh and try again." });
    alertCustomer(job.customer_id, {
      title: "Finding you a new rider",
      body: "Your booked rider can't make it, so we're finding another rider for your delivery.",
      url: customerOrderUrl(job.id),
      tag: `order-${job.id}`,
    });
    res.json({ dropped: true, strike: late });
  } catch (error) {
    console.error("Could not drop booking:", error.message);
    res.status(500).json({ error: "Could not drop this booking." });
  }
});

// The window is about to open: the booked rider starts the job.
app.post("/api/rider/deliveries/:deliveryId/start", requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: job, error } = await supabase
      .from("deliveries")
      .select(TRIP_COLUMNS)
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();
    if (error) throw error;
    if (!job || job.status !== "booked") return res.status(409).json({ error: "This booking is no longer yours." });
    if (!isReleasedToRiders(job)) {
      return res.status(409).json({ error: "You can start this job 30 minutes before its time window." });
    }
    const tripBlock = tripBlockReason(await riderActiveTrip(req.rider.id), job);
    if (tripBlock) return res.status(409).json({ error: tripBlock });

    const { data, error: updateError } = await supabase
      .from("deliveries")
      .update({ status: "accepted", updated_at: new Date().toISOString() })
      .eq("id", job.id)
      .eq("rider_id", req.rider.id)
      .eq("status", "booked")
      .select(DELIVERY_SELECT)
      .maybeSingle();
    if (updateError?.code === "23505") {
      return res.status(409).json({ error: "Finish your current delivery first, then start this one." });
    }
    if (updateError) throw updateError;
    if (!data) return res.status(409).json({ error: "This booking changed. Refresh and try again." });
    notifyCustomerOfStatus(data);
    res.json({ delivery: data });
  } catch (error) {
    console.error("Could not start booked job:", error.message);
    res.status(500).json({ error: "Could not start this job." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/accept", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account must be approved before accepting deliveries." });
  }
  if (!req.riderProfile.is_online) {
    return res.status(409).json({ error: "Go online before accepting a delivery." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: offered, error: offeredError } = await supabase
      .from("deliveries")
      .select(TRIP_COLUMNS + ", package_type, distance_km, goods_budget, customer_id, payment_status")
      .eq("id", req.params.deliveryId)
      .maybeSingle();
    if (offeredError) throw offeredError;
    if (!offered) return res.status(404).json({ error: "This delivery no longer exists." });
    if (offered.customer_id === req.rider.id) {
      return res.status(409).json({ error: "This is your own order. Another rider will deliver it." });
    }

    // Riders can combine nearby scheduled jobs from the same window into
    // one trip; anything else waits until the current delivery is done.
    const tripBlock = tripBlockReason(await riderActiveTrip(req.rider.id), offered);
    if (tripBlock) return res.status(409).json({ error: tripBlock });
    await refreshSettings();
    [req.riderProfile] = await withJobsTaken([req.riderProfile]);
    if (needsVerifiedIdentity(req.riderProfile, offered)) {
      return res.status(403).json({
        error: settings.riderFullCheckRequired
          ? "Add your NIN and ID in Verify to keep getting jobs."
          : trialUsedUp(req.riderProfile)
            ? "HOKADA now needs your NIN and ID. Add them in Verify to keep getting jobs."
            : "Shopping jobs are for riders who've added their NIN and ID. Add them in Verify.",
      });
    }
    if (needsCheckedBank(req.riderProfile, offered)) {
      return res.status(403).json({
        error: "Add your bank account in Earnings to get shopping jobs. HOKADA sends the shopping money there.",
      });
    }
    if (!isReleasedToRiders(offered)) {
      return res.status(409).json({ error: "This is a scheduled delivery. It opens 30 minutes before its time window." });
    }
    if (heldForHigherLevel(req.riderProfile, offered)) {
      return res.status(403).json({ error: riderLevelMessage(req.riderProfile, offered) });
    }
    if (needsPetRider(req.riderProfile, offered)) {
      return res.status(403).json({ error: "Pet jobs are for riders who switch on “I carry pets” in Profile." });
    }
    if (!riderInLineFor(req.rider.id, offered)) {
      return res.status(409).json({ error: "A rider closer to this job gets the first chance. If they don't take it, it opens to you in about 2 minutes." });
    }
    if (!riderCanTake(req.riderProfile, offered)) {
      const vehicle = VEHICLE_TYPES[req.riderProfile.vehicle_type] || VEHICLE_TYPES[DEFAULT_VEHICLE_TYPE];
      return res.status(409).json({
        error: `This job is too far or too large for a ${vehicle.label.toLowerCase()}.`,
      });
    }

    const riderName = String(
      req.riderProfile.full_name || req.rider.user_metadata?.full_name || "HOKADA Rider"
    ).trim().slice(0, 150);
    // Find the rider first: an unpaid order is held for this rider while the
    // customer pays (HOLD_FOR_PAYMENT_MS). It starts when the payment lands.
    const unpaid = offered.payment_status !== "paid";
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("deliveries")
      .update({
        rider_id: req.rider.id,
        rider_name: riderName,
        status: unpaid ? "awaiting_payment" : "accepted",
        ...(unpaid ? { rider_found_at: now } : {}),
        updated_at: now,
      })
      .eq("id", req.params.deliveryId)
      .is("rider_id", null)
      .eq("payment_status", unpaid ? "unpaid" : "paid")
      .in("status", RIDER_AVAILABLE_STATUSES)
      .select(DELIVERY_SELECT)
      .maybeSingle();

    // 23505: the one-active-delivery-per-rider index rejected a concurrent accept.
    if (error?.code === "23505") {
      return res.status(409).json({ error: "Complete your active delivery before accepting another one." });
    }
    if (error) throw error;
    if (!data) {
      return res.status(409).json({ error: "This delivery is no longer available." });
    }

    if (data.status === "awaiting_payment") {
      const errand = data.delivery_kind === "errand";
      alertCustomer(data.customer_id, {
        title: "Rider found! Pay now 🎉",
        body: `${riderName} accepted your ${errand ? "shopping" : "delivery"}. Pay within ${HOLD_FOR_PAYMENT_MS / 60000} minutes and they'll set off.`,
        url: customerOrderUrl(data.id),
        tag: `order-${data.id}`,
      });
      return res.json({ delivery: data });
    }
    notifyCustomerOfStatus(data);
    if (data.delivery_kind === "errand") {
      push.toAdmins({
        title: "Send grocery money 💸",
        body: `${riderName} accepted a shopping order. Send ${nairaText(data.goods_budget)} so they can buy it.`,
        url: adminOrderUrl(data.id),
        tag: `float-${data.id}`,
      });
    }

    return res.json({ delivery: data });
  } catch (error) {
    console.error("Could not accept delivery:", error.message);
    return res.status(500).json({ error: "Could not accept this delivery." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/status", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  const nextStatus = req.body?.status;
  const previousStatusByNext = {
    in_transit: "accepted",
    arrived: "in_transit",
    collected: "arrived",
    going_to_dropoff: "collected",
    arrived_at_dropoff: "going_to_dropoff",
    delivered: "arrived_at_dropoff",
  };
  const expectedStatus = previousStatusByNext[nextStatus];
  if (!expectedStatus) {
    return res.status(400).json({ error: "Invalid delivery status transition." });
  }

  try {
    const { data: current, error: readError } = await supabase
      .from("deliveries")
      .select(DELIVERY_SELECT)
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();

    if (readError) throw readError;
    if (!current) return res.status(404).json({ error: "Assigned delivery not found." });
    if (
      nextStatus === "delivered" &&
      current.status === "delivered" &&
      current.payment_status === "paid"
    ) {
      // Retry is safe: the wallet credit happens at most once per errand.
      if (current.delivery_kind === "errand") await creditErrandChange(current.id);
      return res.json({ delivery: current });
    }
    if (current.status !== expectedStatus) {
      return res.status(409).json({ error: "The delivery has changed. Refresh and try again." });
    }
    if (nextStatus === "delivered" && current.payment_status !== "paid") {
      return res.status(409).json({ error: "Payment must be confirmed before completing this delivery." });
    }
    if (nextStatus === "delivered" && handover.needsCode(current)) {
      const problem = await checkDeliveryCode(current, req.rider.id, req.body?.code);
      if (problem) {
        if (/Too many/.test(problem)) {
          push.toAdmins({
            title: "Wrong delivery codes ⚠️",
            body: `${current.rider_name || "A rider"} typed the wrong code 5 times at ${shortPlace(current.dropoff_address)}. Call the receiver; use Mark delivered if they have it.`,
            url: adminOrderUrl(current.id),
            tag: `order-${current.id}`,
          });
        }
        return res.status(409).json({ error: problem, needsCode: true });
      }
    }
    if (
      current.delivery_kind === "errand" &&
      nextStatus === "collected" &&
      (!current.receipt_path || current.goods_spent == null)
    ) {
      return res.status(409).json({ error: "Upload the shopping receipt before marking the groceries as bought." });
    }

    let update = supabase
      .from("deliveries")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", current.id)
      .eq("rider_id", req.rider.id)
      .eq("status", expectedStatus);

    if (nextStatus === "delivered") update = update.eq("payment_status", "paid");

    const { data, error } = await update
      .select(DELIVERY_SELECT)
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(409).json({ error: "The delivery changed while updating. Refresh and try again." });

    if (data.delivery_kind === "errand" && data.status === "delivered") {
      const changeKobo = await creditErrandChange(data.id);
      if (changeKobo != null) {
        data.refund_status = changeKobo > 0 ? "credited" : "none";
        data.refund_amount_kobo = changeKobo;
      }
    }

    notifyCustomerOfStatus(data);
    return res.json({ delivery: data });
  } catch (error) {
    console.error("Could not update delivery status:", error.message);
    return res.status(500).json({ error: "Could not update delivery status." });
  }
});

// The customer's delivery code and a link the receiver can follow.
app.get("/api/deliveries/:deliveryId/handover", requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, customer_id, status, payment_status, created_at")
      .eq("id", req.params.deliveryId)
      .maybeSingle();
    if (error) throw error;
    if (!delivery || delivery.customer_id !== req.customer.id) return res.status(404).json({ error: "Order not found." });
    const finished = ["delivered", "cancelled"].includes(delivery.status);
    return res.json({
      code: handover.showCode(delivery) ? handover.code(delivery.id) : null,
      // Everything is paid in the app: the receiver should never hand the rider money.
      paid: delivery.payment_status === "paid",
      shareUrl: finished ? null : `${SHARE_PAGE_URL}?t=${handover.shareToken(delivery.id)}`,
    });
  } catch (error) {
    console.error("Could not load delivery code:", error.message);
    return res.status(500).json({ error: "Could not load the delivery code." });
  }
});

// Public: what the receiver sees from a shared link. Only what they need.
const shareLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false });
app.get("/api/share/:token", shareLimiter, async (req, res) => {
  const id = handover.readShareToken(req.params.token);
  if (!id) return res.status(404).json({ error: "This tracking link isn't valid." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, status, delivery_kind, payment_status, dropoff_address, rider_id, rider_name, created_at, updated_at")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "This delivery no longer exists." });
    let rider = null;
    let location = null;
    if (delivery.rider_id) {
      const [profile, live] = await Promise.all([
        supabase.from("rider_profiles").select("full_name, vehicle_type, rating, rating_count").eq("id", delivery.rider_id).maybeSingle(),
        ["collected", "going_to_dropoff", "arrived_at_dropoff"].includes(delivery.status)
          ? supabase.from("delivery_live_locations").select("latitude, longitude, updated_at").eq("delivery_id", id).maybeSingle()
          : { data: null, error: null },
      ]);
      if (profile.error) throw profile.error;
      if (live.error) throw live.error;
      const vehicle = VEHICLE_TYPES[profile.data?.vehicle_type];
      const names = (profile.data?.full_name || delivery.rider_name || "").trim().split(/\s+/).filter(Boolean);
      rider = {
        name: names.length > 1 ? names[names.length - 1] : names[0] || "Your rider",
        vehicle: vehicle?.label || null,
        rating: profile.data?.rating_count > 0 ? Number(profile.data.rating).toFixed(1) : null,
      };
      if (live.data) location = { lat: live.data.latitude, lng: live.data.longitude, at: live.data.updated_at };
    }
    res.set("Cache-Control", "no-store");
    return res.json({
      status: delivery.status,
      statusText: SHARE_STATUS_TEXT[delivery.status] || "In progress",
      shopping: delivery.delivery_kind === "errand",
      // Once the order is over, a forwarded link no longer shows where it went.
      dropoff: ["delivered", "cancelled"].includes(delivery.status) ? null : delivery.dropoff_address,
      paid: delivery.payment_status === "paid",
      rider,
      location,
      code: handover.showCode(delivery) && delivery.status !== "delivered" ? handover.code(delivery.id) : null,
      updatedAt: delivery.updated_at,
    });
  } catch (error) {
    console.error("Could not load shared tracking:", error.message);
    return res.status(500).json({ error: "Could not load this delivery." });
  }
});

// Rider at the door, receiver can't find the code: send it to the customer again.
const codeResent = new Map();
app.post("/api/rider/deliveries/:deliveryId/send-code", requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, customer_id, status, created_at")
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "Assigned delivery not found." });
    if (delivery.status !== "arrived_at_dropoff") return res.status(409).json({ error: "Tap “I have arrived” first." });
    const last = codeResent.get(delivery.id) || 0;
    if (Date.now() - last < 2 * 60 * 1000) {
      return res.status(429).json({ error: "Code already sent. Wait 2 minutes before sending it again." });
    }
    codeResent.set(delivery.id, Date.now());
    alertCustomer(delivery.customer_id, {
      title: "Your rider is at the door 🔑",
      body: `Give the rider this delivery code: ${handover.code(delivery.id)}`,
      url: customerOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
    return res.json({ sent: true });
  } catch (error) {
    console.error("Could not resend delivery code:", error.message);
    return res.status(500).json({ error: "Could not send the code." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/decline", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error: readError } = await supabase
      .from("deliveries")
      .select("id, rider_id, status")
      .eq("id", req.params.deliveryId)
      .maybeSingle();

    if (readError) throw readError;
    if (!delivery || delivery.rider_id || !RIDER_AVAILABLE_STATUSES.includes(delivery.status)) {
      return res.status(409).json({ error: "This delivery is no longer available." });
    }

    const { error } = await supabase
      .from("rider_declined_deliveries")
      .upsert(
        { rider_id: req.rider.id, delivery_id: delivery.id },
        { onConflict: "rider_id,delivery_id", ignoreDuplicates: true }
      );

    if (error) throw error;
    return res.json({ success: true });
  } catch (error) {
    console.error("Could not decline delivery:", error.message);
    return res.status(500).json({ error: "Could not decline this delivery." });
  }
});

// Puts a held (unpaid) order back for other riders. Used when the rider
// can't wait for the customer to pay, and when the payment time runs out.
async function releaseHeldOrder(order, { reason }) {
  const { data: released, error } = await supabase
    .from("deliveries")
    .update({
      status: "searching",
      rider_id: null,
      rider_name: null,
      rider_found_at: null,
      riders_notified_at: new Date().toISOString(),
      offline_nudged_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", order.id)
    .eq("rider_id", order.rider_id)
    .eq("status", "awaiting_payment")
    .eq("payment_status", "unpaid")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!released) return false;
  await supabase
    .from("rider_declined_deliveries")
    .upsert({ rider_id: order.rider_id, delivery_id: order.id }, { onConflict: "rider_id,delivery_id", ignoreDuplicates: true });
  if (reason === "rider") {
    alertCustomer(order.customer_id, {
      title: "Finding another rider",
      body: "Your rider couldn't wait, so we're finding you another one. You haven't been charged.",
      url: customerOrderUrl(order.id),
      tag: `order-${order.id}`,
    });
  }
  return true;
}

app.post("/api/rider/deliveries/:deliveryId/release", requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }
  try {
    const order = await getDelivery(req.params.deliveryId);
    if (!order || order.rider_id !== req.rider.id || order.status !== "awaiting_payment") {
      return res.status(409).json({ error: "This job isn't waiting for payment any more." });
    }
    if (order.payment_status !== "unpaid") {
      return res.status(409).json({ error: "The customer is paying right now. Please give it a minute." });
    }
    const released = await releaseHeldOrder(order, { reason: "rider" });
    if (!released) return res.status(409).json({ error: "This job changed. Pull down to refresh." });
    return res.json({ success: true });
  } catch (error) {
    console.error("Could not release held job:", error.message);
    return res.status(500).json({ error: "Could not let go of this job." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/location", riderLocationLimiter, requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  const { latitude, longitude, heading, speed, accuracy } = req.body ?? {};
  if (
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    (heading !== null && heading !== undefined && !Number.isFinite(heading)) ||
    (speed !== null && speed !== undefined && !Number.isFinite(speed)) ||
    (accuracy !== null && accuracy !== undefined && !Number.isFinite(accuracy))
  ) {
    return res.status(400).json({ error: "Invalid rider location." });
  }

  try {
    // On a combined trip, one GPS fix updates every delivery the rider carries.
    const { data: trip, error: readError } = await supabase
      .from("deliveries")
      .select("id")
      .eq("rider_id", req.rider.id)
      .in("status", RIDER_ACTIVE_STATUSES);

    if (readError) throw readError;
    if (!(trip || []).some((delivery) => delivery.id === req.params.deliveryId)) {
      return res.status(403).json({ error: "This rider is not assigned to an active delivery." });
    }

    const updatedAt = new Date().toISOString();
    const { error } = await supabase.from("delivery_live_locations").upsert(
      trip.map((delivery) => ({
        delivery_id: delivery.id,
        rider_id: req.rider.id,
        latitude,
        longitude,
        heading: heading ?? null,
        speed: speed ?? null,
        accuracy: accuracy ?? null,
        updated_at: updatedAt,
      })),
      { onConflict: "delivery_id" }
    );

    if (error) throw error;
    await riderLocations.record(req.rider.id, validPoint(req.body), { onJob: true });
    return res.json({ success: true });
  } catch (error) {
    console.error("Could not save rider location:", error.message);
    return res.status(500).json({ error: "Could not save rider location." });
  }
});

// Calculate a customer-facing quote without creating a delivery.
app.post("/api/delivery-quote", quoteLimiter, requireCustomer, async (req, res) => {
  try {
    const body = req.body ?? {};
    const {
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,
      package_type,
      delivery_type,
    } = body;

    const validCoordinate = (value, min, max) =>
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max;

    if (
      !validCoordinate(pickup_lat, -90, 90) ||
      !validCoordinate(dropoff_lat, -90, 90) ||
      !validCoordinate(pickup_lng, -180, 180) ||
      !validCoordinate(dropoff_lng, -180, 180)
    ) {
      return res.status(400).json({
        error: "Select valid pickup and drop-off addresses before requesting a quote.",
      });
    }

    if (!PARCEL_PACKAGE_TYPES.includes(package_type) || !findSlot(delivery_type)) {
      return res.status(400).json({
        error: "Select a valid package size and delivery time.",
      });
    }

    if (!inServiceArea(pickup_lat, pickup_lng) || !inServiceArea(dropoff_lat, dropoff_lng)) {
      return res.status(400).json({ error: SERVICE_AREA_MESSAGE });
    }

    const pricing = await calculateParcelFee(
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,
      package_type,
      delivery_type
    );

    return res.json({ pricing });
  } catch (error) {
    console.error("Delivery quote failed:", error.message);

    return res.status(503).json({
      error: "We could not calculate the road route right now. Please try again.",
    });
  }
});

// Create deliveries through the authenticated backend instead of allowing
// the browser to choose the saved price, payment state, rider, or earnings.
app.post("/api/deliveries", deliveryLimiter, requireCustomer, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(500).json({
        error: "Delivery service configuration is incomplete.",
      });
    }

    const body = req.body ?? {};
    const {
      pickup_address,
      dropoff_address,
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,
      recipient_name,
      recipient_phone,
      package_type,
      delivery_type,
      notes,
    } = body;

    const isText = (value, maxLength) =>
      typeof value === "string" &&
      value.trim().length > 0 &&
      value.trim().length <= maxLength;

    const normalizeNigerianPhone = (value) => {
      const digits = String(value ?? "").replace(/\D/g, "");
      const local = digits.startsWith("234")
        ? `0${digits.slice(3)}`
        : digits;

      return /^0[789]\d{9}$/.test(local) ? local : null;
    };

    if (
      !isText(pickup_address, 500) ||
      !isText(dropoff_address, 500) ||
      !isText(recipient_name, 150) ||
      !isText(recipient_phone, 50)
    ) {
      return res.status(400).json({
        error: "Enter valid pickup, drop-off, recipient name, and phone details.",
      });
    }

    // House number, street and area, so the rider can find the door.
    const pickupGap = addressProblem(pickup_address);
    const dropoffGap = addressProblem(dropoff_address);
    if (pickupGap || dropoffGap) {
      return res.status(400).json({ error: pickupGap ? `Pickup: ${pickupGap}` : `Drop-off: ${dropoffGap}` });
    }

    const normalizedPhone = normalizeNigerianPhone(recipient_phone);

    if (!normalizedPhone) {
      return res.status(400).json({
        error: "Enter a valid Nigerian phone number, such as 08012345678.",
      });
    }

    const coordinates = [
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,
    ];

    if (
      !coordinates.every(
        (value) => typeof value === "number" && Number.isFinite(value)
      ) ||
      Math.abs(pickup_lat) > 90 ||
      Math.abs(dropoff_lat) > 90 ||
      Math.abs(pickup_lng) > 180 ||
      Math.abs(dropoff_lng) > 180
    ) {
      return res.status(400).json({
        error: "The pickup or drop-off location is invalid. Please try again.",
      });
    }

    if (!inServiceArea(pickup_lat, pickup_lng) || !inServiceArea(dropoff_lat, dropoff_lng)) {
      return res.status(400).json({ error: SERVICE_AREA_MESSAGE });
    }

    if (!PARCEL_PACKAGE_TYPES.includes(package_type)) {
      return res.status(400).json({
        error: "Choose a valid package size.",
      });
    }

    const slot = findSlot(delivery_type);
    if (!slot) {
      return res.status(400).json({
        error: "Choose a valid delivery time.",
      });
    }
    if (isPet(package_type)) {
      if (slot.id !== "Express") {
        return res.status(400).json({ error: "Pets go Express only, straight to the drop-off." });
      }
      if (req.body?.pet_agreed !== true) {
        return res.status(400).json({ error: "Tick the box to agree to the pet travel rules." });
      }
    }
    if (!slotAvailable(slot)) {
      return res.status(400).json({
        error: `It's too late to book "${slot.label}" today. Choose another delivery time.`,
      });
    }
    const window = slotWindow(slot);

    if (
      notes !== null &&
      notes !== undefined &&
      (typeof notes !== "string" || notes.length > 2000)
    ) {
      return res.status(400).json({
        error: "Delivery notes must be 2,000 characters or fewer.",
      });
    }

    const routePricing = await calculateParcelFee(
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,
      package_type,
      slot.id
    );

    const deliveryFee = routePricing.total;

    const payload = {
      customer_id: req.customer.id,
      customer_name:
        req.customer.user_metadata?.full_name || "HOKADA Customer",

      pickup_address: pickup_address.trim(),
      dropoff_address: dropoff_address.trim(),
      pickup_lat,
      pickup_lng,
      dropoff_lat,
      dropoff_lng,

      recipient_name: recipient_name.trim(),
      recipient_phone: normalizedPhone,

      package_type,
      package_description: packageLabel(package_type),
      delivery_type: slot.id,
      scheduled_start: window?.start.toISOString() || null,
      scheduled_end: window?.end.toISOString() || null,
      // Instant orders find the rider first: riders see them straight away
      // and the customer pays once one accepts. Scheduled orders are paid
      // first and announced to riders when their window is near.
      riders_notified_at: window ? null : new Date().toISOString(),
      notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,

      // Never accept the delivery fee from the browser.
      delivery_fee: deliveryFee,
      rider_share: riderShareFor(package_type),
      distance_km: routePricing.distanceKm,

      // Initial state is controlled by the server.
      rider_earnings: 0,
      status: window ? "awaiting_payment" : "searching",
      payment_status: "unpaid",
      payment_provider: null,
      payment_reference: null,
      payment_amount_kobo: null,
      paid_at: null,
    };

    // A promo / friend's code, or the customer's reward credit.
    const discount = await rewards.claimDiscount(req.customer.id, req.body?.discount_code, deliveryFee * 100);
    if (discount.error) return res.status(400).json({ error: discount.error, field: "discount_code" });
    payload.discount_kobo = discount.discountKobo;
    payload.discount_label = discount.label;

    const { data: delivery, error } = await supabase
      .from("deliveries")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      await discount.release();
      throw error;
    }
    await discount.attach(delivery.id);
    // Instant: riders hear now. Scheduled: once it is paid (releasePaidOrder).
    if (delivery.status === "searching") announceNewOrder(delivery.id);

    return res.status(201).json({
      delivery,
      route: {
        distanceKm: routePricing.distanceKm,
        durationMinutes: routePricing.durationMinutes,
      },
    });
  } catch (error) {
    console.error("Delivery creation failed:", error.message);
    return res.status(500).json({
      error: "Could not create your delivery. Please try again.",
    });
  }
});

// A card checkout the customer opened and then closed. Ask Paystack first:
// only if it was never paid is the order put back to unpaid (keeping the
// reference, so a very late payment can still be traced by admins).
async function releaseUnfinishedCheckout(delivery) {
  if (
    delivery.payment_status !== "pending" ||
    delivery.payment_provider !== "paystack" ||
    !delivery.payment_reference ||
    delivery.paid_at
  ) {
    return { ok: false, error: "This order's payment needs checking before it can be cancelled." };
  }

  const state = await inspectPaystackReference(delivery.payment_reference);
  if (state === "success") {
    await verifyAndRecordPayment(delivery.payment_reference).catch(() => null);
    return {
      ok: false,
      error: "Paystack says this order was paid, so it can't be cancelled here. Message HOKADA support for a refund.",
    };
  }
  // "active" = checkout still open (e.g. a bank-transfer account Paystack keeps
  // open for a while). The customer may still cancel: if money arrives later
  // for a cancelled order, the webhook refunds it automatically.
  if (!["missing", "abandoned", "failed", "active"].includes(state)) {
    return { ok: false, error: "Paystack is still processing this payment. Try again in a few minutes." };
  }

  const { data, error } = await supabase
    .from("deliveries")
    .update({ payment_status: "unpaid", updated_at: new Date().toISOString() })
    .eq("id", delivery.id)
    .eq("payment_status", "pending")
    .eq("payment_reference", delivery.payment_reference)
    .is("paid_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return data ? { ok: true } : { ok: false, error: "The payment changed while being checked. Refresh and try again." };
}

app.post("/api/deliveries/:deliveryId/cancel", requireCustomer, async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: "Delivery service configuration is incomplete." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const existing = await getDelivery(req.params.deliveryId);
    if (
      existing?.customer_id === req.customer.id &&
      (canRefundCancel(existing) || canCancelWithFee(existing))
    ) {
      push.toAdmins({
        title: "Customer cancelled an order ❌",
        body: `${shortPlace(existing.pickup_address)} · it was paid, so a refund is being sent.`,
        url: adminOrderUrl(existing.id),
        tag: `order-${existing.id}`,
      });
      return cancelPaidOrder(existing, res, { refundTo: req.body?.refundTo === "card" ? "card" : "change" });
    }
    if (
      existing?.customer_id === req.customer.id &&
      existing.payment_status === "pending" &&
      CUSTOMER_CANCELLABLE_STATUSES.includes(existing.status)
    ) {
      const released = await releaseUnfinishedCheckout(existing);
      if (!released.ok) return res.status(409).json({ error: released.error });
    }

    const { data, error } = await supabase
      .from("deliveries")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .eq("payment_status", "unpaid")
      .in("status", CUSTOMER_CANCELLABLE_STATUSES)
      .select("id, status")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(409).json({
        error: "This delivery can no longer be cancelled. Cancellation is only possible before the rider collects the package.",
      });
    }
    if (existing?.rider_id) {
      alertRiders([existing.rider_id], {
        title: "Order cancelled",
        body: `The customer cancelled the delivery from ${shortPlace(existing.pickup_address)}.`,
        url: riderJobUrl(existing.id),
        tag: `order-${existing.id}`,
      });
    }
    push.toAdmins({
      title: "Customer cancelled an order ❌",
      body: `${shortPlace(existing?.pickup_address)} · it wasn't paid yet.`,
      url: adminOrderUrl(req.params.deliveryId),
      tag: `order-${req.params.deliveryId}`,
    });
    // The code / credit used on this order can be used again.
    await rewards.releaseForDeliveries([req.params.deliveryId]).catch((releaseError) =>
      console.error("Could not give back the discount:", releaseError.message)
    );
    return res.json({ delivery: data });
  } catch (error) {
    console.error("Could not cancel delivery:", error.message);
    return res.status(500).json({ error: "Could not cancel this delivery." });
  }
});

// The rider on a customer's order: what the customer needs to recognise
// them and see their record. Bank details and earnings stay private.
app.get("/api/deliveries/:deliveryId/rider", requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("rider_id, status")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery?.rider_id) return res.json({ rider: null });

    const { data: rider, error: riderError } = await supabase
      .from("rider_profiles")
      .select("full_name, phone, vehicle_type, bike_model, plate_number, rating, rating_count, total_deliveries, created_at, approval_status, identity_verified, bank_checked_at")
      .eq("id", delivery.rider_id)
      .maybeSingle();
    if (riderError) throw riderError;
    if (!rider || rider.approval_status !== "approved") return res.json({ rider: null });

    res.json({
      rider: {
        name: rider.full_name,
        // Only while the trip is on, so customers can call if chat isn't enough.
        phone: isChatAvailableStatus(delivery.status) ? rider.phone : null,
        vehicleType: rider.vehicle_type,
        bike: rider.bike_model,
        plate: rider.plate_number,
        rating: rider.rating_count > 0 ? rider.rating : null,
        ratingCount: rider.rating_count,
        totalDeliveries: rider.total_deliveries,
        joinedAt: rider.created_at,
        // Bank confirmed and NIN/ID approved: the top verification level.
        fullyVerified: Boolean(rider.identity_verified && rider.bank_checked_at),
      },
    });
  } catch (error) {
    console.error("Could not load the order's rider:", error.message);
    res.status(500).json({ error: "Could not load your rider." });
  }
});

app.get("/api/deliveries/:deliveryId/messages", chatLimiter, requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error: deliveryError } = await supabase
      .from("deliveries")
      .select("id, status")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();

    if (deliveryError) throw deliveryError;
    if (!delivery || !isChatAvailableStatus(delivery.status)) {
      return res.status(403).json({ error: "Chat is unavailable for this delivery." });
    }

    const { data: messages, error } = await supabase
      .from("delivery_messages")
      .select("id, delivery_id, sender_id, sender_type, message, created_at")
      .eq("delivery_id", delivery.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;
    return res.json({ messages: (messages || []).reverse() });
  } catch (error) {
    console.error("Could not load customer chat:", error.message);
    return res.status(500).json({ error: "Could not load chat messages." });
  }
});

app.post("/api/deliveries/:deliveryId/messages", chatLimiter, requireCustomer, async (req, res) => {
  const message = normalizeChatMessage(req.body?.message);
  if (!message) {
    return res.status(400).json({ error: "Messages must be between 1 and 1,000 characters." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error: deliveryError } = await supabase
      .from("deliveries")
      .select("id, status, rider_id")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();

    if (deliveryError) throw deliveryError;
    if (!delivery || !isChatAvailableStatus(delivery.status)) {
      return res.status(403).json({ error: "Chat is unavailable for this delivery." });
    }

    const { data, error } = await supabase
      .from("delivery_messages")
      .insert({
        delivery_id: delivery.id,
        sender_id: req.customer.id,
        sender_type: "customer",
        message,
      })
      .select("id, delivery_id, sender_id, sender_type, message, created_at")
      .single();

    if (error) throw error;
    push.toRiders([delivery.rider_id], {
      title: "New message from your customer 💬",
      body: message.length > 120 ? `${message.slice(0, 119)}…` : message,
      url: riderJobUrl(delivery.id),
      tag: `chat-${delivery.id}`,
    });
    return res.status(201).json({ message: data });
  } catch (error) {
    console.error("Could not send customer chat message:", error.message);
    return res.status(500).json({ error: "Could not send your message." });
  }
});

/*
 * =========================================================
 * GROCERY ERRANDS
 * =========================================================
 */

// Credit the unspent grocery money to the customer's Hokada Change wallet
// once an errand is delivered. The database function is idempotent, so a
// retry can never credit twice. Returns the kobo credited, or null on error.
async function creditErrandChange(deliveryId) {
  try {
    const { data, error } = await supabase.rpc("credit_errand_change", {
      p_delivery_id: deliveryId,
    });
    if (error) throw error;
    return Number(data) || 0;
  } catch (error) {
    console.error(`Could not credit Hokada Change for delivery ${deliveryId}:`, error.message);
    return null;
  }
}

// Refund a cancelled, paid order to Hokada Change (instant). The customer can
// withdraw it to their bank from the wallet. Returns "credited" or "failed";
// a failed credit stays "pending" so an admin can retry (to the card).
async function refundToWallet(deliveryId) {
  try {
    const { error } = await supabase.rpc("credit_card_refund_to_wallet", { p_delivery_id: deliveryId });
    if (error) throw error;
    return "credited";
  } catch (error) {
    console.error(`Could not refund delivery ${deliveryId} to Hokada Change:`, error.message);
    return "failed";
  }
}

function alertRefundProblem(deliveryId) {
  push.toAdmins({
    title: "Refund failed ⚠️",
    body: `A refund for order ${deliveryId.slice(0, 8)} didn't go through. Retry it from Orders.`,
    url: adminOrderUrl(deliveryId),
    tag: `refund-${deliveryId}`,
  });
}

// Paystack accepts a refund first and pays it out later (days for bank
// transfers). Map its refund status to ours: only "processed" is "refunded".
function refundStatusFromPaystack(status) {
  const value = String(status || "").toLowerCase();
  if (value === "processed") return "refunded";
  if (value === "failed") return "failed";
  return "processing";
}

async function settleRefund(deliveryId, reference, amountKobo) {
  let refundStatus;
  try {
    const refund = await paystackRefund(reference, amountKobo);
    refundStatus = refundStatusFromPaystack(refund?.status);
  } catch (error) {
    console.error(`Paystack refund failed for delivery ${deliveryId}:`, error.message);
    refundStatus = "failed";
  }
  await supabase.from("deliveries").update({ refund_status: refundStatus }).eq("id", deliveryId);
  return refundStatus;
}

// Record Paystack's final word on a card refund (webhook or periodic check).
async function finishCardRefund(reference, paystackStatus) {
  const refundStatus = refundStatusFromPaystack(paystackStatus);
  if (refundStatus === "processing") return;
  const { data: delivery, error } = await supabase
    .from("deliveries")
    .update({ refund_status: refundStatus })
    .eq("payment_reference", reference)
    .in("refund_status", ["processing", "pending"])
    .select("id, customer_id, refund_amount_kobo")
    .maybeSingle();
  if (error) throw error;
  if (!delivery) return;
  if (refundStatus === "refunded") {
    alertCustomer(delivery.customer_id, {
      title: "Refund sent ✅",
      body: `${nairaText(Number(delivery.refund_amount_kobo) / 100)} has been sent back to the card or bank account you paid with.`,
      url: customerOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
  } else {
    alertRefundProblem(delivery.id);
  }
}

// Backup for missed webhooks: ask Paystack about refunds still processing.
async function checkProcessingRefunds() {
  if (!supabase || !PAYSTACK_SECRET_KEY) return;
  try {
    const { data, error } = await supabase
      .from("deliveries")
      .select("payment_reference")
      .eq("refund_status", "processing")
      .not("payment_reference", "is", null)
      .limit(20);
    if (error) throw error;
    for (const { payment_reference: reference } of data || []) {
      try {
        const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
        const refunds = await paystackRequest(`/refund?transaction=${encodeURIComponent(payment.id)}`);
        const latest = (Array.isArray(refunds) ? refunds : [])
          .sort((a, b) => Date.parse(b.createdAt || b.created_at || 0) - Date.parse(a.createdAt || a.created_at || 0))[0];
        if (latest) await finishCardRefund(reference, latest.status);
      } catch (error) {
        console.error(`Could not check refund for ${reference}:`, error.message);
      }
    }
  } catch (error) {
    console.error("Refund check failed:", error.message);
  }
}
everyMs(checkProcessingRefunds, 15 * 60 * 1000);
afterMs(checkProcessingRefunds, 60 * 1000);

// Cancel a paid order and refund it to Hokada Change (the card part by the
// API, the Hokada Change part by a database trigger). A parcel a rider is
// already heading to keeps back PARCEL_CANCEL_FEE, which is paid to the rider.
// reason: "customer" or "no_rider".
// Back to the card through Paystack (customer's choice when cancelling).
// Any rider fee is kept from it; Hokada Change used on the order was already
// returned by the database. If Paystack refuses, it goes to Hokada Change.
async function refundCancelledToCard(delivery, cardKobo, feeKobo) {
  const amountKobo = cardKobo - feeKobo;
  if (!delivery.payment_reference || amountKobo < 100) return null;
  try {
    await paystackRefund(delivery.payment_reference, amountKobo === cardKobo ? undefined : amountKobo);
  } catch (error) {
    console.error(`Card refund for order ${delivery.id} failed, using Hokada Change:`, error.message);
    return null;
  }
  const { error } = await supabase
    .from("deliveries")
    .update({ refund_status: "processing", refund_amount_kobo: amountKobo })
    .eq("id", delivery.id)
    .eq("refund_status", "pending");
  if (error) console.error(`Card refund for order ${delivery.id} started but not saved:`, error.message);
  push.toAdmins({
    title: "Card refund started 💳",
    body: `Order ${delivery.id.slice(0, 8)}: ${nairaText(amountKobo / 100)} is going back to the customer's card through Paystack. Don't refund it again.`,
    url: adminOrderUrl(delivery.id),
    tag: `refund-${delivery.id}`,
  });
  return "processing";
}

async function cancelPaidOrder(delivery, res, { reason = "customer", refundTo = "change" } = {}) {
  const feeNaira = reason === "customer" ? cancellationFeeFor(delivery) : 0;
  const cardKobo = delivery.payment_provider === "paystack" ? Number(delivery.payment_amount_kobo) || 0 : 0;

  // Claim the cancellation only if the order hasn't moved on in the meantime.
  let claim = supabase
    .from("deliveries")
    .update({
      status: "cancelled",
      refund_status: "pending",
      cancellation_fee_kobo: feeNaira * 100,
      ...(feeNaira > 0 ? { rider_earnings: feeNaira } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", delivery.id)
    .eq("status", delivery.status)
    .eq("payment_status", "paid")
    .is("refund_status", null);
  claim = delivery.rider_id ? claim.eq("rider_id", delivery.rider_id) : claim.is("rider_id", null);
  const { data: cancelled, error } = await claim.select("id, status").maybeSingle();

  if (error) throw error;
  if (!cancelled) {
    const message = "This order has changed (a rider may have just accepted or collected it). Refresh and try again.";
    return res ? res.status(409).json({ error: message }) : null;
  }

  // Wallet-only payments were already returned by the trigger, but the fee
  // (if any) is still kept back by the refund function.
  const toCard = reason === "customer" && refundTo === "card" && cardKobo > 0
    ? await refundCancelledToCard(delivery, cardKobo, feeNaira * 100)
    : null;
  const refundStatus = toCard || (await refundToWallet(delivery.id));
  if (refundStatus === "failed") alertRefundProblem(delivery.id);

  if (delivery.rider_id) {
    alertRiders([delivery.rider_id], {
      title: "Order cancelled",
      body:
        feeNaira > 0
          ? `The customer cancelled the delivery from ${shortPlace(delivery.pickup_address)}. You get ${nairaText(feeNaira)} for your time.`
          : `The customer cancelled the delivery from ${shortPlace(delivery.pickup_address)}.`,
      url: riderJobUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
  }
  if (reason === "no_rider") {
    const paidNaira = (cardKobo + (Number(delivery.wallet_paid_kobo) || 0)) / 100;
    alertCustomer(delivery.customer_id, {
      title: "No rider was free 😔",
      body: `We couldn't find a rider for your order, so we cancelled it. ${nairaText(paidNaira)} is back in your Hokada Change.`,
      url: customerOrderUrl(delivery.id),
      tag: `order-${delivery.id}`,
    });
  }

  const result = {
    delivery: cancelled,
    refundStatus,
    feeNaira,
    // Asked for the card but Paystack refused: it went to Hokada Change.
    cardRefused: refundTo === "card" && !toCard && reason === "customer",
  };
  return res ? res.json(result) : result;
}

/*
 * =========================================================
 * ADDRESS SEARCH (Google Places, server-side key)
 * =========================================================
 * The Google key never reaches the browser. Without GOOGLE_MAPS_API_KEY the
 * endpoints answer { provider: null } and the app asks the customer to use
 * their current location until the key is added.
 */
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY?.trim() || "";
const LAGOS_CENTER = { latitude: 6.5244, longitude: 3.3792 };
const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{10,400}$/;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

async function googleRequest(url, { method = "GET", body, fieldMask } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY,
      ...(fieldMask ? { "X-Goog-FieldMask": fieldMask } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.message || `Google request failed (${response.status})`);
  }
  return data;
}

app.post("/api/places/autocomplete", placesLimiter, requireCustomer, async (req, res) => {
  const input = typeof req.body?.input === "string" ? req.body.input.trim() : "";
  const sessionToken = req.body?.sessionToken;
  if (input.length < 2 || input.length > 200) {
    return res.status(400).json({ error: "Type at least 2 characters." });
  }
  if (sessionToken != null && !SESSION_TOKEN_PATTERN.test(String(sessionToken))) {
    return res.status(400).json({ error: "Invalid search session." });
  }
  if (!GOOGLE_MAPS_API_KEY) return res.json({ provider: null, suggestions: [] });

  try {
    const data = await googleRequest("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      body: {
        input,
        sessionToken: sessionToken || undefined,
        includedRegionCodes: ["ng"],
        languageCode: "en",
        locationBias: { circle: { center: LAGOS_CENTER, radius: 50000 } },
      },
    });

    const suggestions = (data.suggestions || [])
      .map((entry) => entry.placePrediction)
      .filter(Boolean)
      .slice(0, 6)
      .map((prediction) => ({
        placeId: prediction.placeId,
        mainText: prediction.structuredFormat?.mainText?.text || prediction.text?.text || "",
        secondaryText: prediction.structuredFormat?.secondaryText?.text || "",
        description: prediction.text?.text || "",
      }));

    return res.json({ provider: "google", suggestions });
  } catch (error) {
    console.error("Google autocomplete failed:", error.message);
    return res.status(502).json({ error: "Google address search is unavailable. Try again." });
  }
});

app.get("/api/places/details", placesLimiter, requireCustomer, async (req, res) => {
  const placeId = String(req.query.placeId || "");
  const sessionToken = req.query.sessionToken ? String(req.query.sessionToken) : "";
  if (!PLACE_ID_PATTERN.test(placeId) || (sessionToken && !SESSION_TOKEN_PATTERN.test(sessionToken))) {
    return res.status(400).json({ error: "Invalid place." });
  }
  if (!GOOGLE_MAPS_API_KEY) {
    return res.status(503).json({ error: "Google address search is not configured." });
  }

  try {
    const query = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : "";
    const place = await googleRequest(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${query}`,
      { fieldMask: "id,displayName,formattedAddress,location" }
    );
    const lat = Number(place.location?.latitude);
    const lng = Number(place.location?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error("Place has no location");

    const name = place.displayName?.text || "";
    const formatted = place.formattedAddress || name;
    const address = name && !formatted.startsWith(name) ? `${name}, ${formatted}` : formatted;
    return res.json({ address, coords: { lat, lng } });
  } catch (error) {
    console.error("Google place details failed:", error.message);
    return res.status(502).json({ error: "Could not load that address. Try another suggestion." });
  }
});

// Turns the customer's GPS position into a readable address.
app.get("/api/places/reverse", placesLimiter, requireCustomer, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    return res.status(400).json({ error: "Invalid location." });
  }
  if (!GOOGLE_MAPS_API_KEY) return res.json({ provider: null, address: null });

  try {
    const params = new URLSearchParams({ latlng: `${lat},${lng}`, key: GOOGLE_MAPS_API_KEY, region: "ng" });
    const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, {
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    const address = data.status === "OK" ? data.results?.[0]?.formatted_address : null;
    return res.json({ provider: address ? "google" : null, address: address || null });
  } catch (error) {
    console.error("Google reverse geocode failed:", error.message);
    return res.json({ provider: null, address: null });
  }
});

const GROCERY_ITEM_COLUMNS = "id, name, size, category, estimated_price, image_url";

// The price list customers build their basket from.
app.get("/api/grocery-items", requireCustomer, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("grocery_items")
      .select(GROCERY_ITEM_COLUMNS)
      .eq("is_active", true)
      .order("sort_order")
      .order("name");

    if (error) throw error;
    return res.json({ items: data || [] });
  } catch (error) {
    console.error("Could not load grocery items:", error.message);
    return res.status(500).json({ error: "Could not load the grocery price list." });
  }
});

// Hokada Change balance and recent history for the signed-in customer.
app.get("/api/wallet", requireCustomer, async (req, res) => {
  try {
    const [wallet, history, withdrawals, bank] = await Promise.all([
      supabase
        .from("wallets")
        .select("balance_kobo")
        .eq("customer_id", req.customer.id)
        .maybeSingle(),
      supabase
        .from("wallet_transactions")
        .select("id, amount_kobo, kind, description, delivery_id, created_at")
        .eq("customer_id", req.customer.id)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("wallet_withdrawals")
        .select("id, amount_kobo, bank_name, account_number, account_name, status, admin_note, created_at, handled_at")
        .eq("customer_id", req.customer.id)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("customer_bank_accounts")
        .select("bank_code, bank_name, account_number, account_name, checked_at")
        .eq("customer_id", req.customer.id)
        .maybeSingle(),
    ]);

    if (wallet.error) throw wallet.error;
    if (bank.error) throw bank.error;
    if (history.error) throw history.error;
    if (withdrawals.error) throw withdrawals.error;
    return res.json({
      balanceKobo: Number(wallet.data?.balance_kobo || 0),
      transactions: history.data || [],
      withdrawals: withdrawals.data || [],
      bank: bank.data
        ? {
            bankCode: bank.data.bank_code,
            bankName: bank.data.bank_name,
            accountNumber: bank.data.account_number,
            accountName: bank.data.account_name,
            checkedAt: bank.data.checked_at,
          }
        : null,
    });
  } catch (error) {
    console.error("Could not load wallet:", error.message);
    return res.status(500).json({ error: "Could not load your Hokada Change." });
  }
});

// Customers save their own bank account (Profile → Bank account) for
// Hokada Change withdrawals. Same check as riders: the bank gives the name
// and it must match their profile name. Then their name is locked.
app.post("/api/customer/bank-account", bankLookupLimiter, requireCustomer, async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || "").replace(/\s+/g, "");
  if (!req.body?.bankCode) {
    return res.status(400).json({ error: "Choose your bank from the list. If you don't see a list, refresh the page." });
  }
  try {
    const resolved = await resolveBankAccount(req.body.bankCode, accountNumber);
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    const { bankName, accountName } = resolved;

    const { data: profile } = await supabase
      .from("customer_profiles")
      .select("full_name, name_locked_at")
      .eq("id", req.customer.id)
      .maybeSingle();
    const names = [profile?.full_name].filter(Boolean);
    if (!names.length) {
      return res.status(400).json({ error: "Add your full name to your profile first." });
    }
    if (!accountNameMatches(accountName, names)) {
      return res.status(400).json({ error: accountNameError(names) });
    }
    const now = new Date().toISOString();
    const { data: existing } = await supabase
      .from("customer_bank_accounts")
      .select("customer_id")
      .eq("customer_id", req.customer.id)
      .maybeSingle();
    const { error } = await supabase.from("customer_bank_accounts").upsert({
      customer_id: req.customer.id,
      bank_code: String(req.body.bankCode),
      bank_name: bankName,
      account_number: accountNumber,
      account_name: accountName,
      checked_at: now,
      updated_at: now,
    });
    if (error) throw error;
    if (!profile.name_locked_at) {
      const { error: lockError } = await supabase
        .from("customer_profiles")
        .update({ name_locked_at: now })
        .eq("id", req.customer.id);
      if (lockError) console.error("Could not lock customer name:", lockError.message);
    }
    logActivity({
      userId: req.customer.id,
      role: "customer",
      name: profile.full_name,
      kind: "bank_changed",
      summary: `${existing ? "Changed" : "Added"} bank account: ${bankName} ${lastFour(accountNumber)} (${accountName}), confirmed by the bank`,
    });
    res.json({ bank: { bankCode: String(req.body.bankCode), bankName, accountNumber, accountName, checkedAt: now } });
  } catch (error) {
    console.error("Could not save customer bank account:", error.message);
    res.status(500).json({ error: "Could not save your bank account." });
  }
});

// Customer asks HOKADA to send their Hokada Change to a bank account.
// The money leaves the wallet now; an admin pays it and marks it paid, or
// rejects it and the money goes back.
const MIN_WITHDRAWAL_NAIRA = 500;

app.post("/api/wallet/withdrawals", chatLimiter, bankLookupLimiter, requireCustomer, async (req, res) => {
  const amount = Number(req.body?.amount);
  const accountNumber = String(req.body?.accountNumber || "").replace(/\s+/g, "");

  if (!Number.isInteger(amount) || amount < MIN_WITHDRAWAL_NAIRA) {
    return res.status(400).json({ error: `You can withdraw from ${nairaText(MIN_WITHDRAWAL_NAIRA)}, in whole naira.` });
  }
  if (!req.body?.bankCode) {
    return res.status(400).json({ error: "Choose your bank from the list. If you don't see a list, refresh the page." });
  }

  try {
    // The account name comes from the bank, never from what was typed.
    const resolved = await resolveBankAccount(req.body.bankCode, accountNumber);
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    const { bankName, accountName } = resolved;

    // Hokada Change only goes to an account in the customer's own name.
    // Their profile name only: login details can be changed without HOKADA knowing.
    const { data: profile } = await supabase
      .from("customer_profiles")
      .select("full_name, name_locked_at")
      .eq("id", req.customer.id)
      .maybeSingle();
    const names = [profile?.full_name].filter(Boolean);
    if (!accountNameMatches(accountName, names)) {
      return res.status(400).json({ error: accountNameError(names) });
    }
    const { data: id, error } = await supabase.rpc("request_wallet_withdrawal", {
      p_customer_id: req.customer.id,
      p_amount_kobo: amount * 100,
      p_bank_name: bankName,
      p_account_number: accountNumber,
      p_account_name: accountName,
    });
    if (error) {
      if (/Not enough Hokada Change/.test(error.message)) {
        return res.status(400).json({ error: "You don't have that much Hokada Change." });
      }
      if (/already being processed|wallet_withdrawals_one_open/.test(error.message)) {
        return res.status(409).json({ error: "You already have a withdrawal on its way. Wait for it to arrive first." });
      }
      throw error;
    }
    logActivity({
      userId: req.customer.id,
      role: "customer",
      name: profile.full_name,
      kind: "withdrawal_requested",
      summary: `Asked to withdraw ${nairaText(amount)} of Hokada Change to ${bankName} ${lastFour(accountNumber)} (${accountName})`,
    });
    // The name has now been checked against a bank account: lock it.
    if (!profile.name_locked_at) {
      const { error: lockError } = await supabase
        .from("customer_profiles")
        .update({ name_locked_at: new Date().toISOString() })
        .eq("id", req.customer.id);
      if (lockError) console.error("Could not lock customer name:", lockError.message);
    }
    push.toAdmins({
      title: "Withdrawal request 🏦",
      body: `A customer asked for ${nairaText(amount)} of Hokada Change to ${bankName}. Pay it under Money.`,
      url: `${ADMIN_MONEY_URL}/${id}`,
      tag: `withdrawal-${id}`,
    });
    return res.json({ id });
  } catch (error) {
    console.error("Could not request withdrawal:", error.message);
    return res.status(500).json({ error: "Could not send your withdrawal request." });
  }
});

// Prices the customer's basket from the server's price list. Customers may
// add items that are not on the list with their own price estimate.
// Returns { lines, itemsTotal, buffer, goodsTotal } or { error }.
async function buildBasket(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: "Add at least one item to your shopping list." };
  }
  if (rawItems.length > MAX_BASKET_LINES) {
    return { error: `You can add up to ${MAX_BASKET_LINES} different items per errand.` };
  }

  const catalogIds = [];
  const listed = new Set();
  for (const item of rawItems) {
    if (!item || typeof item !== "object" || !isValidQuantity(item.quantity)) {
      return { error: "Each item needs a quantity between 1 and 50." };
    }
    if (item.itemId != null) {
      if (!isUuid(item.itemId)) return { error: "An item on your list is not available." };
      // The same item may be on two shops' lists, but only once per shop.
      const key = `${item.stop ?? 0}:${item.itemId}`;
      if (listed.has(key)) return { error: "An item appears twice on your list. Change its quantity instead." };
      listed.add(key);
      catalogIds.push(item.itemId);
    }
  }

  let catalog = new Map();
  if (catalogIds.length) {
    const { data, error } = await supabase
      .from("grocery_items")
      .select(GROCERY_ITEM_COLUMNS)
      .in("id", [...new Set(catalogIds)])
      .eq("is_active", true);
    if (error) throw error;
    catalog = new Map(data.map((row) => [row.id, row]));
  }
  // Grouped by shop (stable), so each shop's list reads in one block.
  rawItems = [...rawItems].sort((a, b) => (a.stop ?? 0) - (b.stop ?? 0));

  const lines = [];
  for (const item of rawItems) {
    if (item.itemId != null) {
      const row = catalog.get(item.itemId);
      if (!row) {
        return { error: "An item on your list is no longer available. Remove it and try again." };
      }
      lines.push({
        itemId: row.id,
        name: row.name,
        size: row.size || "",
        unitPrice: row.estimated_price,
        quantity: item.quantity,
        stop: item.stop ?? 0,
        ...(isAdultCategory(row.category) ? { adult: true } : {}),
      });
      continue;
    }

    const name = typeof item.name === "string" ? item.name.trim() : "";
    const price = Math.round(Number(item.unitPrice));
    if (name.length < 2 || name.length > 80) {
      return { error: "Give each extra item a name (2–80 characters)." };
    }
    if (!Number.isFinite(price) || price < MIN_CUSTOM_ITEM_PRICE || price > MAX_CUSTOM_ITEM_PRICE) {
      return {
        error: `Give "${name}" an estimated price between ₦${MIN_CUSTOM_ITEM_PRICE} and ₦${MAX_CUSTOM_ITEM_PRICE.toLocaleString("en-NG")}.`,
      };
    }
    lines.push({
      itemId: null,
      name,
      size: "",
      unitPrice: price,
      quantity: item.quantity,
      custom: true,
      stop: item.stop ?? 0,
      ...(looksAdultName(name) ? { adult: true } : {}),
    });
  }

  const totals = priceBasket(lines);
  if (totals.itemsTotal < MIN_GOODS_TOTAL) {
    return { error: `The minimum grocery order is ₦${MIN_GOODS_TOTAL.toLocaleString("en-NG")}.` };
  }
  if (totals.goodsTotal > MAX_GOODS_TOTAL) {
    return {
      error: `The maximum grocery order is ₦${MAX_GOODS_TOTAL.toLocaleString("en-NG")}. Split it into two errands.`,
    };
  }
  return { lines, ...totals };
}

// Customers see supermarket names only; branch locations stay server-side.
// The order customers see: these first, in this order; the rest A–Z.
const FEATURED_SUPERMARKETS = ["jendol", "bokku", "shoprite", "justrite", "addide"];

function sortSupermarkets(list) {
  const rank = (name) => {
    const key = String(name || "").toLowerCase().replace(/[^a-z]/g, "");
    const index = FEATURED_SUPERMARKETS.findIndex((featured) => key.startsWith(featured));
    return index === -1 ? FEATURED_SUPERMARKETS.length : index;
  };
  return [...list].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

const STORE_PUBLIC_COLUMNS = "id, name, kind, image_url, opens_at, closes_at, open_24h";

// What customers see about a store, with whether it takes orders right now.
function publicStore(store) {
  const status = storeStatus(store);
  return {
    id: store.id,
    name: store.name,
    kind: store.kind || "supermarket",
    imageUrl: store.image_url || null,
    open24h: store.open_24h,
    opensAt: store.opens_at?.slice(0, 5) || null,
    closesAt: store.closes_at?.slice(0, 5) || null,
    open: status.open,
    closingSoon: status.closingSoon,
    hoursLabel: status.label,
  };
}

app.get("/api/supermarkets", requireCustomer, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("supermarkets")
      .select(`${STORE_PUBLIC_COLUMNS}, supermarket_branches!inner(id)`)
      .eq("is_active", true)
      .eq("supermarket_branches.is_active", true)
      .order("name");

    if (error) throw error;
    return res.json({
      supermarkets: sortSupermarkets((data || []).map(publicStore)),
    });
  } catch (error) {
    console.error("Could not load supermarkets:", error.message);
    return res.status(500).json({ error: "Could not load supermarkets." });
  }
});

// The rider shops at the chain's active branch nearest the drop-off.
async function findNearestBranch(supermarketId, dropoffLat, dropoffLng) {
  if (!isUuid(supermarketId)) return null;
  const { data, error } = await supabase
    .from("supermarkets")
    .select("id, name, opens_at, closes_at, open_24h, supermarket_branches!inner(id, label, address, lat, lng)")
    .eq("id", supermarketId)
    .eq("is_active", true)
    .eq("supermarket_branches.is_active", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const [nearest] = data.supermarket_branches
    .map((branch) => ({
      ...branch,
      distance: haversineKm(dropoffLat, dropoffLng, branch.lat, branch.lng),
    }))
    .sort((a, b) => a.distance - b.distance);

  return nearest
    ? {
        supermarketId: data.id,
        supermarketName: data.name,
        status: storeStatus(data),
        branchId: nearest.id,
        branchLabel: nearest.label,
        address: nearest.address,
        lat: nearest.lat,
        lng: nearest.lng,
      }
    : null;
}

function validErrandRoute(body) {
  const { dropoff_lat, dropoff_lng, package_type, delivery_type } = body;
  return (
    Number.isFinite(dropoff_lat) && Math.abs(dropoff_lat) <= 90 &&
    Number.isFinite(dropoff_lng) && Math.abs(dropoff_lng) <= 180 &&
    PACKAGE_TYPES.includes(package_type) &&
    (delivery_type == null || DELIVERY_TYPES.includes(delivery_type))
  );
}

async function roadLeg(fromLat, fromLng, toLat, toLng) {
  try {
    return { ...(await fetchRoadRoute(fromLat, fromLng, toLat, toLng)), estimated: false };
  } catch (error) {
    console.warn("Road routing failed, using distance estimate:", error.message);
    return { ...estimateRoadRoute(fromLat, fromLng, toLat, toLng), estimated: true };
  }
}

// The supermarkets the customer chose: supermarket_ids (one or two), or the
// older supermarket_id. Returns a list of ids, or { error }.
function chosenSupermarkets(body) {
  const ids = Array.isArray(body.supermarket_ids) ? body.supermarket_ids : [body.supermarket_id];
  if (!ids.length || ids.length > MAX_ERRAND_STOPS || !ids.every(isUuid)) {
    return { error: `Choose one or ${MAX_ERRAND_STOPS} approved supermarkets.` };
  }
  if (new Set(ids).size !== ids.length) return { error: "Choose two different supermarkets." };
  return { ids };
}

// The nearest branch of each chosen supermarket, in visiting order (farthest
// from the customer first). Each has `choice`: its place in the customer's list.
async function errandShops(body) {
  const chosen = chosenSupermarkets(body);
  if (chosen.error) return chosen;
  const branches = await Promise.all(
    chosen.ids.map((id) => findNearestBranch(id, body.dropoff_lat, body.dropoff_lng))
  );
  if (branches.some((branch) => !branch)) return { error: "Choose an approved supermarket." };
  // At night only 24-hour stores take orders.
  const closed = branches.find((branch) => !branch.status.open);
  if (closed) {
    return { error: `${closed.supermarketName} is closed now (${closed.status.label.replace("Closed · ", "")}). Choose a store that’s open.` };
  }
  const order = visitOrder(branches, body.dropoff_lat, body.dropoff_lng);
  return { shops: order.map((choice) => ({ ...branches[choice], choice })) };
}

// Prices the whole route: shop → (shop →) customer, plus the extra-shop fee.
async function quoteErrand(shops, body) {
  await refreshSettings();
  const points = [...shops.map((shop) => [shop.lat, shop.lng]), [body.dropoff_lat, body.dropoff_lng]];
  const legs = await Promise.all(points.slice(1).map((to, i) => roadLeg(...points[i], ...to)));
  const distanceKm = legs.reduce((sum, leg) => sum + leg.distanceKm, 0);
  // Shopping has one speed: a rider comes now (older apps may still send "Express").
  const errand = priceErrand(distanceKm, body.package_type, "Standard", shops.length - 1);
  const names = shops.map((shop) => `${shop.supermarketName} ${shop.branchLabel}`);
  return {
    ...errand,
    durationMinutes: legs.reduce((sum, leg) => sum + (leg.durationMinutes || 0), 0),
    estimated: legs.some((leg) => leg.estimated),
    branch: names.join(" → "),
    branches: names,
  };
}

app.post("/api/errand-quote", quoteLimiter, requireCustomer, async (req, res) => {
  try {
    const body = req.body ?? {};
    if (!validErrandRoute(body)) {
      return res.status(400).json({ error: "Select a drop-off address, bag size, and speed." });
    }
    if (!inServiceArea(body.dropoff_lat, body.dropoff_lng)) {
      return res.status(400).json({ error: SERVICE_AREA_MESSAGE });
    }

    const { shops, error: shopError } = await errandShops(body);
    if (shopError) return res.status(400).json({ error: shopError });

    return res.json({ pricing: await quoteErrand(shops, body) });
  } catch (error) {
    console.error("Errand quote failed:", error.message);
    return res.status(503).json({ error: "We could not price this errand right now. Please try again." });
  }
});

// Creates the errand in awaiting_payment. Riders only see it after the
// prepayment (fee + goods budget) is verified.
app.post("/api/errands", deliveryLimiter, requireCustomer, async (req, res) => {
  try {
    const body = req.body ?? {};
    const { dropoff_address, recipient_name, recipient_phone, notes } = body;

    const isText = (value, max) =>
      typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

    if (!validErrandRoute(body) || !isText(dropoff_address, 500)) {
      return res.status(400).json({ error: "Select a drop-off address, bag size, and speed." });
    }
    if (addressProblem(dropoff_address)) {
      return res.status(400).json({ error: `Drop-off: ${addressProblem(dropoff_address)}` });
    }
    if (!inServiceArea(body.dropoff_lat, body.dropoff_lng)) {
      return res.status(400).json({ error: SERVICE_AREA_MESSAGE });
    }
    if (!isText(recipient_name, 150)) {
      return res.status(400).json({ error: "Enter who will receive the groceries." });
    }
    const digits = String(recipient_phone ?? "").replace(/\D/g, "");
    const phone = digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
    if (!/^0[789]\d{9}$/.test(phone)) {
      return res.status(400).json({ error: "Enter a valid Nigerian phone number, such as 08012345678." });
    }
    if (notes != null && (typeof notes !== "string" || notes.length > 2000)) {
      return res.status(400).json({ error: "Notes must be 2,000 characters or fewer." });
    }
    const isGift = body.is_gift === true;
    const giftMessage = isGift && typeof body.gift_message === "string" ? body.gift_message.trim().slice(0, 300) : "";

    const { shops, error: shopError } = await errandShops(body);
    if (shopError) return res.status(400).json({ error: shopError });

    // Items say which of the customer's chosen shops they're from (shop: 0 or
    // 1); stored as the shop's place in the visiting order.
    const visitIndex = new Map(shops.map((shop, index) => [shop.choice, index]));
    const rawItems = Array.isArray(body.items)
      ? body.items.map((item) => ({ ...item, stop: shops.length > 1 ? visitIndex.get(Number(item?.shop ?? 0)) : 0 }))
      : body.items;
    if (Array.isArray(rawItems) && rawItems.some((item) => item.stop == null)) {
      return res.status(400).json({ error: "Each item needs to be from one of your chosen supermarkets." });
    }
    const basket = await buildBasket(rawItems);
    if (basket.error) {
      return res.status(400).json({ error: basket.error });
    }
    // Drinks with alcohol and smoking items: adults only.
    const adultOrder = hasAdultItems(basket.lines);
    if (adultOrder && body.adult_confirmed !== true) {
      return res.status(400).json({ error: "Your list has 18+ items. Confirm you’re 18 or older to order them.", field: "adult" });
    }
    // Big or heavy lists need a bigger shopping size (and a rider who can carry it).
    body.package_type = biggerSize(body.package_type, suggestedShoppingSize(basket.lines));
    // Money for shopping bags at the till goes into the grocery money (unspent comes back as Hokada Change).
    const bags = bagMoney(body.package_type, BAG_PRICE);
    basket.goodsTotal += bags.amount;
    if (shops.length > 1) {
      const empty = shops.find((_shop, index) => !basket.lines.some((line) => line.stop === index));
      if (empty) return res.status(400).json({ error: `Add at least one item for ${empty.supermarketName}, or remove it.` });
    }
    const shoppingList = (
      shops.length > 1
        ? shops
            .map(
              (shop, index) =>
                `${shop.supermarketName}:\n${basket.lines.filter((line) => line.stop === index).map(describeBasketLine).join("\n")}`
            )
            .join("\n\n")
        : basket.lines.map(describeBasketLine).join("\n")
    ).slice(0, 1900) +
      (bags.amount > 0 ? `\n\nShopping bags: up to ${bags.bags} (₦${bags.amount.toLocaleString("en-NG")} included in the grocery money)` : "");

    const pricing = await quoteErrand(shops, body);
    const [branch] = shops;

    // A promo / friend's code, or the customer's reward credit: off the fees only.
    const discount = await rewards.claimDiscount(
      req.customer.id,
      body.discount_code,
      Math.round((pricing.total + basket.serviceFee) * 100)
    );
    if (discount.error) return res.status(400).json({ error: discount.error, field: "discount_code" });

    const { data: delivery, error } = await supabase
      .from("deliveries")
      .insert({
        discount_kobo: discount.discountKobo,
        discount_label: discount.label,
        delivery_kind: "errand",
        supermarket_id: branch.supermarketId,
        supermarket_branch_id: branch.branchId,
        shopping_list: shoppingList,
        errand_items:
          shops.length > 1
            ? basket.lines
            : basket.lines.map((line) => {
                const oneShop = { ...line };
                delete oneShop.stop;
                return oneShop;
              }),
        errand_stops:
          shops.length > 1
            ? shops.map((shop) => ({
                supermarketId: shop.supermarketId,
                name: `${shop.supermarketName} ${shop.branchLabel}`,
                address: shop.address,
                lat: shop.lat,
                lng: shop.lng,
              }))
            : null,
        goods_estimate: basket.itemsTotal,
        goods_budget: basket.goodsTotal,
        service_fee: basket.serviceFee,

        customer_id: req.customer.id,
        customer_name: req.customer.user_metadata?.full_name || "HOKADA Customer",

        pickup_address: `${branch.supermarketName} ${branch.branchLabel} — ${branch.address}`,
        pickup_lat: branch.lat,
        pickup_lng: branch.lng,
        dropoff_address: dropoff_address.trim(),
        dropoff_lat: body.dropoff_lat,
        dropoff_lng: body.dropoff_lng,

        recipient_name: recipient_name.trim(),
        recipient_phone: phone,
        package_type: body.package_type,
        package_description: isGift ? "Groceries (gift)" : "Groceries",
        delivery_type: "Standard",
        notes:
          [adultOrder ? "🔞 18+ items: check the receiver is 18 or older before handing over." : "", typeof notes === "string" ? notes.trim() : ""]
            .filter(Boolean)
            .join("\n") || null,
        is_gift: isGift,
        gift_message: giftMessage || null,

        delivery_fee: pricing.total,
        rider_share: riderShareFor(body.package_type),
        distance_km: pricing.distanceKm,
        rider_earnings: 0,
        // Find the rider first; the customer pays once one accepts.
        status: "searching",
        riders_notified_at: new Date().toISOString(),
        payment_status: "unpaid",
        payment_provider: null,
        payment_reference: null,
        payment_amount_kobo: null,
        paid_at: null,
      })
      .select("*")
      .single();

    if (error) {
      await discount.release();
      throw error;
    }
    await discount.attach(delivery.id);
    announceNewOrder(delivery.id);
    return res.status(201).json({ delivery, pricing, basket });
  } catch (error) {
    console.error("Errand creation failed:", error.message);
    return res.status(500).json({ error: "Could not create your errand. Please try again." });
  }
});

async function getRiderErrandAtStore(deliveryId, riderId) {
  const { data, error } = await supabase
    .from("deliveries")
    .select("id, customer_id, status, delivery_kind, goods_budget, errand_items, errand_stops, updated_at")
    .eq("id", deliveryId)
    .eq("rider_id", riderId)
    .eq("delivery_kind", "errand")
    .eq("status", "arrived")
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Two-shop orders: tell the customer the first shop is done.
function notifyNextShop(delivery, doneIndex) {
  const stops = errandStops(delivery) || [];
  const done = stops[doneIndex];
  const next = stops[doneIndex + 1];
  if (!next) return;
  push.toCustomer(delivery.customer_id, {
    title: "First shop done 🛒",
    body: done?.skipped
      ? `Nothing on your ${done.name} list was there. Your rider is heading to ${next.name}.`
      : `Your rider finished at ${done?.name || "the first shop"} and is heading to ${next.name}.`,
    url: customerOrderUrl(delivery.id),
    tag: `order-${delivery.id}`,
  });
}

// Two-shop orders: nothing on this shop's list was there. The rider moves on
// to the next shop without a receipt. At the last shop this only works if the
// first shop sold something (otherwise the whole order is closed and refunded
// with "nothing found").
app.post("/api/rider/deliveries/:deliveryId/skip-shop", chatLimiter, requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const errand = await getRiderErrandAtStore(req.params.deliveryId, req.rider.id);
    const stops = errandStops(errand);
    if (!errand || !stops) return res.status(409).json({ error: "This only works on a two-shop order while shopping." });
    const stopIndex = currentStopIndex(errand);
    if (stopIndex >= stops.length) return res.status(409).json({ error: "Every shop is already done." });
    if (!nothingFoundAtStop(errand, stopIndex)) {
      return res.status(409).json({ error: "Mark every item at this shop as not found first." });
    }
    const spentBefore = spentAtStops(errand);
    const last = stopIndex === stops.length - 1;
    if (last && spentBefore <= 0) {
      return res.status(409).json({ error: "Nothing was bought at either shop. Use “Nothing found — close order” instead." });
    }

    const nextStops = stops.map((stop, index) => (index === stopIndex ? { ...stop, skipped: true, spent: 0 } : stop));
    const lastReceipt = [...nextStops].reverse().find((stop) => stop.receiptPath)?.receiptPath;
    const update = last
      ? { errand_stops: nextStops, receipt_path: lastReceipt, goods_spent: spentBefore }
      : { errand_stops: nextStops };
    const { data, error } = await supabase
      .from("deliveries")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", errand.id)
      .eq("rider_id", req.rider.id)
      .eq("status", "arrived")
      .eq("updated_at", errand.updated_at)
      .select(DELIVERY_SELECT)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(409).json({ error: "The errand changed while saving. Refresh and try again." });
    if (!last) notifyNextShop(data, stopIndex);
    return res.json({ delivery: data });
  } catch (error) {
    console.error("Could not skip shop:", error.message);
    return res.status(500).json({ error: "Could not move on to the next shop." });
  }
});

// Step 1 of receipt upload: a one-time signed URL for a private object.
app.post("/api/rider/deliveries/:deliveryId/receipt-upload", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  const extension = extensions[req.body?.contentType];
  if (!extension) {
    return res.status(400).json({ error: "Upload a JPEG, PNG, or WebP photo." });
  }

  try {
    const errand = await getRiderErrandAtStore(req.params.deliveryId, req.rider.id);
    if (!errand) {
      return res.status(409).json({ error: "Receipts can only be uploaded while you are at the store." });
    }

    const path = `${errand.id}/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .createSignedUploadUrl(path);

    if (error) throw error;
    return res.json({ path: data.path, token: data.token });
  } catch (error) {
    console.error("Could not prepare receipt upload:", error.message);
    return res.status(500).json({ error: "Could not prepare the receipt upload." });
  }
});

// Step 2: confirm the uploaded receipt and the amount actually spent.
app.post("/api/rider/deliveries/:deliveryId/receipt", requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  const { path, goodsSpent } = req.body ?? {};
  if (
    typeof path !== "string" ||
    !RECEIPT_PATH_PATTERN.test(path) ||
    !path.startsWith(`${req.params.deliveryId}/`)
  ) {
    return res.status(400).json({ error: "Invalid receipt upload." });
  }

  const spent = Math.round(Number(goodsSpent) * 100) / 100;
  if (!Number.isFinite(spent) || spent <= 0) {
    return res.status(400).json({ error: "Enter the total on the receipt." });
  }

  try {
    const errand = await getRiderErrandAtStore(req.params.deliveryId, req.rider.id);
    if (!errand) {
      return res.status(409).json({ error: "Receipts can only be submitted while you are at the store." });
    }
    const stops = errandStops(errand);
    const stopIndex = currentStopIndex(errand);
    if (stops && stopIndex >= stops.length) {
      return res.status(409).json({ error: "Every shop on this order already has its receipt." });
    }
    const spentBefore = spentAtStops(errand);
    if (spentBefore + spent > Number(errand.goods_budget)) {
      return res.status(400).json({
        error: spentBefore
          ? `With the first shop's ${nairaText(spentBefore)}, that's above what the customer paid for groceries. Ask the customer in chat what to remove.`
          : "The receipt total is above what the customer paid for groceries. Ask the customer in chat what to remove.",
      });
    }
    const unchecked = stops ? linesLeftAtStop(errand, stopIndex) : itemsLeftToCheck(errand);
    if (unchecked > 0) {
      return res.status(409).json({
        error: `Mark every item as found or not found first (${unchecked} left).`,
      });
    }

    const [folder, fileName] = path.split("/");
    const { data: files, error: listError } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .list(folder, { search: fileName });

    if (listError) throw listError;
    if (!files?.some((file) => file.name === fileName)) {
      return res.status(400).json({ error: "The receipt photo was not uploaded. Try again." });
    }
    if (!(await checkUploadedPhoto(supabase, RECEIPT_BUCKET, path))) {
      return res.status(400).json({ error: "That receipt isn't a picture we can use. Take the photo again." });
    }

    // Two shops: this receipt is for the current shop; the order's total
    // (goods_spent) is only set once the last shop is done.
    let update = { receipt_path: path, goods_spent: spent };
    if (stops) {
      const nextStops = stops.map((stop, index) => (index === stopIndex ? { ...stop, receiptPath: path, spent } : stop));
      const finished = stopIndex === stops.length - 1;
      update = finished
        ? { errand_stops: nextStops, receipt_path: path, goods_spent: spentBefore + spent }
        : { errand_stops: nextStops };
    }
    const { data, error } = await supabase
      .from("deliveries")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", errand.id)
      .eq("rider_id", req.rider.id)
      .eq("status", "arrived")
      .eq("updated_at", errand.updated_at)
      .select(DELIVERY_SELECT)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(409).json({ error: "The errand changed while saving. Refresh and try again." });
    }
    if (stops && data.goods_spent == null) notifyNextShop(data, stopIndex);
    return res.json({ delivery: data });
  } catch (error) {
    console.error("Could not save receipt:", error.message);
    return res.status(500).json({ error: "Could not save the receipt." });
  }
});

// Every address the customer has had things delivered to, newest first, with
// the last order there (for "order again").
function addressKey(address) {
  return String(address || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 500);
}

// Remove an address from "My addresses" (past orders keep it).
app.delete("/api/my-addresses", chatLimiter, requireCustomer, async (req, res) => {
  const key = addressKey(req.body?.address);
  if (!key) return res.status(400).json({ error: "Choose an address to remove." });
  try {
    const { error } = await supabase
      .from("customer_hidden_addresses")
      .upsert({ customer_id: req.customer.id, address_key: key }, { onConflict: "customer_id,address_key" });
    if (error) throw error;
    res.json({ removed: true });
  } catch (error) {
    console.error("Could not remove address:", error.message);
    res.status(500).json({ error: "Could not remove this address. Try again." });
  }
});

app.get("/api/my-addresses", requireCustomer, async (req, res) => {
  try {
    const { data: hiddenRows, error: hiddenError } = await supabase
      .from("customer_hidden_addresses")
      .select("address_key, hidden_at")
      .eq("customer_id", req.customer.id);
    if (hiddenError) throw hiddenError;
    // Removed addresses stay hidden until a new order goes there.
    const hiddenAt = new Map((hiddenRows || []).map((row) => [row.address_key, Date.parse(row.hidden_at)]));
    const { data, error } = await supabase
      .from("deliveries")
      .select("id, dropoff_address, dropoff_lat, dropoff_lng, recipient_name, recipient_phone, delivery_kind, status, created_at")
      .eq("customer_id", req.customer.id)
      .not("dropoff_address", "is", null)
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw error;
    const places = new Map();
    for (const order of data || []) {
      const key = addressKey(order.dropoff_address);
      if (!key || (hiddenAt.has(key) && Date.parse(order.created_at) <= hiddenAt.get(key))) continue;
      const place = places.get(key);
      if (place) {
        place.orders += 1;
        if (order.status === "delivered") place.delivered += 1;
        continue;
      }
      places.set(key, {
        address: order.dropoff_address.trim(),
        coords: order.dropoff_lat != null && order.dropoff_lng != null ? { lat: Number(order.dropoff_lat), lng: Number(order.dropoff_lng) } : null,
        recipientName: order.recipient_name || "",
        recipientPhone: order.recipient_phone || "",
        lastOrderId: order.id,
        lastKind: order.delivery_kind || "parcel",
        lastUsed: order.created_at,
        orders: 1,
        delivered: order.status === "delivered" ? 1 : 0,
      });
    }
    res.json({ addresses: [...places.values()].slice(0, 50) });
  } catch (error) {
    console.error("Could not load addresses:", error.message);
    res.status(500).json({ error: "Could not load your addresses." });
  }
});

// Short-lived link to view the receipt, for the customer who owns the errand.
// "Order again": a fresh draft from one of the customer's past orders, with
// today's prices. Items no longer on the price list are left out (and counted).
app.get("/api/deliveries/:deliveryId/reorder", requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select(
        "id, delivery_kind, pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, recipient_name, recipient_phone, package_type, notes, supermarket_id, errand_items, errand_stops"
      )
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "Order not found." });

    const base = {
      dropoff: delivery.dropoff_address || "",
      dropoffCoords:
        delivery.dropoff_lat != null && delivery.dropoff_lng != null
          ? { lat: Number(delivery.dropoff_lat), lng: Number(delivery.dropoff_lng) }
          : null,
      recipientName: delivery.recipient_name || "",
      recipientPhone: delivery.recipient_phone || "",
      packageSize: delivery.package_type || "Small",
      notes: delivery.notes || "",
    };

    if (delivery.delivery_kind !== "errand") {
      return res.json({
        kind: "parcel",
        draft: {
          ...base,
          pickup: delivery.pickup_address || "",
          pickupCoords:
            delivery.pickup_lat != null && delivery.pickup_lng != null
              ? { lat: Number(delivery.pickup_lat), lng: Number(delivery.pickup_lng) }
              : null,
        },
      });
    }

    const stops = Array.isArray(delivery.errand_stops) ? delivery.errand_stops : [];
    const supermarketIds = stops.length
      ? stops.map((stop) => stop.supermarketId).filter(Boolean)
      : [delivery.supermarket_id].filter(Boolean);
    const oldLines = (Array.isArray(delivery.errand_items) ? delivery.errand_items : []).filter(
      (line) => line && Number.isInteger(line.quantity) && line.quantity > 0
    );
    const ids = [...new Set(oldLines.map((line) => line.itemId).filter((id) => id != null))];
    let catalog = new Map();
    if (ids.length) {
      const { data: rows, error: itemsError } = await supabase
        .from("grocery_items")
        .select(GROCERY_ITEM_COLUMNS)
        .in("id", ids)
        .eq("is_active", true);
      if (itemsError) throw itemsError;
      catalog = new Map(rows.map((row) => [row.id, row]));
    }
    let missing = 0;
    const lines = [];
    for (const line of oldLines) {
      const shop = Number.isInteger(line.stop) && line.stop < supermarketIds.length ? line.stop : 0;
      if (line.itemId != null) {
        const row = catalog.get(line.itemId);
        if (!row) {
          missing += 1;
          continue;
        }
        lines.push({ itemId: row.id, name: row.name, size: row.size || "", unitPrice: row.estimated_price, quantity: line.quantity, shop });
      } else if (typeof line.name === "string" && Number.isFinite(Number(line.unitPrice))) {
        lines.push({ itemId: null, name: line.name, size: "", unitPrice: Math.round(Number(line.unitPrice)), quantity: line.quantity, shop });
      }
    }
    return res.json({ kind: "errand", draft: { ...base, supermarketIds, lines }, missing });
  } catch (error) {
    console.error("Could not load order to repeat:", error.message);
    return res.status(500).json({ error: "Could not copy this order. Try again." });
  }
});

app.get("/api/deliveries/:deliveryId/receipt", requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) {
    return res.status(400).json({ error: "Invalid delivery ID." });
  }

  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, receipt_path, errand_stops")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();

    if (error) throw error;
    const stops = errandStops(delivery);
    const stopIndex = Number(req.query.stop);
    const receiptPath =
      stops && Number.isInteger(stopIndex) ? stops[stopIndex]?.receiptPath : delivery?.receipt_path;
    if (!receiptPath) {
      return res.status(404).json({ error: "No receipt has been uploaded yet." });
    }

    const { data, error: signError } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .createSignedUrl(receiptPath, 300);

    if (signError) throw signError;
    return res.json({ url: data.signedUrl });
  } catch (error) {
    console.error("Could not load receipt:", error.message);
    return res.status(500).json({ error: "Could not load the receipt." });
  }
});

// Settles a payment left "pending" (the customer closed Paystack before
// returning, or the webhook never arrived). Paystack decides:
// success → recorded as paid; abandoned/failed/missing → released so the
// customer can pay again; anything else → still pending.
// Settle a delivery stuck on "pending" by asking Paystack what happened:
// record a successful payment, or release an abandoned one so it can be paid
// again. Used by the customer's order page and the admin page.
async function settlePendingPayment(delivery) {
  if (delivery.payment_status !== "pending" || !delivery.payment_reference) {
    return { paymentStatus: delivery.payment_status };
  }

  const reference = delivery.payment_reference;
  const referenceStatus = await inspectPaystackReference(reference);

  if (referenceStatus === "success") {
    const verification = await verifyAndRecordPayment(reference);
    if (verification.verified) return { paymentStatus: "paid" };
    return {
      paymentStatus: "pending",
      message: "Paystack shows a payment we could not match to this delivery. Do not pay again; contact support.",
    };
  }

  const age = Date.now() - Date.parse(delivery.updated_at || "");
  const settled = ["missing", "abandoned", "failed"].includes(referenceStatus);
  if (settled && (!Number.isFinite(age) || age >= PAYMENT_RESERVATION_GRACE_MS) && !delivery.paid_at) {
    const { data: released, error: releaseError } = await supabase
      .from("deliveries")
      .update({
        payment_status: "unpaid",
        payment_provider: null,
        payment_reference: null,
        payment_amount_kobo: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", delivery.id)
      .eq("payment_status", "pending")
      .eq("payment_reference", reference)
      .is("paid_at", null)
      .select("id")
      .maybeSingle();

    if (releaseError) throw releaseError;
    if (released) return { paymentStatus: "unpaid" };
  }

  return {
    paymentStatus: "pending",
    message:
      referenceStatus === "active"
        ? "Paystack hasn't received this payment. If you chose bank transfer, it can take a few minutes after you send it. If you didn't pay, you haven't been charged."
        : "Your last payment is still being processed. Check again in a few minutes.",
  };
}

app.post(
  "/api/deliveries/:deliveryId/check-payment",
  paymentLimiter,
  requireConfiguration,
  requireCustomer,
  async (req, res) => {
    if (!isUuid(req.params.deliveryId)) {
      return res.status(400).json({ error: "Invalid delivery ID." });
    }

    try {
      const { data: delivery, error } = await supabase
        .from("deliveries")
        .select("id, customer_id, payment_status, payment_provider, payment_reference, payment_amount_kobo, paid_at, updated_at")
        .eq("id", req.params.deliveryId)
        .eq("customer_id", req.customer.id)
        .maybeSingle();

      if (error) throw error;
      if (!delivery) return res.status(404).json({ error: "Delivery not found." });
      return res.json(await settlePendingPayment(delivery));
    } catch (checkError) {
      console.error("Payment check failed:", checkError.message);
      return res.status(502).json({ error: "Could not check the payment right now. Please try again." });
    }
  }
);

// Initialize payment for the authenticated owner of the delivery.
app.post(
  "/api/payments/initialize",
  paymentLimiter,
  requireConfiguration,
  requireCustomer,
  async (req, res) => {
    try {
      const { deliveryId } = req.body ?? {};

      if (typeof deliveryId !== "string" || !deliveryId.trim()) {
        return res.status(400).json({
          error: "A delivery ID is required.",
        });
      }

      // Use the email verified by the Supabase session, not browser input.
      if (!req.customer.email) {
        return res.status(400).json({
          error: "Your account needs a valid email address.",
        });
      }

      const delivery = await getDelivery(deliveryId);

      if (!delivery) {
        return res.status(404).json({
          error: "Delivery not found.",
        });
      }

      if (delivery.customer_id !== req.customer.id) {
        return res.status(403).json({
          error: "You are not authorized to pay for this delivery.",
        });
      }

      if (delivery.payment_status === "unpaid" && ["searching", "pending"].includes(delivery.status)) {
        return res.status(409).json({
          error: "We're still finding your rider. You pay once a rider accepts.",
        });
      }
      if (!payableStatusesFor(delivery).includes(delivery.status)) {
        return res.status(409).json({
          error:
            delivery.delivery_kind === "errand"
              ? "This errand is not waiting for payment."
              : "Payment becomes available when your rider reaches the drop-off location.",
        });
      }

      if (delivery.payment_status === "paid") {
        return res.status(409).json({
          error: "This delivery has already been paid for.",
        });
      }

      // Recover a stale reservation only when Paystack explicitly
      // confirms that its reference does not exist.
      if (delivery.payment_status === "pending") {
        if (
          delivery.payment_provider !== "paystack" ||
          !delivery.payment_reference ||
          delivery.paid_at
        ) {
          return res.status(409).json({
            error: "This payment needs verification before retrying.",
          });
        }

        const reservationAge = Date.now() - Date.parse(delivery.updated_at || "");
        if (
          Number.isFinite(reservationAge) &&
          reservationAge < PAYMENT_RESERVATION_GRACE_MS
        ) {
          return res.status(409).json({
            error:
              "A payment checkout is being initialized or may still be processing. Wait a couple of minutes, then check your payment status before retrying.",
          });
        }

        const oldReference = delivery.payment_reference;
        const oldAmount = delivery.payment_amount_kobo;
        const referenceStatus =
          await inspectPaystackReference(oldReference);

        if (referenceStatus === "success") {
          // A successful transaction must be verified against the delivery,
          // amount, currency, reference, and metadata before retry is blocked.
          const verification = await verifyAndRecordPayment(oldReference);

          if (verification.verified) {
            return res.status(409).json({
              error:
                "This delivery has already been paid for. Refresh your delivery history to see the confirmed payment.",
            });
          }

          return res.status(409).json({
            error:
              "Paystack reports a successful transaction, but it could not be safely matched to this delivery. Do not pay again; contact support to check the payment.",
          });
        }

        if (!["missing", "abandoned", "failed"].includes(referenceStatus)) {
          return res.status(409).json({
            error:
              "Your previous payment may still be processing. HOKADA has kept it protected from duplicate charges. Please retry verification or check again shortly.",
          });
        }

        const { data: released, error: releaseError } = await supabase
          .from("deliveries")
          .update({
            payment_status: "unpaid",
            payment_provider: null,
            payment_reference: null,
            payment_amount_kobo: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", delivery.id)
          .eq("customer_id", req.customer.id)
          .eq("payment_status", "pending")
          .eq("payment_provider", "paystack")
          .eq("payment_reference", oldReference)
          .eq("payment_amount_kobo", oldAmount)
          .is("paid_at", null)
          .select("id")
          .maybeSingle();

        if (releaseError) throw releaseError;

        if (!released) {
          return res.status(409).json({
            error:
              "The payment changed while being checked. Refresh your delivery and try again.",
          });
        }

        // Continue through the normal flow below to create a fresh
        // reference and initialize a new Paystack checkout.
        delivery.payment_status = "unpaid";
      }

      if (delivery.payment_status !== "unpaid") {
        return res.status(409).json({
          error: "This delivery cannot be paid in its current state.",
        });
      }

      const totalKobo = Math.round(paymentAmountNaira(delivery) * 100);
      if (!Number.isSafeInteger(totalKobo) || totalKobo < 100) {
        return res.status(400).json({ error: "The saved delivery fee is invalid." });
      }

      // Hokada Change first: covers all of it, or part and the card pays the rest.
      let walletKobo = Number(delivery.wallet_paid_kobo || 0);
      if (req.body?.useWallet === true && walletKobo === 0) {
        const { data: applied, error: walletError } = await supabase.rpc("pay_with_wallet", {
          p_delivery_id: delivery.id,
          p_customer_id: req.customer.id,
        });
        if (walletError) throw walletError;
        const result = Array.isArray(applied) ? applied[0] : applied;
        walletKobo = Number(result?.wallet_kobo || 0);
        if (result?.fully_paid) {
          // The rider is read again: the database started the job if one
          // was holding the order.
          const paidNow = await getDelivery(delivery.id).catch(() => null);
          if (paidNow?.status === "accepted" && paidNow.rider_id) startHeldJob(paidNow);
          else afterWalletPayment(delivery);
          return res.json({ paidWithWallet: true, deliveryId: delivery.id, walletKobo });
        }
      }

      const amountKobo = totalKobo - walletKobo;
      if (!Number.isSafeInteger(amountKobo) || amountKobo < 100) {
        return res.status(400).json({
          error: "The saved delivery fee is invalid.",
        });
      }

      const reference = `hokada_${crypto.randomUUID()}`;

      // Reserve the delivery only if it is still unpaid and owned by this user.
      const { data: saved, error: saveError } = await supabase
        .from("deliveries")
        .update({
          payment_status: "pending",
          payment_provider: "paystack",
          payment_reference: reference,
          payment_amount_kobo: amountKobo,
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id)
        .eq("customer_id", req.customer.id)
        .eq("payment_status", "unpaid")
        .in("status", payableStatusesFor(delivery))
        .select("id")
        .maybeSingle();

      if (saveError) throw saveError;

      if (!saved) {
        return res.status(409).json({
          error:
            "Payment or delivery status changed. Refresh and try again.",
        });
      }


      const transaction = await paystackRequest("/transaction/initialize", {
        email: req.customer.email,
        amount: amountKobo,
        currency: "NGN",
        reference,
        metadata: {
          delivery_id: String(delivery.id),
          wallet_kobo: walletKobo,
          // "Cancel payment" on Paystack comes back to the order, which asks
          // whether to try again or cancel the order.
          cancel_action: `${SITE_URL}/app/?paystack=cancelled&order=${delivery.id}#/track/${delivery.id}`,
        },
        callback_url:
          process.env.PAYSTACK_CALLBACK_URL ||
          `${SITE_URL}/app/payment-callback`,
      });

      return res.json({
        authorizationUrl: transaction.authorization_url,
        reference: transaction.reference,
      });
    } catch (error) {
      console.error("Payment initialization failed:", error.message);

      // Keep a pending reference if the Paystack response is uncertain.
      // Clearing it could orphan a transaction that Paystack initialized.
      return res.status(500).json({
        error: "Could not start payment. Please try again.",
      });
    }
  }
);

// Verify only references belonging to the authenticated customer.
app.get(
  "/api/payments/verify/:reference",
  verificationLimiter,
  requireConfiguration,
  requireCustomer,
  async (req, res) => {
    try {
      const reference = req.params.reference;

      // Money added to Hokada Change.
      if (isTopupReference(reference)) {
        const { data: owned, error: ownedError } = await supabase
          .from("wallet_topups")
          .select("id")
          .eq("reference", reference)
          .eq("customer_id", req.customer.id)
          .maybeSingle();
        if (ownedError) throw ownedError;
        if (!owned) return res.status(404).json({ error: "Payment not found for your account." });
        const topup = await walletTopups.settleTopup(reference);
        const amount = `₦${Math.round(Number(topup.amountKobo || 0) / 100).toLocaleString("en-NG")}`;
        if (topup.status === "credited") return res.json({ success: true, topup: true, message: `${amount} added to your Hokada Change.` });
        if (topup.status === "pending") {
          return res.status(202).json({ success: false, status: "pending", error: "Your transfer is still on its way. Check again in a minute." });
        }
        if (topup.status === "refunded" || topup.status === "refunding" || topup.status === "refund_failed") {
          return res.json({ success: true, topup: true, returned: true, message: `${topup.reason} Your ${amount} is being sent back.` });
        }
        return res.status(400).json({ success: false, status: "unverified", error: "This top-up wasn't paid. You haven't been charged." });
      }

      // A tip for the rider (paid after delivery).
      if (typeof reference === "string" && /^hokada_tip_[0-9a-f-]{36}$/i.test(reference)) {
        const { data: tipped, error: tipError } = await supabase
          .from("deliveries")
          .select("id")
          .eq("tip_reference", reference)
          .eq("customer_id", req.customer.id)
          .maybeSingle();
        if (tipError) throw tipError;
        if (!tipped) return res.status(404).json({ error: "Payment not found for your account." });
        const tip = await rewards.recordTip(reference);
        if (!tip.verified) {
          const pending = ["pending", "ongoing", "processing", "queued"].includes(tip.status);
          return res.status(pending ? 202 : 400).json({
            success: false,
            status: pending ? "pending" : "unverified",
            error: pending ? "Your tip is still being processed. Check again in a minute." : "Your tip wasn't paid. You haven't been charged.",
          });
        }
        return res.json({ success: true, deliveryId: tipped.id, tip: true });
      }

      if (
        typeof reference !== "string" ||
        !/^hokada_[0-9a-f-]{36}$/i.test(reference)
      ) {
        return res.status(400).json({
          error: "Invalid payment reference.",
        });
      }

      const { data: ownedDelivery, error: ownershipError } = await supabase
        .from("deliveries")
        .select("id")
        .eq("payment_reference", reference)
        .eq("customer_id", req.customer.id)
        .maybeSingle();

      if (ownershipError) throw ownershipError;

      if (!ownedDelivery) {
        return res.status(404).json({
          error: "Payment not found for your account.",
        });
      }

      const result = await verifyAndRecordPayment(reference);

      if (!result.verified) {
        const pending = result.status === "pending";

        return res.status(pending ? 202 : 400).json({
          success: false,
          status: result.status || "unverified",
          error: result.message,
        });
      }

      // This response shape matches the current React callback.
      return res.json({
        success: true,
        deliveryId: result.delivery.id,
      });
    } catch (error) {
      console.error("Payment verification failed:", error.message);

      return res.status(500).json({
        error: "Could not verify payment. Please try again.",
      });
    }
  }
);

/*
 * =========================================================
 * ADMIN
 * =========================================================
 * Only accounts whose Supabase app_metadata.role is "admin" may use these
 * routes. app_metadata can only be changed with the service-role key, so a
 * user can never make themselves an admin.
 */
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many admin requests. Please wait a moment." },
});

function requireAdmin(req, res, next) {
  if (req.customer?.app_metadata?.role !== "admin") {
    return res.status(403).json({ error: "This account is not an admin." });
  }
  return next();
}

// Admin actions need two-step login: the session token must say the 6-digit
// code was entered ("aal2"). The token was already checked by requireCustomer.
function sessionAssuranceLevel(req) {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return payload.aal || "aal1";
  } catch {
    return "aal1";
  }
}

async function adminTwoStepOn(userId) {
  const { data, error } = await supabase.auth.admin.mfa.listFactors({ userId });
  if (error) throw error;
  return (data?.factors || []).some((factor) => factor.status === "verified");
}

// Two-step login is asked for once the admin has finished setting it up.
// (Optional for now, until the admin installs an authenticator app.)
async function adminTwoStepPassed(req) {
  if (sessionAssuranceLevel(req) === "aal2") return true;
  return !(await adminTwoStepOn(req.customer.id));
}

async function requireAdminTwoStep(req, res, next) {
  try {
    if (!(await adminTwoStepPassed(req))) {
      return res.status(403).json({ error: "Enter your 6-digit admin code first.", code: "mfa_required" });
    }
  } catch (error) {
    console.error("Could not check admin two-step login:", error.message);
    return res.status(503).json({ error: "Could not check your admin login. Try again." });
  }
  return next();
}

const adminSignedIn = [adminLimiter, requireCustomer, requireAdmin];
const admin = [...adminSignedIn, requireAdminTwoStep];

const ADMIN_DELIVERY_COLUMNS = `${DELIVERY_SELECT}, payment_reference, payment_amount_kobo, paid_at, refund_status, refund_amount_kobo, discount_kobo, discount_label, tip_amount, tip_status`;
const ACTIVE_DELIVERY_STATUSES = [
  "awaiting_payment", "searching", "pending", "accepted", "in_transit", "arrived",
  "collected", "going_to_dropoff", "arrived_at_dropoff",
];
const ADMIN_STALE_SEARCH_MS = 30 * 60 * 1000;

function startOfLagosDay() {
  // Lagos is UTC+1 all year.
  const now = new Date(Date.now() + 60 * 60 * 1000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 60 * 60 * 1000);
}

// A rider has accepted a shopping order but HOKADA hasn't sent the money yet.
function needsGroceryMoney(delivery) {
  return (
    delivery.delivery_kind === "errand" &&
    Boolean(delivery.rider_id) &&
    delivery.float_sent == null &&
    delivery.goods_spent == null &&
    ["accepted", "in_transit", "arrived"].includes(delivery.status)
  );
}

// Why an order needs a human to look at it, or null.
function adminAttentionReason(delivery) {
  if (delivery.payment_status === "pending") return "Payment stuck on pending";
  if (delivery.refund_status === "failed") return "Refund failed";
  if (delivery.refund_status === "pending") return "Refund not confirmed";
  if (
    delivery.refund_status === "processing" &&
    Date.now() - Date.parse(delivery.updated_at || delivery.created_at) > 7 * 24 * 60 * 60 * 1000
  ) {
    return "Card refund still processing after 7 days";
  }
  if (needsGroceryMoney(delivery)) return `Send ${nairaText(delivery.goods_budget)} grocery money to the rider`;
  const age = Date.now() - Date.parse(delivery.created_at);
  if (delivery.status === "searching" && age > ADMIN_STALE_SEARCH_MS) return "No rider for 30+ minutes";
  if (
    delivery.status === "arrived_at_dropoff" && delivery.payment_status === "unpaid" &&
    Date.now() - Date.parse(delivery.updated_at || delivery.created_at) > ADMIN_STALE_SEARCH_MS
  ) {
    return "Delivered but not paid";
  }
  return null;
}

async function attachPeople(deliveries) {
  const customerIds = [...new Set(deliveries.map((d) => d.customer_id).filter(Boolean))];
  if (customerIds.length === 0) return deliveries;
  const { data, error } = await supabase
    .from("customer_profiles")
    .select("id, full_name, phone")
    .in("id", customerIds);
  if (error) throw error;
  const byId = new Map((data || []).map((profile) => [profile.id, profile]));

  const riderIds = [...new Set(deliveries.map((d) => d.rider_id).filter(Boolean))];
  let ridersById = new Map();
  if (riderIds.length) {
    const { data: riders, error: ridersError } = await supabase
      .from("rider_profiles")
      .select("id, phone, bank_name, account_number, account_name")
      .in("id", riderIds);
    if (ridersError) throw ridersError;
    ridersById = new Map((riders || []).map((rider) => [rider.id, rider]));
  }

  return deliveries.map((delivery) => {
    const profile = byId.get(delivery.customer_id);
    const rider = ridersById.get(delivery.rider_id);
    return {
      ...delivery,
      customer_full_name: profile?.full_name || delivery.customer_name || null,
      customer_phone: profile?.phone || null,
      rider_phone: rider?.phone || null,
      rider_bank: rider?.account_number
        ? { bankName: rider.bank_name, accountNumber: rider.account_number, accountName: rider.account_name }
        : null,
      needs_grocery_money: needsGroceryMoney(delivery),
      attention: adminAttentionReason(delivery),
    };
  });
}

// Emails every admin account (ADMIN_NOTIFY_EMAIL, if set, instead). Fire and forget.
function emailAdmins(message) {
  if (!emails.enabled) return;
  (async () => {
    const override = (process.env.ADMIN_NOTIFY_EMAIL || "").trim();
    const recipients = override
      ? override.split(",").map((address) => address.trim()).filter(Boolean)
      : (await listAllAuthUsers()).filter((user) => user.app_metadata?.role === "admin" && user.email).map((user) => user.email);
    await Promise.all(recipients.map((to) => emails.sendTo(to, message)));
  })().catch((error) => console.error("Could not email admins:", error.message));
}

async function listAllAuthUsers() {
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...(data?.users || []));
    if (!data?.users || data.users.length < 1000) break;
  }
  return users;
}

function nigerianWhatsApp(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (/^0[789][01]\d{8}$/.test(digits)) return `234${digits.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(digits)) return digits;
  return null;
}

// For the admin lists: how each person uses HOKADA on their phone. Installed
// app or browser (from visits, kept 90 days), notifications on, Face ID on.
// Customers with the app open right now. The customer app's bell asks for
// new notifications every minute while it's on screen, so "seen in the last
// 2 minutes" means online. Kept in memory only (a restart forgets it).
const customerSeenAt = new Map();
const CUSTOMER_ONLINE_MS = 2 * 60 * 1000;
function customerOnline(id) {
  return Date.now() - (customerSeenAt.get(id) || 0) < CUSTOMER_ONLINE_MS;
}

async function usageFacts(userIds, appName) {
  const facts = new Map();
  if (!userIds.length) return facts;
  const ids = [...new Set(userIds)];
  const visitRows = [];
  const notified = new Set();
  const faceId = new Set();
  const appleApp = new Set();
  // In batches, so the request stays short however many people there are.
  for (let start = 0; start < ids.length; start += 150) {
    const batch = ids.slice(start, start + 150);
    const [visits, subs, keys] = await Promise.all([
      fetchAllResult(() =>
        supabase
          .from("app_visits")
          .select("user_id, installed, device, browser, created_at")
          .eq("app", appName)
          .in("user_id", batch)
          .order("created_at", { ascending: false })
          .order("id")
      ),
      supabase.from("push_subscriptions").select("user_id, endpoint").eq("app", appName).in("user_id", batch),
      supabase.from("passkeys").select("user_id").in("user_id", batch),
    ]);
    for (const result of [visits, subs, keys]) if (result.error) throw result.error;
    visitRows.push(...visits.data);
    for (const row of subs.data) {
      notified.add(row.user_id);
      // On iPhone and iPad, notifications only work in the installed app.
      if (/^https:\/\/web\.push\.apple\.com\//.test(row.endpoint || "")) appleApp.add(row.user_id);
    }
    for (const row of keys.data) faceId.add(row.user_id);
  }
  visitRows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  for (const id of ids) {
    facts.set(id, { mode: null, usedApp: appleApp.has(id), device: null, browser: null, lastSeen: null, notifications: notified.has(id), faceId: faceId.has(id) });
  }
  for (const visit of visitRows) {
    const fact = facts.get(visit.user_id);
    if (!fact) continue;
    if (visit.installed) fact.usedApp = true;
    if (!fact.lastSeen) {
      Object.assign(fact, {
        mode: visit.installed ? "app" : "browser",
        device: visit.device,
        browser: visit.browser,
        lastSeen: visit.created_at,
      });
    }
  }
  // Notifications on from an iPhone app, but no visit seen yet: they have the app.
  for (const id of appleApp) {
    const fact = facts.get(id);
    if (fact && !fact.mode) fact.mode = "app";
  }
  return facts;
}

app.get("/api/admin/customers", ...admin, async (_req, res) => {
  try {
    const [users, profiles, riders, wallets, orders] = await Promise.all([
      listAllAuthUsers(),
      fetchAllResult(() => supabase.from("customer_profiles").select("id, full_name, phone").order("id")),
      fetchAllResult(() => supabase.from("rider_profiles").select("id").order("id")),
      fetchAllResult(() => supabase.from("wallets").select("customer_id, balance_kobo").order("customer_id")),
      fetchAllResult(() =>
        supabase
          .from("deliveries")
          .select("customer_id, created_at, payment_status")
          .order("created_at", { ascending: false })
          .order("id")
      ),
    ]);
    for (const result of [profiles, riders, wallets, orders]) if (result.error) throw result.error;

    const riderIds = new Set((riders.data || []).map((rider) => rider.id));
    const profileById = new Map((profiles.data || []).map((profile) => [profile.id, profile]));
    const walletById = new Map((wallets.data || []).map((wallet) => [wallet.customer_id, wallet.balance_kobo]));
    const ordersById = new Map();
    for (const order of orders.data || []) {
      const entry = ordersById.get(order.customer_id) || { orders: 0, paid: 0, last: null };
      entry.orders += 1;
      if (order.payment_status === "paid") entry.paid += 1;
      if (!entry.last) entry.last = order.created_at;
      ordersById.set(order.customer_id, entry);
    }

    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const usage = await usageFacts(
      users.filter((user) => !riderIds.has(user.id)).map((user) => user.id),
      "customer"
    );
    const customers = users
      .filter((user) => !riderIds.has(user.id) && user.user_metadata?.role !== "rider")
      .map((user) => {
        const profile = profileById.get(user.id);
        const stats = ordersById.get(user.id) || { orders: 0, paid: 0, last: null };
        const phone = profile?.phone || user.user_metadata?.phone || null;
        return {
          id: user.id,
          name: profile?.full_name || user.user_metadata?.full_name || null,
          email: user.email || null,
          phone,
          whatsApp: nigerianWhatsApp(phone),
          emailConfirmed: Boolean(user.email_confirmed_at),
          isAdmin: user.app_metadata?.role === "admin",
          createdAt: user.created_at,
          lastSignInAt: user.last_sign_in_at || null,
          orders: stats.orders,
          paidOrders: stats.paid,
          lastOrderAt: stats.last,
          walletKobo: Number(walletById.get(user.id) || 0),
          usage: usage.get(user.id) || null,
          online: customerOnline(user.id),
          dailyEmailsOff: user.app_metadata?.daily_emails_off === true,
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    res.json({
      // An account counts once its email is checked (until then it waits).
      totals: {
        customers: customers.filter((customer) => customer.emailConfirmed).length,
        newThisWeek: customers.filter((customer) => customer.emailConfirmed && Date.parse(customer.createdAt) >= weekAgo).length,
        ordered: customers.filter((customer) => customer.orders > 0).length,
        unconfirmed: customers.filter((customer) => !customer.emailConfirmed).length,
        online: customers.filter((customer) => customer.online).length,
      },
      customers,
    });
  } catch (error) {
    console.error("Admin customers failed:", error.message);
    res.status(500).json({ error: "Could not load customers." });
  }
});

// Everything a customer or rider has added to their account, for the admin
// card that opens when tapped.
app.get("/api/admin/people/:userId/details", ...admin, async (req, res) => {
  const id = req.params.userId;
  if (!isUuid(id)) return res.status(400).json({ error: "Invalid account." });
  try {
    const one = (query) => query.maybeSingle();
    const [auth, customer, customerBank, rider, kyc, wallet, topups, withdrawals, orders, referral] = await Promise.all([
      supabase.auth.admin.getUserById(id),
      one(supabase.from("customer_profiles").select("full_name, phone, name_locked_at, created_at, updated_at").eq("id", id)),
      one(supabase.from("customer_bank_accounts").select("bank_name, account_number, account_name, checked_at, updated_at").eq("customer_id", id)),
      one(supabase.from("rider_profiles").select("full_name, phone, vehicle_type, bike_model, plate_number, bank_name, account_number, account_name, bank_checked_at").eq("id", id)),
      one(supabase.from("rider_kyc").select("status, legal_name, date_of_birth, phone, home_address, nin, id_type, licence_number, guarantor_name, guarantor_phone, guarantor_relationship, guarantor_address, emergency_name, emergency_phone, submitted_at").eq("rider_id", id)),
      one(supabase.from("wallets").select("balance_kobo").eq("customer_id", id)),
      supabase.from("wallet_topups").select("amount_kobo, status, sender_name, sender_bank, reason, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(5),
      supabase.from("wallet_withdrawals").select("amount_kobo, status, bank_name, account_number, account_name, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(5),
      supabase.from("deliveries").select("id, delivery_kind, status, payment_status, payment_amount_kobo, wallet_paid_kobo, dropoff_address, recipient_name, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(300),
      one(supabase.from("referral_codes").select("code").eq("customer_id", id)),
    ]);
    for (const result of [customer, customerBank, rider, kyc, wallet, topups, withdrawals, orders, referral]) if (result.error) throw result.error;
    const user = auth.data?.user;
    if (!user) return res.status(404).json({ error: "Account not found." });

    const orderRows = orders.data || [];
    const paid = orderRows.filter((order) => order.payment_status === "paid");
    const spentKobo = paid.reduce((sum, order) => sum + Number(order.payment_amount_kobo || 0) + Number(order.wallet_paid_kobo || 0), 0);
    const addresses = new Map();
    for (const order of orderRows) {
      const key = String(order.dropoff_address || "").trim().toLowerCase();
      if (!key) continue;
      const entry = addresses.get(key) || { address: order.dropoff_address.trim(), times: 0, lastUsed: order.created_at };
      entry.times += 1;
      addresses.set(key, entry);
    }
    const bankOf = (row, name) =>
      row?.account_number
        ? {
            bankName: row.bank_name,
            accountNumber: row.account_number,
            accountName: row.account_name,
            checkedAt: row.checked_at || row.bank_checked_at || null,
            nameMatches: accountNameMatches(row.account_name, [name].filter(Boolean)),
          }
        : null;
    const profileName = customer.data?.full_name || rider.data?.full_name || user.user_metadata?.full_name || null;
    const k = kyc.data;

    res.json({
      account: {
        email: user.email || null,
        emailConfirmed: Boolean(user.email_confirmed_at),
        signUpName: user.user_metadata?.full_name || null,
        signInMethods: [...new Set((user.identities || []).map((identity) => identity.provider))],
        createdAt: user.created_at,
        lastSignInAt: user.last_sign_in_at || null,
        isAdmin: user.app_metadata?.role === "admin",
      },
      profile: {
        fullName: profileName,
        phone: customer.data?.phone || rider.data?.phone || user.user_metadata?.phone || null,
        nameLockedAt: customer.data?.name_locked_at || null,
        referralCode: referral.data?.code || null,
      },
      customerBank: bankOf(customerBank.data, customer.data?.full_name || profileName),
      rider: rider.data
        ? {
            vehicleType: rider.data.vehicle_type,
            bikeModel: rider.data.bike_model,
            plateNumber: rider.data.plate_number,
            bank: bankOf(rider.data, k?.legal_name || rider.data.full_name),
          }
        : null,
      kyc: k
        ? {
            status: k.status,
            legalName: k.legal_name,
            dateOfBirth: k.date_of_birth,
            phone: k.phone,
            homeAddress: k.home_address,
            ninLast4: k.nin ? String(k.nin).slice(-4) : null,
            idType: k.id_type,
            licenceNumber: k.licence_number,
            guarantor: k.guarantor_name ? { name: k.guarantor_name, phone: k.guarantor_phone, relationship: k.guarantor_relationship, address: k.guarantor_address } : null,
            emergency: k.emergency_name ? { name: k.emergency_name, phone: k.emergency_phone } : null,
            submittedAt: k.submitted_at,
          }
        : null,
      wallet: { balanceKobo: Number(wallet.data?.balance_kobo || 0), topups: topups.data || [], withdrawals: withdrawals.data || [] },
      orders: {
        count: orderRows.length,
        paid: paid.length,
        delivered: orderRows.filter((order) => order.status === "delivered").length,
        cancelled: orderRows.filter((order) => order.status === "cancelled").length,
        spentKobo,
        recent: orderRows.slice(0, 5).map((order) => ({
          id: order.id,
          kind: order.delivery_kind || "parcel",
          status: order.status,
          paid: order.payment_status === "paid",
          to: order.dropoff_address,
          recipient: order.recipient_name,
          createdAt: order.created_at,
        })),
      },
      addresses: [...addresses.values()].slice(0, 15),
    });
  } catch (error) {
    console.error("Admin person details failed:", error.message);
    res.status(500).json({ error: "Could not load this account's details." });
  }
});

// For sign-ups stuck waiting on the confirmation email (customers or riders).
// A message from HOKADA to one customer or rider: it pops up on their phone
// (if notifications are on), stays in the bell in their app, and goes to
// their email (if confirmed).
app.post("/api/admin/users/:userId/message", ...admin, async (req, res) => {
  const role = req.body?.role === "rider" ? "rider" : "customer";
  const body = typeof req.body?.body === "string" ? req.body.body.trim().slice(0, 400) : "";
  const title = (typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 80) : "") || "A message from HOKADA";
  if (!body) return res.status(400).json({ error: "Write the message first." });
  if (!/^[0-9a-f-]{36}$/i.test(req.params.userId)) return res.status(400).json({ error: "Unknown person." });
  try {
    const { data: person, error } = await supabase
      .from(role === "rider" ? "rider_profiles" : "customer_profiles")
      .select("id, full_name")
      .eq("id", req.params.userId)
      .maybeSingle();
    if (error) throw error;
    if (!person) return res.status(404).json({ error: "Person not found." });
    const { count, error: countError } = await supabase
      .from("push_subscriptions")
      .select("endpoint", { count: "exact", head: true })
      .eq("app", role)
      .eq("user_id", person.id);
    if (countError) throw countError;
    const payload = {
      title,
      body,
      url: role === "rider" ? `${RIDER_APP_URL}#/jobs` : `${SITE_URL}/app/#/`,
      tag: `hokada-message-${Date.now()}`,
    };
    if (role === "rider") await push.toRiders([person.id], payload);
    else await push.toCustomer(person.id, payload);
    // And by email, so it reaches them even with notifications off.
    const emailed = await emailCustomer(person.id, payload, role === "rider");
    logActivity({
      userId: person.id,
      role,
      name: person.full_name,
      byAdmin: true,
      kind: "message_sent",
      summary: `HOKADA sent a message: "${title}: ${body.slice(0, 120)}"`,
    });
    return res.json({ devices: count || 0, emailed: Boolean(emailed) });
  } catch (sendError) {
    console.error("Could not send message:", sendError.message);
    return res.status(500).json({ error: "Could not send the message. Try again." });
  }
});

app.post("/api/admin/users/:userId/confirm-email", ...admin, async (req, res) => {
  if (!isUuid(req.params.userId)) return res.status(400).json({ error: "Invalid account." });
  try {
    const { data, error } = await supabase.auth.admin.updateUserById(req.params.userId, { email_confirm: true });
    if (error) throw error;
    res.json({ emailConfirmed: Boolean(data?.user?.email_confirmed_at) });
  } catch (error) {
    console.error("Could not confirm email:", error.message);
    res.status(500).json({ error: "Could not approve this account." });
  }
});

// Open before the 6-digit code, so the admin screen knows to ask for it.
// An admin account opened on a device it hasn't used before: email the admin,
// in case it isn't them. Devices are remembered (hashed) on the account.
async function alertNewAdminDevice(req) {
  const deviceId = typeof req.query.device === "string" ? req.query.device : "";
  if (!/^[A-Za-z0-9-]{8,64}$/.test(deviceId)) return;
  const hash = crypto.createHash("sha256").update(`admin-device:${deviceId}`).digest("hex").slice(0, 24);
  const user = req.customer;
  const known = Array.isArray(user.app_metadata?.admin_devices) ? user.app_metadata.admin_devices : [];
  if (known.includes(hash)) return;
  const { error } = await supabase.auth.admin.updateUserById(user.id, {
    app_metadata: { ...user.app_metadata, admin_devices: [hash, ...known].slice(0, 10) },
  });
  if (error) throw error;
  if (known.length === 0) return; // The first device we see is the one they already use.
  const userAgent = req.get("user-agent") || "";
  const when = new Date().toLocaleString("en-GB", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  await emails.sendTo(user.email, adminNewDeviceEmail({ device: deviceFrom(userAgent), browser: browserFrom(userAgent), when }));
  logActivity({
    userId: user.id,
    role: "customer",
    byAdmin: true,
    kind: "admin_new_device",
    summary: `HOKADA Admin was opened on a new device: ${deviceFrom(userAgent)}, ${browserFrom(userAgent)}`,
  });
}

app.get("/api/admin/me", ...adminSignedIn, async (req, res) => {
  alertNewAdminDevice(req).catch((error) => console.error("Admin device check failed:", error.message));
  try {
    const twoStepOn = await adminTwoStepOn(req.customer.id);
    res.json({
      admin: true,
      email: req.customer.email,
      twoStepOn,
      twoStepDone: !twoStepOn || sessionAssuranceLevel(req) === "aal2",
    });
  } catch (error) {
    console.error("Could not check admin two-step login:", error.message);
    res.status(503).json({ error: "Could not check your admin login. Try again." });
  }
});

// Little red counts on the Admin tabs: things waiting for an admin.
// activitySince = the newest Activity entry the admin has already seen.
app.get("/api/admin/badges", ...admin, async (req, res) => {
  try {
    const { riderVerificationRequired } = await refreshSettings();
    const activitySince = Number(req.query.activitySince);
    const [active, refunds, toReview, waiting, withdrawals, riderWithdrawals, earningsWithdrawals, latest, newer] = await Promise.all([
      supabase.from("deliveries").select(ADMIN_DELIVERY_COLUMNS).in("status", ACTIVE_DELIVERY_STATUSES),
      supabase.from("deliveries").select("id", { count: "exact", head: true }).in("refund_status", ["failed", "pending"]),
      supabase.from("rider_kyc").select("rider_id", { count: "exact", head: true }).eq("status", "submitted"),
      riderVerificationRequired
        ? Promise.resolve({ count: 0 })
        : supabase.from("rider_profiles").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
      supabase.from("wallet_withdrawals").select("id", { count: "exact", head: true }).eq("status", "requested"),
      supabase.from("rider_bonus_withdrawals").select("id", { count: "exact", head: true }).eq("status", "requested"),
      supabase.from("rider_withdrawals").select("id", { count: "exact", head: true }).eq("status", "review"),
      supabase.from("activity_log").select("id").order("id", { ascending: false }).limit(1).maybeSingle(),
      Number.isInteger(activitySince) && activitySince > 0
        ? supabase.from("activity_log").select("id", { count: "exact", head: true }).gt("id", activitySince).eq("by_admin", false)
        : Promise.resolve({ count: 0 }),
    ]);
    for (const result of [active, refunds, toReview, waiting, withdrawals, riderWithdrawals, earningsWithdrawals, latest, newer]) {
      if (result.error) throw result.error;
    }
    res.json({
      orders: (active.data || []).filter((d) => adminAttentionReason(d)).length + (refunds.count || 0),
      riders: (toReview.count || 0) + (waiting.count || 0),
      money: (withdrawals.count || 0) + (riderWithdrawals.count || 0) + (earningsWithdrawals.count || 0),
      activity: newer.count || 0,
      latestActivityId: latest.data?.id || 0,
    });
  } catch (error) {
    console.error("Could not load admin badges:", error.message);
    res.status(500).json({ error: "Could not load counts." });
  }
});

app.get("/api/admin/overview", ...admin, async (_req, res) => {
  try {
    const since = startOfLagosDay().toISOString();
    const [today, active, riders] = await Promise.all([
      supabase.from("deliveries").select(ADMIN_DELIVERY_COLUMNS).gte("created_at", since),
      supabase.from("deliveries").select(ADMIN_DELIVERY_COLUMNS).in("status", ACTIVE_DELIVERY_STATUSES),
      supabase.from("rider_profiles").select("approval_status, is_online"),
    ]);
    for (const result of [today, active, riders]) if (result.error) throw result.error;

    // Paid and not cancelled (cancelled orders are refunded to Hokada Change).
    const paidToday = (today.data || []).filter((d) => d.payment_status === "paid" && d.status !== "cancelled");
    const pendingRefunds = await supabase
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .in("refund_status", ["failed", "pending"]);
    if (pendingRefunds.error) throw pendingRefunds.error;
    const customerCount = await supabase.from("customer_profiles").select("id", { count: "exact", head: true });
    if (customerCount.error) throw customerCount.error;
    const visitsToday = await fetchAllResult(() =>
      supabase.from("app_visits").select("visitor_id, user_id").gte("created_at", startOfLagosDay().toISOString()).order("id")
    );
    if (visitsToday.error) throw visitsToday.error;

    const attention = new Set([
      ...(active.data || []).filter((d) => adminAttentionReason(d)).map((d) => d.id),
    ]);

    res.json({
      ordersToday: (today.data || []).length,
      deliveredToday: (today.data || []).filter((d) => d.status === "delivered").length,
      activeOrders: (active.data || []).length,
      feesToday: paidToday.reduce((sum, d) => sum + Number(d.delivery_fee || 0), 0),
      serviceFeesToday: paidToday.reduce((sum, d) => sum + Number(d.service_fee || 0), 0),
      discountsToday: paidToday.reduce((sum, d) => sum + Number(d.discount_kobo || 0) / 100, 0),
      tipsToday: (today.data || [])
        .filter((d) => d.tip_status === "paid")
        .reduce((sum, d) => sum + Number(d.tip_amount || 0), 0),
      groceriesToday: paidToday
        .filter((d) => d.delivery_kind === "errand")
        .reduce((sum, d) => sum + Number(d.goods_budget || 0), 0),
      ridersOnline: (riders.data || []).filter((r) => r.is_online && r.approval_status === "approved").length,
      ridersApproved: (riders.data || []).filter((r) => r.approval_status === "approved").length,
      ridersWaiting: (riders.data || []).filter((r) => r.approval_status === "pending").length,
      needsAttention: attention.size + (pendingRefunds.count || 0),
      customers: customerCount.count || 0,
      visitorsToday: new Set(visitsToday.data.map((row) => row.user_id || row.visitor_id)).size,
    });
  } catch (error) {
    console.error("Admin overview failed:", error.message);
    res.status(500).json({ error: "Could not load the overview." });
  }
});

app.get("/api/admin/deliveries", ...admin, async (req, res) => {
  const filter = String(req.query.filter || "attention");
  try {
    let query = supabase
      .from("deliveries")
      .select(ADMIN_DELIVERY_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(150);

    if (filter === "active") query = query.in("status", ACTIVE_DELIVERY_STATUSES);
    else if (filter === "today") query = query.gte("created_at", startOfLagosDay().toISOString());
    else if (filter === "attention") {
      query = query.or(
        `status.in.(${ACTIVE_DELIVERY_STATUSES.join(",")}),payment_status.eq.pending,refund_status.in.(failed,pending,processing)`
      );
    }

    const { data, error } = await query;
    if (error) throw error;
    let deliveries = await attachPeople(data || []);
    if (filter === "attention") deliveries = deliveries.filter((d) => d.attention);
    res.json({ deliveries });
  } catch (error) {
    console.error("Admin deliveries failed:", error.message);
    res.status(500).json({ error: "Could not load orders." });
  }
});

app.post("/api/admin/deliveries/:deliveryId/check-payment", requireConfiguration, ...admin, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const delivery = await getDelivery(req.params.deliveryId);
    if (!delivery) return res.status(404).json({ error: "Delivery not found." });
    res.json(await settlePendingPayment(delivery));
  } catch (error) {
    console.error("Admin payment check failed:", error.message);
    res.status(502).json({ error: "Could not reach Paystack. Try again." });
  }
});

app.post("/api/admin/deliveries/:deliveryId/cancel", ...admin, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const existing = await getDelivery(req.params.deliveryId);
    if (!existing) return res.status(404).json({ error: "Delivery not found." });
    // Admin cancellations of paid orders are always a full refund.
    if (canRefundCancel(existing) || canCancelWithFee(existing)) {
      return cancelPaidOrder(existing, res, { reason: "admin" });
    }
    if (existing.payment_status === "pending" && CUSTOMER_CANCELLABLE_STATUSES.includes(existing.status)) {
      const released = await releaseUnfinishedCheckout(existing);
      if (!released.ok) return res.status(409).json({ error: released.error });
    }

    const { data, error } = await supabase
      .from("deliveries")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .eq("payment_status", "unpaid")
      .in("status", CUSTOMER_CANCELLABLE_STATUSES)
      .select("id, status")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(409).json({
        error: "Only orders that haven't been picked up can be cancelled here (paid shopping orders only before a rider accepts).",
      });
    }
    if (existing.customer_id) {
      alertCustomer(existing.customer_id, {
        title: "Order cancelled",
        body: `HOKADA cancelled your order from ${shortPlace(existing.pickup_address)}. You weren't charged. Message us on WhatsApp if you have questions.`,
        url: customerOrderUrl(existing.id),
        tag: `order-${existing.id}`,
      });
    }
    if (existing.rider_id) {
      alertRiders([existing.rider_id], {
        title: "Order cancelled",
        body: `HOKADA cancelled the order from ${shortPlace(existing.pickup_address)}.`,
        url: riderJobUrl(existing.id),
        tag: `order-${existing.id}`,
      });
    }
    res.json({ delivery: data });
  } catch (error) {
    console.error("Admin cancel failed:", error.message);
    res.status(500).json({ error: "Could not cancel this order." });
  }
});

// HOKADA confirmed the handover another way (e.g. phoned the receiver).
app.post("/api/admin/deliveries/:deliveryId/mark-delivered", ...admin, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data, error } = await supabase
      .from("deliveries")
      .update({ status: "delivered", updated_at: new Date().toISOString() })
      .eq("id", req.params.deliveryId)
      .eq("status", "arrived_at_dropoff")
      .eq("payment_status", "paid")
      .select(DELIVERY_SELECT)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(409).json({ error: "Only paid orders where the rider has arrived at the drop-off can be marked delivered." });
    }
    if (data.delivery_kind === "errand") await creditErrandChange(data.id);
    notifyCustomerOfStatus(data);
    if (data.rider_id) {
      push.toRiders([data.rider_id], {
        title: "Delivery confirmed ✅",
        body: "HOKADA confirmed the handover. Well done!",
        url: riderJobUrl(data.id),
        tag: `job-${data.id}`,
      });
    }
    logActivity({
      userId: data.customer_id,
      role: "customer",
      byAdmin: true,
      kind: "order_marked_delivered",
      summary: `HOKADA marked order ${data.id.slice(0, 8)} as delivered (without the delivery code)`,
    });
    res.json({ delivery: data });
  } catch (error) {
    console.error("Admin mark delivered failed:", error.message);
    res.status(500).json({ error: "Could not mark this order delivered." });
  }
});

app.post("/api/admin/deliveries/:deliveryId/retry-refund", requireConfiguration, ...admin, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, payment_reference, refund_status, refund_amount_kobo")
      .eq("id", req.params.deliveryId)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "Delivery not found." });
    if (!["failed", "pending"].includes(delivery.refund_status) || !delivery.payment_reference) {
      return res.status(409).json({ error: "This order has no failed refund to retry." });
    }
    const refundStatus = await settleRefund(delivery.id, delivery.payment_reference, Number(delivery.refund_amount_kobo));
    res.json({ refundStatus });
  } catch (error) {
    console.error("Admin refund retry failed:", error.message);
    res.status(500).json({ error: "Could not retry the refund." });
  }
});

// Riders who signed up but haven't signed in yet have no profile; add them as
// pending so they show up in Admin straight away.
async function addMissingRiderProfiles(users) {
  const { data: existing, error } = await supabase.from("rider_profiles").select("id");
  if (error) throw error;
  const known = new Set((existing || []).map((row) => row.id));
  const missing = users.filter((user) => user.user_metadata?.role === "rider" && !known.has(user.id));
  if (missing.length === 0) return;
  const { error: insertError } = await supabase.from("rider_profiles").upsert(
    missing.map(pendingRiderProfileRow),
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (insertError) throw insertError;
}

app.get("/api/admin/riders", ...admin, async (_req, res) => {
  try {
    const authUsers = await listAllAuthUsers();
    await addMissingRiderProfiles(authUsers);
    const { data, error } = await supabase
      .from("rider_profiles")
      .select("id, full_name, phone, bike_model, plate_number, vehicle_type, approval_status, is_online, rating, rating_count, total_deliveries, total_earnings, created_at, identity_verified, booking_strikes, bank_checked_at, last_seen_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const { data: kycRows, error: kycError } = await supabase
      .from("rider_kyc")
      .select("rider_id, status, submitted_at, legal_name");
    if (kycError) throw kycError;
    const kycById = new Map((kycRows || []).map((row) => [row.rider_id, row]));
    const usersById = new Map(authUsers.map((user) => [user.id, user]));
    // When HOKADA last set each rider's name (Activity log, newest first).
    const { data: nameChanges, error: nameError } = await supabase
      .from("activity_log")
      .select("user_id, created_at")
      .eq("kind", "name_changed")
      .order("id", { ascending: false })
      .limit(500);
    if (nameError) throw nameError;
    const nameSetAt = new Map();
    for (const row of nameChanges || []) if (!nameSetAt.has(row.user_id)) nameSetAt.set(row.user_id, row.created_at);
    await refreshSettings();
    const [jobsDone, usage] = await Promise.all([
      jobsDoneByRiders((data || []).map((rider) => rider.id)),
      usageFacts((data || []).map((rider) => rider.id), "rider"),
    ]);
    res.json({
      riders: (data || []).map((rider) => ({
        ...rider,
        email: usersById.get(rider.id)?.email || null,
        email_confirmed: Boolean(usersById.get(rider.id)?.email_confirmed_at),
        reminder_sent_at: usersById.get(rider.id)?.app_metadata?.emails?.rider_reminder || null,
        reminder_count: sentCount(usersById.get(rider.id)?.app_metadata, "rider_reminder"),
        kyc_status: kycById.get(rider.id)?.status || "incomplete",
        kyc_submitted_at: kycById.get(rider.id)?.submitted_at || null,
        // The name their bank account is checked against.
        id_name: kycById.get(rider.id)?.legal_name || null,
        name_set_at: nameSetAt.get(rider.id) || null,
        jobs_done: jobsDone.get(rider.id) || 0,
        usage: usage.get(rider.id) || null,
        rider_level: riderLevel({
          completed: jobsDone.get(rider.id) || 0,
          rating: rider.rating,
          ratingCount: rider.rating_count,
          override: settings.riderLevelOverrides[rider.id],
        }),
      })),
    });
  } catch (error) {
    console.error("Admin riders failed:", error.message);
    res.status(500).json({ error: "Could not load riders." });
  }
});

// HOKADA support changes a rider's name (riders can't once it's been checked).
// Changes both the profile name and the name on their ID form, which is what
// their bank account is checked against.
// Admin "Activity" page: newest first, 100 at a time.
app.get("/api/admin/activity", ...admin, async (req, res) => {
  try {
    let query = supabase
      .from("activity_log")
      .select("id, created_at, user_id, user_role, user_name, by_admin, kind, summary")
      .order("id", { ascending: false })
      .limit(100);
    const before = Number(req.query.before);
    if (Number.isInteger(before) && before > 0) query = query.lt("id", before);
    if (["customer", "rider"].includes(req.query.role)) query = query.eq("user_role", req.query.role);
    if (isUuid(req.query.userId)) query = query.eq("user_id", req.query.userId);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ activity: data || [] });
  } catch (error) {
    console.error("Could not load activity:", error.message);
    res.status(500).json({ error: "Could not load activity." });
  }
});

// HOKADA sets a rider's level by hand ("auto" goes back to jobs + ratings).
// Automatic sign-up reminders for riders who haven't sent their details:
// 12 hours after sign-up, then every 24 hours, 3 at most (see emails.js).
// Checked every 30 minutes, daytime in Lagos only.
const REMINDER_CHECK_MS = 30 * 60 * 1000;
let lastReminderCheck = 0;

async function remindUnfinishedRiders() {
  if (!emails.enabled || !isLagosDaytime() || Date.now() - lastReminderCheck < REMINDER_CHECK_MS) return;
  lastReminderCheck = Date.now();
  try {
    const { riderVerificationRequired } = await refreshSettings();
    if (!riderVerificationRequired) return; // With checks off there's no form to finish.
    const { data: riders, error } = await supabase
      .from("rider_profiles")
      .select("id, full_name, created_at")
      .eq("approval_status", "pending")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    if (!riders.length) return;
    const { data: kyc, error: kycError } = await supabase
      .from("rider_kyc")
      .select("rider_id, status")
      .in("rider_id", riders.map((rider) => rider.id));
    if (kycError) throw kycError;
    const sentDetails = new Set(kyc.filter((row) => row.status !== "incomplete").map((row) => row.rider_id));
    let sent = 0;
    for (const rider of riders) {
      if (sentDetails.has(rider.id) || sent >= 20) continue;
      const { data, error: userError } = await supabase.auth.admin.getUserById(rider.id);
      const user = data?.user;
      // Unconfirmed emails already have the confirmation email; it may be a typo.
      if (userError || !user?.email || !user.email_confirmed_at) continue;
      const due = riderReminderDue({
        signedUpAt: rider.created_at,
        lastSentAt: user.app_metadata?.emails?.rider_reminder,
        sentSoFar: sentCount(user.app_metadata, "rider_reminder"),
      });
      if (!due) continue;
      const result = await emails.sendAgain(rider.id, "rider_reminder", 0, { force: true });
      if (result.sent) {
        sent += 1;
        logActivity({
          userId: rider.id,
          role: "rider",
          name: rider.full_name,
          byAdmin: true,
          kind: "reminder_sent",
          summary: `HOKADA emailed ${rider.full_name || "the rider"} a reminder to finish signing up (automatic)`,
        });
      }
    }
  } catch (error) {
    console.error("Automatic rider reminders failed:", error.message);
  }
}

// One-time "Get the HOKADA app" email to the customers we had on 24 Dec
// 2026, sent from 8am Lagos time that day. sendOnce keeps it to one email
// per person, even if the server restarts. Not riders, admins or test
// accounts. Stops looking after a week.
const APP_INVITE = { sendFrom: Date.parse("2026-12-24T07:00:00Z"), stopAfter: Date.parse("2026-12-31T19:00:00Z") };
let appInviteDone = false;

async function sendAppInviteEmails() {
  const now = Date.now();
  if (appInviteDone || !emails.enabled || now < APP_INVITE.sendFrom || now > APP_INVITE.stopAfter || !isLagosDaytime(now)) return;
  try {
    const [{ data: customers, error }, { data: riders, error: riderError }] = await Promise.all([
      fetchAllResult(() => supabase.from("customer_profiles").select("id").order("id")),
      fetchAllResult(() => supabase.from("rider_profiles").select("id").order("id")),
    ]);
    if (error || riderError) throw error || riderError;
    const customerIds = new Set(customers.map((row) => row.id));
    const riderIds = new Set(riders.map((row) => row.id));
    const users = (await listAllAuthUsers()).filter(
      (user) =>
        customerIds.has(user.id) &&
        !riderIds.has(user.id) &&
        user.app_metadata?.role !== "admin" &&
        user.email &&
        user.email_confirmed_at &&
        !/@example\.com$/i.test(user.email) &&
        Date.parse(user.created_at) < APP_INVITE.sendFrom &&
        !user.app_metadata?.emails?.customer_get_app
    );
    let sent = 0;
    for (const user of users) {
      if (await emails.sendOnce(user.id, "customer_get_app")) sent += 1;
    }
    if (sent) console.log(`Get-the-app email sent to ${sent} customer(s).`);
    if (sent === users.length) appInviteDone = true;
  } catch (error) {
    console.error("Get-the-app email failed:", error.message);
  }
}

// Email a rider who hasn't finished signing up: what's left to do.
app.post("/api/admin/riders/:riderId/remind", ...admin, async (req, res) => {
  if (!isUuid(req.params.riderId)) return res.status(400).json({ error: "Invalid rider." });
  try {
    const { data: rider, error } = await supabase
      .from("rider_profiles")
      .select("id, approval_status")
      .eq("id", req.params.riderId)
      .maybeSingle();
    if (error) throw error;
    if (!rider) return res.status(404).json({ error: "Rider not found." });
    if (rider.approval_status === "approved") return res.status(409).json({ error: "This rider is already approved." });
    const result = await emails.sendAgain(rider.id, "rider_reminder");
    if (result.error) return res.status(409).json({ error: result.error });
    return res.json({ sent: true });
  } catch (error) {
    console.error("Could not send rider reminder:", error.message);
    return res.status(500).json({ error: "Could not send the reminder." });
  }
});

app.post("/api/admin/riders/:riderId/level", ...admin, async (req, res) => {
  const level = String(req.body?.level || "");
  if (!isUuid(req.params.riderId)) return res.status(400).json({ error: "Rider not found." });
  if (level !== "auto" && !Object.hasOwn(RIDER_LEVELS, level)) return res.status(400).json({ error: "Choose a level." });
  try {
    const { data: rider, error: riderError } = await supabase
      .from("rider_profiles")
      .select("id, full_name, rating, rating_count")
      .eq("id", req.params.riderId)
      .maybeSingle();
    if (riderError) throw riderError;
    if (!rider) return res.status(404).json({ error: "Rider not found." });

    await refreshSettings(true);
    const overrides = { ...settings.riderLevelOverrides };
    if (level === "auto") delete overrides[rider.id];
    else overrides[rider.id] = level;
    const { error } = await supabase.from("app_settings").upsert({
      key: "rider_level_overrides",
      value: overrides,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    await refreshSettings(true);

    const done = (await jobsDoneByRiders([rider.id])).get(rider.id) || 0;
    const riderLevelNow = riderLevel({
      completed: done,
      rating: rider.rating,
      ratingCount: rider.rating_count,
      override: overrides[rider.id],
    });
    logActivity({
      userId: rider.id,
      role: "rider",
      name: rider.full_name,
      byAdmin: true,
      kind: "level_changed",
      summary:
        level === "auto"
          ? `HOKADA set the rider's level back to automatic (${riderLevelNow.label})`
          : `HOKADA set the rider's level to ${riderLevelNow.label} (shopping up to ₦${riderLevelNow.limit.toLocaleString("en-NG")})`,
    });
    res.json({ rider_level: riderLevelNow });
  } catch (error) {
    console.error("Could not set rider level:", error.message);
    res.status(500).json({ error: "Could not set the level." });
  }
});

app.post("/api/admin/riders/:riderId/name", ...admin, async (req, res) => {
  const fullName = cleanText(req.body?.fullName, 150).replace(/\s+/g, " ");
  if (!isUuid(req.params.riderId)) return res.status(400).json({ error: "Rider not found." });
  if (fullName.split(" ").filter(Boolean).length < 2) {
    return res.status(400).json({ error: "Enter the rider's surname and first name." });
  }
  try {
    const { data: rider, error: riderError } = await supabase
      .from("rider_profiles")
      .select("id, account_name, bank_checked_at")
      .eq("id", req.params.riderId)
      .maybeSingle();
    if (riderError) throw riderError;
    if (!rider) return res.status(404).json({ error: "Rider not found." });

    const now = new Date().toISOString();
    const update = { full_name: fullName, updated_at: now };
    // A confirmed bank account in the old name no longer counts.
    if (rider.bank_checked_at && !accountNameMatches(rider.account_name, [fullName])) update.bank_checked_at = null;
    const { error } = await supabase.from("rider_profiles").update(update).eq("id", rider.id);
    if (error) throw error;
    const { error: kycError } = await supabase
      .from("rider_kyc")
      .update({ legal_name: fullName, updated_at: now })
      .eq("rider_id", rider.id);
    if (kycError) throw kycError;
    logActivity({
      userId: rider.id,
      role: "rider",
      name: fullName,
      byAdmin: true,
      kind: "name_changed",
      summary: `HOKADA changed the rider's name to "${fullName}"${update.bank_checked_at === null ? " (bank account needs confirming again)" : ""}`,
    });
    push.toRiders([rider.id], {
      title: "Your name was updated",
      body:
        `HOKADA changed your name to "${fullName}" to match your ID.` +
        (update.bank_checked_at === null ? " Please confirm your bank account again in Earnings." : ""),
      url: `${RIDER_APP_URL}#/${update.bank_checked_at === null ? "earnings" : "profile"}`,
      tag: "name-change",
    });
    res.json({
      rider: {
        id: rider.id,
        full_name: fullName,
        id_name: fullName,
        name_set_at: now,
        bank_checked_at: update.bank_checked_at ?? rider.bank_checked_at,
      },
    });
  } catch (error) {
    console.error("Could not change rider name:", error.message);
    res.status(500).json({ error: "Could not change the rider's name." });
  }
});

app.post("/api/admin/riders/:riderId/approval", ...admin, async (req, res) => {
  const status = req.body?.status;
  if (!isUuid(req.params.riderId) || !["approved", "rejected", "pending"].includes(status)) {
    return res.status(400).json({ error: "Choose approve or reject." });
  }
  try {
    const { riderVerificationRequired, riderFullCheckRequired } = await refreshSettings(true);
    if (status === "approved" && riderVerificationRequired) {
      const kyc = await loadKyc(req.params.riderId);
      if (kyc?.status !== "verified") {
        return res.status(409).json({
          error: "Check and verify this rider's details and photo first (View verification).",
        });
      }
      if (riderFullCheckRequired && !isFullKyc(kyc)) {
        return res.status(409).json({
          error: `The full check is on. This rider still needs to add: ${missingFullCheck(kyc).join(", ")}.`,
        });
      }
    }
    const update = { approval_status: status, updated_at: new Date().toISOString() };
    if (status !== "approved") update.is_online = false;
    const { data, error } = await supabase
      .from("rider_profiles")
      .update(update)
      .eq("id", req.params.riderId)
      .select("id, approval_status, is_online")
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Rider not found." });
    if (status === "approved") {
      push.toRiders([data.id], {
        title: "You're approved ✅",
        body: "Welcome to HOKADA! Go online to start getting delivery jobs.",
        url: `${RIDER_APP_URL}#/jobs`,
        tag: "approval",
      });
      emails.sendOnce(data.id, "rider_approved");
      rewards.rewardRiderReferrals(data.id).catch((err) => console.error("Rider invite reward failed:", err.message));
    } else if (status === "rejected") {
      alertRiders([data.id], {
        title: "Your rider account is paused",
        body: "HOKADA has paused your account, so you won't get jobs for now. Message HOKADA support on WhatsApp to talk about it.",
        url: `${RIDER_APP_URL}#/jobs`,
        tag: "approval",
      });
    }
    logActivity({
      userId: data.id,
      role: "rider",
      byAdmin: true,
      kind: "approval_changed",
      summary: { approved: "HOKADA approved the rider", rejected: "HOKADA rejected or suspended the rider", pending: "HOKADA moved the rider back to waiting" }[status],
    });
    res.json({ rider: data });
  } catch (error) {
    console.error("Admin rider approval failed:", error.message);
    res.status(500).json({ error: "Could not update this rider." });
  }
});

const CATALOG_BUCKET = "catalog-images";
const STORE_KINDS = ["supermarket", "restaurant", "bakery", "pharmacy"];
const ADMIN_STORE_COLUMNS = "id, name, kind, is_active, image_url, opens_at, closes_at, open_24h, supermarket_branches(id, label, is_active)";

function catalogImageUrl(path) {
  return supabase.storage.from(CATALOG_BUCKET).getPublicUrl(path).data.publicUrl;
}

// A picture the admin just uploaded: only our own bucket, in the right folder.
function uploadedImageUrl(path, folder, id) {
  if (typeof path !== "string" || !new RegExp(`^${folder}/${id}-[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path)) return null;
  return catalogImageUrl(path);
}

app.post("/api/admin/catalog-image-upload", ...admin, async (req, res) => {
  const folder = { item: "items", store: "stores" }[req.body?.target];
  const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[req.body?.contentType];
  if (!folder || !extension || !isUuid(req.body?.id)) return res.status(400).json({ error: "Upload a JPEG, PNG or WebP picture." });
  try {
    const path = `${folder}/${req.body.id}-${crypto.randomUUID()}.${extension}`;
    const { data, error } = await supabase.storage.from(CATALOG_BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    res.json({ path: data.path, token: data.token, bucket: CATALOG_BUCKET });
  } catch (error) {
    console.error("Catalog upload prepare failed:", error.message);
    res.status(500).json({ error: "Could not prepare the picture upload." });
  }
});

app.get("/api/admin/supermarkets", ...admin, async (_req, res) => {
  try {
    const { data, error } = await supabase.from("supermarkets").select(ADMIN_STORE_COLUMNS).order("name");
    if (error) throw error;
    res.json({ stores: (data || []).map((store) => ({ ...store, status: storeStatus(store) })) });
  } catch (error) {
    console.error("Admin store list failed:", error.message);
    res.status(500).json({ error: "Could not load the shops." });
  }
});

app.patch("/api/admin/supermarkets/:storeId", ...admin, async (req, res) => {
  const id = req.params.storeId;
  if (!isUuid(id)) return res.status(400).json({ error: "Invalid shop." });
  const body = req.body ?? {};
  const update = {};
  for (const field of ["opensAt", "closesAt"]) {
    if (body[field] === undefined) continue;
    if (timeToMinutes(body[field]) == null) return res.status(400).json({ error: "Enter times like 08:00 or 21:30." });
    update[field === "opensAt" ? "opens_at" : "closes_at"] = body[field];
  }
  if (body.open24h !== undefined) {
    if (typeof body.open24h !== "boolean") return res.status(400).json({ error: "Invalid 24-hour setting." });
    update.open_24h = body.open24h;
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") return res.status(400).json({ error: "Invalid visibility." });
    update.is_active = body.isActive;
  }
  if (body.kind !== undefined) {
    if (!STORE_KINDS.includes(body.kind)) return res.status(400).json({ error: "Invalid shop type." });
    update.kind = body.kind;
  }
  if (body.imagePath !== undefined) {
    const url = body.imagePath === null ? null : uploadedImageUrl(body.imagePath, "stores", id);
    if (body.imagePath !== null && !url) return res.status(400).json({ error: "Upload the picture again." });
    update.image_url = url;
  }
  if (!Object.keys(update).length) return res.status(400).json({ error: "Nothing to change." });
  try {
    const { data, error } = await supabase.from("supermarkets").update(update).eq("id", id).select(ADMIN_STORE_COLUMNS).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Shop not found." });
    res.json({ store: { ...data, status: storeStatus(data) } });
  } catch (error) {
    console.error("Admin store update failed:", error.message);
    res.status(500).json({ error: "Could not save this shop." });
  }
});

app.get("/api/admin/grocery-items", ...admin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("grocery_items")
      .select("id, name, size, category, estimated_price, is_active, updated_at, image_url")
      .order("category")
      .order("name");
    if (error) throw error;
    res.json({ items: data || [] });
  } catch (error) {
    console.error("Admin grocery list failed:", error.message);
    res.status(500).json({ error: "Could not load the price list." });
  }
});

app.post("/api/admin/grocery-items", ...admin, async (req, res) => {
  const clean = (value, max) =>
    typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
  const name = clean(req.body?.name, 120);
  const size = clean(req.body?.size, 60);
  const category = clean(req.body?.category, 60);
  const price = Number(req.body?.estimatedPrice);

  if (!name || !category) {
    return res.status(400).json({ error: "Enter the item name and choose a category." });
  }
  if (!Number.isInteger(price) || price < MIN_CUSTOM_ITEM_PRICE || price > MAX_CUSTOM_ITEM_PRICE) {
    return res.status(400).json({
      error: `Price must be a whole number between ₦${MIN_CUSTOM_ITEM_PRICE} and ₦${MAX_CUSTOM_ITEM_PRICE.toLocaleString("en-NG")}.`,
    });
  }

  try {
    // Put the new item at the end of its category.
    const { data: last, error: lastError } = await supabase
      .from("grocery_items")
      .select("sort_order")
      .eq("category", category)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastError) throw lastError;

    const { data, error } = await supabase
      .from("grocery_items")
      .insert({
        name,
        size,
        category,
        estimated_price: price,
        sort_order: (last?.sort_order ?? 0) + 1,
      })
      .select("id, name, size, category, estimated_price, is_active, updated_at, image_url")
      .single();

    if (error?.code === "23505") {
      return res.status(409).json({ error: `${name}${size ? ` (${size})` : ""} is already on the list. Search for it to change its price.` });
    }
    if (error) throw error;
    res.status(201).json({ item: data });
  } catch (error) {
    console.error("Admin grocery create failed:", error.message);
    res.status(500).json({ error: "Could not add this item." });
  }
});

app.patch("/api/admin/grocery-items/:itemId", ...admin, async (req, res) => {
  if (!isUuid(req.params.itemId)) return res.status(400).json({ error: "Invalid item." });
  const update = {};
  if (req.body?.estimatedPrice !== undefined) {
    const price = Number(req.body.estimatedPrice);
    if (!Number.isInteger(price) || price < MIN_CUSTOM_ITEM_PRICE || price > MAX_CUSTOM_ITEM_PRICE) {
      return res.status(400).json({
        error: `Price must be a whole number between ₦${MIN_CUSTOM_ITEM_PRICE} and ₦${MAX_CUSTOM_ITEM_PRICE.toLocaleString("en-NG")}.`,
      });
    }
    update.estimated_price = price;
  }
  if (req.body?.isActive !== undefined) {
    if (typeof req.body.isActive !== "boolean") return res.status(400).json({ error: "Invalid visibility." });
    update.is_active = req.body.isActive;
  }
  const cleanText = (value, max) =>
    typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : null;
  if (req.body?.name !== undefined) {
    const name = cleanText(req.body.name, 120);
    if (!name) return res.status(400).json({ error: "Enter the item name." });
    update.name = name;
  }
  if (req.body?.size !== undefined) {
    const size = cleanText(req.body.size, 60);
    if (size === null) return res.status(400).json({ error: "Invalid size." });
    update.size = size;
  }
  if (req.body?.category !== undefined) {
    const category = cleanText(req.body.category, 60);
    if (!category) return res.status(400).json({ error: "Choose a category." });
    update.category = category;
  }
  if (req.body?.imagePath !== undefined) {
    const url = req.body.imagePath === null ? null : uploadedImageUrl(req.body.imagePath, "items", req.params.itemId);
    if (req.body.imagePath !== null && !url) return res.status(400).json({ error: "Upload the picture again." });
    update.image_url = url;
  }
  if (Object.keys(update).length === 0) return res.status(400).json({ error: "Nothing to change." });

  try {
    const { data, error } = await supabase
      .from("grocery_items")
      .update(update)
      .eq("id", req.params.itemId)
      .select("id, name, size, category, estimated_price, is_active, updated_at, image_url")
      .maybeSingle();
    if (error?.code === "23505") {
      return res.status(409).json({ error: "Another item already has this name and size." });
    }
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Item not found." });
    res.json({ item: data });
  } catch (error) {
    console.error("Admin grocery update failed:", error.message);
    res.status(500).json({ error: "Could not save this item." });
  }
});

/*
 * =========================================================
 * PUSH SUBSCRIPTIONS
 * =========================================================
 */
// The bell in each app: what this person was told lately. Announcements
// from before they joined are left out.
async function sendNotificationHistory(res, app, user) {
  try {
    const items = await push.history(app, user?.id || null, { since: app === "admin" ? null : user?.created_at || null });
    res.json({ notifications: items });
  } catch (error) {
    console.error("Could not load notifications:", error.message);
    res.status(500).json({ error: "Could not load your notifications." });
  }
}
app.get("/api/notifications", requireCustomer, (req, res) => {
  customerSeenAt.set(req.customer.id, Date.now());
  return sendNotificationHistory(res, "customer", req.customer);
});
app.get("/api/rider/notifications", requireRider, (req, res) => sendNotificationHistory(res, "rider", req.rider));
app.get("/api/admin/notifications", ...adminSignedIn, (req, res) => sendNotificationHistory(res, "admin", null));

app.get("/api/push/public-key", (_req, res) => {
  res.json({ publicKey: push.publicKey });
});

app.post("/api/push/subscribe", chatLimiter, requireCustomer, async (req, res) => {
  if (!push.enabled) return res.status(503).json({ error: "Notifications aren't set up yet." });
  const appName = req.body?.app;
  const subscription = parseSubscription(req.body?.subscription);
  if (!PUSH_APPS.includes(appName) || !subscription) {
    return res.status(400).json({ error: "Invalid notification subscription." });
  }

  try {
    if (appName === "admin" && req.customer.app_metadata?.role !== "admin") {
      return res.status(403).json({ error: "This account is not an admin." });
    }
    if (appName === "admin" && !(await adminTwoStepPassed(req))) {
      return res.status(403).json({ error: "Enter your 6-digit admin code first.", code: "mfa_required" });
    }
    if (appName === "rider") {
      const { data: profile, error } = await supabase
        .from("rider_profiles")
        .select("id")
        .eq("id", req.customer.id)
        .maybeSingle();
      if (error) throw error;
      if (!profile) return res.status(403).json({ error: "No rider profile exists for this account." });
    }

    await push.saveSubscription(req.customer.id, appName, subscription);
    // The phone moved to a new sign-up for this app (Android: one worker per
    // app, so notifications show as the app): forget the old one, so nothing
    // arrives twice. Only this person's own row for this app.
    const replaces = req.body?.replaces;
    if (typeof replaces === "string" && replaces !== subscription.endpoint && parseSubscription({ endpoint: replaces, keys: subscription.keys })) {
      await push.removeSubscription(req.customer.id, replaces, appName);
    }
    res.json({ subscribed: true });
  } catch (error) {
    console.error("Could not save push subscription:", error.message);
    res.status(500).json({ error: "Could not turn on notifications." });
  }
});

app.post("/api/push/unsubscribe", chatLimiter, requireCustomer, async (req, res) => {
  const endpoint = req.body?.endpoint;
  const appName = req.body?.app;
  if (typeof endpoint !== "string" || endpoint.length > 1000 || (appName && !PUSH_APPS.includes(appName))) {
    return res.status(400).json({ error: "Invalid request." });
  }
  try {
    await push.removeSubscription(req.customer.id, endpoint, appName);
    res.json({ subscribed: false });
  } catch (error) {
    console.error("Could not remove push subscription:", error.message);
    res.status(500).json({ error: "Could not turn off notifications." });
  }
});

/*
 * =========================================================
 * RIDER MONEY
 * =========================================================
 * Riders earn 80% of each delivery fee. For shopping orders HOKADA sends the
 * rider the grocery money ("float") after they accept; the receipt shows
 * what was spent, and anything left over is taken off their next payout.
 */
const RIDER_MONEY_DELIVERY_COLUMNS =
  "id, rider_id, status, delivery_kind, rider_earnings, float_sent, goods_spent, goods_budget, updated_at, pickup_address, tip_amount, tip_status";

async function loadRiderMoney(riderIds) {
  const forRiders = (query) => (riderIds ? query.in("rider_id", riderIds) : query);
  // Every row, not just the first 1000: balances depend on all of them.
  const [deliveries, payments, withdrawals] = await Promise.all([
    fetchAllResult(() =>
      forRiders(supabase.from("deliveries").select(RIDER_MONEY_DELIVERY_COLUMNS).not("rider_id", "is", null)).order("id")
    ),
    fetchAllResult(() =>
      forRiders(supabase.from("rider_payments").select("id, rider_id, kind, amount, note, created_at"))
        .order("created_at", { ascending: false })
        .order("id")
    ),
    // Instant withdrawals count like payouts (see riderWithdrawals.js).
    fetchAllResult(() =>
      forRiders(
        supabase.from("rider_withdrawals").select("id, rider_id, amount, status, created_at").in("status", ["sending", "paid", "review"])
      ).order("id")
    ),
  ]);
  if (deliveries.error) throw deliveries.error;
  if (payments.error) throw payments.error;
  if (withdrawals.error) throw withdrawals.error;

  const byRider = new Map();
  const entry = (id) => {
    if (!byRider.has(id)) byRider.set(id, { deliveries: [], payments: [] });
    return byRider.get(id);
  };
  for (const delivery of deliveries.data || []) entry(delivery.rider_id).deliveries.push(delivery);
  for (const payment of [...(payments.data || []), ...withdrawalsAsPayments(withdrawals.data)]) {
    entry(payment.rider_id).payments.push(payment);
  }
  for (const records of byRider.values()) records.payments.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return byRider;
}

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

app.get("/api/rider/money", requireRider, async (req, res) => {
  try {
    const [money, bank, withdrawals] = await Promise.all([
      loadRiderMoney([req.rider.id]),
      supabase
        .from("rider_profiles")
        .select("bank_name, account_number, account_name, bank_checked_at")
        .eq("id", req.rider.id)
        .maybeSingle(),
      supabase
        .from("rider_withdrawals")
        .select("id, amount, status, bank_name, created_at, paid_at")
        .eq("rider_id", req.rider.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (bank.error) throw bank.error;
    if (withdrawals.error) throw withdrawals.error;
    const records = money.get(req.rider.id) || { deliveries: [], payments: [] };

    res.json({
      balance: computeRiderBalance(records),
      bank: bank.data?.account_number
        ? {
            bankName: bank.data.bank_name,
            accountNumber: bank.data.account_number,
            accountName: bank.data.account_name,
            checked: Boolean(bank.data.bank_checked_at),
          }
        : null,
      payments: records.payments.filter((payment) => !payment.withdrawal_status).slice(0, 10),
      withdrawals: withdrawals.data.map((row) => ({
        id: row.id,
        amount: row.amount,
        status: row.status,
        bankName: row.bank_name,
        createdAt: row.created_at,
        paidAt: row.paid_at,
      })),
      minWithdrawal: WITHDRAW_MIN,
    });
  } catch (error) {
    console.error("Could not load rider money:", error.message);
    res.status(500).json({ error: "Could not load your earnings." });
  }
});

/*
 * "Delete my account" (customers and riders; required by the app stores).
 * Orders stay as business records with the person's name removed. A rider's
 * identity check is archived for 2 years (privacy policy), then deleted.
 */
const CUSTOMER_OPEN_STATUSES = ["awaiting_payment", "searching", "pending", "booked", ...RIDER_ACTIVE_STATUSES];
const CLOSED_RIDER_RECORD_FIELDS = "rider_id, document_paths";

// Why this account can't be deleted yet, or null.
async function accountDeletionBlock(userId) {
  const [asCustomer, asRider, wallet, withdrawal, riderProfile, riderWithdrawal] = await Promise.all([
    supabase.from("deliveries").select("id", { count: "exact", head: true })
      .eq("customer_id", userId).in("status", CUSTOMER_OPEN_STATUSES),
    supabase.from("deliveries").select("id", { count: "exact", head: true })
      .eq("rider_id", userId).in("status", ["booked", ...RIDER_ACTIVE_STATUSES]),
    supabase.from("wallets").select("balance_kobo").eq("customer_id", userId).maybeSingle(),
    supabase.from("wallet_withdrawals").select("id", { count: "exact", head: true })
      .eq("customer_id", userId).eq("status", "requested"),
    supabase.from("rider_profiles").select("id").eq("id", userId).maybeSingle(),
    supabase.from("rider_withdrawals").select("id", { count: "exact", head: true })
      .eq("rider_id", userId).in("status", ["sending", "review"]),
  ]);
  for (const result of [asCustomer, asRider, wallet, withdrawal, riderProfile, riderWithdrawal]) if (result.error) throw result.error;

  if (asCustomer.count) return "You have an order that isn't finished. Cancel it or wait for it to be delivered first.";
  if (asRider.count) return "You have a delivery or booked job. Finish or drop it first.";
  if (withdrawal.count || riderWithdrawal.count) return "Your withdrawal to the bank is still being processed. Try again once it's paid.";
  const balanceKobo = Number(wallet.data?.balance_kobo) || 0;
  if (balanceKobo >= 50000) {
    return `You still have ${nairaText(balanceKobo / 100)} Hokada Change. Withdraw it to your bank first.`;
  }
  if (riderProfile.data) {
    const money = await loadRiderMoney([userId]);
    const balance = computeRiderBalance(money.get(userId) || { deliveries: [], payments: [] });
    if (balance.netToPay !== 0) {
      return balance.netToPay > 0
        ? `HOKADA still owes you ${nairaText(balance.netToPay)}. Ask HOKADA to pay you before deleting your account.`
        : `You still owe HOKADA ${nairaText(-balance.netToPay)}. Settle it before deleting your account.`;
    }
  }
  return null;
}

app.get("/api/account/deletion-check", requireCustomer, async (req, res) => {
  try {
    res.json({ blockedReason: await accountDeletionBlock(req.customer.id) });
  } catch (error) {
    console.error("Could not check account deletion:", error.message);
    res.status(500).json({ error: "Could not check your account. Try again." });
  }
});

app.post("/api/account/delete", chatLimiter, requireCustomer, async (req, res) => {
  const userId = req.customer.id;
  if (req.body?.confirm !== "DELETE") {
    return res.status(400).json({ error: "Type DELETE to confirm." });
  }
  if (req.customer.app_metadata?.role === "admin") {
    return res.status(403).json({ error: "Admin accounts can't be deleted from the app." });
  }
  try {
    const blockedReason = await accountDeletionBlock(userId);
    if (blockedReason) return res.status(409).json({ error: blockedReason });

    // Keep a rider's identity check for 2 years, away from the live tables.
    const { data: kyc, error: kycError } = await supabase.from("rider_kyc").select("*").eq("rider_id", userId).maybeSingle();
    if (kycError) throw kycError;
    const { data: files, error: filesError } = await supabase.storage.from(RIDER_DOCUMENTS_BUCKET).list(userId, { limit: 100 });
    if (filesError) throw filesError;
    const documentPaths = (files || []).map((file) => `${userId}/${file.name}`);
    if (kyc || documentPaths.length) {
      const { error } = await supabase
        .from("closed_rider_records")
        .upsert({ rider_id: userId, kyc: kyc || null, document_paths: documentPaths });
      if (error) throw error;
    }

    // Orders stay for HOKADA's records, without the person's name.
    const [asCustomer, asRider] = await Promise.all([
      supabase.from("deliveries").update({ customer_name: "Deleted customer" }).eq("customer_id", userId),
      supabase.from("deliveries").update({ rider_name: "Deleted rider" }).eq("rider_id", userId),
    ]);
    if (asCustomer.error) throw asCustomer.error;
    if (asRider.error) throw asRider.error;

    const [riderName, customerName] = await Promise.all([personName(userId, "rider"), personName(userId, "customer")]);

    // Removes the login and everything linked to it (profiles, Hokada Change,
    // ratings, notifications); orders lose their link to the person.
    const { error: deleteError } = await supabase.auth.admin.deleteUser(userId);
    if (deleteError) throw deleteError;
    logActivity({
      userId,
      role: riderName ? "rider" : "customer",
      name: riderName || customerName || req.customer.email || null,
      kind: "account_deleted",
      summary: "Deleted their account",
    });
    res.json({ deleted: true });
  } catch (error) {
    console.error("Account deletion failed:", error.message);
    res.status(500).json({ error: "Could not delete your account. Please try again or contact HOKADA support." });
  }
});

// Daily: delete archived rider identity records once their 2 years are up.
async function purgeClosedRiderRecords() {
  if (!supabase) return;
  try {
    const { data, error } = await supabase
      .from("closed_rider_records")
      .select(CLOSED_RIDER_RECORD_FIELDS)
      .lt("delete_after", new Date().toISOString())
      .limit(50);
    if (error) throw error;
    for (const record of data || []) {
      if (record.document_paths?.length) {
        const { error: removeError } = await supabase.storage.from(RIDER_DOCUMENTS_BUCKET).remove(record.document_paths);
        if (removeError) throw removeError;
      }
      const { error: deleteError } = await supabase.from("closed_rider_records").delete().eq("rider_id", record.rider_id);
      if (deleteError) throw deleteError;
    }
  } catch (error) {
    console.error("Could not purge closed rider records:", error.message);
  }
}
everyMs(purgeClosedRiderRecords, 24 * 60 * 60 * 1000);
afterMs(purgeClosedRiderRecords, 5 * 60 * 1000);

app.post("/api/rider/bank-details", bankLookupLimiter, requireRider, async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || "").replace(/\s+/g, "");
  if (!req.body?.bankCode) {
    return res.status(400).json({ error: "Choose your bank from the list. If you don't see a list, tap Check for updates." });
  }

  try {
    // The account name comes from the bank, never from what was typed.
    const resolved = await resolveBankAccount(req.body.bankCode, accountNumber);
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    const { bankName, accountName } = resolved;

    // Payouts only go to an account in the rider's own name: the name on their
    // NIN/ID form when they've sent it, otherwise their sign-up name.
    const names = await riderTrustedNames(req.rider.id, req.riderProfile);
    if (!accountNameMatches(accountName, names)) {
      return res.status(400).json({ error: accountNameError(names) });
    }
    const { error } = await supabase
      .from("rider_profiles")
      .update({
        bank_name: bankName,
        bank_code: resolved.bankCode,
        account_number: accountNumber,
        account_name: accountName,
        bank_checked_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.rider.id);
    if (error) throw error;
    logActivity({
      userId: req.rider.id,
      role: "rider",
      kind: "bank_changed",
      summary: `${req.riderProfile?.account_number ? "Changed" : "Added"} payout bank account: ${bankName} ${lastFour(accountNumber)} (${accountName}), confirmed by the bank`,
    });
    res.json({ bank: { bankName, accountNumber, accountName, checked: true } });
  } catch (error) {
    console.error("Could not save bank details:", error.message);
    res.status(500).json({ error: "Could not save your bank details." });
  }
});

/*
 * Bank accounts: people pick their bank from Paystack's list and HOKADA asks
 * the bank (through Paystack) for the real account name, so nobody can type
 * their own name over someone else's account number.
 */
const POPULAR_BANK_CODES = ["999992", "50515", "999991", "50211", "058", "044", "011", "033", "057"];
let bankListCache = { at: 0, banks: [] };

async function nigerianBanks() {
  if (bankListCache.banks.length && Date.now() - bankListCache.at < 24 * 60 * 60 * 1000) return bankListCache.banks;
  const data = await paystackRequest("/bank?country=nigeria&perPage=200&use_cursor=false");
  const seen = new Set();
  const banks = (data || [])
    .filter((bank) => bank.active !== false && bank.code && !seen.has(bank.code) && seen.add(bank.code))
    .map((bank) => ({ code: String(bank.code), name: String(bank.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  bankListCache = { at: Date.now(), banks };
  return banks;
}

// { bankName, accountNumber, accountName } from the bank, or { error }.
async function resolveBankAccount(bankCode, accountNumber) {
  if (!/^[0-9]{10}$/.test(accountNumber)) return { error: "Account number must be 10 digits." };
  const bank = (await nigerianBanks()).find((item) => item.code === String(bankCode || ""));
  if (!bank) return { error: "Choose your bank from the list." };
  try {
    const data = await paystackRequest(
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bank.code)}`
    );
    const accountName = cleanText(data?.account_name, 120);
    if (!accountName) return { error: "We couldn't find this account. Check the number and bank." };
    return { bankName: bank.name, bankCode: bank.code, accountNumber, accountName };
  } catch (error) {
    console.error("Bank account check failed:", error.message);
    return { error: "We couldn't find this account. Check the account number and bank, then try again." };
  }
}

app.get("/api/banks", async (_req, res) => {
  try {
    const banks = await nigerianBanks();
    res.json({ banks, popular: POPULAR_BANK_CODES.filter((code) => banks.some((bank) => bank.code === code)) });
  } catch (error) {
    console.error("Could not load banks:", error.message);
    res.status(502).json({ error: "Could not load the list of banks. Try again." });
  }
});

// Shows the person the real name on the account before they save it.
app.post("/api/bank/resolve", bankLookupLimiter, requireCustomer, async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || "").replace(/\s+/g, "");
  const result = await resolveBankAccount(req.body?.bankCode, accountNumber);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ accountName: result.accountName, bankName: result.bankName });
});

// Every name HOKADA knows for a person, to check bank account names against.
async function riderTrustedNames(riderId, riderProfile) {
  const kyc = await loadKyc(riderId);
  return [kyc?.legal_name || riderProfile?.full_name].filter(Boolean);
}

// A rider's name can't be changed in the app once HOKADA approved them, they
// sent their ID form, or a bank account was checked against it.
async function riderNameLocked(riderProfile, kyc) {
  // A rider may change their sign-up name once.
  if (riderProfile?.name_changed_at) return true;
  if (riderProfile?.approval_status === "approved" || riderProfile?.bank_checked_at) return true;
  return Boolean(kyc === undefined ? await loadKyc(riderProfile.id) : kyc);
}

function accountNameError(names) {
  const shown = names.find(Boolean);
  if (!names.some(hasFirstAndSurname)) {
    return "Your profile needs your first name and surname, exactly as they are on your bank account. Update your name first.";
  }
  return `The account must be in your own name${shown ? ` (${shown})` : ""}: both your first name and surname must match the bank's name for this account. Use your own bank account; we can't pay into someone else's.`;
}

// Customer withdrawals of Hokada Change waiting for HOKADA to pay.
app.get("/api/admin/withdrawals", ...admin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("wallet_withdrawals")
      .select("id, customer_id, amount_kobo, bank_name, account_number, account_name, status, admin_note, created_at, handled_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;

    const ids = [...new Set((data || []).map((row) => row.customer_id))];
    const { data: profiles, error: profileError } = ids.length
      ? await supabase.from("customer_profiles").select("id, full_name, phone").in("id", ids)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const byId = new Map((profiles || []).map((profile) => [profile.id, profile]));

    res.json({
      withdrawals: (data || []).map((row) => ({
        id: row.id,
        amount: Number(row.amount_kobo) / 100,
        status: row.status,
        note: row.admin_note,
        createdAt: row.created_at,
        handledAt: row.handled_at,
        customerName: byId.get(row.customer_id)?.full_name || "Customer",
        customerPhone: byId.get(row.customer_id)?.phone || null,
        bank: { bankName: row.bank_name, accountNumber: row.account_number, accountName: row.account_name },
      })),
    });
  } catch (error) {
    console.error("Could not load withdrawals:", error.message);
    res.status(500).json({ error: "Could not load withdrawals." });
  }
});

app.post("/api/admin/withdrawals/:id/:action", ...admin, async (req, res) => {
  const { id, action } = req.params;
  if (!isUuid(id) || !["paid", "rejected"].includes(action)) {
    return res.status(400).json({ error: "Invalid request." });
  }
  try {
    const { data: row, error } = await supabase.rpc("settle_wallet_withdrawal", {
      p_withdrawal_id: id,
      p_status: action,
      p_admin_id: req.customer.id,
      p_note: cleanText(req.body?.note, 300) || null,
    });
    if (error) {
      if (/already been handled/.test(error.message)) {
        return res.status(409).json({ error: "This withdrawal was already handled." });
      }
      throw error;
    }
    const amount = nairaText(Number(row.amount_kobo) / 100);
    push.toCustomer(row.customer_id, {
      title: action === "paid" ? "Withdrawal sent 🏦" : "Withdrawal not sent",
      body:
        action === "paid"
          ? `${amount} has been sent to your ${row.bank_name} account.`
          : `We couldn't send ${amount} to your bank${row.admin_note ? `: ${row.admin_note}` : ""}. It's back in your Hokada Change.`,
      url: `${SITE_URL}/app/#/wallet`,
      tag: `withdrawal-${row.id}`,
    });
    logActivity({
      userId: row.customer_id,
      role: "customer",
      byAdmin: true,
      kind: "withdrawal_settled",
      summary: action === "paid" ? `HOKADA paid the ${amount} withdrawal to ${row.bank_name}` : `HOKADA refused the ${amount} withdrawal${row.admin_note ? `: ${row.admin_note}` : ""}`,
    });
    res.json({ status: row.status });
  } catch (error) {
    console.error("Could not settle withdrawal:", error.message);
    res.status(500).json({ error: "Could not update this withdrawal." });
  }
});

app.get("/api/admin/money", ...admin, async (_req, res) => {
  try {
    const [{ data: riders, error }, money] = await Promise.all([
      supabase
        .from("rider_profiles")
        .select("id, full_name, phone, vehicle_type, approval_status, bank_name, account_number, account_name")
        .order("full_name"),
      loadRiderMoney(null),
    ]);
    if (error) throw error;

    const rows = (riders || [])
      .map((rider) => {
        const records = money.get(rider.id) || { deliveries: [], payments: [] };
        return {
          id: rider.id,
          fullName: rider.full_name,
          phone: rider.phone,
          vehicleType: rider.vehicle_type,
          approvalStatus: rider.approval_status,
          bank: rider.account_number
            ? { bankName: rider.bank_name, accountNumber: rider.account_number, accountName: rider.account_name }
            : null,
          balance: computeRiderBalance(records),
          payments: records.payments.slice(0, 5),
        };
      })
      .filter((row) => row.approvalStatus === "approved" || row.balance.earned > 0 || row.balance.paidOut > 0);

    res.json({ riders: rows });
  } catch (error) {
    console.error("Admin money failed:", error.message);
    res.status(500).json({ error: "Could not load rider money." });
  }
});

// Simple per-rider queue (the API runs as one process): the next caller waits
// until the previous one has finished.
const riderLocks = new Map();
async function lockRider(riderId) {
  const previous = riderLocks.get(riderId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  riderLocks.set(riderId, chained);
  await previous;
  return () => {
    release();
    if (riderLocks.get(riderId) === chained) riderLocks.delete(riderId);
  };
}

app.post("/api/admin/riders/:riderId/payments", ...admin, async (req, res) => {
  const kind = req.body?.kind;
  const amount = Number(req.body?.amount);
  const note = cleanText(req.body?.note, 200) || null;
  if (!isUuid(req.params.riderId) || !["payout", "float_returned"].includes(kind)) {
    return res.status(400).json({ error: "Invalid payment." });
  }
  if (!Number.isInteger(amount) || amount < 1 || amount > 10000000) {
    return res.status(400).json({ error: "Enter the amount in whole naira." });
  }

  // One payment per rider at a time, so a double tap (or two admins at once)
  // can't both pass the checks below.
  const release = await lockRider(req.params.riderId);
  try {
    const records = (await loadRiderMoney([req.params.riderId])).get(req.params.riderId) || { deliveries: [], payments: [] };
    const balance = computeRiderBalance(records);
    if (kind === "payout" && amount > balance.owedEarnings) {
      return res.status(409).json({
        error: `This rider is only owed ${nairaText(Math.max(0, balance.owedEarnings))} in earnings. Check the amount.`,
      });
    }
    if (kind === "float_returned" && amount > balance.groceryHeld) {
      return res.status(409).json({
        error: `This rider only holds ${nairaText(Math.max(0, balance.groceryHeld))} of grocery money. Check the amount.`,
      });
    }
    const twoMinutesAgo = Date.now() - 2 * 60 * 1000;
    const repeat = (records.payments || []).find(
      (payment) =>
        !payment.withdrawal_status &&
        payment.kind === kind &&
        Number(payment.amount) === amount &&
        Date.parse(payment.created_at) > twoMinutesAgo
    );
    if (repeat) {
      return res.status(409).json({
        error: "You recorded this exact payment less than 2 minutes ago. If it's really a second payment, wait 2 minutes and try again.",
      });
    }

    const { data, error } = await supabase
      .from("rider_payments")
      .insert({ rider_id: req.params.riderId, kind, amount, note, created_by: req.customer.id })
      .select("id, rider_id, kind, amount, note, created_at")
      .single();
    if (error?.code === "23503") return res.status(404).json({ error: "Rider not found." });
    if (error) throw error;

    if (kind === "payout") {
      alertRiders([req.params.riderId], {
        title: "You've been paid 💰",
        body: `HOKADA sent ${nairaText(amount)} to your bank account.`,
        url: `${RIDER_APP_URL}#/earnings`,
        tag: `payout-${data.id}`,
      });
    }
    logActivity({
      userId: req.params.riderId,
      role: "rider",
      byAdmin: true,
      kind: "rider_paid",
      summary:
        kind === "payout"
          ? `HOKADA recorded a ${nairaText(amount)} payout to the rider${note ? ` (${note})` : ""}`
          : `HOKADA recorded ${nairaText(amount)} of shopping money returned by the rider${note ? ` (${note})` : ""}`,
    });
    res.status(201).json({ payment: data });
  } catch (error) {
    console.error("Could not record rider payment:", error.message);
    res.status(500).json({ error: "Could not record this payment." });
  } finally {
    release();
  }
});

app.post("/api/admin/deliveries/:deliveryId/float", ...admin, async (req, res) => {
  const amount = Number(req.body?.amount);
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
    return res.status(400).json({ error: "Enter the amount sent in whole naira." });
  }

  try {
    const sentAt = new Date().toISOString();
    const { data, error } = await supabase
      .from("deliveries")
      .update({ float_sent: amount, float_sent_at: sentAt, updated_at: sentAt })
      .eq("id", req.params.deliveryId)
      .eq("delivery_kind", "errand")
      .not("rider_id", "is", null)
      .is("float_sent", null)
      .in("status", ["accepted", "in_transit", "arrived"])
      .select("id, rider_id, float_sent, float_sent_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(409).json({
        error: "Grocery money can only be recorded once, after a rider accepts and before they finish shopping.",
      });
    }

    alertRiders([data.rider_id], {
      title: "Grocery money sent 💸",
      body: `HOKADA sent you ${nairaText(amount)} for this shopping. Use it to pay at the shop.`,
      url: riderJobUrl(data.id),
      tag: `float-${data.id}`,
    });
    res.json({ delivery: data });
  } catch (error) {
    console.error("Could not record grocery money:", error.message);
    res.status(500).json({ error: "Could not record the grocery money." });
  }
});

/*
 * =========================================================
 * SHOPPING CHECKLIST
 * =========================================================
 * At the shop the rider marks each item found, not found or replaced. A
 * missing item posts a chat message and asks the customer to choose
 * "get a similar one" or "skip it". Anything not bought comes back to the
 * customer as Hokada Change once the receipt is in.
 */
const ITEM_SELECT = "id, customer_id, rider_id, status, delivery_kind, errand_items, errand_stops, goods_spent, updated_at";

// Read-modify-write one line of errand_items. updated_at guards against two
// people changing the list at the same moment; we retry once.
async function updateErrandLine(match, index, change) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let query = supabase.from("deliveries").select(ITEM_SELECT).eq("id", match.id);
    if (match.riderId) query = query.eq("rider_id", match.riderId);
    if (match.customerId) query = query.eq("customer_id", match.customerId);
    const { data: errand, error } = await query.maybeSingle();
    if (error) throw error;
    if (!errand || errand.delivery_kind !== "errand") return { status: 404, error: "Shopping order not found." };
    if (errand.status !== "arrived" || errand.goods_spent != null) {
      return { status: 409, error: "The shopping list can only change while the rider is shopping." };
    }
    const items = Array.isArray(errand.errand_items) ? errand.errand_items : [];
    if (!Number.isInteger(index) || index < 0 || index >= items.length) {
      return { status: 404, error: "That item isn't on the list." };
    }

    // Two shops: a shop's lines are fixed once its receipt is in, and the
    // rider marks only the shop they're at.
    const stops = errandStops(errand);
    if (stops) {
      const stop = lineStop(items[index]);
      if (stop < currentStopIndex(errand)) {
        return { status: 409, error: "That shop is already done." };
      }
      if (match.riderId && stop !== currentStopIndex(errand)) {
        return { status: 409, error: "Finish the shop you're at first." };
      }
    }
    const result = change(items[index], errand);
    if (!result.ok) return { status: result.status || 400, error: result.error };

    const nextItems = items.map((line, position) => (position === index ? result.line : line));
    const now = new Date().toISOString();
    const { data: updated, error: updateError } = await supabase
      .from("deliveries")
      .update({ errand_items: nextItems, updated_at: now })
      .eq("id", errand.id)
      .eq("updated_at", errand.updated_at)
      .select(DELIVERY_SELECT)
      .maybeSingle();
    if (updateError) throw updateError;
    if (updated) return { errand, delivery: updated, before: items[index], line: result.line };
  }
  return { status: 409, error: "The list changed at the same time. Try again." };
}

async function postShoppingMessage(deliveryId, senderId, senderType, message) {
  const { error } = await supabase
    .from("delivery_messages")
    .insert({ delivery_id: deliveryId, sender_id: senderId, sender_type: senderType, message });
  if (error) console.error("Could not post shopping message:", error.message);
}

// The shop had nothing on the list. The rider closes the errand at the store;
// the customer gets everything back (card part to the card, Hokada Change part
// to the wallet), the rider earns nothing, and the grocery money they were
// sent counts against their next payout.
app.post("/api/rider/deliveries/:deliveryId/nothing-found", chatLimiter, requireRider, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: errand, error } = await supabase
      .from("deliveries")
      .select("id, customer_id, rider_id, status, delivery_kind, payment_status, payment_provider, payment_reference, payment_amount_kobo, wallet_paid_kobo, errand_items, goods_spent, refund_status")
      .eq("id", req.params.deliveryId)
      .eq("rider_id", req.rider.id)
      .maybeSingle();
    if (error) throw error;
    if (!errand || errand.delivery_kind !== "errand") return res.status(404).json({ error: "Shopping order not found." });
    if (errand.status !== "arrived" || errand.goods_spent != null || errand.payment_status !== "paid") {
      return res.status(409).json({ error: "This order can only be closed while you're at the store, before buying anything." });
    }
    if (!nothingFound(errand)) {
      return res.status(409).json({ error: "Mark every item as not found first." });
    }

    const cardKobo = errand.payment_provider === "paystack" ? Number(errand.payment_amount_kobo) || 0 : 0;
    const walletKobo = Number(errand.wallet_paid_kobo) || 0;
    const { data: cancelled, error: cancelError } = await supabase
      .from("deliveries")
      .update({
        status: "cancelled",
        refund_status: cardKobo > 0 ? "pending" : "credited",
        refund_amount_kobo: cardKobo > 0 ? cardKobo : walletKobo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", errand.id)
      .eq("rider_id", req.rider.id)
      .eq("status", "arrived")
      .is("goods_spent", null)
      .is("refund_status", null)
      .select("id, status")
      .maybeSingle();
    if (cancelError) throw cancelError;
    if (!cancelled) return res.status(409).json({ error: "This order changed. Refresh and try again." });

    const refundStatus = cardKobo > 0 ? await refundToWallet(errand.id) : "credited";

    alertCustomer(errand.customer_id, {
      title: "Nothing on your list was available",
      body:
        refundStatus === "credited"
          ? `Your rider couldn't find any of your items, so the order is cancelled and ${nairaText((cardKobo + walletKobo) / 100)} is back in your Hokada Change. Use it on your next order or withdraw it to your bank.`
          : "Your rider couldn't find any of your items, so the order is cancelled. Your refund is on its way.",
      url: customerOrderUrl(errand.id),
      tag: `order-${errand.id}`,
    });
    if (refundStatus === "failed") alertRefundProblem(errand.id);
    return res.json({ delivery: cancelled, refundStatus });
  } catch (error) {
    console.error("Could not close nothing-found errand:", error.message);
    return res.status(500).json({ error: "Could not close this order." });
  }
});

app.post("/api/rider/deliveries/:deliveryId/items/:index", chatLimiter, requireRider, async (req, res) => {
  if (req.riderProfile.approval_status !== "approved") {
    return res.status(403).json({ error: "Your rider account is not approved." });
  }
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  const index = Number(req.params.index);
  const status = req.body?.status ?? null;

  try {
    const result = await updateErrandLine(
      { id: req.params.deliveryId, riderId: req.rider.id },
      index,
      (line) => markLine(line, status, req.body?.replacement)
    );
    if (result.error) return res.status(result.status).json({ error: result.error });

    const { delivery, before, line } = result;
    const label = lineLabel(line);
    if (line.shopStatus === "not_found" && before.shopStatus !== "not_found") {
      await postShoppingMessage(
        delivery.id,
        req.rider.id,
        "rider",
        `❌ ${label} is not available here. Should I get a similar one or skip it? Tap your choice under the shopping list.`
      );
      alertCustomer(delivery.customer_id, {
        title: "An item isn't available 🛒",
        body: `${label} is out of stock. Choose: get a similar one or skip it.`,
        url: customerOrderUrl(delivery.id),
        tag: `item-${delivery.id}-${index}`,
      });
    } else if (line.shopStatus === "replaced" && (before.shopStatus !== "replaced" || before.replacement !== line.replacement)) {
      await postShoppingMessage(
        delivery.id,
        req.rider.id,
        "rider",
        `🔄 Instead of ${label}, I got: ${line.replacement}.`
      );
      push.toCustomer(delivery.customer_id, {
        title: "Item replaced 🔄",
        body: `Instead of ${label}: ${line.replacement}`,
        url: customerOrderUrl(delivery.id),
        tag: `item-${delivery.id}-${index}`,
      });
    }
    res.json({ delivery });
  } catch (error) {
    console.error("Could not update shopping item:", error.message);
    res.status(500).json({ error: "Could not update this item." });
  }
});

app.post("/api/deliveries/:deliveryId/items/:index/choice", chatLimiter, requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  const choice = req.body?.choice;
  if (!CUSTOMER_CHOICES.includes(choice)) return res.status(400).json({ error: "Choose similar or skip." });
  const index = Number(req.params.index);

  try {
    const result = await updateErrandLine(
      { id: req.params.deliveryId, customerId: req.customer.id },
      index,
      (line) =>
        line.shopStatus === "not_found"
          ? { ok: true, line: { ...line, customerChoice: choice } }
          : { ok: false, status: 409, error: "The rider has already updated this item." }
    );
    if (result.error) return res.status(result.status).json({ error: result.error });

    const { delivery, before, line } = result;
    if (before.customerChoice !== choice) {
      const label = lineLabel(line);
      const text =
        choice === "similar"
          ? `👍 Please get a similar item instead of ${label}.`
          : `🚫 Please skip ${label}.`;
      await postShoppingMessage(delivery.id, req.customer.id, "customer", text);
      alertRiders([delivery.rider_id], {
        title: choice === "similar" ? "Customer wants a similar item" : "Customer says skip it",
        body: text,
        url: riderJobUrl(delivery.id),
        tag: `item-${delivery.id}-${index}`,
      });
    }
    // Customers only get the list back, not internal fields.
    res.json({ delivery: { id: delivery.id, errand_items: delivery.errand_items } });
  } catch (error) {
    console.error("Could not save item choice:", error.message);
    res.status(500).json({ error: "Could not save your choice." });
  }
});

/*
 * =========================================================
 * RIDER RATINGS
 * =========================================================
 */
const ADMIN_LOW_RATING = 2;

app.get("/api/deliveries/:deliveryId/rating", requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, status, rider_id, rider_name, paid_at, updated_at")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "Order not found." });

    const { data: rating, error: ratingError } = await supabase
      .from("delivery_ratings")
      .select("stars, tags, comment, created_at")
      .eq("delivery_id", delivery.id)
      .maybeSingle();
    if (ratingError) throw ratingError;

    res.json({
      rating: rating || null,
      canRate: !rating && canRateDelivery(delivery),
      riderName: delivery.rider_name,
    });
  } catch (error) {
    console.error("Could not load rating:", error.message);
    res.status(500).json({ error: "Could not load your rating." });
  }
});

app.post("/api/deliveries/:deliveryId/rating", chatLimiter, requireCustomer, async (req, res) => {
  if (!isUuid(req.params.deliveryId)) return res.status(400).json({ error: "Invalid delivery ID." });
  const parsed = parseRating(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });

  try {
    const { data: delivery, error } = await supabase
      .from("deliveries")
      .select("id, status, rider_id, rider_name, paid_at, updated_at")
      .eq("id", req.params.deliveryId)
      .eq("customer_id", req.customer.id)
      .maybeSingle();
    if (error) throw error;
    if (!delivery) return res.status(404).json({ error: "Order not found." });
    if (!canRateDelivery(delivery)) {
      return res.status(409).json({ error: "You can rate a rider within 14 days of delivery." });
    }

    const { stars, tags, comment } = parsed.value;
    const { data: rating, error: insertError } = await supabase
      .from("delivery_ratings")
      .insert({
        delivery_id: delivery.id,
        rider_id: delivery.rider_id,
        customer_id: req.customer.id,
        stars,
        tags,
        comment,
      })
      .select("stars, tags, comment, created_at")
      .single();
    if (insertError?.code === "23505") {
      return res.status(409).json({ error: "You've already rated this delivery." });
    }
    if (insertError) throw insertError;

    const summary = [tags.join(", "), comment].filter(Boolean).join(" · ");
    push.toRiders([delivery.rider_id], {
      title: `New rating: ${"⭐".repeat(stars)}`,
      body: summary || "A customer rated your delivery.",
      url: `${RIDER_APP_URL}#/profile`,
      tag: `rating-${delivery.id}`,
    });
    push.toAdmins({
      title:
        stars <= ADMIN_LOW_RATING
          ? `Low rating for ${delivery.rider_name || "a rider"}: ${stars}⭐`
          : `${delivery.rider_name || "A rider"} got ${"⭐".repeat(stars)}`,
      body: summary || "No comment given.",
      url: delivery.rider_id ? adminRiderUrl(delivery.rider_id) : adminOrderUrl(delivery.id),
      tag: `rating-${delivery.id}`,
    });
    res.status(201).json({ rating });
  } catch (error) {
    console.error("Could not save rating:", error.message);
    res.status(500).json({ error: "Could not save your rating." });
  }
});

// A rider's own reviews. Customers stay anonymous.
app.get("/api/rider/ratings", requireRider, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("delivery_ratings")
      .select("stars, tags, comment, created_at")
      .eq("rider_id", req.rider.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;
    res.json({
      average: req.riderProfile.rating_count > 0 ? req.riderProfile.rating : null,
      count: req.riderProfile.rating_count || 0,
      recent: data || [],
    });
  } catch (error) {
    console.error("Could not load rider ratings:", error.message);
    res.status(500).json({ error: "Could not load your reviews." });
  }
});

/*
 * =========================================================
 * RIDER VERIFICATION (KYC)
 * =========================================================
 * Riders send a selfie, an ID photo with their NIN, a vehicle photo and an
 * emergency contact (no guarantor since 24 Dec 2026). HOKADA checks them by
 * hand before approval. Only admins ever see these details.
 */
const RIDER_DOCUMENTS_BUCKET = "rider-documents";
const KYC_PATH_PATTERN = /^[0-9a-f-]{36}\/(selfie|id_front|vehicle)-[0-9a-f-]{36}\.(jpg|png|webp)$/i;
const KYC_EDITABLE = ["incomplete", "rejected", "submitted"];

// Riders can change their details until verified; a basic-verified rider can
// still add the full-check details (NIN, ID…), which sends them for review again.
function kycEditable(kyc) {
  return !kyc || KYC_EDITABLE.includes(kyc.status) || (kyc.status === "verified" && !isFullKyc(kyc));
}

async function loadKyc(riderId) {
  const { data, error } = await supabase.from("rider_kyc").select("*").eq("rider_id", riderId).maybeSingle();
  if (error) throw error;
  return data;
}

app.get("/api/rider/kyc", requireRider, async (req, res) => {
  try {
    await refreshSettings();
    const kyc = await loadKyc(req.rider.id);
    const [profile] = await withJobsTaken([req.riderProfile]);
    res.json({
      status: kyc?.status || "incomplete",
      full: isFullKyc(kyc),
      missingFull: missingFullCheck(kyc),
      fullCheckRequired: fullCheckRequiredFor(profile),
      reviewNote: kyc?.review_note || null,
      submittedAt: kyc?.submitted_at || null,
      details: kyc
        ? {
            legalName: kyc.legal_name,
            dateOfBirth: kyc.date_of_birth,
            phone: kyc.phone,
            homeAddress: kyc.home_address,
            ninMasked: maskNin(kyc.nin),
            idType: kyc.id_type,
            licenceNumber: kyc.licence_number,
            guarantorName: kyc.guarantor_name,
            guarantorPhone: kyc.guarantor_phone,
            guarantorRelationship: kyc.guarantor_relationship,
            guarantorAddress: kyc.guarantor_address,
            emergencyName: kyc.emergency_name,
            emergencyPhone: kyc.emergency_phone,
            plateNumber: req.riderProfile?.plate_number || "",
          }
        : null,
      documents: {
        selfie: Boolean(kyc?.selfie_path),
        id_front: Boolean(kyc?.id_front_path),
        vehicle: Boolean(kyc?.vehicle_path),
      },
    });
  } catch (error) {
    console.error("Could not load rider verification:", error.message);
    res.status(500).json({ error: "Could not load your verification." });
  }
});

app.post("/api/rider/kyc/upload", chatLimiter, requireRider, async (req, res) => {
  const kind = req.body?.kind;
  const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  const extension = extensions[req.body?.contentType];
  if (!KYC_DOCUMENTS.includes(kind) || !extension) {
    return res.status(400).json({ error: "Upload a JPEG, PNG or WebP photo." });
  }
  try {
    const kyc = await loadKyc(req.rider.id);
    if (!kycEditable(kyc)) {
      return res.status(409).json({ error: "Your identity is already verified. Message support to change it." });
    }
    const path = `${req.rider.id}/${kind}-${crypto.randomUUID()}.${extension}`;
    const { data, error } = await supabase.storage.from(RIDER_DOCUMENTS_BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    res.json({ path: data.path, token: data.token });
  } catch (error) {
    console.error("Could not prepare verification upload:", error.message);
    res.status(500).json({ error: "Could not prepare the photo upload." });
  }
});

app.post("/api/rider/kyc", chatLimiter, requireRider, async (req, res) => {
  await refreshSettings();
  let riderFullCheckRequired;
  try {
    const [profile] = await withJobsTaken([req.riderProfile]);
    riderFullCheckRequired = fullCheckRequiredFor(profile);
  } catch (error) {
    console.error("Could not count rider jobs:", error.message);
    return res.status(500).json({ error: "Could not save your verification. Try again." });
  }
  const parsed = parseKyc(req.body, {
    full: riderFullCheckRequired,
    vehicleType: req.riderProfile?.vehicle_type || null,
  });
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  const details = parsed.value;

  try {
    const existing = await loadKyc(req.rider.id);
    if (!kycEditable(existing)) {
      return res.status(409).json({ error: "Your identity is already verified. Message support to change it." });
    }

    // New photos must be this rider's own uploads; otherwise keep the old ones.
    const paths = {};
    for (const kind of KYC_DOCUMENTS) {
      const sent = req.body?.photos?.[kind];
      if (sent) {
        if (typeof sent !== "string" || !KYC_PATH_PATTERN.test(sent) || !sent.startsWith(`${req.rider.id}/${kind}-`)) {
          return res.status(400).json({ error: "One of the photos is invalid. Take it again." });
        }
        const [folder, fileName] = sent.split("/");
        const { data: files, error: listError } = await supabase.storage
          .from(RIDER_DOCUMENTS_BUCKET)
          .list(folder, { search: fileName });
        if (listError) throw listError;
        if (!files?.some((file) => file.name === fileName)) {
          return res.status(400).json({ error: "A photo didn't finish uploading. Take it again." });
        }
        if (!(await checkUploadedPhoto(supabase, RIDER_DOCUMENTS_BUCKET, sent))) {
          return res.status(400).json({ error: "One of the photos isn't a picture we can use. Take it again." });
        }
        paths[kind] = sent;
      } else {
        paths[kind] = existing?.[`${kind}_path`] || null;
      }
    }
    const missing = { selfie: "a selfie", id_front: "a photo of your ID", vehicle: "a photo of your vehicle" };
    for (const kind of KYC_DOCUMENTS) {
      const required = kind !== "id_front" || riderFullCheckRequired || Boolean(details.nin);
      if (required && !paths[kind]) return res.status(400).json({ error: `Add ${missing[kind]}.` });
    }
    // The form doesn't show the saved NIN again; leaving it blank keeps it.
    const nin = details.nin || existing?.nin || null;
    const idType = paths.id_front || nin ? details.idType || existing?.id_type || "nin_slip" : null;

    const now = new Date().toISOString();
    const { error } = await supabase.from("rider_kyc").upsert({
      rider_id: req.rider.id,
      status: "submitted",
      legal_name: details.legalName,
      date_of_birth: details.dateOfBirth,
      phone: details.phone,
      home_address: details.homeAddress,
      nin,
      id_type: idType,
      licence_number: details.licenceNumber,
      selfie_path: paths.selfie,
      id_front_path: paths.id_front,
      vehicle_path: paths.vehicle,
      guarantor_name: details.guarantorName,
      guarantor_phone: details.guarantorPhone,
      guarantor_relationship: details.guarantorRelationship,
      guarantor_address: details.guarantorAddress,
      emergency_name: details.emergencyName,
      emergency_phone: details.emergencyPhone,
      review_note: null,
      submitted_at: now,
      updated_at: now,
    });
    if (error?.code === "23505") {
      return res.status(409).json({ error: "This NIN is already registered to another rider account." });
    }
    if (error) throw error;

    await supabase
      .from("rider_profiles")
      .update({
        phone: details.phone,
        ...(details.plateNumber ? { plate_number: details.plateNumber } : {}),
        updated_at: now,
      })
      .eq("id", req.rider.id);

    push.toAdmins({
      title:
        existing?.status === "verified"
          ? "Rider added more details 🪪"
          : existing?.status === "rejected"
            ? "Rider fixed their details 🪪"
            : "New rider ready: approve or reject 🏍️",
      body:
        existing?.status === "verified"
          ? `${details.legalName} added more details (NIN/ID). Check them.`
          : `${details.legalName} sent everything: details, selfie and vehicle. Tap to approve or reject.`,
      url: adminRiderUrl(req.rider.id),
      tag: `kyc-${req.rider.id}`,
    });
    if (!existing || existing.status === "incomplete") emails.sendOnce(req.rider.id, "rider_received");
    emailAdmins(
      adminNewRiderEmail({
        riderName: details.legalName,
        vehicle: VEHICLE_TYPES[req.riderProfile?.vehicle_type]?.label,
        phone: details.phone,
        addedId: existing?.status === "verified",
      })
    );
    logActivity({
      userId: req.rider.id,
      role: "rider",
      kind: "id_form_sent",
      summary:
        existing?.status === "verified"
          ? `Added NIN and ID (name on form: ${details.legalName})`
          : existing?.status === "rejected"
            ? `Fixed and re-sent their details after a send-back (name on form: ${details.legalName})`
            : `Sent their details for approval (name on form: ${details.legalName})`,
    });
    res.json({ status: "submitted" });
  } catch (error) {
    console.error("Could not save rider verification:", error.message);
    res.status(500).json({ error: "Could not send your verification." });
  }
});

// The customer and rider apps call this after sign-in; new accounts get a welcome email once.
const WELCOME_EMAIL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// Sign-up waiting screen: the device that signed up holds a random code
// (also saved on the new account). Once the email link is tapped (often in
// another browser, e.g. Safari when the app is on the home screen), this
// signs that device in, so the person never has to leave the app.
const SIGNUP_WAIT_MAX_MS = 2 * 60 * 60 * 1000;
const signupWaitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many checks. Try again shortly." },
});

function sameSecret(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Face ID / fingerprint sign-in (see passkeys.js).
registerPasskeyRoutes(app, {
  supabase,
  allowedOrigins,
  requireCustomer,
  limiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many tries. Wait a few minutes and try again." },
  }),
});

// Promo codes, refer-a-friend and tips (see rewards.js).
registerVisitRoutes(app, {
  supabase,
  authClient,
  admin,
  limiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests." },
  }),
});

registerRewardRoutes(app, {
  supabase,
  rewards,
  requireCustomer,
  requireRider,
  admin,
  isUuid,
  push,
  adminMoneyUrl: ADMIN_MONEY_URL,
  paystackRequest,
  callbackUrl: () => currentUrl(process.env.PAYSTACK_CALLBACK_URL) || `${SITE_URL}/app/payment-callback`,
  limiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many tries. Wait a few minutes and try again." },
  }),
});

const walletTopups = createWalletTopups({
  app,
  supabase,
  paystackRequest,
  paystackRefund,
  requireCustomer,
  push,
  callbackUrl: () => currentUrl(process.env.PAYSTACK_CALLBACK_URL) || `${SITE_URL}/app/payment-callback`,
  limiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many tries. Wait a few minutes and try again." },
  }),
});
everyMs(() => walletTopups.expireOldTopups().catch((error) => console.error("Top-up sweep failed:", error.message)), 60 * 60 * 1000);

const riderWithdrawals = registerRiderWithdrawals(app, {
  runSweep: BACKGROUND_JOBS_ON,
  supabase,
  paystackRequest,
  push,
  requireRider,
  admin,
  isUuid,
  lockRider,
  loadRiderMoney,
  computeRiderBalance,
  nigerianBanks,
  logActivity,
  riderAppUrl: RIDER_APP_URL,
  adminMoneyUrl: ADMIN_MONEY_URL,
  limiter: rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many tries. Wait a few minutes and try again." },
  }),
});

app.post("/api/auth/signup-wait", signupWaitLimiter, async (req, res) => {
  const userId = req.body?.userId;
  const nonce = req.body?.nonce;
  if (!isUuid(userId) || typeof nonce !== "string" || nonce.length < 32 || nonce.length > 128) {
    return res.status(400).json({ error: "Invalid request." });
  }
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    const user = data?.user;
    if (error || !user) return res.json({ confirmed: false });
    const saved = user.user_metadata?.signup_nonce;
    if (!saved || !sameSecret(saved, nonce)) return res.json({ confirmed: false });
    if (!user.email_confirmed_at) return res.json({ confirmed: false });
    if (Date.now() - Date.parse(user.created_at) > SIGNUP_WAIT_MAX_MS) {
      return res.json({ confirmed: true, signIn: false });
    }
    const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email: user.email,
    });
    if (linkError) throw linkError;
    // Works once: the code is removed from the account.
    await supabase.auth.admin.updateUserById(user.id, {
      user_metadata: { ...user.user_metadata, signup_nonce: null },
    });
    return res.json({ confirmed: true, signIn: true, tokenHash: link.properties.hashed_token });
  } catch (error) {
    console.error("Sign-up wait check failed:", error.message);
    return res.status(500).json({ error: "Could not check right now." });
  }
});

/*
 * Riders sign up in one go: right after "Create account" the app signs them in
 * and opens the details form, without stopping to confirm their email first.
 * HOKADA checks every rider's ID and selfie before approving them anyway.
 * Only works once, from the phone that just signed up (secret code), within
 * 15 minutes, for rider accounts.
 */
app.post("/api/auth/rider-start", signupWaitLimiter, async (req, res) => {
  const userId = req.body?.userId;
  const nonce = req.body?.nonce;
  if (!isUuid(userId) || typeof nonce !== "string" || nonce.length < 32 || nonce.length > 128) {
    return res.status(400).json({ error: "Invalid request." });
  }
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    const user = data?.user;
    if (error || !user) return res.status(404).json({ error: "Account not found." });
    const saved = user.user_metadata?.signup_nonce;
    if (!saved || !sameSecret(saved, nonce) || user.user_metadata?.role !== "rider") {
      return res.status(403).json({ error: "Please sign in." });
    }
    if (Date.now() - Date.parse(user.created_at) > 15 * 60 * 1000) {
      return res.status(403).json({ error: "Please sign in." });
    }
    const { error: confirmError } = await supabase.auth.admin.updateUserById(user.id, {
      email_confirm: true,
      user_metadata: { ...user.user_metadata, signup_nonce: null },
    });
    if (confirmError) throw confirmError;
    const { data: link, error: linkError } = await supabase.auth.admin.generateLink({ type: "magiclink", email: user.email });
    if (linkError) throw linkError;
    return res.json({ tokenHash: link.properties.hashed_token });
  } catch (error) {
    console.error("Rider quick start failed:", error.message);
    return res.status(500).json({ error: "Could not sign you in. Please sign in with your email and password." });
  }
});

// Current prices, for the apps to show (the server always prices orders itself).
app.get("/api/prices", async (_req, res) => {
  await refreshSettings();
  res.set("Cache-Control", "public, max-age=60");
  res.json({ rates: currentRates() });
});

app.get("/api/admin/prices", ...admin, async (_req, res) => {
  await refreshSettings(true);
  res.json({ rates: currentRates(), fields: RATE_FIELDS });
});

app.post("/api/admin/prices", ...admin, async (req, res) => {
  const { rates, error: invalid } = cleanRates(req.body?.rates);
  if (invalid) return res.status(400).json({ error: invalid });
  try {
    const before = currentRates();
    const { error } = await supabase.from("app_settings").upsert({
      key: "pricing",
      value: rates,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    await refreshSettings(true);
    const changed = RATE_FIELDS.filter((field) => before[field.key] !== rates[field.key]).map(
      (field) => `${field.label}: ${before[field.key]} → ${rates[field.key]}`
    );
    if (changed.length) {
      logActivity({
        userId: req.customer.id,
        role: "admin",
        name: "HOKADA",
        byAdmin: true,
        kind: "prices_changed",
        summary: `Prices changed. ${changed.join("; ")}`,
      });
    }
    res.json({ rates: currentRates(), fields: RATE_FIELDS });
  } catch (error) {
    console.error("Could not save prices:", error.message);
    res.status(500).json({ error: "Could not save the prices." });
  }
});

app.post("/api/welcome", chatLimiter, requireCustomer, (req, res) => {
  const user = req.customer;
  const isNew = Date.now() - new Date(user.created_at).getTime() < WELCOME_EMAIL_MAX_AGE_MS;
  const kind = user.user_metadata?.role === "rider" ? "rider_welcome" : "customer_welcome";
  const due = emails.enabled && isNew && Boolean(user.email_confirmed_at) && !user.app_metadata?.emails?.[kind];
  if (due) emails.sendOnce(user.id, kind);
  res.json({ ok: true });
});

/*
 * Announcements: a message from HOKADA to customers, riders or everyone,
 * shown as a banner in the app and sent as a notification.
 */
const ANNOUNCEMENT_AUDIENCES = ["customers", "riders", "everyone"];
const ANNOUNCEMENT_COLUMNS = "id, title, body, audience, created_at, expires_at, ended_at, pushed_count";

// Saves an announcement and sends it to phones. days 0 = notification only
// (kept in the list, never shown as a banner). Returns the saved row.
async function sendAnnouncement({ title, body, audience, days, createdBy = null, sendPush = true }) {
  const { data: saved, error } = await supabase
    .from("announcements")
    .insert({
      title,
      body,
      audience,
      created_by: createdBy,
      expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
      ...(days === 0 ? { ended_at: new Date().toISOString() } : {}),
    })
    .select(ANNOUNCEMENT_COLUMNS)
    .single();
  if (error) throw error;

  let pushed = 0;
  if (sendPush) {
    const payload = { title, body, tag: `announcement-${saved.id}` };
    const apps = audience === "everyone" ? ["customer", "rider"] : [audience === "riders" ? "rider" : "customer"];
    for (const app of apps) {
      pushed += await push.broadcast(app, { ...payload, url: app === "rider" ? RIDER_APP_URL : `${SITE_URL}/app/` });
    }
    await supabase.from("announcements").update({ pushed_count: pushed }).eq("id", saved.id);
  }
  return { ...saved, pushed_count: pushed };
}

// An announcement by email too: every customer and/or rider with a
// confirmed email (riders: approved ones). Returns how many were sent.
async function emailAnnouncement({ title, body, audience }) {
  if (!emails.enabled) return 0;
  const wantCustomers = audience === "everyone" || audience === "customers";
  const wantRiders = audience === "everyone" || audience === "riders";
  const [{ data: customers, error }, { data: riders, error: riderError }] = await Promise.all([
    fetchAllResult(() => supabase.from("customer_profiles").select("id").order("id")),
    fetchAllResult(() => supabase.from("rider_profiles").select("id, approval_status").order("id")),
  ]);
  if (error || riderError) throw error || riderError;
  const riderIds = new Set(riders.map((row) => row.id));
  const approvedRiders = new Set(riders.filter((row) => row.approval_status === "approved").map((row) => row.id));
  const customerIds = new Set(customers.map((row) => row.id).filter((id) => !riderIds.has(id)));
  let sent = 0;
  for (const user of await listAllAuthUsers()) {
    if (!user.email || !user.email_confirmed_at || /@example\.com$/i.test(user.email)) continue;
    const rider = wantRiders && approvedRiders.has(user.id);
    const customer = wantCustomers && customerIds.has(user.id);
    if (!rider && !customer) continue;
    const ok = await emails.sendTo(
      user.email,
      customerUpdateEmail({
        name: firstName(user),
        title,
        body,
        url: rider ? RIDER_APP_URL : `${SITE_URL}/app/`,
        rider,
      })
    );
    if (ok) sent += 1;
  }
  return sent;
}

// Christmas 2026: one message for customers and one for riders, sent once on
// 25 Dec (Lagos daytime) as a notification, an in-app banner for the day and
// an email. The saved announcement makes sure each only goes out once.
const CHRISTMAS_2026 = {
  day: "2026-12-25",
  messages: [
    {
      audience: "customers",
      title: "Merry Christmas from HOKADA 🎄",
      body: "Thank you for choosing HOKADA this year. Wishing you and your family a joyful Christmas! Sending a gift or need some last-minute shopping? Our riders are on the road today.",
    },
    {
      audience: "riders",
      title: "Merry Christmas, rider! 🎄",
      body: "Thank you for every delivery this year. You keep Lagos moving! Wishing you and your family a joyful Christmas. Stay safe on the road today.",
    },
  ],
};

let christmasRunning = false;

async function sendChristmasMessages() {
  const lagosDay = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
  if (christmasRunning || lagosDay !== CHRISTMAS_2026.day || !isLagosDaytime() || !push.enabled) return;
  christmasRunning = true;
  try {
    for (const message of CHRISTMAS_2026.messages) {
      // Already sent today? (The announcements list is the record.)
      const { data: existing, error } = await supabase
        .from("announcements")
        .select("id")
        .eq("title", message.title)
        .gte("created_at", "2026-12-24T23:00:00Z")
        .limit(1);
      if (error) throw error;
      if (existing?.length) continue;
      const saved = await sendAnnouncement({ ...message, days: 1 });
      const emailed = await emailAnnouncement(message).catch((emailError) => {
        console.error("Christmas email failed:", emailError.message);
        return 0;
      });
      console.log(`Christmas message sent to ${message.audience}: ${saved.pushed_count} phones, ${emailed} emails.`);
    }
  } catch (error) {
    console.error("Christmas messages failed:", error.message);
  } finally {
    christmasRunning = false;
  }
}
afterMs(() => void sendChristmasMessages(), 20 * 1000);
everyMs(() => void sendChristmasMessages(), 10 * 60 * 1000);

// One-time New Year greeting (from midnight Lagos, 1 Jan 2027) to every
// customer and rider phone. The notification history is the record, so each
// app gets it once even if the server restarts.
const NEW_YEAR_GREETING = {
  from: "2026-12-31T23:00:00Z",
  until: "2027-01-01T12:00:00Z",
  messages: {
    customer: {
      title: "Happy New Year from HOKADA 🎉",
      body: "Thank you for being with us. Wishing you a safe and blessed 2027. Need anything delivered today? We're here.",
    },
    rider: {
      title: "Happy New Year, rider 🎉",
      body: "Thank you for riding with HOKADA. New Year's Day is busy with gifts and food. Go online and start 2027 earning.",
    },
  },
};
let newYearGreetingRunning = false;

async function sendNewYearGreeting() {
  const now = Date.now();
  if (newYearGreetingRunning || !push.enabled) return;
  if (now < Date.parse(NEW_YEAR_GREETING.from) || now > Date.parse(NEW_YEAR_GREETING.until)) return;
  newYearGreetingRunning = true;
  try {
    for (const [app, message] of Object.entries(NEW_YEAR_GREETING.messages)) {
      const { data: existing, error } = await supabase
        .from("notifications")
        .select("id")
        .eq("app", app)
        .is("user_id", null)
        .eq("title", message.title)
        .gte("created_at", NEW_YEAR_GREETING.from)
        .limit(1);
      if (error) throw error;
      if (existing?.length) continue;
      const phones = await push.broadcast(app, {
        ...message,
        url: app === "rider" ? RIDER_APP_URL : `${SITE_URL}/app/`,
        tag: "new-year-2027",
      });
      console.log(`New Year greeting: sent to ${phones} ${app} phone(s).`);
    }
  } catch (err) {
    console.error("New Year greeting failed:", err?.message || err);
  } finally {
    newYearGreetingRunning = false;
  }
}
afterMs(() => void sendNewYearGreeting(), 30 * 1000);
everyMs(() => void sendNewYearGreeting(), 5 * 60 * 1000);

/*
 * The daily email to every customer with a confirmed email, from 10:00 Lagos.
 * Everyone gets the same message that day (a different one each day). Each
 * email has an unsubscribe link; people who unsubscribe are left out. On
 * unless switched off in Admin (Automatic messages). At most
 * DAILY_EMAIL_LIMIT a day, so Brevo's 300 a day leaves room for order emails.
 */
const DAILY_EMAIL_KEY = "daily_customer_emails";
const DAILY_EMAIL_FROM_MINUTES = 10 * 60;
const DAILY_EMAIL_UNTIL_MINUTES = 19 * 60;
const DAILY_EMAIL_LIMIT = 200;
// The first one goes out on this day.
const DAILY_EMAIL_FIRST_DAY = "2026-12-28";
const API_PUBLIC_URL = currentUrl((process.env.RENDER_EXTERNAL_URL || "https://hokada-api.onrender.com").trim()).replace(/\/+$/, "");

function unsubscribeToken(userId) {
  return crypto.createHmac("sha256", `${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}:daily-email-unsubscribe`).update(String(userId)).digest("hex").slice(0, 32);
}
function unsubscribeUrl(userId) {
  return `${API_PUBLIC_URL}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubscribeToken(userId)}`;
}
function validUnsubscribe(userId, token) {
  if (!isUuid(userId) || typeof token !== "string" || token.length !== 32) return false;
  return crypto.timingSafeEqual(Buffer.from(unsubscribeToken(userId)), Buffer.from(token));
}

async function dailyEmailsOn() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", DAILY_EMAIL_KEY).maybeSingle();
  if (error) throw error;
  // On until switched off.
  return data?.value !== false;
}

// Customers who can get the daily email (confirmed email, not a rider, not an
// admin, not unsubscribed).
async function dailyEmailAudience() {
  const [users, riders] = await Promise.all([
    listAllAuthUsers(),
    fetchAllResult(() => supabase.from("rider_profiles").select("id").order("id")),
  ]);
  if (riders.error) throw riders.error;
  const riderIds = new Set((riders.data || []).map((rider) => rider.id));
  const customers = users.filter(
    (user) =>
      user.email &&
      user.email_confirmed_at &&
      !riderIds.has(user.id) &&
      user.user_metadata?.role !== "rider" &&
      user.app_metadata?.role !== "admin" &&
      !/@example\.(com|org|net)$/i.test(user.email)
  );
  return {
    send: customers.filter((user) => user.app_metadata?.daily_emails_off !== true),
    unsubscribed: customers.filter((user) => user.app_metadata?.daily_emails_off === true).length,
  };
}

// The same message as a notification on every customer phone that turned
// notifications on (and in the app's bell). Once a day: the bell history is
// the record, so a restart doesn't send it twice.
async function sendDailyCustomerNotification(date) {
  if (!push.enabled) return;
  const message = dailyEmailFor(date);
  try {
    const { data: existing, error } = await supabase
      .from("notifications")
      .select("id")
      .eq("app", "customer")
      .is("user_id", null)
      .eq("title", message.subject)
      .gte("created_at", new Date(Date.parse(`${date}T00:00:00+01:00`)).toISOString())
      .limit(1);
    if (error) throw error;
    if (existing?.length) return;
    const phones = await push.broadcast("customer", {
      title: message.subject,
      body: message.lines[0],
      url: `${SITE_URL}/app/`,
      tag: `daily-${date}`,
    });
    console.log(`Daily notification: sent to ${phones} customer phone(s) (${date}).`);
  } catch (error) {
    console.error("Daily notification failed:", error.message);
  }
}

let dailyEmailRunning = false;
let dailyEmailDoneOn = "";
async function sendDailyCustomerEmails() {
  const now = lagosNow();
  if (!emails.enabled || dailyEmailRunning || dailyEmailDoneOn === now.date || now.date < DAILY_EMAIL_FIRST_DAY) return;
  if (now.minutes < DAILY_EMAIL_FROM_MINUTES || now.minutes >= DAILY_EMAIL_UNTIL_MINUTES) return;
  dailyEmailRunning = true;
  try {
    if (!(await dailyEmailsOn())) return;
    await sendDailyCustomerNotification(now.date);
    const { send } = await dailyEmailAudience();
    // Who hasn't had today's yet, longest-waiting first (only matters past the limit).
    const due = send
      .filter((user) => user.app_metadata?.emails?.daily_email_on !== now.date)
      .sort((a, b) => String(a.app_metadata?.emails?.daily_email_on || "").localeCompare(String(b.app_metadata?.emails?.daily_email_on || "")));
    const sentAlready = send.length - due.length;
    let sent = 0;
    for (const user of due.slice(0, Math.max(0, DAILY_EMAIL_LIMIT - sentAlready))) {
      // Mark first, so a restart halfway never emails anyone twice in a day.
      const emailsMeta = { ...(user.app_metadata?.emails || {}), daily_email_on: now.date };
      const { error } = await supabase.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, emails: emailsMeta } });
      if (error) {
        console.error("Daily email: could not mark", user.id.slice(0, 8), error.message);
        continue;
      }
      const ok = await emails.sendTo(user.email, dailyCustomerEmail({ name: firstName(user), date: now.date, unsubscribeUrl: unsubscribeUrl(user.id) }));
      if (ok) sent += 1;
      // Brevo is happier with a steady pace than a burst.
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    dailyEmailDoneOn = now.date;
    if (due.length) console.log(`Daily email: sent ${sent} of ${due.length} (${now.date}).`);
  } catch (error) {
    console.error("Daily email failed:", error.message);
  } finally {
    dailyEmailRunning = false;
  }
}
afterMs(() => void sendDailyCustomerEmails(), 45 * 1000);
everyMs(() => void sendDailyCustomerEmails(), 10 * 60 * 1000);

function unsubscribePage(title, text, form = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#f7f3ec;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#171512">
<main style="max-width:440px;margin:48px auto;background:#fff;border-radius:18px;padding:28px 24px;text-align:center">
<h1 style="font-size:21px;margin:0 0 12px">${title}</h1><p style="font-size:15px;line-height:1.6;color:#3d3934;margin:0 0 18px">${text}</p>${form}
</main></body></html>`;
}

// The link in the email shows a button first (email apps open links on their
// own to check them; that mustn't unsubscribe anyone). The button, and Gmail's
// one-click Unsubscribe, POST here.
app.get("/api/email/unsubscribe", (req, res) => {
  const { u, t } = req.query;
  if (!validUnsubscribe(u, t)) return res.status(400).type("html").send(unsubscribePage("Link not valid", "This unsubscribe link isn’t valid. Use the link in your latest HOKADA email."));
  res.type("html").send(
    unsubscribePage(
      "Stop HOKADA daily emails?",
      "You’ll still get emails about your own orders and your account.",
      `<form method="post" action="/api/email/unsubscribe?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t)}"><button type="submit" style="padding:13px 22px;border:0;border-radius:12px;background:#1d3564;color:#fff;font-weight:700;font-size:15px">Unsubscribe</button></form>`
    )
  );
});

app.post("/api/email/unsubscribe", chatLimiter, express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
  const { u, t } = req.query;
  if (!validUnsubscribe(u, t)) return res.status(400).type("html").send(unsubscribePage("Link not valid", "This unsubscribe link isn’t valid."));
  try {
    const { data, error } = await supabase.auth.admin.getUserById(u);
    if (error || !data?.user) throw error || new Error("No such account");
    const { error: updateError } = await supabase.auth.admin.updateUserById(u, {
      app_metadata: { ...data.user.app_metadata, daily_emails_off: true },
    });
    if (updateError) throw updateError;
    res.type("html").send(unsubscribePage("You’re unsubscribed", "You won’t get HOKADA’s daily emails any more. Emails about your own orders still come."));
  } catch (error) {
    console.error("Unsubscribe failed:", error.message);
    res.status(500).type("html").send(unsubscribePage("Something went wrong", "Please try the link again in a minute."));
  }
});

app.get("/api/admin/daily-email", ...admin, async (_req, res) => {
  try {
    const now = lagosNow();
    const [on, audience] = await Promise.all([dailyEmailsOn(), dailyEmailAudience()]);
    const sentToday = audience.send.filter((user) => user.app_metadata?.emails?.daily_email_on === now.date).length;
    const tomorrow = new Date(Date.parse(`${now.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const startsToday = now.date >= DAILY_EMAIL_FIRST_DAY && now.minutes < DAILY_EMAIL_UNTIL_MINUTES && sentToday < audience.send.length;
    const nextDate = startsToday ? now.date : now.date < DAILY_EMAIL_FIRST_DAY ? DAILY_EMAIL_FIRST_DAY : tomorrow;
    res.json({
      on,
      enabled: emails.enabled,
      people: audience.send.length,
      unsubscribed: audience.unsubscribed,
      sentToday,
      limit: DAILY_EMAIL_LIMIT,
      time: "10:00",
      today: dailyEmailFor(now.date).subject,
      next: { day: nextDate === now.date ? "today" : nextDate === tomorrow ? "tomorrow" : nextDate, subject: dailyEmailFor(nextDate).subject },
    });
  } catch (error) {
    console.error("Could not load the daily email:", error.message);
    res.status(500).json({ error: "Could not load the daily email." });
  }
});

app.post("/api/admin/daily-email/switch", ...admin, async (req, res) => {
  const on = req.body?.on === true;
  try {
    const { error } = await supabase.from("app_settings").upsert({
      key: DAILY_EMAIL_KEY,
      value: on,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    res.json({ on });
  } catch (error) {
    console.error("Could not switch the daily email:", error.message);
    res.status(500).json({ error: "Could not change the daily email." });
  }
});

app.get("/api/announcements", async (req, res) => {
  const audience = req.query.for === "riders" ? "riders" : "customers";
  try {
    const { data, error } = await supabase
      .from("announcements")
      .select("id, title, body, created_at")
      .in("audience", [audience, "everyone"])
      .is("ended_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(3);
    if (error) throw error;
    res.set("Cache-Control", "no-store");
    res.json({ announcements: data || [] });
  } catch (error) {
    console.error("Could not load announcements:", error.message);
    res.json({ announcements: [] });
  }
});

app.get("/api/admin/announcements", ...admin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("announcements")
      .select(ANNOUNCEMENT_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) throw error;
    res.json({ announcements: data || [] });
  } catch (error) {
    console.error("Could not load announcements for admin:", error.message);
    res.status(500).json({ error: "Could not load announcements." });
  }
});

app.post("/api/admin/announcements", ...admin, async (req, res) => {
  const title = cleanText(req.body?.title, 80);
  const body = cleanText(req.body?.body, 500);
  const audience = req.body?.audience;
  const days = Number(req.body?.days);
  if (!title || title.length < 3) return res.status(400).json({ error: "Add a short title." });
  if (!body || body.length < 3) return res.status(400).json({ error: "Write the message." });
  if (!ANNOUNCEMENT_AUDIENCES.includes(audience)) return res.status(400).json({ error: "Choose who gets it." });
  // 0 days = notification only: kept in the list, never shown as a banner.
  if (!Number.isInteger(days) || days < 0 || days > 30) {
    return res.status(400).json({ error: "Show it for 1 to 30 days, or choose notification only." });
  }

  try {
    const saved = await sendAnnouncement({ title, body, audience, days, createdBy: req.customer.id, sendPush: req.body?.sendPush !== false });
    const emailed = req.body?.sendEmail ? await emailAnnouncement({ title, body, audience }).catch((emailError) => {
      console.error("Could not email the announcement:", emailError.message);
      return 0;
    }) : 0;
    res.status(201).json({ announcement: { ...saved, emailed_count: emailed } });
  } catch (error) {
    console.error("Could not send announcement:", error.message);
    res.status(500).json({ error: "Could not send the announcement." });
  }
});

app.post("/api/admin/announcements/:id/end", ...admin, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid announcement." });
  try {
    const { error } = await supabase
      .from("announcements")
      .update({ ended_at: new Date().toISOString() })
      .eq("id", req.params.id)
      .is("ended_at", null);
    if (error) throw error;
    res.json({ ended: true });
  } catch (error) {
    console.error("Could not end announcement:", error.message);
    res.status(500).json({ error: "Could not stop the announcement." });
  }
});

/*
 * Scheduled announcements. Admin keeps a list of ready messages and the days
 * and times (Lagos) to send them. Each time a slot comes round, the message
 * that went out longest ago is sent as a notification. Off until switched on
 * in Admin; never more than SCHEDULE_DAILY_LIMIT a day per audience, and only
 * between 07:00 and 20:00.
 */
const SCHEDULE_SWITCH_KEY = "scheduled_messages_on";
const SCHEDULE_AUDIENCES = ["customers", "riders"];
const MESSAGE_AUDIENCES = [...SCHEDULE_AUDIENCES, "offline_riders"];
const SCHEDULE_DAILY_LIMIT = { customers: 1, riders: 3 };
// A slot missed by more than this (server asleep or restarting) waits for its next day.
const SCHEDULE_LATE_MINUTES = 30;
const SCHEDULE_MESSAGE_COLUMNS = "id, audience, sort, title, body, active, last_sent_at, sent_count";
const SCHEDULE_SLOT_COLUMNS = "id, audience, days, send_time, active, last_sent_on";

// Lagos is UTC+1 all year.
function lagosNow() {
  const shifted = new Date(Date.now() + 60 * 60 * 1000);
  return {
    date: shifted.toISOString().slice(0, 10),
    day: shifted.getUTCDay(),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

async function scheduleIsOn() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", SCHEDULE_SWITCH_KEY).maybeSingle();
  if (error) throw error;
  return data?.value === true;
}

let scheduleRunning = false;
async function sendScheduledMessages() {
  if (scheduleRunning) return;
  scheduleRunning = true;
  try {
    if (!(await scheduleIsOn())) return;
    const now = lagosNow();
    const { data: slots, error } = await supabase
      .from("scheduled_slots")
      .select(SCHEDULE_SLOT_COLUMNS)
      .eq("active", true)
      .contains("days", [now.day]);
    if (error) throw error;

    const due = (slots || [])
      .filter((slot) => slot.last_sent_on !== now.date)
      .filter((slot) => {
        const at = timeToMinutes(slot.send_time);
        if (at == null) return false;
        const late = now.minutes - at;
        return late >= 0 && late <= SCHEDULE_LATE_MINUTES;
      })
      .sort((a, b) => timeToMinutes(a.send_time) - timeToMinutes(b.send_time));

    for (const slot of due) {
      const { count, error: countError } = await supabase
        .from("scheduled_slots")
        .select("id", { count: "exact", head: true })
        .eq("audience", slot.audience)
        .eq("last_sent_on", now.date);
      if (countError) throw countError;
      if ((count || 0) >= SCHEDULE_DAILY_LIMIT[slot.audience]) continue;

      // Claim the slot for today so a second server copy can't send it too.
      const { data: claimed, error: claimError } = await supabase
        .from("scheduled_slots")
        .update({ last_sent_on: now.date })
        .eq("id", slot.id)
        .or(`last_sent_on.is.null,last_sent_on.neq.${now.date}`)
        .select("id");
      if (claimError) throw claimError;
      if (!claimed?.length) continue;

      const { data: next, error: nextError } = await supabase
        .from("scheduled_messages")
        .select(SCHEDULE_MESSAGE_COLUMNS)
        .eq("audience", slot.audience)
        .eq("active", true)
        .order("last_sent_at", { ascending: true, nullsFirst: true })
        .order("sort", { ascending: true })
        .limit(1);
      if (nextError) throw nextError;
      const message = next?.[0];
      if (!message) continue;

      await supabase
        .from("scheduled_messages")
        .update({ last_sent_at: new Date().toISOString(), sent_count: (message.sent_count || 0) + 1 })
        .eq("id", message.id);
      const sent = await sendAnnouncement({ title: message.title, body: message.body, audience: slot.audience, days: 0 });
      console.log(`Scheduled message sent to ${slot.audience}: ${sent.pushed_count} phones.`);
    }
  } catch (error) {
    console.error("Could not send scheduled messages:", error.message);
  } finally {
    scheduleRunning = false;
  }
}
everyMs(sendScheduledMessages, 60 * 1000);

function cleanDays(value) {
  if (!Array.isArray(value)) return null;
  const days = [...new Set(value.map(Number))].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort();
  return days.length && days.length === new Set(value.map(Number)).size ? days : null;
}

function cleanSendTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const total = hours * 60 + minutes;
  if (total < 7 * 60 || total > 20 * 60) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/*
 * "Go online" reminders for riders who are offline. Admin chooses how often
 * (per rider) and how many a day; only 07:00–20:00 Lagos, never to a rider
 * who has the app open right now. Messages come from the offline_riders list,
 * the one sent longest ago first. Off until switched on.
 */
const OFFLINE_REMINDER_KEY = "offline_rider_reminders";
const OFFLINE_REMINDER_INTERVALS = [30, 60, 120, 180];
const OFFLINE_REMINDER_DAILY_MAX = [1, 2, 3, 4, 6, 8];
const OFFLINE_REMINDER_DEFAULTS = { on: false, everyMinutes: 120, maxPerDay: 3 };
// Riders seen in the app this recently are looking at it already.
const OFFLINE_REMINDER_SKIP_SEEN_MS = 15 * 60 * 1000;

async function offlineReminderSettings() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", OFFLINE_REMINDER_KEY).maybeSingle();
  if (error) throw error;
  const value = data?.value && typeof data.value === "object" ? data.value : {};
  return {
    on: value.on === true,
    everyMinutes: OFFLINE_REMINDER_INTERVALS.includes(value.everyMinutes) ? value.everyMinutes : OFFLINE_REMINDER_DEFAULTS.everyMinutes,
    maxPerDay: OFFLINE_REMINDER_DAILY_MAX.includes(value.maxPerDay) ? value.maxPerDay : OFFLINE_REMINDER_DEFAULTS.maxPerDay,
  };
}

let offlineRemindersRunning = false;
async function remindOfflineRiders() {
  if (!supabase || !push.enabled || offlineRemindersRunning) return;
  offlineRemindersRunning = true;
  try {
    const config = await offlineReminderSettings();
    if (!config.on) return;
    const now = lagosNow();
    if (now.minutes < 7 * 60 || now.minutes > 20 * 60) return;

    const cutoff = new Date(Date.now() - config.everyMinutes * 60 * 1000).toISOString();
    const { data: riders, error } = await supabase
      .from("rider_profiles")
      .select("id, last_seen_at, offline_reminded_at, offline_reminders_day, offline_reminders_count")
      .eq("approval_status", "approved")
      .eq("is_online", false)
      .or(`offline_reminded_at.is.null,offline_reminded_at.lt.${cutoff}`)
      .limit(500);
    if (error) throw error;

    const due = (riders || []).filter((rider) => {
      const seen = rider.last_seen_at ? Date.parse(rider.last_seen_at) : 0;
      if (Date.now() - seen < OFFLINE_REMINDER_SKIP_SEEN_MS) return false;
      const countToday = rider.offline_reminders_day === now.date ? rider.offline_reminders_count || 0 : 0;
      return countToday < config.maxPerDay;
    });
    if (!due.length) return;

    const { data: next, error: nextError } = await supabase
      .from("scheduled_messages")
      .select(SCHEDULE_MESSAGE_COLUMNS)
      .eq("audience", "offline_riders")
      .eq("active", true)
      .order("last_sent_at", { ascending: true, nullsFirst: true })
      .order("sort", { ascending: true })
      .limit(1);
    if (nextError) throw nextError;
    const message = next?.[0];
    if (!message) return;

    // Claim each rider first so a second server copy can't remind them too.
    const claimedIds = [];
    for (const rider of due) {
      const countToday = rider.offline_reminders_day === now.date ? rider.offline_reminders_count || 0 : 0;
      const { data: claimed, error: claimError } = await supabase
        .from("rider_profiles")
        .update({
          offline_reminded_at: new Date().toISOString(),
          offline_reminders_day: now.date,
          offline_reminders_count: countToday + 1,
        })
        .eq("id", rider.id)
        .eq("is_online", false)
        .or(`offline_reminded_at.is.null,offline_reminded_at.lt.${cutoff}`)
        .select("id")
        .maybeSingle();
      if (claimError) throw claimError;
      if (claimed) claimedIds.push(rider.id);
    }
    if (!claimedIds.length) return;

    await supabase
      .from("scheduled_messages")
      .update({ last_sent_at: new Date().toISOString(), sent_count: (message.sent_count || 0) + 1 })
      .eq("id", message.id);
    // Same tag each time: a new reminder replaces the last one instead of piling up.
    await push.toRiders(claimedIds, { title: message.title, body: message.body, url: `${RIDER_APP_URL}#/jobs`, tag: "go-online" });
    console.log(`Go-online reminder sent to ${claimedIds.length} offline riders.`);
  } catch (error) {
    console.error("Could not remind offline riders:", error.message);
  } finally {
    offlineRemindersRunning = false;
  }
}
everyMs(remindOfflineRiders, 5 * 60 * 1000);

app.post("/api/admin/schedule/offline", ...admin, async (req, res) => {
  const everyMinutes = Number(req.body?.everyMinutes);
  const maxPerDay = Number(req.body?.maxPerDay);
  if (!OFFLINE_REMINDER_INTERVALS.includes(everyMinutes)) return res.status(400).json({ error: "Choose how often." });
  if (!OFFLINE_REMINDER_DAILY_MAX.includes(maxPerDay)) return res.status(400).json({ error: "Choose how many a day." });
  const value = { on: req.body?.on === true, everyMinutes, maxPerDay };
  try {
    const { error } = await supabase.from("app_settings").upsert({
      key: OFFLINE_REMINDER_KEY,
      value,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    res.json({ offline: value });
  } catch (error) {
    console.error("Could not save offline reminders:", error.message);
    res.status(500).json({ error: "Could not save the reminders." });
  }
});

app.get("/api/admin/schedule", ...admin, async (_req, res) => {
  try {
    const [on, offline, messages, slots] = await Promise.all([
      scheduleIsOn(),
      offlineReminderSettings(),
      supabase.from("scheduled_messages").select(SCHEDULE_MESSAGE_COLUMNS).order("audience").order("sort").order("created_at"),
      supabase.from("scheduled_slots").select(SCHEDULE_SLOT_COLUMNS).order("audience").order("send_time"),
    ]);
    if (messages.error) throw messages.error;
    if (slots.error) throw slots.error;
    res.json({
      on,
      limits: SCHEDULE_DAILY_LIMIT,
      offline,
      offlineChoices: { everyMinutes: OFFLINE_REMINDER_INTERVALS, maxPerDay: OFFLINE_REMINDER_DAILY_MAX },
      messages: messages.data || [],
      slots: slots.data || [],
    });
  } catch (error) {
    console.error("Could not load the schedule:", error.message);
    res.status(500).json({ error: "Could not load the schedule." });
  }
});

app.post("/api/admin/schedule/switch", ...admin, async (req, res) => {
  const on = req.body?.on === true;
  try {
    const { error } = await supabase.from("app_settings").upsert({
      key: SCHEDULE_SWITCH_KEY,
      value: on,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    // Pause all stops the go-online reminders too.
    if (!on) {
      const offline = await offlineReminderSettings();
      if (offline.on) {
        const { error: offlineError } = await supabase.from("app_settings").upsert({
          key: OFFLINE_REMINDER_KEY,
          value: { ...offline, on: false },
          updated_at: new Date().toISOString(),
          updated_by: req.customer.id,
        });
        if (offlineError) throw offlineError;
      }
    }
    res.json({ on });
  } catch (error) {
    console.error("Could not switch the schedule:", error.message);
    res.status(500).json({ error: "Could not change the schedule." });
  }
});

app.post("/api/admin/schedule/messages", ...admin, async (req, res) => {
  const audience = req.body?.audience;
  const title = cleanText(req.body?.title, 80);
  const body = cleanText(req.body?.body, 500);
  if (!MESSAGE_AUDIENCES.includes(audience)) return res.status(400).json({ error: "Choose who the message is for." });
  if (!title || title.length < 3) return res.status(400).json({ error: "Add a short title." });
  if (!body || body.length < 3) return res.status(400).json({ error: "Write the message." });
  try {
    const { data: last } = await supabase
      .from("scheduled_messages")
      .select("sort")
      .eq("audience", audience)
      .order("sort", { ascending: false })
      .limit(1);
    const { data, error } = await supabase
      .from("scheduled_messages")
      .insert({ audience, title, body, sort: (last?.[0]?.sort || 0) + 1 })
      .select(SCHEDULE_MESSAGE_COLUMNS)
      .single();
    if (error) throw error;
    res.status(201).json({ message: data });
  } catch (error) {
    console.error("Could not add a scheduled message:", error.message);
    res.status(500).json({ error: "Could not add the message." });
  }
});

app.patch("/api/admin/schedule/messages/:id", ...admin, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid message." });
  const changes = {};
  if (req.body?.title !== undefined) {
    const title = cleanText(req.body.title, 80);
    if (!title || title.length < 3) return res.status(400).json({ error: "Add a short title." });
    changes.title = title;
  }
  if (req.body?.body !== undefined) {
    const body = cleanText(req.body.body, 500);
    if (!body || body.length < 3) return res.status(400).json({ error: "Write the message." });
    changes.body = body;
  }
  if (typeof req.body?.active === "boolean") changes.active = req.body.active;
  if (!Object.keys(changes).length) return res.status(400).json({ error: "Nothing to change." });
  try {
    const { data, error } = await supabase
      .from("scheduled_messages")
      .update(changes)
      .eq("id", req.params.id)
      .select(SCHEDULE_MESSAGE_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Message not found." });
    res.json({ message: data });
  } catch (error) {
    console.error("Could not change a scheduled message:", error.message);
    res.status(500).json({ error: "Could not save the message." });
  }
});

app.delete("/api/admin/schedule/messages/:id", ...admin, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid message." });
  try {
    const { error } = await supabase.from("scheduled_messages").delete().eq("id", req.params.id);
    if (error) throw error;
    res.json({ deleted: true });
  } catch (error) {
    console.error("Could not delete a scheduled message:", error.message);
    res.status(500).json({ error: "Could not delete the message." });
  }
});

app.post("/api/admin/schedule/slots", ...admin, async (req, res) => {
  const audience = req.body?.audience;
  const days = cleanDays(req.body?.days);
  const sendTime = cleanSendTime(req.body?.time);
  if (!SCHEDULE_AUDIENCES.includes(audience)) return res.status(400).json({ error: "Choose customers or riders." });
  if (!days) return res.status(400).json({ error: "Pick at least one day." });
  if (!sendTime) return res.status(400).json({ error: "Pick a time between 07:00 and 20:00." });
  try {
    const { data, error } = await supabase
      .from("scheduled_slots")
      .insert({ audience, days, send_time: sendTime })
      .select(SCHEDULE_SLOT_COLUMNS)
      .single();
    if (error) throw error;
    res.status(201).json({ slot: data });
  } catch (error) {
    console.error("Could not add a send time:", error.message);
    res.status(500).json({ error: "Could not add the send time." });
  }
});

app.patch("/api/admin/schedule/slots/:id", ...admin, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid send time." });
  if (typeof req.body?.active !== "boolean") return res.status(400).json({ error: "Nothing to change." });
  try {
    const { data, error } = await supabase
      .from("scheduled_slots")
      .update({ active: req.body.active })
      .eq("id", req.params.id)
      .select(SCHEDULE_SLOT_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: "Send time not found." });
    res.json({ slot: data });
  } catch (error) {
    console.error("Could not change a send time:", error.message);
    res.status(500).json({ error: "Could not save the send time." });
  }
});

app.delete("/api/admin/schedule/slots/:id", ...admin, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: "Invalid send time." });
  try {
    const { error } = await supabase.from("scheduled_slots").delete().eq("id", req.params.id);
    if (error) throw error;
    res.json({ deleted: true });
  } catch (error) {
    console.error("Could not delete a send time:", error.message);
    res.status(500).json({ error: "Could not delete the send time." });
  }
});

function settingsResponse({ riderVerificationRequired, riderFullCheckRequired }) {
  return {
    riderVerificationRequired,
    riderFullCheckRequired,
    riderCheckLevel: riderFullCheckRequired ? "full" : riderVerificationRequired ? "basic" : "off",
  };
}

app.get("/api/admin/settings", ...admin, async (_req, res) => {
  res.json(settingsResponse(await refreshSettings(true)));
});

app.post("/api/admin/settings", ...admin, async (req, res) => {
  const level = req.body?.riderCheckLevel;
  const value = Object.hasOwn(RIDER_CHECK_LEVELS, level ?? "")
    ? RIDER_CHECK_LEVELS[level]
    : req.body?.riderVerificationRequired;
  if (typeof value !== "boolean" && value !== "full") return res.status(400).json({ error: "Choose a setting." });
  try {
    const { error } = await supabase.from("app_settings").upsert({
      key: "rider_verification_required",
      value,
      updated_at: new Date().toISOString(),
      updated_by: req.customer.id,
    });
    if (error) throw error;
    res.json(settingsResponse(await refreshSettings(true)));
  } catch (error) {
    console.error("Could not save app settings:", error.message);
    res.status(500).json({ error: "Could not save the setting." });
  }
});

// Where a rider has been (last 90 days), to follow up on a missing order.
// Every look is written to the activity log.
// Every saved bank account (customers' Hokada Change payouts and riders'
// earnings), in full, for checking who gets paid where.
app.get("/api/admin/bank-accounts", ...admin, async (req, res) => {
  try {
    const [customerBanks, riders] = await Promise.all([
      fetchAllResult(() =>
        supabase
          .from("customer_bank_accounts")
          .select("customer_id, bank_name, account_number, account_name, checked_at, updated_at")
          .order("customer_id")
      ),
      fetchAllResult(() =>
        supabase
          .from("rider_profiles")
          .select("id, full_name, phone, bank_name, account_number, account_name, bank_checked_at, updated_at")
          .not("account_number", "is", null)
          .order("id")
      ),
    ]);
    if (customerBanks.error) throw customerBanks.error;
    if (riders.error) throw riders.error;
    const customerIds = customerBanks.data.map((row) => row.customer_id);
    const profiles = customerIds.length
      ? await fetchAllResult(() => supabase.from("customer_profiles").select("id, full_name, phone").in("id", customerIds).order("id"))
      : { data: [], error: null };
    if (profiles.error) throw profiles.error;
    const profileById = new Map(profiles.data.map((row) => [row.id, row]));
    const accounts = [
      ...customerBanks.data.map((row) => {
        const person = profileById.get(row.customer_id) || {};
        return {
          role: "customer",
          userId: row.customer_id,
          name: person.full_name || "Customer",
          phone: person.phone || null,
          bankName: row.bank_name,
          accountNumber: row.account_number,
          accountName: row.account_name,
          confirmedAt: row.checked_at,
          changedAt: row.updated_at || row.checked_at,
          nameMatches: accountNameMatches(row.account_name, [person.full_name]),
        };
      }),
      ...riders.data.map((row) => ({
        role: "rider",
        userId: row.id,
        name: row.full_name || "Rider",
        phone: row.phone || null,
        bankName: row.bank_name,
        accountNumber: row.account_number,
        accountName: row.account_name,
        confirmedAt: row.bank_checked_at,
        changedAt: row.bank_checked_at || row.updated_at,
        nameMatches: accountNameMatches(row.account_name, [row.full_name]),
      })),
    ].sort((a, b) => String(b.changedAt || "").localeCompare(String(a.changedAt || "")));
    // One account paying out to several people is worth a closer look.
    const holders = new Map();
    for (const row of accounts) holders.set(row.accountNumber, (holders.get(row.accountNumber) || 0) + 1);
    for (const row of accounts) row.sharedWith = holders.get(row.accountNumber) - 1;
    res.json({ accounts });
  } catch (error) {
    console.error("Could not load bank accounts:", error.message);
    res.status(500).json({ error: "Could not load bank accounts." });
  }
});

app.get("/api/admin/riders/:riderId/locations", ...admin, async (req, res) => {
  if (!isUuid(req.params.riderId)) return res.status(400).json({ error: "Invalid rider." });
  try {
    const pings = await riderLocations.history(req.params.riderId);
    const latest = pings[0] || null;
    logActivity({
      userId: req.params.riderId,
      role: "rider",
      byAdmin: true,
      kind: "rider_locations_viewed",
      summary: `${req.customer.email || "An admin"} looked at this rider's location history`,
    });
    res.json({
      keepDays: 90,
      points: pings.length,
      last: latest
        ? { lat: latest.latitude, lng: latest.longitude, at: latest.recorded_at, onJob: latest.on_job, accuracy: latest.accuracy }
        : null,
      places: summarisePlaces(pings),
      // Spots where the rider stayed an hour or more (for emergencies).
      ...(() => {
        const stays = findStays(pings);
        return {
          stayPlaces: summariseStays(stays),
          recentStays: stays.slice(-10).reverse(),
        };
      })(),
      recent: pings.slice(0, 15).map((ping) => ({ lat: ping.latitude, lng: ping.longitude, at: ping.recorded_at, onJob: ping.on_job })),
    });
  } catch (error) {
    console.error("Could not load rider locations:", error.message);
    res.status(500).json({ error: "Could not load this rider's locations." });
  }
});

app.get("/api/admin/riders/:riderId/kyc", ...admin, async (req, res) => {
  if (!isUuid(req.params.riderId)) return res.status(400).json({ error: "Invalid rider." });
  try {
    const kyc = await loadKyc(req.params.riderId);
    if (!kyc) return res.json({ kyc: null });

    const photos = {};
    for (const kind of KYC_DOCUMENTS) {
      const path = kyc[`${kind}_path`];
      if (!path) continue;
      const { data, error } = await supabase.storage.from(RIDER_DOCUMENTS_BUCKET).createSignedUrl(path, 600);
      if (!error) photos[kind] = data.signedUrl;
    }

    res.json({
      kyc: {
        status: kyc.status,
        full: isFullKyc(kyc),
        missingFull: missingFullCheck(kyc),
        legalName: kyc.legal_name,
        dateOfBirth: kyc.date_of_birth,
        phone: kyc.phone,
        homeAddress: kyc.home_address,
        nin: kyc.nin,
        idType: ID_TYPES[kyc.id_type] || kyc.id_type,
        licenceNumber: kyc.licence_number,
        guarantorName: kyc.guarantor_name,
        guarantorPhone: kyc.guarantor_phone,
        guarantorRelationship: kyc.guarantor_relationship,
        guarantorAddress: kyc.guarantor_address,
        emergencyName: kyc.emergency_name,
        emergencyPhone: kyc.emergency_phone,
        reviewNote: kyc.review_note,
        submittedAt: kyc.submitted_at,
        reviewedAt: kyc.reviewed_at,
        photos,
      },
    });
  } catch (error) {
    console.error("Could not load rider verification for admin:", error.message);
    res.status(500).json({ error: "Could not load this rider's verification." });
  }
});

// Verify (and approve) or send back with a note saying what to fix.
app.post("/api/admin/riders/:riderId/kyc", ...admin, async (req, res) => {
  const decision = req.body?.decision;
  const note = cleanText(req.body?.note, 300) || null;
  if (!isUuid(req.params.riderId) || !["verified", "rejected"].includes(decision)) {
    return res.status(400).json({ error: "Choose verify or send back." });
  }
  if (decision === "rejected" && !note) {
    return res.status(400).json({ error: "Tell the rider what to fix." });
  }

  try {
    const { riderFullCheckRequired } = await refreshSettings(true);
    const current = await loadKyc(req.params.riderId);
    if (!current || !["submitted", "verified", "rejected"].includes(current.status)) {
      return res.status(409).json({ error: "This rider hasn't sent their verification yet." });
    }
    if (decision === "verified" && current.status === "rejected") {
      return res.status(409).json({ error: "You sent this back. Wait for the rider to fix it and send it again." });
    }
    const full = isFullKyc(current);
    if (decision === "verified" && riderFullCheckRequired && !full) {
      return res.status(409).json({
        error: `The full check is on. This rider still needs to add: ${missingFullCheck(current).join(", ")}. Send it back to ask them.`,
      });
    }

    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("rider_kyc")
      .update({ status: decision, review_note: note, reviewed_at: now, reviewed_by: req.customer.id, updated_at: now })
      .eq("rider_id", req.params.riderId)
      .eq("status", current.status)
      .select("rider_id, status")
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(409).json({ error: "This verification just changed. Open it again." });

    // Verifying approves the rider. identity_verified (shopping jobs, and every job
    // once the full check is required) only comes with a full check.
    // Sending back doesn't take away an approval; reject the rider for that.
    const profileUpdate =
      decision === "verified"
        ? { identity_verified: full, approval_status: "approved", updated_at: now }
        : { identity_verified: false, updated_at: now };
    const { error: profileError } = await supabase
      .from("rider_profiles")
      .update(profileUpdate)
      .eq("id", req.params.riderId);
    if (profileError) throw profileError;

    const verifiedMessage = full
      ? { title: "You're verified and approved ✅", body: "Welcome to HOKADA! Go online to start getting jobs." }
      : {
          title: "You're approved ✅",
          body: "Go online to start getting delivery jobs. Add your NIN and ID in the app to get shopping jobs too.",
        };
    if (decision === "verified") {
      emails.sendOnce(req.params.riderId, "rider_approved");
      rewards
        .rewardRiderReferrals(req.params.riderId)
        .catch((err) => console.error("Rider invite reward failed:", err.message));
    }
    // Approved: the "you're approved" email above already went out.
    if (decision === "verified") push.toRiders([req.params.riderId], { ...verifiedMessage, url: `${RIDER_APP_URL}#/jobs`, tag: "approval" });
    else alertRiders([req.params.riderId], { title: "Please update your verification", body: note, url: `${RIDER_APP_URL}#/jobs`, tag: "approval" });
    logActivity({
      userId: req.params.riderId,
      role: "rider",
      byAdmin: true,
      kind: "id_form_reviewed",
      summary: decision === "verified" ? `HOKADA approved the rider's details${full ? " (full check: NIN and ID)" : ""}` : `HOKADA sent the details back: ${note || "no reason given"}`,
    });
    res.json({ status: decision });
  } catch (error) {
    console.error("Could not review rider verification:", error.message);
    res.status(500).json({ error: "Could not save the review." });
  }
});

// Render's free plan sleeps after 15 minutes without requests, and the first
// customer then waits up to a minute. Ping our own public address every
// 10 minutes (Render sets RENDER_EXTERNAL_URL) so the API stays awake. The
// GitHub keep-awake workflow is a backup; GitHub often skips its schedule.
const SELF_PING_URL = (process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/$/, "");
if (SELF_PING_URL) {
  setInterval(() => {
    fetch(`${SELF_PING_URL}/api/health?db=1`, { signal: AbortSignal.timeout(30000) }).catch((error) =>
      console.warn("Keep-awake ping failed:", error.message)
    );
  }, 10 * 60 * 1000).unref();
}

app.listen(PORT, () => {
  console.log(`HOKADA payment API listening on port ${PORT}`);
});
