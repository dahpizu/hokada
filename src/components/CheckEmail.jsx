import { useEffect, useRef, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { ArrowLeft, KeyRound, Loader2, MailCheck, RefreshCw } from "lucide-react";
import { friendlySignUpError } from "../lib/signUp";
import { checkSignupWait, clearSignupWait, loadSignupWait } from "../lib/signupWait";

const CHECK_EVERY_MS = 4000;

const RESEND_WAIT_SECONDS = 60;

// Shown while the account is being created, so nobody taps twice.
export function CreatingAccount() {
  return (
    <div className="check-email" role="status" aria-live="polite">
      <div className="check-email-icon busy">
        <Loader2 size={34} />
      </div>
      <h2>Creating your account…</h2>
      <p>Please wait and don’t close this page. We’re sending your confirmation email.</p>
    </div>
  );
}

// "Check your email" page after sign-up, with a resend button.
export default function CheckEmail({ client, email, redirectTo, onSignIn, onChangeEmail, app }) {
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  // Once the email link is tapped (wherever it opens), sign in right here.
  useEffect(() => {
    const wait = app ? loadSignupWait(app) : null;
    if (!wait || !client) return undefined;
    let active = true;
    let busy = false;
    async function check() {
      if (!active || busy) return;
      busy = true;
      const result = await checkSignupWait(wait);
      if (active && result?.confirmed) {
        active = false;
        clearSignupWait(app);
        if (result.signIn && result.tokenHash) {
          setSigningIn(true);
          const { error: verifyError } = await client.auth.verifyOtp({
            token_hash: result.tokenHash,
            type: "magiclink",
          });
          if (verifyError) {
            setSigningIn(false);
            setNotice("Your email is confirmed. Tap “I’ve confirmed. Sign in” below.");
          }
        } else {
          setNotice("Your email is confirmed. Tap “I’ve confirmed. Sign in” below.");
        }
      }
      busy = false;
    }
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onBack = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    check();
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, [app, client]);


  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function resend() {
    if (!client || sending || wait > 0) return;
    if (siteKey && !captchaToken) {
      setError("Tick the security check first.");
      return;
    }
    setSending(true);
    setError("");
    setNotice("");
    const { error: resendError } = await client.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: redirectTo, captchaToken: captchaToken || undefined },
    });
    if (resendError) {
      setError(friendlySignUpError(resendError));
    } else {
      setNotice("Sent again. It can take a few minutes to arrive.");
      setWait(RESEND_WAIT_SECONDS);
    }
    setCaptchaToken("");
    turnstileRef.current?.reset();
    setSending(false);
  }

  if (signingIn) {
    return (
      <div className="check-email" role="status" aria-live="polite">
        <div className="check-email-icon busy">
          <Loader2 size={34} />
        </div>
        <h2>Email confirmed ✓</h2>
        <p>Signing you in…</p>
      </div>
    );
  }

  return (
    <div className="check-email" role="status" aria-live="polite">
      <div className="check-email-icon">
        <MailCheck size={34} />
      </div>
      <h2>Check your email</h2>
      <p>
        We sent a confirmation link to <strong>{email}</strong>. Open the email and tap the link to activate your
        account.
      </p>
      {app && loadSignupWait(app) && (
        <p className="check-email-auto">
          <Loader2 size={14} className="check-email-auto-spin" /> Keep this page open. Once you tap the link, you’ll be
          signed in here automatically.
        </p>
      )}
      <ul className="check-email-tips">
        <li>It can take up to 5 minutes to arrive.</li>
        <li>
          Not there? Check your <strong>Spam</strong>, <strong>Junk</strong> or <strong>Promotions</strong> folder.
        </li>
        <li>The email comes from HOKADA.</li>
      </ul>

      {notice && <p className="check-email-notice">{notice}</p>}
      {error && <p className="check-email-error">{error}</p>}

      <div className="check-email-resend">
        {wait > 0 ? (
          <span>Didn’t get it? You can resend in {wait}s.</span>
        ) : (
          <>
            {siteKey && (
              <Turnstile
                options={{ theme: "light", size: "flexible" }}
                ref={turnstileRef}
                siteKey={siteKey}
                onSuccess={setCaptchaToken}
                onExpire={() => setCaptchaToken("")}
              />
            )}
            <button type="button" className="check-email-button" onClick={resend} disabled={sending}>
              <RefreshCw size={16} /> {sending ? "Sending…" : "Resend email"}
            </button>
          </>
        )}
      </div>

      <button type="button" className="check-email-primary" onClick={onSignIn}>
        I’ve confirmed. Sign in
      </button>
      <button type="button" className="check-email-link" onClick={onChangeEmail}>
        <ArrowLeft size={15} /> Wrong email? Go back
      </button>
    </div>
  );
}

// Quick links to the person's email app, from their email address.
function inboxFor(email) {
  const domain = String(email || "").split("@")[1]?.toLowerCase() || "";
  if (/^(gmail|googlemail)\.com$/.test(domain)) return { label: "Open Gmail", href: "https://mail.google.com/mail/u/0/#inbox" };
  if (/^yahoo\./.test(domain) || domain === "ymail.com") return { label: "Open Yahoo Mail", href: "https://mail.yahoo.com/" };
  if (/^(outlook|hotmail|live|msn)\./.test(domain)) return { label: "Open Outlook", href: "https://outlook.live.com/mail/" };
  if (/^(icloud|me|mac)\.com$/.test(domain)) return { label: "Open iCloud Mail", href: "https://www.icloud.com/mail" };
  return null;
}

// Shown after "Forgot password?": what to do while the reset link arrives.
export function ResetLinkSent({ client, email, redirectTo, onBack }) {
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const inbox = inboxFor(email);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function resend() {
    if (!client || sending || wait > 0) return;
    if (siteKey && !captchaToken) {
      setError("Tick the security check first.");
      return;
    }
    setSending(true);
    setError("");
    setNotice("");
    const { error: resendError } = await client.auth.resetPasswordForEmail(email, {
      redirectTo,
      captchaToken: captchaToken || undefined,
    });
    if (resendError) {
      setError(resendError.message || "Could not send it again. Try again in a minute.");
    } else {
      setNotice("Sent again. It can take a few minutes to arrive.");
      setWait(RESEND_WAIT_SECONDS);
    }
    setCaptchaToken("");
    turnstileRef.current?.reset();
    setSending(false);
  }

  return (
    <div className="check-email reset-sent" role="status" aria-live="polite">
      <div className="reset-sent-art" aria-hidden="true">
        <span className="reset-sent-envelope">
          <MailCheck size={38} />
        </span>
        <span className="reset-sent-key">
          <KeyRound size={18} />
        </span>
      </div>
      <h2>Reset link on its way</h2>
      <p>
        If <strong>{email}</strong> has a HOKADA account, we’ve emailed it a link to choose a new password.
      </p>

      <ol className="reset-sent-steps">
        <li>
          <b>1</b>
          <span>Open the email from <strong>HOKADA</strong>.</span>
        </li>
        <li>
          <b>2</b>
          <span>Tap <strong>Reset password</strong> in the email.</span>
        </li>
        <li>
          <b>3</b>
          <span>HOKADA opens. Type your new password and you’re in.</span>
        </li>
      </ol>

      {inbox && (
        <a className="check-email-primary reset-sent-inbox" href={inbox.href} target="_blank" rel="noopener noreferrer">
          <MailCheck size={18} /> {inbox.label}
        </a>
      )}

      <ul className="check-email-tips">
        <li>It can take up to 5 minutes to arrive.</li>
        <li>
          Not there? Check <strong>Spam</strong>, <strong>Junk</strong> or <strong>Promotions</strong>.
        </li>
        <li>Use the newest email only. The link works once and expires after 1 hour.</li>
      </ul>

      {notice && <p className="check-email-notice">{notice}</p>}
      {error && <p className="check-email-error">{error}</p>}

      <div className="check-email-resend">
        {wait > 0 ? (
          <span className="reset-sent-wait">
            <span className="reset-sent-ring" style={{ "--p": `${(wait / RESEND_WAIT_SECONDS) * 100}%` }} aria-hidden="true" />
            Didn’t get it? You can send it again in {wait}s.
          </span>
        ) : (
          <>
            {siteKey && (
              <Turnstile
                options={{ theme: "light", size: "flexible" }}
                ref={turnstileRef}
                siteKey={siteKey}
                onSuccess={setCaptchaToken}
                onExpire={() => setCaptchaToken("")}
              />
            )}
            <button type="button" className="check-email-button" onClick={resend} disabled={sending}>
              <RefreshCw size={16} /> {sending ? "Sending…" : "Send the link again"}
            </button>
          </>
        )}
      </div>

      <button type="button" className="check-email-link" onClick={onBack}>
        <ArrowLeft size={15} /> Remembered it? Back to sign in
      </button>
    </div>
  );
}
