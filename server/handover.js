// Delivery code: a 4-digit code the receiver gives the rider at the door. The
// rider can only finish the delivery with it, so nobody can mark an order
// delivered without reaching the receiver. Also a private link the customer can
// share so the receiver can follow the delivery live.
// Both come from a server secret, so nothing extra is stored.
import crypto from "node:crypto";
import { orderNeedsCode } from "../shared/handover.js";
const MAX_WRONG = 5;
const LOCK_MS = 10 * 60 * 1000;

const ACTIVE = ["accepted", "in_transit", "arrived", "collected", "going_to_dropoff", "arrived_at_dropoff"];

export const SHARE_STATUS_TEXT = {
  awaiting_payment: "Waiting for payment",
  searching: "Finding a rider",
  pending: "Finding a rider",
  accepted: "Rider is on the way to pick up",
  in_transit: "Rider is on the way to pick up",
  arrived: "Rider is at the pickup",
  collected: "Picked up",
  going_to_dropoff: "On the way to you",
  arrived_at_dropoff: "Rider has arrived",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function createHandover(secret) {
  if (!secret) throw new Error("Handover secret missing");
  const key = crypto.createHash("sha256").update(`hokada-handover:${secret}`).digest();
  const mac = (purpose, id) => crypto.createHmac("sha256", key).update(`${purpose}:${id}`).digest();
  const wrong = new Map();

  return {
    code(deliveryId) {
      return String(mac("code", deliveryId).readUInt32BE(0) % 10000).padStart(4, "0");
    },
    needsCode(delivery) {
      return orderNeedsCode(delivery);
    },
    // The code is shown while a rider is on the job (and kept after, for the record).
    showCode(delivery) {
      return this.needsCode(delivery) && (ACTIVE.includes(delivery.status) || delivery.status === "delivered");
    },
    // After a restart: rebuild the wrong-code count from saved attempt times (ms).
    rememberWrong(deliveryId, times) {
      if (wrong.has(deliveryId)) return;
      const now = Date.now();
      const recent = (times || []).filter((time) => Number.isFinite(time) && time > now - LOCK_MS).sort((a, b) => a - b);
      if (recent.length) wrong.set(deliveryId, { count: recent.length, until: recent[0] + LOCK_MS });
    },
    // Returns null when right, or the message to show the rider. onWrong runs
    // for each wrong code that counts towards the lock.
    checkCode(deliveryId, typed, onWrong) {
      const now = Date.now();
      const tries = wrong.get(deliveryId);
      if (tries && tries.until > now && tries.count >= MAX_WRONG) {
        const minutes = Math.ceil((tries.until - now) / 60000);
        return `Too many wrong codes. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or call HOKADA support.`;
      }
      const clean = String(typed ?? "").replace(/\D/g, "");
      if (clean.length !== 4) return "Ask the receiver for their 4-digit delivery code.";
      const right = this.code(deliveryId);
      if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(right))) {
        wrong.delete(deliveryId);
        return null;
      }
      const next = tries && tries.until > now ? { count: tries.count + 1, until: tries.until } : { count: 1, until: now + LOCK_MS };
      wrong.set(deliveryId, next);
      onWrong?.();
      const left = MAX_WRONG - next.count;
      return left > 0
        ? `That code isn't right. Check it with the receiver (${left} ${left === 1 ? "try" : "tries"} left).`
        : "Too many wrong codes. Try again in 10 minutes, or call HOKADA support.";
    },
    shareToken(deliveryId) {
      return `${deliveryId}.${mac("share", deliveryId).toString("base64url").slice(0, 22)}`;
    },
    // Returns the delivery id for a valid share token, or null.
    readShareToken(token) {
      const [id, sig] = String(token || "").split(".");
      if (!/^[0-9a-f-]{36}$/i.test(id || "") || !sig) return null;
      const expected = Buffer.from(mac("share", id).toString("base64url").slice(0, 22));
      const given = Buffer.from(sig);
      // Compare bytes, not letters: odd characters must not crash the check.
      if (given.length !== expected.length) return null;
      return crypto.timingSafeEqual(given, expected) ? id : null;
    },
  };
}
