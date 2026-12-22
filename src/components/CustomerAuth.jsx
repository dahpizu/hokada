import { useEffect, useRef, useState } from "react";
import { clearSignupWait, loadSignupWait, newSignupNonce, saveSignupWait } from "../lib/signupWait";
import { LegalLink } from "./LegalSheet";
import { Turnstile } from "@marsidev/react-turnstile";
import { ArrowRight, Bike, Eye, EyeOff, Lock, Mail, Phone, User } from "lucide-react";
import { supabase } from "../lib/supabase";
import SocialSignIn from "./SocialSignIn";
import { PasskeySignIn } from "./PasskeyButtons";
import CheckEmail, { CreatingAccount, ResetLinkSent } from "./CheckEmail";
import { emailHasAccount, friendlySignUpError, isExistingAccount, signInFailure, wrongPasswordOrNew } from "../lib/signUp";
import NewHereHint from "./NewHereHint";
import { isStrongPassword } from "../lib/passwordRules";
import { emailProblem } from "../lib/emailCheck";
import PasswordStrength from "./PasswordStrength";

async function ensureCustomerProfile(user, fullName, phone) {
  if (!supabase || !user?.id) return;

  const { data: profile, error: readError } = await supabase
    .from("customer_profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  if (readError) throw readError;
  if (profile || !phone) return;

  const { error: insertError } = await supabase
    .from("customer_profiles")
    .insert({
      id: user.id,
      full_name: fullName || user.user_metadata?.full_name || "",
      phone,
      updated_at: new Date().toISOString(),
    });

  if (insertError) throw insertError;
}

export default function CustomerAuth({ onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");

  const [surname, setSurname] = useState("");
  const [firstName, setFirstName] = useState("");
  const fullName = [firstName.trim(), surname.trim()].filter(Boolean).join(" ");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  // Still waiting for an email link tapped since sign-up? Keep waiting here.
  const [sentTo, setSentTo] = useState(() => loadSignupWait("customer")?.email || "");
  const [resetSentTo, setResetSentTo] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [maybeNew, setMaybeNew] = useState(false);
  const emailError = emailTouched ? emailProblem(email) : null;
  const submittingRef = useRef(false);
  const confirmRedirect = `${window.location.origin}${import.meta.env.BASE_URL}app/`;

  useEffect(() => {
    let mounted = true;

    async function checkSession() {
      if (!supabase) {
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user && mounted) {
        onAuthenticated(session.user);
      }
    }

    checkSession();

    return () => {
      mounted = false;
    };
  }, [onAuthenticated]);

  function switchMode(nextMode) {
    setMode(nextMode);
    setMaybeNew(false);
    setErrorMessage("");
    setSuccessMessage("");
    setCaptchaToken("");
    turnstileRef.current?.reset();
  }

  const resetRedirect = `${window.location.origin}${import.meta.env.BASE_URL}app/`;

  async function handleForgotPassword() {
    setErrorMessage("");
    setSuccessMessage("");

    if (!supabase) {
      setErrorMessage("HOKADA could not connect to Supabase.");
      return;
    }
    if (!email.trim()) {
      setErrorMessage("Type the email address you use for HOKADA.");
      return;
    }
    const badEmail = emailProblem(email);
    if (badEmail) {
      setEmailTouched(true);
      setErrorMessage(badEmail);
      return;
    }
    if (!captchaToken) {
      setErrorMessage("Please complete the security verification first.");
      return;
    }

    try {
      setLoading(true);
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: resetRedirect,
        captchaToken,
      });
      if (error) throw error;
      setResetSentTo(email.trim().toLowerCase());
    } catch (error) {
      setErrorMessage(error?.message || "Could not send the reset email. Please try again.");
    } finally {
      setLoading(false);
      setCaptchaToken("");
      turnstileRef.current?.reset();
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (mode === "forgot") {
      await handleForgotPassword();
      return;
    }
    if (submittingRef.current) return;
    setMaybeNew(false);

    if (!supabase) {
      setErrorMessage("HOKADA could not connect to Supabase.");
      return;
    }

    setErrorMessage("");
    setSuccessMessage("");

    if (!email.trim() || !password) {
      setErrorMessage("Please enter your email and password.");
      return;
    }

    const badEmail = emailProblem(email);
    if (badEmail) {
      setEmailTouched(true);
      setErrorMessage(badEmail);
      return;
    }

    if (mode === "signup" && !surname.trim()) {
      setErrorMessage("Please enter your surname.");
      return;
    }

    if (mode === "signup" && !firstName.trim()) {
      setErrorMessage("Please enter your first name.");
      return;
    }

    if (mode === "signup" && !phone.trim()) {
      setErrorMessage("Please enter your phone number.");
      return;
    }

    if (mode === "signup") {
      if (!isStrongPassword(password)) {
        setErrorMessage("Your password isn't strong enough yet. Follow the checklist under the password box.");
        return;
      }
    }

    if (!turnstileSiteKey) {
      setErrorMessage("Security verification is not configured. Please try again later.");
      return;
    }

    if (!captchaToken) {
      setErrorMessage("Please tick the security check below.");
      return;
    }

    try {
      setLoading(true);
      submittingRef.current = true;

      if (mode === "signup") {
        const signupNonce = newSignupNonce();
        const { data, error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            emailRedirectTo: confirmRedirect,
            data: {
              full_name: fullName,
              first_name: firstName.trim(),
              last_name: surname.trim(),
              phone: phone.trim(),
              signup_nonce: signupNonce,
            },
            captchaToken,
          },
        });

        if (error) {
          throw error;
        }

        if (!data.user) {
          throw new Error("Account could not be created.");
        }

        if (isExistingAccount(data)) {
          setMode("login");
          setPassword("");
          setErrorMessage("This email already has a HOKADA account. Log in instead, or use “Forgot password?”.");
          return;
        }

        /*
         * If Supabase requires email confirmation,
         * session may be null immediately after signup.
         */
        if (!data.session) {
          setPassword("");
          saveSignupWait("customer", { userId: data.user.id, nonce: signupNonce, email: email.trim().toLowerCase() });
          setSentTo(email.trim().toLowerCase());
          return;
        }

        await ensureCustomerProfile(data.user, fullName.trim(), phone.trim());

        onAuthenticated(data.user);
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
        options: { captchaToken },
      });

      if (error) {
        throw error;
      }

      if (!data.user) {
        throw new Error("Login failed.");
      }

      try {
        await ensureCustomerProfile(
          data.user,
          data.user.user_metadata?.full_name || "",
          data.user.user_metadata?.phone || ""
        );
      } catch (profileError) {
        console.error("Could not create customer profile:", profileError);
      }

      onAuthenticated(data.user);
    } catch (error) {
      console.error("Customer authentication error:", error);

      if (mode === "signup") {
        setErrorMessage(friendlySignUpError(error));
      } else {
        let failure = signInFailure(error);
        if (failure.maybeNew) failure = wrongPasswordOrNew(await emailHasAccount(email));
        if (failure.unconfirmed) {
          setSentTo(email.trim().toLowerCase());
        } else {
          setErrorMessage(failure.message);
          setMaybeNew(Boolean(failure.maybeNew));
        }
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
      setCaptchaToken("");
      turnstileRef.current?.reset();
    }
  }

  return (
    <div className="app-shell auth-shell">
      <main className="auth-page">
        <div className="auth-brand">
          <div className="brand-icon">
            <Bike size={26} />
          </div>

          <div className="brand-text">
            <span>HOKADA</span>
            <small>FAST. SAFE. DELIVERED.</small>
          </div>
        </div>

        <section className="auth-card">
          <div className="auth-card-header">
            <span className="eyebrow">
              {mode === "login" ? "CUSTOMER SIGN IN" : mode === "forgot" ? "FORGOT PASSWORD" : "JOIN HOKADA"}
            </span>

            <h1>
              {mode === "login" ? "Welcome back." : mode === "forgot" ? "Reset your password." : "Create your account."}
            </h1>

            <p>
              {mode === "login"
                ? "Log in to book riders and track your deliveries."
                : mode === "forgot"
                ? "Type your email and we’ll send you a link to choose a new password."
                : "Create your HOKADA account to manage your deliveries."}
            </p>
          </div>

          {resetSentTo ? (
            <ResetLinkSent
              client={supabase}
              email={resetSentTo}
              redirectTo={resetRedirect}
              onBack={() => {
                setResetSentTo("");
                setMode("login");
                setErrorMessage("");
                setSuccessMessage("");
              }}
            />
          ) : sentTo ? (
            <CheckEmail
              client={supabase}
              app="customer"
              email={sentTo}
              redirectTo={confirmRedirect}
              onSignIn={() => {
                clearSignupWait("customer");
                setSentTo("");
                setMode("login");
                setErrorMessage("");
                setSuccessMessage("");
              }}
              onChangeEmail={() => {
                clearSignupWait("customer");
                setSentTo("");
                setMode("signup");
              }}
            />
          ) : loading && mode === "signup" ? (
            <CreatingAccount />
          ) : (
          <>

          {successMessage && (
            <div className="auth-message success">{successMessage}</div>
          )}

          {mode === "login" && <PasskeySignIn client={supabase} app="customer" />}

          {mode !== "forgot" && (
          <SocialSignIn
            mode={mode}
            onError={(message) => {
              setSuccessMessage("");
              setErrorMessage(message);
            }}
            onUseEmail={(savedEmail) => {
              setMode("login");
              setEmail(savedEmail);
              setErrorMessage("");
              setSuccessMessage(`Enter the password for ${savedEmail}.`);
              window.setTimeout(() => passwordRef.current?.focus(), 0);
            }}
          />
          )}

          <form onSubmit={handleSubmit} className="auth-form">
            {mode === "signup" && (
              <>
                <div className="name-pair">
                  <div className="form-section">
                    <label>Surname</label>

                    <div className="input-with-icon">
                      <User size={19} />

                      <input
                        type="text"
                        value={surname}
                        onChange={(event) => setSurname(event.target.value)}
                        placeholder="e.g. Bello"
                        autoComplete="family-name"
                      />
                    </div>
                  </div>

                  <div className="form-section">
                    <label>First name</label>

                    <div className="input-with-icon">
                      <User size={19} />

                      <input
                        type="text"
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        placeholder="e.g. Ade"
                        autoComplete="given-name"
                      />
                    </div>
                  </div>
                </div>

                <div className="form-section">
                  <label>Phone number</label>

                  <div className="input-with-icon">
                    <Phone size={19} />

                    <input
                      type="tel"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="080..."
                      autoComplete="tel"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="form-section">
              <label>Email address</label>

              <div className="input-with-icon">
                <Mail size={19} />

                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value.trim())}
                  onBlur={() => email && setEmailTouched(true)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  inputMode="email"
                  aria-invalid={Boolean(emailError)}
                />
              </div>
              {emailError && <p className="field-error">{emailError}</p>}
            </div>

            {mode !== "forgot" && (
            <div className="form-section">
              <div className="auth-label-row">
                <label>Password</label>
                {mode === "login" && (
                  <button
                    type="button"
                    className="auth-forgot-button"
                    onClick={() => switchMode("forgot")}
                    disabled={loading}
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <div className="input-with-icon">
                <Lock size={19} />

                <input
                  ref={passwordRef}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === "signup" ? "Create a strong password" : "Enter your password"}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {mode === "signup" && <PasswordStrength password={password} />}
            </div>
            )}

            {turnstileSiteKey ? (
<Turnstile
              options={{ theme: "light", size: "flexible" }}
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              onSuccess={setCaptchaToken}
              onExpire={() => setCaptchaToken("")}
              onError={(errorCode) => {
                setCaptchaToken("");
                console.error("Turnstile widget failed:", errorCode);
                setErrorMessage(
                  `Security verification failed${errorCode ? ` (${errorCode})` : ""}. Please try again.`
                );
              }}
            />
) : null}

            {errorMessage && (
              <div className="auth-message error" role="alert">{errorMessage}</div>
            )}

            {mode === "login" && maybeNew && (
              <NewHereHint email={email.trim()} onCreate={() => switchMode("signup")} />
            )}

            <button
              type="submit"
              className="primary-button full-width auth-submit"
              disabled={loading || !turnstileSiteKey || !captchaToken}
            >
              {loading
                ? "Please wait..."
                : mode === "login"
                ? "Log in"
                : mode === "forgot"
                ? "Send reset link"
                : "Create account"}

              <ArrowRight size={19} />
            </button>
          </form>

          <p className="auth-legal">
            By continuing you agree to HOKADA’s{" "}
            <LegalLink page="terms">Terms</LegalLink> and <LegalLink page="privacy">Privacy Policy</LegalLink>.
          </p>

          {mode === "forgot" ? (
          <div className="auth-switch">
            <span>Remembered it?</span>
            <button type="button" onClick={() => switchMode("login")}>
              Back to log in
            </button>
          </div>
          ) : (
          <div className="auth-switch">
            <span>
              {mode === "login"
                ? "Don't have a HOKADA account?"
                : "Already have a HOKADA account?"}
            </span>

            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "signup" : "login")}
            >
              {mode === "login" ? "Create account" : "Log in"}
            </button>
          </div>
          )}
          </>
          )}
        </section>
      </main>
    </div>
  );
}
