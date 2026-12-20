// Turns Supabase sign-up errors into plain messages.
export function friendlySignUpError(error) {
  const text = String(error?.message || "");
  if (/sending confirmation email|sending.*email|smtp/i.test(text)) {
    return "We couldn't send your confirmation email just now. Please wait a minute and try again.";
  }
  if (/rate limit|too many/i.test(text)) {
    return "Too many emails were sent in the last few minutes. Please wait a little and try again.";
  }
  if (/already registered|already exists/i.test(text)) {
    return "This email already has a HOKADA account. Sign in instead, or use “Forgot password?”.";
  }
  if (/captcha/i.test(text)) {
    return "The security check expired. Please tick it again and retry.";
  }
  return text || "Something went wrong. Please try again.";
}

// Supabase hides "email already used" by returning a user with no identities.
export function isExistingAccount(data) {
  return Array.isArray(data?.user?.identities) && data.user.identities.length === 0;
}

// Sign-in failures: Supabase doesn't say whether the email exists (on purpose),
// so a wrong password and a new email look the same.
export function signInFailure(error) {
  const text = String(error?.message || "");
  if (/invalid login credentials/i.test(text)) {
    return {
      message: "Wrong password, or there’s no HOKADA account with this email yet.",
      maybeNew: true,
    };
  }
  if (/email not confirmed/i.test(text)) {
    return { message: "Please confirm your email first.", unconfirmed: true };
  }
  if (/captcha/i.test(text)) {
    return { message: "The security check expired. Please tick it again and retry." };
  }
  return { message: text || "Could not sign in. Please try again." };
}

const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");

// true / false, or null if we couldn't check. Answers are remembered for a
// few minutes so repeated tries with the same email don't ask again.
const emailChecks = new Map();
const EMAIL_CHECK_MS = 5 * 60 * 1000;

export async function emailHasAccount(email) {
  const key = String(email || "").trim().toLowerCase();
  const saved = emailChecks.get(key);
  if (saved && Date.now() - saved.at < EMAIL_CHECK_MS) return saved.exists;
  try {
    const response = await fetch(`${API_URL}/api/auth/email-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: key }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (typeof data.exists !== "boolean") return null;
    // "No account" may change once they sign up, so only remember "has one".
    if (data.exists) emailChecks.set(key, { exists: true, at: Date.now() });
    return data.exists;
  } catch {
    return null;
  }
}

// Message for a failed sign-in once we know whether the email has an account.
// Email found but password wrong: "Invalid login". Email not found: offer to
// create the account. Couldn't check: "Invalid login", and still offer it.
export function wrongPasswordOrNew(exists) {
  if (exists === true) {
    return { message: "Invalid login. Try again, or tap “Forgot password?”.", maybeNew: false };
  }
  if (exists === false) {
    return { message: "There’s no HOKADA account with this email. Create one below.", maybeNew: true };
  }
  return {
    message: "Invalid login. If you’re new to HOKADA, create your account below. Otherwise try again or tap “Forgot password?”.",
    maybeNew: true,
  };
}
