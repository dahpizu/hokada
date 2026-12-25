import { fetchAllResult } from "./fetchAll.js";
// Who opened the customer and rider apps, for the admin "Visitors" list.
// Signed-in people show by name; others are an anonymous id from their device.
// No IP addresses or locations are kept, and rows go after 90 days.

const APPS = new Set(["customer", "rider"]);
const SAME_VISIT_MS = 30 * 60 * 1000;
const KEEP_DAYS = 90;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

export function deviceFrom(userAgent = "") {
  const ua = String(userAgent);
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows PC";
  if (/CrOS/i.test(ua)) return "Chromebook";
  if (/Linux/i.test(ua)) return "Linux";
  return "Other";
}

export function browserFrom(userAgent = "") {
  const ua = String(userAgent);
  if (/Instagram/i.test(ua)) return "Instagram app";
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "Facebook app";
  if (/WhatsApp/i.test(ua)) return "WhatsApp";
  if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) return "TikTok app";
  if (/OPR\/|Opera/i.test(ua)) return "Opera";
  if (/Edg\//i.test(ua)) return "Edge";
  if (/SamsungBrowser/i.test(ua)) return "Samsung Internet";
  if (/CriOS|Chrome\//i.test(ua)) return "Chrome";
  if (/FxiOS|Firefox\//i.test(ua)) return "Firefox";
  if (/Safari\//i.test(ua)) return "Safari";
  return "Other";
}

// Where the visit came from: a ?from= tag on the link, the app the link was
// opened in, or the site that linked here. Nothing means typed in or a shared link.
export function sourceFrom({ from, referrerHost, userAgent = "" }) {
  const tag = typeof from === "string" ? from.trim().toLowerCase() : "";
  if (/^[a-z0-9_-]{1,30}$/.test(tag)) return tag === "qr" ? "QR code" : tag;
  const inApp = browserFrom(userAgent);
  if (/app$|WhatsApp/.test(inApp)) return inApp.replace(/ app$/, "");
  const host = typeof referrerHost === "string" ? referrerHost.trim().toLowerCase().replace(/^www\./, "") : "";
  if (!host || !/^[a-z0-9.-]{1,80}$/.test(host)) return "Direct link";
  if (host.endsWith("dahpizu.github.io") || host === "hokada.ng" || host.endsWith(".hokada.ng")) return "Direct link";
  if (/(^|\.)google\./.test(host)) return "Google";
  if (/whatsapp/.test(host)) return "WhatsApp";
  if (/instagram/.test(host)) return "Instagram";
  if (/facebook|fb\.com|fb\.me/.test(host)) return "Facebook";
  if (/^(t\.co|x\.com|twitter\.com)$/.test(host)) return "X (Twitter)";
  if (/tiktok/.test(host)) return "TikTok";
  return host.slice(0, 40);
}

// A short code to recognise the same device when it comes back (from the
// random id the app keeps on that device; it says nothing about the person).
export function deviceCode(visitorId) {
  return String(visitorId || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase();
}

// Search-engine robots, link previews and test tools: not people.
export function isBot(userAgent = "") {
  return /bot\b|bot\/|crawl|spider|slurp|Googlebot|Google-InspectionTool|AdsBot|Mediapartners|HeadlessChrome|Lighthouse|PageSpeed|facebookexternalhit|Bytespider|Applebot|bingpreview|preview/i.test(
    String(userAgent)
  );
}

// Only real app screens count. Bots probing for weak spots ask for made-up
// pages like "/loginphp" or "/secure"; those aren't visits.
export function isAppPage(app, page) {
  const path = String(page || "/");
  if (path === "/") return true;
  return app === "rider" ? /^\/rider(\/|$)/.test(path) : /^\/app(\/|$)/.test(path);
}

// Only the screen name, never ids or anything after "?" or "#".
export function cleanPage(page) {
  const path = String(page || "/")
    .split(/[?#]/)[0]
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ":id")
    .replace(/[^A-Za-z0-9/_:-]/g, "")
    .slice(0, 120);
  return path || "/";
}

function lagosDayKey(time) {
  return new Date(Date.parse(time) + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

function startOfLagosDay(daysAgo = 0) {
  const now = new Date(Date.now() + LAGOS_OFFSET_MS);
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo) - LAGOS_OFFSET_MS
  );
}

// Groups visit rows into one line per device per app (a person on two phones
// shows twice, each with their name), newest first, plus counts.
export function summariseVisits(rows, { now = Date.now(), days = 7 } = {}) {
  const todayKey = lagosDayKey(new Date(now).toISOString());
  const devices = new Map();
  const perDay = new Map();
  for (const row of rows) {
    const key = `${row.app}:${row.visitor_id}`;
    const day = lagosDayKey(row.created_at);
    if (!perDay.has(day)) perDay.set(day, { customer: new Set(), rider: new Set() });
    perDay.get(day)[row.app]?.add(row.visitor_id);
    let device = devices.get(key);
    if (!device) {
      device = {
        key,
        app: row.app,
        visitorId: row.visitor_id,
        userId: null,
        userSeenAt: "",
        visits: 0,
        visitsToday: 0,
        lastSeen: row.created_at,
        firstSeen: row.created_at,
        device: row.device,
        browser: row.browser,
        source: row.source,
        installed: row.installed,
        // Opened it from the Home Screen at least once in this period.
        usedApp: false,
        page: row.page,
        today: false,
      };
      devices.set(key, device);
    }
    device.visits += 1;
    if (row.installed === true) device.usedApp = true;
    if (day === todayKey) {
      device.today = true;
      device.visitsToday += 1;
    }
    // Who used it most recently while signed in.
    if (row.user_id && row.created_at > device.userSeenAt) {
      device.userId = row.user_id;
      device.userSeenAt = row.created_at;
    }
    if (row.created_at > device.lastSeen) {
      Object.assign(device, {
        lastSeen: row.created_at,
        device: row.device,
        browser: row.browser,
        installed: row.installed,
        page: row.page,
      });
    }
    if (row.created_at < device.firstSeen) {
      device.firstSeen = row.created_at;
      device.source = row.source;
    }
  }
  for (const device of devices.values()) delete device.userSeenAt;
  const list = [...devices.values()].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1));
  const today = list.filter((device) => device.today);
  const daily = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const key = lagosDayKey(new Date(now - back * 24 * 3600 * 1000).toISOString());
    daily.push({ day: key, customer: perDay.get(key)?.customer.size || 0, rider: perDay.get(key)?.rider.size || 0 });
  }
  return {
    today: {
      devices: today.length,
      customer: today.filter((device) => device.app === "customer").length,
      rider: today.filter((device) => device.app === "rider").length,
      signedIn: today.filter((device) => device.userId).length,
      notSignedIn: today.filter((device) => !device.userId).length,
      app: today.filter((device) => device.installed).length,
      browser: today.filter((device) => !device.installed).length,
    },
    daily,
    people: list,
  };
}

export function registerVisitRoutes(app, { supabase, authClient, admin, limiter }) {
  let lastCleanup = 0;

  async function userFrom(req) {
    const match = (req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
    if (!match || !authClient) return null;
    try {
      const { data } = await authClient.auth.getUser(match[1]);
      return data?.user || null;
    } catch {
      return null;
    }
  }

  app.post("/api/visit", limiter, async (req, res) => {
    const body = req.body || {};
    const appName = body.app;
    const visitorId = typeof body.visitorId === "string" ? body.visitorId : "";
    if (!APPS.has(appName) || !/^[A-Za-z0-9-]{8,64}$/.test(visitorId)) return res.status(204).end();
    try {
      const userAgent = req.get("user-agent") || "";
      const page = cleanPage(body.page);
      if (isBot(userAgent) || !isAppPage(appName, page)) return res.status(204).end();
      const user = await userFrom(req);
      // HOKADA staff checking the apps aren't visitors.
      if (user?.app_metadata?.role === "admin") return res.status(204).end();
      const userId = user?.id || null;

      // Same person, same app, within 30 minutes: it's the same visit.
      const { data: recent, error } = await supabase
        .from("app_visits")
        .select("id, user_id")
        .eq("visitor_id", visitorId)
        .eq("app", appName)
        .gte("created_at", new Date(Date.now() - SAME_VISIT_MS).toISOString())
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      const last = recent[0];
      if (userId && !last?.user_id) {
        // They just signed in: name their earlier visits today too.
        await supabase
          .from("app_visits")
          .update({ user_id: userId })
          .eq("visitor_id", visitorId)
          .is("user_id", null)
          .gte("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString());
      }
      if (last && (last.user_id === userId || (!userId && last.user_id))) return res.status(204).end();
      if (last && userId && !last.user_id) return res.status(204).end();

      const { error: insertError } = await supabase.from("app_visits").insert({
        app: appName,
        visitor_id: visitorId,
        user_id: userId,
        page,
        device: deviceFrom(userAgent),
        browser: browserFrom(userAgent),
        source: sourceFrom({ from: body.from, referrerHost: body.referrerHost, userAgent }),
        installed: body.installed === true,
      });
      if (insertError) throw insertError;

      if (Date.now() - lastCleanup > 24 * 3600 * 1000) {
        lastCleanup = Date.now();
        const cutoff = new Date(Date.now() - KEEP_DAYS * 24 * 3600 * 1000).toISOString();
        const { error: cleanupError } = await supabase.from("app_visits").delete().lt("created_at", cutoff);
        if (cleanupError) console.error("Could not clear old visits:", cleanupError.message);
      }
      return res.status(204).end();
    } catch (error) {
      console.error("Could not record visit:", error.message);
      return res.status(204).end();
    }
  });

  async function deviceHistory(visitorIds) {
    const ids = [...new Set(visitorIds.filter(Boolean))];
    const map = new Map();
    if (!ids.length) return map;
    const { data, error } = await fetchAllResult(
      () =>
        supabase
          .from("app_visits")
          .select("app, visitor_id, page, created_at")
          .in("visitor_id", ids)
          .order("created_at", { ascending: true })
          .order("id"),
      { max: 50000 }
    );
    if (error) throw error;
    for (const row of data) {
      if (!isAppPage(row.app, row.page)) continue;
      const key = `${row.app}:${row.visitor_id}`;
      const entry = map.get(key) || { first: row.created_at, total: 0 };
      entry.total += 1;
      map.set(key, entry);
    }
    return map;
  }

  // One device's visit timeline, newest first.
  app.get("/api/admin/visits/device", ...admin, async (req, res) => {
    const appName = req.query.app;
    const visitorId = typeof req.query.visitor === "string" ? req.query.visitor : "";
    if (!APPS.has(appName) || !/^[A-Za-z0-9-]{8,64}$/.test(visitorId)) {
      return res.status(400).json({ error: "Unknown device." });
    }
    try {
      const { data, error } = await supabase
        .from("app_visits")
        .select("user_id, page, device, browser, source, installed, created_at")
        .eq("app", appName)
        .eq("visitor_id", visitorId)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const rows = data.filter((row) => isAppPage(appName, row.page));
      const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
      const table = appName === "rider" ? "rider_profiles" : "customer_profiles";
      const profiles = userIds.length
        ? await supabase.from(table).select("id, full_name").in("id", userIds)
        : { data: [], error: null };
      if (profiles.error) throw profiles.error;
      const names = new Map(profiles.data.map((row) => [row.id, row.full_name]));
      return res.json({
        deviceCode: deviceCode(visitorId),
        visits: rows.map((row) => ({
          at: row.created_at,
          page: row.page,
          installed: row.installed === true,
          browser: row.browser,
          device: row.device,
          source: row.source,
          signedIn: Boolean(row.user_id),
          name: row.user_id ? names.get(row.user_id) || "Signed-in user" : null,
        })),
      });
    } catch (error) {
      console.error("Could not load device visits:", error.message);
      return res.status(500).json({ error: "Could not load this device's visits." });
    }
  });

  app.get("/api/admin/visits", ...admin, async (req, res) => {
    const days = [1, 7, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
    try {
      const { data: rows, error } = await fetchAllResult(
        () =>
          supabase
            .from("app_visits")
            .select("app, visitor_id, user_id, page, device, browser, source, installed, created_at")
            .gte("created_at", startOfLagosDay(days - 1).toISOString())
            .order("created_at", { ascending: false })
            .order("id"),
        { max: 50000 }
      );
      if (error) throw error;
      // Older rows from bots asking for made-up pages are left out.
      const summary = summariseVisits(rows.filter((row) => isAppPage(row.app, row.page)), { days });
      const people = summary.people.slice(0, 150);
      const customerIds = [...new Set(people.filter((p) => p.userId && p.app === "customer").map((p) => p.userId))];
      const riderIds = [...new Set(people.filter((p) => p.userId && p.app === "rider").map((p) => p.userId))];
      const [customers, riders] = await Promise.all([
        customerIds.length
          ? supabase.from("customer_profiles").select("id, full_name, phone").in("id", customerIds)
          : { data: [], error: null },
        riderIds.length
          ? supabase.from("rider_profiles").select("id, full_name, phone, approval_status").in("id", riderIds)
          : { data: [], error: null },
      ]);
      if (customers.error) throw customers.error;
      if (riders.error) throw riders.error;
      const names = new Map([
        ...customers.data.map((row) => [`customer:${row.id}`, row]),
        ...riders.data.map((row) => [`rider:${row.id}`, row]),
      ]);
      // Each listed device's whole history (kept 90 days): when it first came
      // and how many times in total, so returning devices are easy to spot.
      const history = await deviceHistory(people.map((person) => person.visitorId));
      return res.json({
        days,
        today: summary.today,
        daily: summary.daily,
        people: people.map((person) => {
          const profile = person.userId ? names.get(`${person.app}:${person.userId}`) : null;
          return {
            key: person.key,
            app: person.app,
            signedIn: Boolean(person.userId),
            name: profile?.full_name || (person.userId ? "Signed-in user" : null),
            phone: profile?.phone || null,
            riderStatus: profile?.approval_status || null,
            visitorId: person.visitorId,
            deviceCode: deviceCode(person.visitorId),
            visits: person.visits,
            visitsToday: person.visitsToday,
            firstEver: history.get(person.key)?.first || person.firstSeen,
            totalEver: history.get(person.key)?.total || person.visits,
            lastSeen: person.lastSeen,
            firstSeen: person.firstSeen,
            device: person.device,
            browser: person.browser,
            source: person.source,
            installed: person.installed,
            usedApp: person.usedApp,
            page: person.page,
          };
        }),
      });
    } catch (error) {
      console.error("Could not load visits:", error.message);
      return res.status(500).json({ error: "Could not load visitors." });
    }
  });
}
