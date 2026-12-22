import webpush from "web-push";
import { SITE_URL } from "./site.js";

// Web push for the customer, rider and admin apps.
// Without VAPID keys every function quietly does nothing, so the rest of the
// API keeps working before notifications are set up.

const APP_ICONS = {
  customer: `${SITE_URL}/hokada-icon-192.png`,
  rider: `${SITE_URL}/hokada-rider-icon-192.png`,
  admin: `${SITE_URL}/hokada-admin-icon-192.png`,
};

export const PUSH_APPS = Object.freeze(["customer", "rider", "admin"]);

export function createPushService({ supabase, publicKey, privateKey, subject }) {
  const enabled = Boolean(supabase && publicKey && privateKey);

  if (enabled) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
    } catch (error) {
      console.error("Push notifications disabled, invalid VAPID settings:", error.message);
      return createPushService({ supabase: null });
    }
  }

  async function sendToRows(rows, app, payload) {
    const body = JSON.stringify({
      icon: APP_ICONS[app],
      ...payload,
    });

    await Promise.all(
      rows.map(async (row) => {
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            body,
            { TTL: 6 * 60 * 60, urgency: "high" }
          );
        } catch (error) {
          // 404/410: the phone turned notifications off or the browser dropped
          // the subscription. Forget it so we stop trying.
          if (error.statusCode === 404 || error.statusCode === 410) {
            await supabase.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
          } else {
            console.error(`Push to ${app} failed:`, error.statusCode || "", error.message);
          }
        }
      })
    );
  }

  async function send(app, payload, userIds) {
    if (!enabled) return;
    if (Array.isArray(userIds) && userIds.filter(Boolean).length === 0) return;

    let query = supabase
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("app", app)
      .limit(500);
    if (Array.isArray(userIds)) query = query.in("user_id", [...new Set(userIds.filter(Boolean))]);

    const { data, error } = await query;
    if (error) throw error;
    if (data?.length) await sendToRows(data, app, payload);
  }

  // Kept for the bell (notification history), even when push is off on
  // the phone. userIds null = everyone in that app.
  async function record(app, payload, userIds) {
    if (!supabase) return;
    const base = {
      app,
      title: String(payload.title || "HOKADA").slice(0, 200),
      body: String(payload.body || "").slice(0, 1000),
      url: payload.url ? String(payload.url).slice(0, 500) : null,
      tag: payload.tag ? String(payload.tag).slice(0, 200) : null,
    };
    const ids = Array.isArray(userIds) ? [...new Set(userIds.filter(Boolean))] : [null];
    if (ids.length === 0) return;
    const { error } = await supabase.from("notifications").insert(ids.map((userId) => ({ ...base, user_id: userId })));
    if (error) throw error;
  }

  // Fire and forget: a notification must never slow down or break a request.
  function notify(app, payload, userIds) {
    record(app, payload, userIds).catch((error) => {
      console.error(`Could not save ${app} notification:`, error.message);
    });
    send(app, payload, userIds).catch((error) => {
      console.error(`Could not send ${app} notification:`, error.message);
    });
  }

  // The bell: what this person was told lately (their own and everyone's).
  async function history(app, userId, { limit = 40, since = null } = {}) {
    if (!supabase) return [];
    let query = supabase
      .from("notifications")
      .select("id, title, body, url, created_at")
      .eq("app", app)
      .order("created_at", { ascending: false })
      .limit(limit);
    query = userId ? query.or(`user_id.eq.${userId},user_id.is.null`) : query.is("user_id", null);
    if (since) query = query.gte("created_at", since);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  // Everyone who turned on notifications in an app, in pages. Returns the
  // number of phones it was sent to.
  async function broadcast(app, payload) {
    await record(app, payload, null).catch((error) =>
      console.error(`Could not save ${app} announcement:`, error.message)
    );
    if (!enabled) return 0;
    let sent = 0;
    for (let from = 0; from < 50000; from += 500) {
      const { data, error } = await supabase
        .from("push_subscriptions")
        .select("endpoint, p256dh, auth")
        .eq("app", app)
        .order("endpoint")
        .range(from, from + 499);
      if (error) throw error;
      if (!data?.length) break;
      await sendToRows(data, app, payload);
      sent += data.length;
      if (data.length < 500) break;
    }
    return sent;
  }

  async function saveSubscription(userId, app, subscription) {
    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        user_id: userId,
        app,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint,app" }
    );
    if (error) throw error;
  }

  async function removeSubscription(userId, endpoint, app) {
    let query = supabase
      .from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", endpoint);
    if (app) query = query.eq("app", app);
    const { error } = await query;
    if (error) throw error;
  }

  return {
    enabled,
    publicKey: enabled ? publicKey : null,
    toCustomer: (customerId, payload) => notify("customer", payload, [customerId]),
    toRiders: (riderIds, payload) => notify("rider", payload, riderIds),
    toAdmins: (payload) => notify("admin", payload),
    broadcast,
    history,
    saveSubscription,
    removeSubscription,
  };
}

// A browser PushSubscription as JSON, checked before it is stored.
// Chrome, Android, Samsung, Opera: Google. Safari/iPhone: Apple. Firefox: Mozilla. Edge: Microsoft.
const PUSH_SERVICE_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isPushServiceHost(hostname) {
  return PUSH_SERVICE_HOSTS.some((pattern) => pattern.test(String(hostname).toLowerCase()));
}

export function parseSubscription(value) {
  const endpoint = value?.endpoint;
  const p256dh = value?.keys?.p256dh;
  const auth = value?.keys?.auth;
  const base64url = /^[A-Za-z0-9_-]+=*$/;

  if (typeof endpoint !== "string" || endpoint.length > 1000) return null;
  try {
    const url = new URL(endpoint);
    // Only real browser push services, so the server never posts to an address a user made up.
    if (url.protocol !== "https:" || url.port || !isPushServiceHost(url.hostname)) return null;
  } catch {
    return null;
  }
  if (typeof p256dh !== "string" || p256dh.length > 200 || !base64url.test(p256dh)) return null;
  if (typeof auth !== "string" || auth.length > 100 || !base64url.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}
