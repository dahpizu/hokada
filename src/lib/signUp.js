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
