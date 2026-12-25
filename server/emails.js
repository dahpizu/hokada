// Welcome and status emails, sent through Brevo's API.
// Without BREVO_API_KEY and BREVO_SENDER_EMAIL every function quietly does
// nothing, so the rest of the API keeps working before email is set up.
// Each email goes to a person once: the sent time is kept in their auth
// app_metadata.emails (only the server can change app_metadata).
import { SITE_URL, currentUrl } from "./site.js";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const APP_URL = currentUrl(process.env.PUBLIC_APP_URL || `${SITE_URL}/`).replace(/\/?$/, "/");
const LOGO_URL = `${APP_URL}hokada-icon-192.png`;
const RIDER_LOGO_URL = `${APP_URL}hokada-rider-icon-192.png`;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// How many times `kind` went to this user (older sends only kept a date: that's one).
export function sentCount(appMetadata, kind) {
  const emails = appMetadata?.emails || {};
  const count = Number(emails[`${kind}_count`]);
  if (Number.isInteger(count) && count > 0) return count;
  return emails[kind] ? 1 : 0;
}

/*
 * Automatic sign-up reminders: the first 12 hours after sign-up, then every
 * 24 hours, 3 at most. Reminders HOKADA sent by hand count too.
 */
export const RIDER_REMINDER_SCHEDULE = Object.freeze({ firstAfterHours: 12, thenEveryHours: 24, max: 3 });

export function riderReminderDue({ signedUpAt, lastSentAt, sentSoFar, now = Date.now() }) {
  const { firstAfterHours, thenEveryHours, max } = RIDER_REMINDER_SCHEDULE;
  if (sentSoFar >= max) return false;
  const hour = 3600 * 1000;
  const last = Date.parse(lastSentAt || "");
  if (sentSoFar === 0 || !Number.isFinite(last)) {
    const start = Date.parse(signedUpAt || "");
    return Number.isFinite(start) && now - start >= firstAfterHours * hour;
  }
  return now - last >= thenEveryHours * hour;
}

// Emails go out between 8am and 8pm Lagos time, not in the night.
export function isLagosDaytime(now = Date.now()) {
  const hour = (new Date(now).getUTCHours() + 1) % 24;
  return hour >= 8 && hour < 20;
}

export function firstName(user) {
  const meta = user?.user_metadata || {};
  const full = String(meta.first_name || meta.full_name || meta.name || "").trim();
  if (full) return full.split(/\s+/)[0].slice(0, 40);
  return "";
}

function layout({ logo, heading, paragraphs, button, footer }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#3d3934">${p}</p>`).join("");
  const cta = button
    ? `<p style="margin:22px 0 8px"><a href="${button.url}" target="_blank" rel="noopener" style="display:inline-block;padding:13px 22px;border-radius:12px;background:#1d3564;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none">${escapeHtml(button.label)}</a></p>
<p style="margin:8px 0 0;font-size:12.5px;line-height:1.5;color:#807b75">Button not working? Open this address in your browser:<br><span style="color:#1d3564;word-break:break-all">${escapeHtml(button.url)}</span></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f7f3ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ec;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;padding:28px 24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<tr><td>
<img src="${logo}" width="56" height="56" alt="HOKADA" style="display:block;border-radius:14px;margin-bottom:18px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#171512">${heading}</h1>
${body}${cta}
${footer ? `<p style="margin:26px 0 0;font-size:12.5px;line-height:1.5;color:#807b75">${footer}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

function hello(name) {
  return name ? `Hi ${escapeHtml(name)},` : "Hi there,";
}

export const TEMPLATES = {
  // One-time email to existing customers (sent by sendAppInviteEmails).
  customer_get_app: (name) => ({
    subject: "Know the moment your rider arrives 🛵",
    html: layout({
      logo: LOGO_URL,
      heading: "Get the HOKADA app",
      paragraphs: [
        hello(name),
        "Thanks for using HOKADA.",
        "Get the HOKADA app on your phone and we’ll tell you the moment:<br>✅ a rider accepts your order<br>📍 your rider arrives<br>📦 your delivery is done",
        "It’s free and takes 10 seconds. No app store needed.",
        "<strong>On iPhone:</strong> open the link in Safari, tap Share, then Add to Home Screen.<br><strong>On Android:</strong> tap Download for Android, then Install.",
        "After that, open HOKADA from your Home Screen and tap <strong>Turn on</strong> when it asks about notifications.",
        "See you on your next delivery,<br>The HOKADA team",
      ],
      button: { label: "Get the HOKADA app", url: `${APP_URL}app/?get=1&from=email` },
      footer: "You’re getting this email because you have a HOKADA account. HOKADA · Lagos, Nigeria",
    }),
  }),
  customer_welcome: (name) => ({
    subject: "Welcome to HOKADA 🎉",
    html: layout({
      logo: LOGO_URL,
      heading: "Welcome to HOKADA!",
      paragraphs: [
        hello(name),
        "Thank you for joining HOKADA. We’re happy to have you.",
        "With HOKADA you can send parcels across Lagos and get your groceries bought and delivered by our riders, and follow every order live.",
        "<strong>To send your first parcel:</strong> open the app, enter the pickup and drop-off addresses, choose your delivery, and pay. A nearby rider will pick it up.",
        "If you need help at any time, reply to this email or message us on WhatsApp from the app.",
      ],
      button: { label: "Open HOKADA", url: `${APP_URL}app/` },
      footer: "You’re getting this email because you created a HOKADA account. HOKADA · Lagos, Nigeria",
    }),
  }),
  rider_welcome: (name) => ({
    subject: "Welcome to HOKADA, let’s get you riding 🛵",
    html: layout({
      logo: RIDER_LOGO_URL,
      heading: "Welcome to HOKADA!",
      paragraphs: [
        hello(name),
        "Your email is verified. Thank you for choosing to ride with HOKADA. We’re glad to have you.",
        "<strong>Your next step:</strong> open the rider app and finish your profile: a few details about you, a selfie, a photo of your vehicle, and a guarantor. It takes about 3 minutes.",
        "Once HOKADA approves you (usually within 24 hours), go online and start earning on deliveries across Lagos.",
        "Questions? Just reply to this email.",
      ],
      button: { label: "Finish my profile", url: `${APP_URL}rider/` },
      footer: "You’re getting this email because you signed up as a HOKADA rider. HOKADA · Lagos, Nigeria",
    }),
  }),
  // Sent by an admin (Admin → Riders) to a rider who hasn't finished signing up.
  rider_reminder: (name) => ({
    subject: "Finish your HOKADA Rider sign-up 🛵",
    html: layout({
      logo: RIDER_LOGO_URL,
      heading: "You’re almost ready to ride",
      paragraphs: [
        hello(name),
        "Welcome to HOKADA Rider! Your account is created, but we can’t approve you until you finish your sign-up.",
        "<strong>Open the rider app, sign in, and fill in the short form:</strong><br>1. Your details: name, date of birth, phone number and home address<br>2. A selfie and a photo of your vehicle<br>3. A guarantor’s name and phone number<br>Then tap <strong>Send for verification</strong>.",
        "It takes about 3 minutes. Once your details are in, we’ll review them, usually within 24 hours, and let you know when you’re approved.",
        "Questions? Just reply to this email.",
      ],
      button: { label: "Finish my sign-up", url: `${APP_URL}rider/` },
      footer: "You’re getting this email because you signed up as a HOKADA rider. HOKADA · Lagos, Nigeria",
    }),
  }),
  rider_received: (name) => ({
    subject: "We got your details ✓",
    html: layout({
      logo: RIDER_LOGO_URL,
      heading: "Thanks, we got your details",
      paragraphs: [
        hello(name),
        "Your rider profile is with HOKADA now. We’ll review it, usually within 24 hours.",
        "You’ll get a notification and an email as soon as you’re approved.",
      ],
      button: { label: "Open the rider app", url: `${APP_URL}rider/` },
      footer: "You’re getting this email because you registered as a HOKADA rider. HOKADA · Lagos, Nigeria",
    }),
  }),
  rider_approved: (name) => ({
    subject: "You’re approved! Start riding with HOKADA ✅",
    html: layout({
      logo: RIDER_LOGO_URL,
      heading: "You’re approved 🎉",
      paragraphs: [
        hello(name),
        "Good news: your HOKADA rider account has been approved.",
        "Open the rider app and switch to <strong>Online</strong> to start getting delivery jobs near you. Turn on notifications so you never miss a job.",
        "Ride safe, and welcome to HOKADA!",
      ],
      button: { label: "Go online now", url: `${APP_URL}rider/` },
      footer: "You’re getting this email because your HOKADA rider account was approved. HOKADA · Lagos, Nigeria",
    }),
  }),
};

// For HOKADA staff: a rider sent their details and is waiting for review.
// Sent to an admin when their account opens HOKADA Admin on a new device.
// Every approved rider hears by email when a job is waiting, so offline
// riders know to open HOKADA Rider and go online. No pay or numbers here.
// No full addresses (riders' inboxes aren't private enough): only the areas,
// e.g. "from Maryland to Ikeja", and what the rider earns (the same "you
// earn about" figure as the job notification). No button: an email link
// opens the website, not the HOKADA Rider app.
export function riderJobWaitingEmail({ name, fromArea, toArea, errand, earn = "" }) {
  const what = errand ? "shopping job" : "delivery";
  const pays = earn ? ` · earn about ${earn}` : "";
  return {
    subject: errand ? `A shopping job is waiting on HOKADA 🛒${pays}` : `A delivery is waiting on HOKADA 📦${pays}`,
    html: layout({
      logo: RIDER_LOGO_URL,
      heading: `A ${what} is waiting for a rider`,
      paragraphs: [
        hello(name),
        `A customer just booked a ${what} from <strong>${escapeHtml(fromArea)}</strong> to <strong>${escapeHtml(toArea)}</strong>.`,
        ...(earn ? [`You earn about <strong>${escapeHtml(earn)}</strong> for this job.`] : []),
        "Open your HOKADA Rider app and go online to take the job. The first rider to accept gets it.",
      ],
      button: null,
      footer: "",
    }),
  };
}

// Urgent order updates for customers, by email too (rider found, at the
// door, delivered, cancelled, refunds…). Same words as the notification.
// rider: true for HOKADA Rider (its logo, button and footer).
export function customerUpdateEmail({ name, title, body, rider = false }) {
  return {
    subject: `${rider ? "HOKADA Rider" : "HOKADA"}: ${title}`,
    html: layout({
      logo: rider ? RIDER_LOGO_URL : LOGO_URL,
      heading: escapeHtml(title),
      paragraphs: [hello(name), escapeHtml(body), rider ? "Open your HOKADA Rider app to see it." : "Open the HOKADA app on your phone to see it."],
      // No button: it would open the website, not the app.
      button: null,
      footer: rider
        ? ""
        : "You’re getting this because you have an order with HOKADA. Turn on notifications in the app to get these instantly. HOKADA · Lagos, Nigeria",
    }),
  };
}

export function adminNewDeviceEmail({ device, browser, when }) {
  return {
    subject: "New sign-in to HOKADA Admin",
    html: layout({
      logo: `${APP_URL}hokada-admin-icon-192.png`,
      heading: "Your admin account was opened on a new device",
      paragraphs: [
        `<strong>Device:</strong> ${escapeHtml(device)} · ${escapeHtml(browser)}<br><strong>When:</strong> ${escapeHtml(when)} (Lagos time)`,
        "If this was you, you don't need to do anything.",
        "<strong>If it wasn't you:</strong> change your password straight away and turn on two-step login in HOKADA Admin.",
      ],
      button: { label: "Open HOKADA Admin", url: `${APP_URL}admin/` },
      footer: "Security alert from HOKADA · Lagos, Nigeria",
    }),
  };
}

export function adminNewRiderEmail({ riderName, vehicle, phone, addedId }) {
  const name = escapeHtml(riderName || "A rider");
  const adminLogo = `${APP_URL}hokada-admin-icon-192.png`;
  return {
    subject: addedId ? `Rider added NIN and ID: ${riderName || "rider"} 🪪` : `New rider to review: ${riderName || "rider"} 🛵`,
    html: layout({
      logo: adminLogo,
      heading: addedId ? "A rider added their NIN and ID" : "New rider to review",
      paragraphs: [
        addedId
          ? `<strong>${name}</strong> added their NIN and ID photo. Check them in Admin.`
          : `<strong>${name}</strong> just sent their rider details${vehicle ? ` (${escapeHtml(vehicle)})` : ""}.`,
        phone ? `Phone: ${escapeHtml(phone)}` : "",
        "Open Admin to check their photos and details, then approve them or send them back.",
      ].filter(Boolean),
      button: { label: "Review in Admin", url: `${APP_URL}admin/#/riders` },
      footer: "You’re getting this because you’re a HOKADA admin.",
    }),
  };
}

export function createEmailService({ supabase, apiKey, senderEmail, senderName = "HOKADA" }) {
  const enabled = Boolean(supabase && apiKey && senderEmail);
  if (!enabled) console.log("Emails are off (set BREVO_API_KEY and BREVO_SENDER_EMAIL to turn them on).");

  async function send({ to, name, subject, html }) {
    const response = await fetch(BREVO_URL, {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { email: senderEmail, name: senderName },
        to: [{ email: to, ...(name ? { name } : {}) }],
        subject,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Brevo ${response.status}: ${detail.slice(0, 200)}`);
    }
  }

  async function markSent(user, kind, value, count = false) {
    const emails = { ...(user.app_metadata?.emails || {}) };
    if (value) emails[kind] = value;
    else delete emails[kind];
    if (count) emails[`${kind}_count`] = sentCount(user.app_metadata, kind) + 1;
    const { error } = await supabase.auth.admin.updateUserById(user.id, {
      app_metadata: { ...user.app_metadata, emails },
    });
    if (error) throw error;
  }

  // Sends `kind` to this user once. Never throws: email is a nice-to-have.
  async function sendOnce(userId, kind) {
    if (!enabled || !TEMPLATES[kind]) return false;
    try {
      const { data, error } = await supabase.auth.admin.getUserById(userId);
      if (error || !data?.user?.email) return false;
      const user = data.user;
      if (user.app_metadata?.emails?.[kind]) return false;
      // Mark first so two quick requests don't both send; undo if sending fails.
      await markSent(user, kind, new Date().toISOString());
      const name = firstName(user);
      try {
        await send({ to: user.email, name, ...TEMPLATES[kind](name) });
      } catch (sendError) {
        await markSent({ ...user, app_metadata: { ...user.app_metadata } }, kind, null).catch(() => {});
        throw sendError;
      }
      return true;
    } catch (error) {
      console.error(`Could not send ${kind} email:`, error.message);
      return false;
    }
  }

  // A one-off email (not tracked), e.g. to admins. Never throws.
  async function sendTo(to, { subject, html }) {
    if (!enabled || !to) return false;
    try {
      await send({ to, subject, html });
      return true;
    } catch (error) {
      console.error("Could not send email:", error.message);
      return false;
    }
  }

  // An admin-sent email that can be sent again, but not more than once every
  // `gapHours`. Returns { sent } or { error } (shown to the admin).
  // force: skip the gap check (the caller already checked when it's due).
  async function sendAgain(userId, kind, gapHours = 12, { force = false } = {}) {
    if (!enabled) return { error: "Emails are off on the server." };
    if (!TEMPLATES[kind]) return { error: "Unknown email." };
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error || !data?.user?.email) return { error: "This person has no email address." };
    const user = data.user;
    const last = Date.parse(user.app_metadata?.emails?.[kind] || "");
    if (!force && Number.isFinite(last) && Date.now() - last < gapHours * 3600 * 1000) {
      return { error: `Already sent ${new Date(last).toLocaleString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}. You can send again ${gapHours} hours after that.` };
    }
    const name = firstName(user);
    try {
      await send({ to: user.email, name, ...TEMPLATES[kind](name) });
    } catch (sendError) {
      console.error(`Could not send ${kind} email:`, sendError.message);
      return { error: "Could not send the email. Try again later." };
    }
    await markSent(user, kind, new Date().toISOString(), true).catch(() => {});
    return { sent: true };
  }

  return { enabled, sendOnce, sendTo, sendAgain, sentCount };
}
