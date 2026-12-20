// Face ID / fingerprint sign-in (passkeys, WebAuthn).
//
// Turning it on: a signed-in customer or rider asks for options, their phone
// makes a key pair (unlocked with Face ID / Touch ID / fingerprint), and we
// keep only the public key. Signing in: the phone signs a fresh challenge;
// if the signature checks out against the saved public key, we hand back a
// one-time sign-in code (Supabase magic-link token) the app exchanges for a
// normal session, the same way the sign-up auto sign-in works.
import crypto from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGES = 5000;
const MAX_PASSKEYS_PER_USER = 10;
const APPS = new Set(["customer", "rider"]);

// One-time challenges, kept in memory for a few minutes.
const challenges = new Map();

function saveChallenge(entry) {
  const now = Date.now();
  for (const [id, saved] of challenges) {
    if (saved.expires < now) challenges.delete(id);
  }
  if (challenges.size >= MAX_CHALLENGES) {
    challenges.delete(challenges.keys().next().value);
  }
  const id = crypto.randomBytes(18).toString("base64url");
  challenges.set(id, { ...entry, expires: now + CHALLENGE_TTL_MS });
  return id;
}

function takeChallenge(id, kind) {
  if (typeof id !== "string") return null;
  const saved = challenges.get(id);
  challenges.delete(id);
  if (!saved || saved.kind !== kind || saved.expires < Date.now()) return null;
  return saved;
}

function cleanDeviceName(value) {
  const name = String(value || "").replace(/[^\p{L}\p{N} .,'()-]/gu, "").trim().slice(0, 40);
  return name || "This device";
}

export function registerPasskeyRoutes(app, { supabase, allowedOrigins, requireCustomer, limiter }) {
  // The passkey belongs to the website the app runs on (e.g. dahpizu.github.io).
  function siteFor(req) {
    const origin = req.headers.origin;
    if (!origin || !allowedOrigins.includes(origin)) return null;
    return { origin, rpID: new URL(origin).hostname };
  }

  app.post("/api/passkeys/register/options", limiter, requireCustomer, async (req, res) => {
    const site = siteFor(req);
    if (!site) return res.status(400).json({ error: "Face ID sign-in only works in the HOKADA app." });
    const appName = APPS.has(req.body?.app) ? req.body.app : "customer";
    try {
      const { data: existing, error } = await supabase
        .from("passkeys")
        .select("id, transports")
        .eq("user_id", req.customer.id);
      if (error) throw error;
      if ((existing || []).length >= MAX_PASSKEYS_PER_USER) {
        return res.status(400).json({ error: "You already have 10 devices. Remove one first." });
      }
      const user = req.customer;
      const options = await generateRegistrationOptions({
        rpName: "HOKADA",
        rpID: site.rpID,
        userName: user.email || user.phone || user.id,
        userDisplayName: user.user_metadata?.full_name || user.email || "HOKADA",
        userID: new TextEncoder().encode(user.id),
        attestationType: "none",
        excludeCredentials: (existing || []).map((key) => ({ id: key.id, transports: key.transports })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        preferredAuthenticatorType: "localDevice",
      });
      const challengeId = saveChallenge({
        kind: "register",
        challenge: options.challenge,
        userId: user.id,
        app: appName,
        ...site,
      });
      res.json({ challengeId, options });
    } catch (error) {
      console.error("Passkey register options failed:", error.message);
      res.status(500).json({ error: "Could not start Face ID set-up. Try again." });
    }
  });

  app.post("/api/passkeys/register/verify", limiter, requireCustomer, async (req, res) => {
    const saved = takeChallenge(req.body?.challengeId, "register");
    if (!saved || saved.userId !== req.customer.id) {
      return res.status(400).json({ error: "That took too long. Try again." });
    }
    try {
      const result = await verifyRegistrationResponse({
        response: req.body?.response,
        expectedChallenge: saved.challenge,
        expectedOrigin: saved.origin,
        expectedRPID: saved.rpID,
        requireUserVerification: true,
      });
      if (!result.verified) return res.status(400).json({ error: "Face ID set-up didn't go through. Try again." });
      const { credential } = result.registrationInfo;
      const { error } = await supabase.from("passkeys").upsert({
        id: credential.id,
        user_id: req.customer.id,
        public_key: Buffer.from(credential.publicKey).toString("base64url"),
        counter: credential.counter || 0,
        transports: credential.transports || [],
        device_name: cleanDeviceName(req.body?.deviceName),
        app: saved.app,
      });
      if (error) throw error;
      res.json({ ok: true, id: credential.id });
    } catch (error) {
      console.error("Passkey register verify failed:", error.message);
      res.status(400).json({ error: "Face ID set-up didn't go through. Try again." });
    }
  });

  app.post("/api/passkeys/login/options", limiter, async (req, res) => {
    const site = siteFor(req);
    if (!site) return res.status(400).json({ error: "Face ID sign-in only works in the HOKADA app." });
    try {
      const options = await generateAuthenticationOptions({
        rpID: site.rpID,
        userVerification: "required",
      });
      const challengeId = saveChallenge({ kind: "login", challenge: options.challenge, ...site });
      res.json({ challengeId, options });
    } catch (error) {
      console.error("Passkey login options failed:", error.message);
      res.status(500).json({ error: "Could not start Face ID sign-in. Try again." });
    }
  });

  app.post("/api/passkeys/login/verify", limiter, async (req, res) => {
    const saved = takeChallenge(req.body?.challengeId, "login");
    const response = req.body?.response;
    if (!saved) return res.status(400).json({ error: "That took too long. Try again." });
    if (!response || typeof response.id !== "string") return res.status(400).json({ error: "Invalid request." });
    const notFound = {
      error: "This Face ID isn't linked to a HOKADA account any more. Sign in with your email, then turn Face ID on again.",
    };
    try {
      const { data: key, error } = await supabase
        .from("passkeys")
        .select("id, user_id, public_key, counter, transports")
        .eq("id", response.id)
        .maybeSingle();
      if (error) throw error;
      if (!key) return res.status(404).json(notFound);

      // The phone also says whose passkey it is; it must match our record.
      const handle = response.response?.userHandle;
      if (handle && Buffer.from(handle, "base64url").toString("utf8") !== key.user_id) {
        return res.status(400).json({ error: "Face ID sign-in didn't go through. Try again." });
      }

      const result = await verifyAuthenticationResponse({
        response,
        expectedChallenge: saved.challenge,
        expectedOrigin: saved.origin,
        expectedRPID: saved.rpID,
        requireUserVerification: true,
        credential: {
          id: key.id,
          publicKey: new Uint8Array(Buffer.from(key.public_key, "base64url")),
          counter: Number(key.counter) || 0,
          transports: key.transports || [],
        },
      });
      if (!result.verified) return res.status(400).json({ error: "Face ID sign-in didn't go through. Try again." });

      const { data: found, error: userError } = await supabase.auth.admin.getUserById(key.user_id);
      const user = found?.user;
      if (userError || !user?.email) return res.status(404).json(notFound);
      if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
        return res.status(403).json({ error: "This account is paused. Contact HOKADA support." });
      }

      await supabase
        .from("passkeys")
        .update({ counter: result.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
        .eq("id", key.id);

      const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email: user.email,
      });
      if (linkError) throw linkError;
      res.json({ tokenHash: link.properties.hashed_token });
    } catch (error) {
      console.error("Passkey login verify failed:", error.message);
      res.status(400).json({ error: "Face ID sign-in didn't go through. Try again." });
    }
  });

  app.get("/api/passkeys", requireCustomer, async (req, res) => {
    try {
      const { data, error } = await supabase
        .from("passkeys")
        .select("id, device_name, app, created_at, last_used_at")
        .eq("user_id", req.customer.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      res.json({ passkeys: data || [] });
    } catch (error) {
      console.error("Passkey list failed:", error.message);
      res.status(500).json({ error: "Could not load your Face ID devices." });
    }
  });

  app.delete("/api/passkeys/:id", requireCustomer, async (req, res) => {
    try {
      const { error } = await supabase
        .from("passkeys")
        .delete()
        .eq("id", String(req.params.id))
        .eq("user_id", req.customer.id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (error) {
      console.error("Passkey delete failed:", error.message);
      res.status(500).json({ error: "Could not remove that device." });
    }
  });
}
