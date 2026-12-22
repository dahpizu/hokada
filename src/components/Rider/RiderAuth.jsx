import { useRef, useState } from "react";
import { clearSignupWait, loadSignupWait, newSignupNonce, riderQuickStart, saveSignupWait } from "../../lib/signupWait";
import { Turnstile } from "@marsidev/react-turnstile";
import {
  Bike,
  Lock,
  Mail,
  User,
  ArrowRight,
  Eye,
  EyeOff,
  ArrowLeft,
} from "lucide-react";
import { riderSupabase as supabase } from "../../lib/supabase";
import { riderApiRequest } from "../../lib/riderApi";
import CheckEmail, { CreatingAccount, ResetLinkSent } from "../CheckEmail";
import { emailHasAccount, friendlySignUpError, isExistingAccount, signInFailure, wrongPasswordOrNew } from "../../lib/signUp";
import NewHereHint from "../NewHereHint";
import { PasskeySignIn } from "../PasskeyButtons";
import { emailProblem } from "../../lib/emailCheck";
import PasswordStrength from "../PasswordStrength";
import { VEHICLE_TYPES, isVehicleType } from "../../../shared/vehicles.js";

async function ensureRiderProfile(user, fullName, vehicleType) {
  if (!supabase || !user?.id) return;
  await riderApiRequest("/api/rider/profile", {
    method: "POST",
    body: JSON.stringify({
      fullName: fullName || user.user_metadata?.full_name,
      vehicleType: vehicleType || user.user_metadata?.vehicle_type,
    }),
  });
}

export default function RiderAuth({ onLogin }) {
  const [mode, setMode] = useState("login");
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [surname, setSurname] = useState("");
  const [firstName, setFirstName] = useState("");
  const name = [firstName.trim(), surname.trim()].filter(Boolean).join(" ");
  const [vehicleType, setVehicleType] = useState("");
  // Typed on the sign-up form for an email that already has an account; used
  // for the new rider profile once they sign in with that account's password.
  const [pendingRider, setPendingRider] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Still waiting for an email link tapped since sign-up? Keep waiting here.
  const [sentTo, setSentTo] = useState(() => loadSignupWait("rider")?.email || "");
  const [resetSentTo, setResetSentTo] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [maybeNew, setMaybeNew] = useState(false);
  const emailError = emailTouched ? emailProblem(email) : null;
  const submittingRef = useRef(false);
  const confirmRedirect = `${window.location.origin}${window.location.pathname}`;

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setMaybeNew(false);
    setError("");
    setMessage("");
    setPassword("");
    setCaptchaToken("");
    turnstileRef.current?.reset();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (mode === "forgot") {
      await handleForgotPassword();
      return;
    }
    if (submittingRef.current) return;
    setMaybeNew(false);
    setError("");
    setMessage("");

    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    if (!turnstileSiteKey) {
      setError("Security verification is not configured. Please try again later.");
      return;
    }

    const badEmail = emailProblem(email);
    if (badEmail) {
      setEmailTouched(true);
      setError(badEmail);
      return;
    }

    if (!captchaToken) {
      setError("Please tick the security check below.");
      return;
    }

    if (mode === "signup") {
      if (!surname.trim()) {
        setError("Please enter your surname.");
        return;
      }

      if (!firstName.trim()) {
        setError("Please enter your first name.");
        return;
      }

      if (!isVehicleType(vehicleType)) {
        setError("Choose the vehicle you will deliver with.");
        return;
      }

      const validPassword =
        password.length >= 12 &&
        /[a-z]/.test(password) &&
        /[A-Z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[^A-Za-z0-9]/.test(password);

      if (!validPassword) {
        setError(
          "Your password isn't strong enough yet. Follow the checklist under the password box."
        );
        return;
      }
    }

    setLoading(true);
    submittingRef.current = true;

    try {
      if (mode === "signup") {
        const signupNonce = newSignupNonce();
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: confirmRedirect,
            data: {
              signup_nonce: signupNonce,
              full_name: name,
              first_name: firstName.trim(),
              last_name: surname.trim(),
              role: "rider",
              vehicle_type: vehicleType,
            },
            captchaToken,
          },
        });

        if (signUpError) {
          throw signUpError;
        }

        if (isExistingAccount(data)) {
          setPendingRider({ email: email.trim().toLowerCase(), name: name.trim(), vehicleType });
          setMode("login");
          setPassword("");
          setError(
            "You already have a HOKADA account with this email (maybe as a customer). Sign in below with the same password to become a rider. Forgot it? Tap “Forgot password?”."
          );
        } else if (data.session) {
          await ensureRiderProfile(data.user, name.trim(), vehicleType);
          onLogin(data.user);
        } else {
          // Straight in: no stopping to confirm the email first.
          const started = await riderQuickStart({ userId: data.user.id, nonce: signupNonce });
          const { data: signedIn, error: startError } = started?.tokenHash
            ? await supabase.auth.verifyOtp({ token_hash: started.tokenHash, type: "magiclink" })
            : { data: null, error: new Error("no token") };
          if (!startError && signedIn?.user) {
            await ensureRiderProfile(signedIn.user, name.trim(), vehicleType);
            onLogin(signedIn.user);
          } else {
            setPassword("");
            saveSignupWait("rider", { userId: data.user.id, nonce: signupNonce, email: email.trim() });
            setSentTo(email.trim());
          }
        }
      } else {
        const { data, error: loginError } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
            options: { captchaToken },
          });

        if (loginError) {
          throw loginError;
        }

        const typed = pendingRider?.email === email.trim().toLowerCase() ? pendingRider : null;
        await ensureRiderProfile(data.user, typed?.name, typed?.vehicleType);
        onLogin(data.user);
      }
    } catch (authError) {
      if (mode === "signup") {
        setError(friendlySignUpError(authError));
      } else {
        let failure = signInFailure(authError);
        if (failure.maybeNew) failure = wrongPasswordOrNew(await emailHasAccount(email));
        if (failure.unconfirmed) {
          setSentTo(email.trim());
        } else {
          setError(failure.message);
          setMaybeNew(Boolean(failure.maybeNew));
        }
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
      setCaptchaToken("");
      turnstileRef.current?.reset();
    }
  };

  const handleForgotPassword = async () => {
    setError("");
    setMessage("");

    if (!email.trim()) {
      setError("Type the email address you use for HOKADA.");
      return;
    }

    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    if (!turnstileSiteKey) {
      setError("Security verification is not configured. Please try again later.");
      return;
    }

    if (!captchaToken) {
      setError("Please complete the security verification first.");
      return;
    }

    try {
      setLoading(true);

      const redirectUrl = `${window.location.origin}${window.location.pathname}`;

      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: redirectUrl,
          captchaToken,
        }
      );

      if (resetError) {
        throw resetError;
      }

      setResetSentTo(email.trim());
    } catch (resetError) {
      setError(
        resetError.message || "Could not send the password reset email."
      );
    } finally {
      setLoading(false);
      setCaptchaToken("");
      turnstileRef.current?.reset();
    }
  };

  return (
    <div className="rider-auth-page">
      <div className="rider-auth-card">
        <div className="rider-auth-logo has-icon">
          <img src={`${import.meta.env.BASE_URL}hokada-rider-icon.svg`} alt="HOKADA Rider" />
        </div>

        <div className="rider-auth-header">
          <span className="eyebrow">HOKADA RIDER</span>

          <h1>{mode === "login" ? "Welcome back" : mode === "forgot" ? "Reset your password" : "Become a HOKADA rider"}</h1>

          <p>
            {mode === "login"
              ? "Sign in to manage your deliveries."
              : mode === "forgot"
              ? "Type your email and we’ll send you a link to choose a new password."
              : "Create your rider account and start accepting deliveries."}
          </p>
        </div>

        {resetSentTo ? (
          <ResetLinkSent
            client={supabase}
            email={resetSentTo}
            redirectTo={`${window.location.origin}${window.location.pathname}`}
            onBack={() => {
              setResetSentTo("");
              switchMode("login");
            }}
          />
        ) : sentTo ? (
          <CheckEmail
            client={supabase}
            app="rider"
            email={sentTo}
            redirectTo={confirmRedirect}
            onSignIn={() => {
              clearSignupWait("rider");
              setSentTo("");
              switchMode("login");
            }}
            onChangeEmail={() => {
              clearSignupWait("rider");
              setSentTo("");
              switchMode("signup");
            }}
          />
        ) : loading && mode === "signup" ? (
          <CreatingAccount />
        ) : (
        <>
        {message && <div className="rider-auth-message">{message}</div>}

        {mode === "login" && <PasskeySignIn client={supabase} app="rider" />}

        <form onSubmit={handleSubmit}>
          {mode === "signup" && (
            <div className="name-pair">
              <div className="rider-auth-field">
                <label>Surname</label>

                <div className="rider-auth-input">
                  <User size={18} />

                  <input
                    type="text"
                    placeholder="e.g. Bello"
                    value={surname}
                    onChange={(event) => setSurname(event.target.value)}
                    autoComplete="family-name"
                    required
                  />
                </div>
              </div>

              <div className="rider-auth-field">
                <label>First name</label>

                <div className="rider-auth-input">
                  <User size={18} />

                  <input
                    type="text"
                    placeholder="e.g. Ade"
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    autoComplete="given-name"
                    required
                  />
                </div>
              </div>
            </div>
          )}

          {mode === "signup" && (
            <div className="rider-auth-field">
              <label id="rider-vehicle-label">What will you deliver with?</label>
              <div className="rider-vehicle-grid" role="radiogroup" aria-labelledby="rider-vehicle-label">
                {Object.entries(VEHICLE_TYPES).map(([id, vehicle]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={vehicleType === id}
                    className={`rider-vehicle-option ${vehicleType === id ? "active" : ""}`}
                    onClick={() => setVehicleType(id)}
                  >
                    <span className="rider-vehicle-emoji" aria-hidden="true">{vehicle.emoji}</span>
                    <strong>{vehicle.label}</strong>
                    <small>{vehicle.summary}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rider-auth-field">
            <label>Email address</label>

            <div className="rider-auth-input">
              <Mail size={18} />

              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value.trim())}
                onBlur={() => email && setEmailTouched(true)}
                autoComplete="email"
                inputMode="email"
                aria-invalid={Boolean(emailError)}
                required
              />
            </div>
            {emailError && <p className="field-error">{emailError}</p>}
          </div>

          {mode !== "forgot" && (
          <div className="rider-auth-field">
            <div className="rider-auth-label-row">
              <label>Password</label>

              {mode === "login" && (
                <button
                  type="button"
                  className="rider-forgot-button"
                  onClick={() => switchMode("forgot")}
                  disabled={loading}
                >
                  Forgot password?
                </button>
              )}
            </div>

            <div className="rider-auth-input">
              <Lock size={18} />

              <input
                type={showPassword ? "text" : "password"}
                placeholder={mode === "signup" ? "Create a strong password" : "Enter your password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
              />

              <button
                type="button"
                className="rider-password-toggle"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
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
                setError(
                  `Security verification failed${errorCode ? ` (${errorCode})` : ""}. Please try again.`
                );
              }}
            />
          ) : null}

          {error && <div className="rider-auth-error" role="alert">{error}</div>}

          {mode === "login" && maybeNew && (
            <NewHereHint
              email={email.trim()}
              onCreate={() => {
                setMode("signup");
                setMaybeNew(false);
                setError("");
                setCaptchaToken("");
                turnstileRef.current?.reset();
              }}
            />
          )}

          <button
            type="submit"
            className="rider-auth-submit"
            disabled={loading || !turnstileSiteKey || !captchaToken}
          >
            {loading
              ? "Please wait..."
              : mode === "login"
              ? "Sign in"
              : mode === "forgot"
              ? "Send reset link"
              : "Create rider account"}

            {!loading && <ArrowRight size={18} />}
          </button>
        </form>

        <div className="rider-auth-switch">
          {mode === "forgot" ? (
            <>
              <span>Remembered it?</span>

              <button type="button" onClick={() => switchMode("login")}>
                Back to sign in
              </button>
            </>
          ) : mode === "login" ? (
            <>
              <span>Don't have a rider account?</span>

              <button
                type="button"
                onClick={() => switchMode("signup")}
              >
                Create account
              </button>
            </>
          ) : (
            <>
              <span>Already have a rider account?</span>

              <button
                type="button"
                onClick={() => switchMode("login")}
              >
                Sign in
              </button>
            </>
          )}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
