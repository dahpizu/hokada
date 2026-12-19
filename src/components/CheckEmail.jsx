import { useEffect, useRef, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { ArrowLeft, Loader2, MailCheck, RefreshCw } from "lucide-react";
import { friendlySignUpError } from "../lib/signUp";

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
export default function CheckEmail({ client, email, redirectTo, onSignIn, onChangeEmail }) {
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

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
