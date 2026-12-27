import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyPrices } from "../../lib/prices";
import HokadaLoader from "../HokadaLoader";
import { Turnstile } from "@marsidev/react-turnstile";
import AdminTwoStep from "./AdminTwoStep";
import { PasskeyOffer, PasskeySettings, PasskeySignIn } from "../PasskeyButtons";
import { passkeysSupported } from "../../lib/passkeys";
import {
  ShieldCheck,
  Globe,
  Bell,
  BellOff,
  Flag,
  CalendarClock,
  Activity as ActivityIcon,
  BadgeCheck,
  IdCard,
  Landmark,
  Mail,
  Monitor,
  PencilLine,
  Settings2,
  Smartphone,
  Trash2,
  UserPlus,
  UserRound,
  AlertTriangle,
  Banknote,
  LogOut,
  Receipt,
  Megaphone,
  Clock,
  Pause,
  Play,
  Bike,
  ClipboardList,
  Eye,
  EyeOff,
  LayoutDashboard,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShoppingBasket,
  Tag,
  Users,
  Wallet,
  ChevronDown,
  MapPin,
  ImagePlus,
  Store,
  ScanFace,
  Send,
  X,
} from "lucide-react";
import NotificationPrompt from "../NotificationPrompt";
import { WhatsAppIcon } from "../WhatsAppButton";
import { scrollToTop } from "../../lib/scrollToTop";
import { supabase } from "../../lib/supabase";
import { customerApiRequest } from "../../lib/customerApi";
import NotificationBell from "../NotificationBell";
import { describeOrder, formatNaira, orderTime, orderTotal } from "../Orders/orderStatus";
import { VEHICLE_TYPES } from "../../../shared/vehicles.js";
import { describeSchedule } from "../../../shared/deliverySlots.js";
import "./Admin.css";
import { VerificationBars } from "../Rider/VerificationLevel";
import { riderVerificationSteps } from "../../lib/riderVerification";
import { errandStops } from "../../../shared/errandStops.js";
import { RIDER_LEVELS } from "../../../shared/riderTrust.js";
import { compressPhoto } from "../../lib/compressPhoto";
import { productEmoji } from "../../../shared/productIcon.js";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "orders", label: "Orders", icon: ClipboardList },
  { id: "riders", label: "Riders", icon: Bike },
  { id: "customers", label: "Customers", short: "Clients", icon: Users },
  { id: "money", label: "Money", icon: Wallet },
  { id: "prices", label: "Prices", icon: Tag },
  { id: "activity", label: "Activity", icon: ActivityIcon },
];

const ORDER_FILTERS = [
  { id: "attention", label: "Needs attention" },
  { id: "active", label: "Active" },
  { id: "today", label: "Today" },
  { id: "all", label: "Recent" },
];

const PAYMENT_LABELS = { paid: "Paid", pending: "Payment pending", unpaid: "Unpaid" };
const appHome = `${import.meta.env.BASE_URL}app/`;

function shortId(id) {
  return String(id || "").slice(0, 8).toUpperCase();
}

function whenLabel(value) {
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const day = sameDay
    ? "Today"
    : date.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
  return `${day}, ${orderTime(value)}`;
}

/* ---------------------------------------------------------------- */

// A random id for this device, so HOKADA can email when the admin account
// opens on a device it hasn't seen before.
function adminDeviceId() {
  const key = "hokada-admin-device";
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "";
  }
}

// Admin signs itself out after 30 minutes with no taps or typing, also when
// the app was closed and opened again later.
const ADMIN_IDLE_MS = 30 * 60 * 1000;
const ADMIN_ACTIVE_KEY = "hokada-admin-last-active";
const ADMIN_IDLE_NOTE = "hokada-admin-idle-signout";

function useAdminIdleSignOut(active) {
  useEffect(() => {
    if (!active || !supabase) return undefined;
    let last = Number(localStorage.getItem(ADMIN_ACTIVE_KEY)) || Date.now();
    const signOut = () => {
      localStorage.removeItem(ADMIN_ACTIVE_KEY);
      sessionStorage.setItem(ADMIN_IDLE_NOTE, "1");
      supabase.auth.signOut();
    };
    if (Date.now() - last > ADMIN_IDLE_MS) {
      signOut();
      return undefined;
    }
    let saved = 0;
    const touch = () => {
      last = Date.now();
      if (last - saved > 15000) {
        saved = last;
        localStorage.setItem(ADMIN_ACTIVE_KEY, String(last));
      }
    };
    const check = () => {
      if (Date.now() - last > ADMIN_IDLE_MS) signOut();
    };
    touch();
    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    events.forEach((name) => window.addEventListener(name, touch, { passive: true }));
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 60000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, touch));
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [active]);
}

function AdminSignIn() {
  const [idleNote] = useState(() => {
    try {
      const shown = sessionStorage.getItem(ADMIN_IDLE_NOTE) === "1";
      sessionStorage.removeItem(ADMIN_IDLE_NOTE);
      return shown;
    } catch {
      return false;
    }
  });
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef(null);
  const [captchaToken, setCaptchaToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event) {
    event.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
      options: { captchaToken },
    });
    if (signInError) {
      setError(
        /invalid login/i.test(signInError.message) ? "Wrong email or password." : signInError.message
      );
      setCaptchaToken("");
      turnstileRef.current?.reset();
      setLoading(false);
    }
    // On success onAuthStateChange in AdminApp takes over.
  }

  return (
    <form className="admin-signin" onSubmit={signIn}>
      {idleNote && <p className="admin-idle-note">You were signed out after 30 minutes without activity, to keep HOKADA safe.</p>}
      <PasskeySignIn client={supabase} app="admin" />
      <label>
        Email
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="username"
          required
        />
      </label>
      <label>
        Password
        <span className="admin-password">
          <input
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
      </label>
      {siteKey && (
        <Turnstile
          options={{ theme: "light", size: "flexible" }}
          ref={turnstileRef}
          siteKey={siteKey}
          onSuccess={setCaptchaToken}
          onExpire={() => setCaptchaToken("")}
          onError={() => {
            setCaptchaToken("");
            setError("Security check failed. Reload the page and try again.");
          }}
        />
      )}
      {error && <p className="admin-signin-error">{error}</p>}
      <button
        type="submit"
        className="primary-button full-width"
        disabled={loading || !siteKey || !captchaToken}
      >
        {loading ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export default function AdminApp() {
  const [session, setSession] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(null);
  const [twoStepDone, setTwoStepDone] = useState(false);
  const [twoStepOn, setTwoStepOn] = useState(false);
  const [settingUpTwoStep, setSettingUpTwoStep] = useState(false);
  const [faceIdOpen, setFaceIdOpen] = useState(false);
  const [adminCheck, setAdminCheck] = useState(0);
  const [tab, setTab] = useState(() => {
    // "#/money/banks" opens Money at the bank accounts list.
    const saved = window.location.hash.replace("#/", "").split("/")[0];
    return TABS.some((item) => item.id === saved) ? saved : "overview";
  });
  // A notification tapped while Admin is open changes only the address's #.
  useEffect(() => {
    const onHashChange = () => {
      const saved = window.location.hash.replace("#/", "").split("/")[0];
      if (TABS.some((item) => item.id === saved)) setTab(saved);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.title = "HOKADA Admin";
    if (!supabase) {
      setSession(null);
      return undefined;
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    customerApiRequest(`/api/admin/me?device=${encodeURIComponent(adminDeviceId())}`)
      .then((result) => {
        setTwoStepDone(Boolean(result.twoStepDone));
        setTwoStepOn(Boolean(result.twoStepOn));
        setIsAdmin(true);
      })
      .catch(() => setIsAdmin(false));
  }, [session, adminCheck]);

  useEffect(() => {
    // Keep a notification's "#/riders/<id>" so the page can find that exact item.
    if (!window.location.hash.startsWith(`#/${tab}/`)) window.history.replaceState(null, "", `#/${tab}`);
    scrollToTop();
  }, [tab]);

  const badges = useAdminBadges(Boolean(session && isAdmin && twoStepDone), tab);
  useAdminIdleSignOut(Boolean(session && isAdmin));

  if (session === undefined || (session && isAdmin === null)) {
    return (
      <main className="admin-gate">
        <HokadaLoader message="Loading HOKADA Admin…" />
      </main>
    );
  }

  if (!session || !isAdmin || !twoStepDone) {
    return (
      <main className="admin-gate">
        <div className="admin-gate-card">
          <img src={`${import.meta.env.BASE_URL}hokada-admin-icon.svg`} alt="HOKADA Admin" className="admin-gate-icon" />
          <div className="admin-gate-title">
            <span className="admin-brand">HOKADA</span>
            <span className="admin-badge">Admin</span>
          </div>
          <span className="admin-gate-tag">Staff only · Control room</span>
          {!session ? (
            <>
              <p>Sign in once on this device and it remembers you.</p>
              <AdminSignIn />
            </>
          ) : isAdmin ? (
            <AdminTwoStep
              email={session.user.email}
              onDone={async () => {
                await supabase.auth.refreshSession();
                setAdminCheck((count) => count + 1);
              }}
              onSignOut={() => {
                setIsAdmin(null);
                setTwoStepDone(false);
                supabase.auth.signOut();
              }}
            />
          ) : (
            <>
              <p>
                You’re signed in as <strong>{session.user.email}</strong>, but this account isn’t an
                admin.
              </p>
              <button
                type="button"
                className="primary-button full-width"
                onClick={() => {
                  setIsAdmin(null);
                  supabase.auth.signOut();
                }}
              >
                Sign in with another account
              </button>
              <a className="admin-gate-link" href={appHome}>
                Go to the customer app
              </a>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-header-brand">
          <img src={`${import.meta.env.BASE_URL}hokada-admin-icon.svg`} alt="" className="admin-header-icon" />
          <span className="admin-brand-text">
            <span className="admin-brand">HOKADA</span>
            <span className="admin-badge">Admin</span>
          </span>
        </div>
        <div className="admin-header-right">
          <NotificationBell
            apiRequest={customerApiRequest}
            path="/api/admin/notifications"
            storageKey={`admin:${session.user.id}`}
          />
          <AdminAccountMenu
            email={session.user.email}
            twoStepOn={twoStepOn}
            onFaceId={passkeysSupported() ? () => setFaceIdOpen(true) : null}
            onTwoStep={() => setSettingUpTwoStep(true)}
            onSignOut={() => {
              if (window.confirm("Sign out of HOKADA Admin?")) {
                setIsAdmin(null);
                supabase.auth.signOut();
              }
            }}
          />
        </div>
      </header>

      {!twoStepOn && (
        <div className="admin-two-step-banner">
          <ShieldCheck size={22} />
          <span>
            <strong>Protect HOKADA Admin</strong>
            Turn on two-step login: a 6-digit code from your phone.
          </span>
          <button type="button" onClick={() => setSettingUpTwoStep(true)}>
            Turn on
          </button>
        </div>
      )}

      {/* Optional: two-step login is only asked for once it's set up here. */}
      {settingUpTwoStep && (
        <div className="admin-two-step-overlay" role="dialog" aria-modal="true">
          <div className="admin-gate-card">
            <AdminTwoStep
              email={session.user.email}
              leaveLabel="Not now"
              onDone={async () => {
                await supabase.auth.refreshSession();
                setSettingUpTwoStep(false);
                setAdminCheck((count) => count + 1);
              }}
              onSignOut={() => setSettingUpTwoStep(false)}
            />
          </div>
        </div>
      )}

      {/* Once per device: offer Face ID / fingerprint instead of the password. */}
      {!settingUpTwoStep && !faceIdOpen && <PasskeyOffer client={supabase} app="admin" />}
      {faceIdOpen && (
        <div className="admin-two-step-overlay" role="dialog" aria-modal="true" aria-label="Face ID sign-in">
          <div className="admin-gate-card admin-faceid-card">
            <button type="button" className="admin-faceid-close" onClick={() => setFaceIdOpen(false)} aria-label="Close">
              <X size={18} />
            </button>
            <PasskeySettings client={supabase} app="admin" />
            {twoStepOn && (
              <p className="admin-faceid-note">Two-step login is on, so the 6-digit code is still asked after Face ID.</p>
            )}
          </div>
        </div>
      )}

      <main className="admin-main">
        <FocusFinder />
        {tab === "overview" && <Overview onOpen={setTab} />}
        {tab === "orders" && <Orders />}
        {tab === "riders" && <Riders />}
        {tab === "activity" && <ActivityPage />}
        {tab === "customers" && <Customers />}
        {tab === "money" && (
          <div className="admin-money-page">
            <h1 className="admin-page-title">Money</h1>
            <Money />
            <BankAccounts />
            <RiderEarningsWithdrawals />
            <RiderChangeWithdrawals />
            <CustomerWithdrawals />
          </div>
        )}
        {tab === "prices" && <Prices />}
      </main>

      <nav className="admin-tabs" aria-label="Admin sections">
        {TABS.map(({ id, label, short, icon }) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
          >
            <span className="admin-tab-icon">
              {createElement(icon, { size: 20 })}
              {badges[id] > 0 && (
                <span className="admin-tab-badge" aria-label={`${badges[id]} new`}>
                  {badges[id] > 9 ? "9+" : badges[id]}
                </span>
              )}
            </span>
            {short ? (
              <>
                <span className="admin-tab-long">{label}</span>
                <span className="admin-tab-short">{short}</span>
              </>
            ) : (
              label
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ---------------------------------------------------------------- */

// Change name shows until HOKADA has set the name, then again only when the
// rider changes something (sends their details again) or the names differ.
// Rider levels: how much shopping a rider may take (shared/riderTrust.js).
const RIDER_LEVEL_TEXT = Object.fromEntries(
  Object.entries(RIDER_LEVELS).map(([key, { label, limit }]) => [key, `${label} (up to ₦${limit.toLocaleString("en-NG")})`])
);

function nameChangeAllowed(rider) {
  if (rider.id_name && rider.id_name.trim() !== (rider.full_name || "").trim()) return true;
  if (!rider.name_set_at) return true;
  return Boolean(rider.kyc_submitted_at && Date.parse(rider.kyc_submitted_at) > Date.parse(rider.name_set_at));
}

const ACTIVITY_SEEN_KEY = "hokada-admin-activity-seen";

// Red counts on the bottom tabs: orders needing attention, riders to review,
// withdrawals to pay, and Activity entries not seen yet. Checked every minute
// and whenever the tab changes.
function useAdminBadges(enabled, tab) {
  const [badges, setBadges] = useState({});
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    async function load() {
      try {
        const seen = Number(localStorage.getItem(ACTIVITY_SEEN_KEY)) || 0;
        const result = await customerApiRequest(`/api/admin/badges?activitySince=${seen}`);
        if (!active) return;
        // First visit, or looking at Activity now: everything so far counts as seen.
        if (!seen || tab === "activity") {
          localStorage.setItem(ACTIVITY_SEEN_KEY, String(result.latestActivityId || 0));
          result.activity = 0;
        }
        setBadges(result);
      } catch {
        // Counts are a nice-to-have; keep the last ones.
      }
    }
    load();
    const timer = setInterval(load, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [enabled, tab]);
  return badges;
}

function useAdminData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await customerApiRequest(path));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, setData, error, loading, reload };
}

const ACTIVITY_FILTERS = [
  { id: "", label: "Everyone" },
  { id: "rider", label: "Riders" },
  { id: "customer", label: "Customers" },
];

// One look per kind of change: an icon and a colour.
const ACTIVITY_LOOKS = {
  signed_up: { icon: UserPlus, tone: "green" },
  profile_changed: { icon: PencilLine, tone: "blue" },
  name_changed: { icon: PencilLine, tone: "blue" },
  bank_changed: { icon: Landmark, tone: "blue" },
  id_form_sent: { icon: IdCard, tone: "amber" },
  id_form_reviewed: { icon: BadgeCheck, tone: "green" },
  approval_changed: { icon: ShieldCheck, tone: "violet" },
  level_changed: { icon: ShieldCheck, tone: "violet" },
  withdrawal_requested: { icon: Banknote, tone: "amber" },
  withdrawal_settled: { icon: Banknote, tone: "green" },
  rider_paid: { icon: Wallet, tone: "green" },
  reminder_sent: { icon: Mail, tone: "violet" },
  order_marked_delivered: { icon: BadgeCheck, tone: "green" },
  admin_new_device: { icon: ShieldCheck, tone: "red" },
  prices_changed: { icon: Tag, tone: "violet" },
  pets_setting: { icon: Settings2, tone: "violet" },
  account_deleted: { icon: Trash2, tone: "red" },
};

function dayHeading(value) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });
}

// [{ day, items }] in the order given (newest first).
function groupByDay(items, timeOf) {
  const groups = [];
  for (const item of items) {
    const day = dayHeading(timeOf(item));
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

function Segmented({ options, value, onChange, label }) {
  return (
    <div className="act-segmented" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          className={value === option.id ? "active" : ""}
          onClick={() => onChange(option.id)}
        >
          {option.label}
          {option.count != null && <span>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

// One round account button in the header; the menu holds the email,
// Face ID, two-step login and sign out, so the header never overflows.
function AdminAccountMenu({ email, twoStepOn, onFaceId, onTwoStep, onSignOut }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === "keydown" ? event.key === "Escape" : !ref.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const pick = (action) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="admin-account" ref={ref}>
      <button
        type="button"
        className="admin-account-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="admin-account-avatar" aria-hidden="true">
          {(email || "A").trim()[0].toUpperCase()}
        </span>
        <span className="admin-account-email">{email}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="admin-account-menu" role="menu">
          <div className="admin-account-who">
            <small>Signed in as</small>
            <strong>{email}</strong>
          </div>
          {onFaceId && (
            <button type="button" role="menuitem" onClick={pick(onFaceId)}>
              <ScanFace size={18} /> Face ID sign-in
            </button>
          )}
          <button type="button" role="menuitem" onClick={pick(onTwoStep)} disabled={twoStepOn}>
            <ShieldCheck size={18} /> Two-step login {twoStepOn && <small>On</small>}
          </button>
          <button type="button" role="menuitem" className="danger" onClick={pick(onSignOut)}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const ACTIVITY_VIEWS = [
  { id: "visitors", label: "Visitors" },
  { id: "changes", label: "Account changes" },
];

// The Activity tab: who's visiting the apps, and what changed on accounts.
function ActivityPage() {
  const [view, setView] = useState(() => (window.location.hash.includes("/changes") ? "changes" : "visitors"));
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.includes("/changes")) setView("changes");
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <section className="act-page">
      <SectionHeader title="Activity" onReload={() => setReloadKey((key) => key + 1)} />
      <Segmented options={ACTIVITY_VIEWS} value={view} onChange={setView} label="Activity view" />
      {view === "visitors" ? <Visitors reloadKey={reloadKey} /> : <AccountChanges reloadKey={reloadKey} />}
    </section>
  );
}

const VISITOR_PERIODS = [
  { id: 1, label: "Today" },
  { id: 7, label: "7 days" },
  { id: 30, label: "30 days" },
];

const VISITOR_FILTERS = [
  { id: "all", label: "All" },
  { id: "customer", label: "Customers" },
  { id: "rider", label: "Riders" },
  { id: "anonymous", label: "Guests" },
  { id: "app", label: "App" },
  { id: "browser", label: "Browser" },
];

function DeviceIcon({ device, size = 13 }) {
  const Icon = /PC|Mac|Linux|Chromebook/.test(device || "") ? Monitor : Smartphone;
  return <Icon size={size} aria-hidden="true" />;
}

// Who opened the customer and rider apps: signed-in people by name, everyone
// else as "Visitor" with their device and where they came from.
function Visitors({ reloadKey }) {
  const [days, setDays] = useState(1);
  const [filter, setFilter] = useState("all");
  const { data, error, loading, reload } = useAdminData(`/api/admin/visits?days=${days}`);
  useEffect(() => {
    if (reloadKey) reload();
  }, [reloadKey, reload]);
  const all = data?.people || [];
  const counts = {
    all: all.length,
    customer: all.filter((person) => person.app === "customer").length,
    rider: all.filter((person) => person.app === "rider").length,
    anonymous: all.filter((person) => !person.signedIn).length,
    app: all.filter((person) => person.installed).length,
    browser: all.filter((person) => !person.installed).length,
  };
  const people = all.filter((person) =>
    filter === "all"
      ? true
      : filter === "anonymous"
        ? !person.signedIn
        : filter === "app"
          ? person.installed
          : filter === "browser"
            ? !person.installed
            : person.app === filter
  );
  const busiest = Math.max(1, ...(data?.daily || []).map((day) => day.customer + day.rider));
  const groups = groupByDay(people, (person) => person.lastSeen);

  return (
    <>
      <p className="act-note">
        Every phone and computer that opened the customer or rider app. Signed-in people show by name; everyone
        else is a guest. Robots and your admin app aren't counted.
      </p>
      <Notice error={error} />

      <div className="vis-summary" aria-label="Today">
        <div className="vis-summary-head">
          <strong>{data ? data.today.devices ?? data.today.customer + data.today.rider : "–"}</strong>
          <span>
            {data && (data.today.devices ?? 0) === 1 ? "device" : "devices"} today
          </span>
        </div>
        <div className="vis-summary-grid">
          <div>
            <strong>{data ? data.today.customer : "–"}</strong>
            <span>
              <i className="customer" /> Customer app
            </span>
          </div>
          <div>
            <strong>{data ? data.today.rider : "–"}</strong>
            <span>
              <i className="rider" /> Rider app
            </span>
          </div>
          <div>
            <strong>{data ? data.today.signedIn : "–"}</strong>
            <span>Signed in</span>
          </div>
          <div>
            <strong>{data ? data.today.notSignedIn : "–"}</strong>
            <span>Guests</span>
          </div>
        </div>
        {data && (data.today.app || data.today.browser) > 0 && (
          <div className="vis-split">
            <div className="vis-split-bar" aria-hidden="true">
              <span style={{ width: `${(data.today.app / Math.max(1, data.today.app + data.today.browser)) * 100}%` }} />
            </div>
            <div className="vis-split-labels">
              <span>
                <Smartphone size={13} /> {data.today.app} using the app
              </span>
              <span>
                <Globe size={13} /> {data.today.browser} in the browser
              </span>
            </div>
          </div>
        )}
      </div>

      <Segmented options={VISITOR_PERIODS} value={days} onChange={setDays} label="Period" />

      {data && days > 1 && (
        <div className="act-chart">
          <div className="act-chart-head">
            <strong>Visitors per day</strong>
            <span>
              <i className="customer" /> Customer app <i className="rider" /> Rider app
            </span>
          </div>
          <div className="act-chart-bars">
            {data.daily.map((day) => (
              <div key={day.day} title={`${day.day}: ${day.customer} customer app, ${day.rider} rider app`}>
                <em>{day.customer + day.rider || ""}</em>
                <span className="act-bar">
                  <span className="rider" style={{ height: `${(day.rider / busiest) * 100}%` }} />
                  <span className="customer" style={{ height: `${(day.customer / busiest) * 100}%` }} />
                </span>
                <small>
                  {days === 7
                    ? new Date(`${day.day}T12:00:00Z`).toLocaleDateString("en-NG", { weekday: "narrow" })
                    : ""}
                </small>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="admin-chips act-filters" role="tablist">
        {VISITOR_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? "active" : ""}
            onClick={() => setFilter(item.id)}
          >
            {item.label} <span>{counts[item.id]}</span>
          </button>
        ))}
      </div>

      {loading && !data && <HokadaLoader compact message="Loading visitors…" />}
      {data && people.length === 0 && <p className="admin-empty">No devices here yet.</p>}

      {groups.map((group) => (
        <div key={group.day} className="act-group">
          <h3>{group.day}</h3>
          <ul className="vis-list">
            {group.items.map((person) => (
              <VisitorDevice key={person.key} person={person} />
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function shortDate(value) {
  return value ? new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "";
}

// "/app/orders/:id" → "Orders", "/rider/" → "Home".
function screenName(page) {
  const parts = String(page || "/")
    .replace(/^\/(app|rider)/, "")
    .split("/")
    .filter((part) => part && part !== ":id");
  if (!parts.length) return "Home";
  const name = parts.join(" › ").replace(/-/g, " ");
  return name[0].toUpperCase() + name.slice(1);
}

// One device in the Visitors list. Tap it to see every visit from it.
function VisitorDevice({ person }) {
  const [open, setOpen] = useState(false);
  const [timeline, setTimeline] = useState(null);
  const [error, setError] = useState("");
  // Came back: first seen on an earlier day than its latest visit.
  const returning = person.firstEver && dayHeading(person.firstEver) !== dayHeading(person.lastSeen);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || timeline) return;
    setError("");
    try {
      setTimeline(
        await customerApiRequest(
          `/api/admin/visits/device?app=${person.app}&visitor=${encodeURIComponent(person.visitorId)}`
        )
      );
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  return (
    <li className={`vis-row ${person.app}${open ? " open" : ""}`}>
      <div
        className="vis-row-main"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          }
        }}
      >
        <span className="vis-icon" aria-hidden="true">
          <DeviceIcon device={person.device} size={20} />
        </span>
        <div className="vis-body">
          <div className="vis-line">
            <strong className={person.signedIn ? "" : "guest"}>{person.name || "Guest"}</strong>
            <span className={`vis-app ${person.app}`}>{person.app === "rider" ? "Rider app" : "Customer app"}</span>
            {person.deviceCode && <span className="vis-code">#{person.deviceCode}</span>}
            {returning && <span className="vis-back">Returning</span>}
          </div>
          <span className="vis-meta">
            <span
              className={`usage-icon ${person.installed ? "on" : "off"}`}
              title={person.installed ? "Home-screen app" : person.usedApp ? "Browser (also has the app)" : "Browser"}
              aria-label={person.installed ? "Home-screen app" : "Browser"}
            >
              {person.installed ? <Smartphone size={13} /> : <Globe size={13} />}
            </span>{" "}
            {person.device} · {person.browser}
          </span>
          <span className="vis-meta">
            First seen {shortDate(person.firstEver || person.firstSeen)} · {person.totalEver || person.visits}{" "}
            {(person.totalEver || person.visits) === 1 ? "visit" : "visits"} in total · came from{" "}
            {person.source || "a direct link"}
            {person.riderStatus && person.riderStatus !== "approved" ? " · Not approved yet" : ""}
            {person.phone && (
              <>
                {" · "}
                <a href={`tel:${person.phone}`} onClick={(event) => event.stopPropagation()}>
                  {person.phone}
                </a>
              </>
            )}
          </span>
        </div>
        <div className="vis-side">
          <time>{orderTime(person.lastSeen)}</time>
          <span>
            {person.visits} {person.visits === 1 ? "visit" : "visits"}
          </span>
          <ChevronDown size={16} className="vis-chevron" aria-hidden="true" />
        </div>
      </div>
      {open && (
        <div className="vis-timeline">
          {error && <p className="admin-error">{error}</p>}
          {!timeline && !error && <p className="vis-timeline-note">Loading visits…</p>}
          {timeline && timeline.visits.length === 0 && <p className="vis-timeline-note">No visits saved.</p>}
          {timeline &&
            groupByDay(timeline.visits, (visit) => visit.at).map((day) => (
              <div key={day.day} className="vis-timeline-day">
                <h4>{day.day}</h4>
                <ol>
                  {day.items.map((visit) => (
                    <li key={visit.at}>
                      <time>{orderTime(visit.at)}</time>
                      <span>
                        <b>{screenName(visit.page)}</b> · {visit.installed ? "App" : visit.browser} ·{" "}
                        {visit.name || "Guest"}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          {timeline && timeline.visits.length > 0 && (
            <p className="vis-timeline-note">Visits are kept for 90 days.</p>
          )}
        </div>
      )}
    </li>
  );
}

// Everything customers, riders and admins change on accounts, newest first.
function AccountChanges({ reloadKey }) {
  const [role, setRole] = useState("");
  const { data, setData, error, loading, reload } = useAdminData(`/api/admin/activity${role ? `?role=${role}` : ""}`);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const items = data?.activity || [];
  useEffect(() => {
    if (reloadKey) reload();
  }, [reloadKey, reload]);

  async function loadMore() {
    const last = items[items.length - 1];
    if (!last) return;
    setLoadingMore(true);
    setMoreError("");
    try {
      const result = await customerApiRequest(`/api/admin/activity?before=${last.id}${role ? `&role=${role}` : ""}`);
      setData({ activity: [...items, ...result.activity], done: result.activity.length < 100 });
    } catch (loadError) {
      setMoreError(loadError.message);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <>
      <p className="act-note">Every change customers and riders make to their accounts, and what HOKADA does.</p>
      <div className="admin-chips act-filters" role="tablist">
        {ACTIVITY_FILTERS.map((filter) => (
          <button
            key={filter.id || "all"}
            type="button"
            role="tab"
            aria-selected={role === filter.id}
            className={role === filter.id ? "active" : ""}
            onClick={() => setRole(filter.id)}
          >
            {filter.label}
          </button>
        ))}
      </div>
      <Notice error={error || moreError} />
      {loading && items.length === 0 && <HokadaLoader compact message="Loading activity…" />}
      {!loading && items.length === 0 && <p className="admin-empty">Nothing yet.</p>}

      {groupByDay(items, (item) => item.created_at).map((group) => (
        <div key={group.day} className="act-group">
          <h3>{group.day}</h3>
          <ul className="act-list">
            {group.items.map((item) => {
              const look = ACTIVITY_LOOKS[item.kind] || { icon: ActivityIcon, tone: "grey" };
              return (
                <li key={item.id} data-focus={item.id}>
                  <span className={`act-icon tone-${look.tone}`} aria-hidden="true">
                    {createElement(look.icon, { size: 17 })}
                  </span>
                  <div className="act-body">
                    <div className="act-line">
                      <strong>{item.user_name || "Unknown"}</strong>
                      <span className={`act-tag ${item.user_role}`}>{item.user_role === "rider" ? "Rider" : item.user_role === "customer" ? "Customer" : item.user_role}</span>
                      {item.by_admin && <span className="act-tag hokada">by HOKADA</span>}
                    </div>
                    <p>{item.summary}</p>
                  </div>
                  <div className="act-side">
                    <time>{orderTime(item.created_at)}</time>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {items.length >= 100 && !data?.done && (
        <button type="button" className="secondary-button admin-activity-more" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? "Loading…" : "Show older"}
        </button>
      )}
    </>
  );
}

function SectionHeader({ title, loading, onReload, children }) {
  return (
    <div className="admin-section-header">
      <h1>{title}</h1>
      {children}
      <button type="button" className="admin-icon-button" onClick={onReload} aria-label="Refresh">
        <RefreshCw size={18} className={loading ? "spinning" : ""} />
      </button>
    </div>
  );
}

// Errors and confirmations sit just above the tab bar, so they're seen
// right after tapping a button anywhere on the page. × hides one.
function Notice({ error, message }) {
  const text = error || message;
  const [hidden, setHidden] = useState(null);
  if (!text || hidden === text) return null;
  return (
    <p className={`admin-notice admin-notice-toast ${error ? "error" : ""}`} role={error ? "alert" : "status"}>
      <span>{text}</span>
      <button type="button" onClick={() => setHidden(text)} aria-label="Close message">
        ×
      </button>
    </p>
  );
}

/* ---------------------------------------------------------------- */

function Overview({ onOpen }) {
  const { data, error, loading, reload } = useAdminData("/api/admin/overview");

  useEffect(() => {
    const timer = setInterval(reload, 60000);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <section>
      <div className="admin-founder" aria-label="Founder">
        <span className="admin-founder-badge">★</span>
        <div>
          <small>Founder</small>
          <strong>Oladapo Hamzat</strong>
        </div>
      </div>
      <SectionHeader title="Today" loading={loading} onReload={reload} />
      <NotificationPrompt app="admin" apiRequest={customerApiRequest} />
      <Notice error={error} />

      {data && (
        <>
          {data.needsAttention > 0 && (
            <button type="button" className="admin-alert" onClick={() => onOpen("orders")}>
              <AlertTriangle size={20} />
              <span>
                <strong>
                  {data.needsAttention} order{data.needsAttention === 1 ? "" : "s"} need
                  {data.needsAttention === 1 ? "s" : ""} attention
                </strong>
                Tap to see them
              </span>
            </button>
          )}
          {data.ridersWaiting > 0 && (
            <button type="button" className="admin-alert info" onClick={() => onOpen("riders")}>
              <Bike size={20} />
              <span>
                <strong>
                  {data.ridersWaiting} rider{data.ridersWaiting === 1 ? "" : "s"} waiting for approval
                </strong>
                Tap to review
              </span>
            </button>
          )}

          <button type="button" className="admin-hero" onClick={() => onOpen("orders")}>
            <span className="admin-hero-top">
              <span>Orders today</span>
              <span className="admin-hero-date">
                {new Date().toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" })}
              </span>
            </span>
            <strong className="admin-hero-number">{data.ordersToday}</strong>
            <span className="admin-hero-bar" aria-hidden="true">
              <span
                style={{
                  width: `${data.ordersToday ? Math.round((data.deliveredToday / data.ordersToday) * 100) : 0}%`,
                }}
              />
            </span>
            <span className="admin-hero-row">
              <span>
                <b>{data.deliveredToday}</b> delivered
              </span>
              <span>
                <b>{data.activeOrders}</b> on the road now
              </span>
            </span>
          </button>

          <div className="admin-glance">
            <button type="button" onClick={() => onOpen("riders")}>
              <span className="admin-glance-icon tone-green">
                <Bike size={18} />
              </span>
              <strong>
                {data.ridersOnline}
                <small>/{data.ridersApproved}</small>
              </strong>
              <span>Riders online</span>
            </button>
            <button type="button" onClick={() => onOpen("customers")}>
              <span className="admin-glance-icon tone-blue">
                <Users size={18} />
              </span>
              <strong>{data.customers ?? "–"}</strong>
              <span>Customers</span>
            </button>
            <button type="button" onClick={() => onOpen("activity")}>
              <span className="admin-glance-icon tone-violet">
                <Eye size={18} />
              </span>
              <strong>{data.visitorsToday ?? "–"}</strong>
              <span>Visitors today</span>
            </button>
          </div>

          <h2 className="admin-subhead">Money today</h2>
          <div className="admin-money-list">
            <Stat icon={Banknote} tone="orange" label="Delivery fees" value={formatNaira(data.feesToday)} wide />
            <Stat icon={Receipt} tone="purple" label="Grocery service fees" value={formatNaira(data.serviceFeesToday || 0)} wide />
            <Stat icon={ShoppingBasket} tone="teal" label="Grocery money taken" value={formatNaira(data.groceriesToday)} wide />
            {data.discountsToday > 0 && (
              <Stat icon={Receipt} tone="blue" label="Discounts given (codes & rewards)" value={`−${formatNaira(data.discountsToday)}`} wide />
            )}
            {data.tipsToday > 0 && (
              <Stat icon={Banknote} tone="green" label="Tips to riders" value={formatNaira(data.tipsToday)} wide />
            )}
          </div>
          <p className="admin-footnote">
            Fees and grocery money count paid orders placed since midnight (Lagos time). Updates every
            minute.
          </p>
        </>
      )}
      <Announcements />
      <DailyCustomerEmail />
      <ScheduledMessages />
    </section>
  );
}

const AUDIENCES = [
  { id: "customers", label: "Customers" },
  { id: "riders", label: "Riders" },
  { id: "everyone", label: "Everyone" },
];

function Announcements() {
  const { data, setData, error, reload } = useAdminData("/api/admin/announcements");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: "", body: "", audience: "customers", days: 3, sendEmail: true });
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState({ error: "", message: "" });

  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));
  const now = Date.now();
  const list = data?.announcements || [];

  async function send(event) {
    event.preventDefault();
    const who = AUDIENCES.find((item) => item.id === form.audience)?.label.toLowerCase();
    if (!window.confirm(`Send "${form.title}" to all ${who}? They'll get a notification now${form.sendEmail ? " and an email" : ""}.`)) return;
    setSending(true);
    setNotice({ error: "", message: "" });
    try {
      const { announcement } = await customerApiRequest("/api/admin/announcements", {
        method: "POST",
        body: JSON.stringify({ ...form, days: Number(form.days) }),
      });
      setData((previous) => ({ announcements: [announcement, ...(previous?.announcements || [])] }));
      setForm({ title: "", body: "", audience: form.audience, days: 3, sendEmail: true });
      setOpen(false);
      setNotice({
        error: "",
        message: `Sent. ${announcement.pushed_count} phone${announcement.pushed_count === 1 ? "" : "s"} notified${
          announcement.ended_at ? " (notification only)" : "; it also shows in the app"
        }${announcement.emailed_count ? `; ${announcement.emailed_count} email${announcement.emailed_count === 1 ? "" : "s"} sent` : ""}.`,
      });
    } catch (sendError) {
      setNotice({ error: sendError.message, message: "" });
    } finally {
      setSending(false);
    }
  }

  async function end(item) {
    if (!window.confirm(`Stop showing "${item.title}" in the app?`)) return;
    try {
      await customerApiRequest(`/api/admin/announcements/${item.id}/end`, { method: "POST" });
      reload();
    } catch (endError) {
      setNotice({ error: endError.message, message: "" });
    }
  }

  return (
    <div className="admin-announcements">
      <div className="admin-section-header">
        <h2>
          <Megaphone size={18} /> Announcements
        </h2>
        {!open && (
          <button type="button" className="admin-add-button" onClick={() => setOpen(true)}>
            <Plus size={16} /> New
          </button>
        )}
      </div>
      <Notice error={error || notice.error} message={notice.message} />

      {open && (
        <form className="admin-card admin-add-form" onSubmit={send}>
          <label>
            Who gets it
            <select value={form.audience} onChange={update("audience")}>
              {AUDIENCES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input value={form.title} onChange={update("title")} maxLength={80} placeholder="e.g. Free delivery this weekend 🎉" required />
          </label>
          <label>
            Message
            <textarea
              value={form.body}
              onChange={update("body")}
              maxLength={500}
              rows={4}
              placeholder="e.g. Order any shopping errand this Saturday and Sunday and pay no delivery fee."
              required
            />
          </label>
          <label>
            Show in the app for
            <select value={form.days} onChange={update("days")}>
              <option value={0}>Don't show: notification only</option>
              {[1, 3, 7, 14, 30].map((days) => (
                <option key={days} value={days}>
                  {days} day{days === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>
          <label className="admin-check">
            <input
              type="checkbox"
              checked={form.sendEmail}
              onChange={(event) => setForm((previous) => ({ ...previous, sendEmail: event.target.checked }))}
            />{" "}
            Also send by email (everyone with a confirmed email)
          </label>
          <div className="admin-actions">
            <button type="submit" className="primary-button" disabled={sending}>
              {sending ? "Sending…" : "Send now"}
            </button>
            <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {list.length === 0 && !open && <p className="admin-empty">No announcements yet.</p>}
      <div className="admin-list">
        {list.slice(0, 6).map((item) => {
          const live = !item.ended_at && Date.parse(item.expires_at) > now;
          return (
            <article key={item.id} className="admin-card admin-announcement">
              <div className="admin-card-top">
                <strong>{item.title}</strong>
                <span className={`kyc-status ${live ? "verified" : ""}`}>
                  {live ? "Showing" : Date.parse(item.ended_at) - Date.parse(item.created_at) < 60000 ? "Notification only" : "Ended"}
                </span>
              </div>
              <p>{item.body}</p>
              <small>
                To {item.audience} · {whenLabel(item.created_at)} · {item.pushed_count} notified
                {live && ` · until ${whenLabel(item.expires_at)}`}
              </small>
              {live && (
                <div className="admin-actions">
                  <button type="button" className="secondary-button" onClick={() => end(item)}>
                    Stop showing
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

const WEEK_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SCHEDULE_TABS = [
  { id: "customers", label: "Customers" },
  { id: "riders", label: "Riders" },
  { id: "offline_riders", label: "Offline riders" },
];

function everyLabel(minutes) {
  return minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
}

// "Go online" reminders: how often and how many a day each offline rider gets one.
function OfflineReminders({ offline, choices, busy, onSave }) {
  const save = (changes) => onSave({ ...offline, ...changes });
  return (
    <div className="admin-card admin-offline-reminders">
      <div className="admin-card-top">
        <strong>Remind offline riders to go online</strong>
        <button
          type="button"
          className={`admin-schedule-switch ${offline.on ? "on" : ""}`}
          disabled={busy}
          onClick={() => {
            const text = offline.on
              ? "Stop the go-online reminders?"
              : `Start reminding offline riders every ${everyLabel(offline.everyMinutes)} (at most ${offline.maxPerDay} a day each)?`;
            if (window.confirm(text)) save({ on: !offline.on });
          }}
        >
          {offline.on ? <Pause size={15} /> : <Play size={15} />}
          {offline.on ? "Pause" : "Turn on"}
        </button>
      </div>
      <label>
        Remind each rider every
        <select value={offline.everyMinutes} disabled={busy} onChange={(event) => save({ everyMinutes: Number(event.target.value) })}>
          {choices.everyMinutes.map((minutes) => (
            <option key={minutes} value={minutes}>
              {everyLabel(minutes)}
              {minutes === 120 ? " (recommended)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        At most, per rider per day
        <select value={offline.maxPerDay} disabled={busy} onChange={(event) => save({ maxPerDay: Number(event.target.value) })}>
          {choices.maxPerDay.map((count) => (
            <option key={count} value={count}>
              {count} reminder{count === 1 ? "" : "s"}
              {count === 3 ? " (recommended)" : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="admin-footnote">
        {offline.on ? "On." : "Off."} Only 07:00–20:00. Riders who are online, or have the app open right now, are skipped. A
        new reminder replaces the last one on their phone. Notification only.
      </p>
    </div>
  );
}

function slotDaysLabel(days) {
  const sorted = [...days].sort();
  if (sorted.length === 7) return "Every day";
  if (sorted.join() === "1,2,3,4,5") return "Mon–Fri";
  if (sorted.join() === "0,6") return "Weekends";
  return sorted.map((day) => WEEK_DAYS[day]).join(", ");
}

// The next slot that will fire, in Lagos time (UTC+1), within a week.
function nextScheduledSend(slots, limits) {
  const shifted = new Date(Date.now() + 60 * 60 * 1000);
  const today = shifted.toISOString().slice(0, 10);
  const nowMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const sentToday = {};
  for (const slot of slots) if (slot.last_sent_on === today) sentToday[slot.audience] = (sentToday[slot.audience] || 0) + 1;
  let best = null;
  for (const slot of slots) {
    if (!slot.active) continue;
    const [hours, minutes] = slot.send_time.split(":").map(Number);
    const at = hours * 60 + minutes;
    for (let ahead = 0; ahead < 8; ahead += 1) {
      const day = (shifted.getUTCDay() + ahead) % 7;
      if (!slot.days.includes(day)) continue;
      if (ahead === 0 && (at < nowMinutes - 30 || slot.last_sent_on === today || (sentToday[slot.audience] || 0) >= limits[slot.audience])) continue;
      const score = ahead * 1440 + at;
      if (!best || score < best.score) best = { score, slot, ahead, day };
      break;
    }
  }
  return best;
}

// The daily email to every customer (server: sendDailyCustomerEmails).
function DailyCustomerEmail() {
  const { data, error, reload } = useAdminData("/api/admin/daily-email");
  const [notice, setNotice] = useState({ error: "", message: "" });
  const [busy, setBusy] = useState(false);

  async function switchOn(on) {
    const text = on
      ? "Send the daily email to every customer again, from 10:00 each day?"
      : "Stop the daily email to customers? Nothing more goes out until you turn it back on.";
    if (!window.confirm(text)) return;
    setBusy(true);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest("/api/admin/daily-email/switch", { method: "POST", body: JSON.stringify({ on }) });
      setNotice({ error: "", message: on ? "Daily email is on." : "Daily email is off." });
      await reload();
    } catch (switchError) {
      setNotice({ error: switchError.message, message: "" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-announcements admin-schedule">
      <div className="admin-section-header">
        <h2>
          <Mail size={18} /> Daily email to customers
        </h2>
        {data && (
          <button type="button" className={`admin-schedule-switch ${data.on ? "on" : ""}`} onClick={() => switchOn(!data.on)} disabled={busy}>
            {data.on ? <Pause size={15} /> : <Play size={15} />}
            {data.on ? "Stop" : "Turn on"}
          </button>
        )}
      </div>
      <Notice error={error || notice.error} message={notice.message} />
      {data && (
        <p className={`admin-schedule-status ${data.on && data.enabled ? "on" : ""}`}>
          {!data.enabled ? "Emails are off on the server." : data.on ? "On" : "Off"} · every day from {data.time} to all{" "}
          <b>{data.people}</b> customer{data.people === 1 ? "" : "s"} with a confirmed email, plus a notification to every customer phone with notifications on · emails sent today: <b>{data.sentToday}</b>
          {data.unsubscribed > 0 && <> · unsubscribed: <b>{data.unsubscribed}</b></>}
          {data.on && (
            <>
              <br />
              Next ({data.next.day}): “{data.next.subject}”
            </>
          )}
        </p>
      )}
    </div>
  );
}

function ScheduledMessages() {
  const { data, error, reload } = useAdminData("/api/admin/schedule");
  const [tab, setTab] = useState("customers");
  const [notice, setNotice] = useState({ error: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [newSlot, setNewSlot] = useState({ days: [1], time: "11:00" });
  const [draft, setDraft] = useState(null); // { id?, title, body }

  const messages = (data?.messages || []).filter((item) => item.audience === tab);
  const slots = (data?.slots || []).filter((item) => item.audience === tab);
  const limits = data?.limits || { customers: 1, riders: 3 };
  const next = data ? nextScheduledSend(data.slots || [], limits) : null;
  const nextMessage = (audience) =>
    (data?.messages || [])
      .filter((item) => item.audience === audience && item.active)
      .sort((a, b) => (a.last_sent_at ? Date.parse(a.last_sent_at) : 0) - (b.last_sent_at ? Date.parse(b.last_sent_at) : 0) || a.sort - b.sort)[0];
  const upcoming = nextMessage(tab);

  async function run(work, message = "") {
    setBusy(true);
    setNotice({ error: "", message: "" });
    try {
      await work();
      setNotice({ error: "", message });
      await reload();
    } catch (runError) {
      setNotice({ error: runError.message, message: "" });
    } finally {
      setBusy(false);
    }
  }

  function switchOn(on) {
    const text = on
      ? "Start sending these messages automatically at the set times?"
      : "Pause all automatic messages, including go-online reminders? Nothing will be sent until you turn them back on.";
    if (!window.confirm(text)) return;
    run(async () => {
      await customerApiRequest("/api/admin/schedule/switch", { method: "POST", body: JSON.stringify({ on }) });
    }, on ? "Automatic messages are on." : "Automatic messages are paused.");
  }

  function addSlot(event) {
    event.preventDefault();
    run(
      () =>
        customerApiRequest("/api/admin/schedule/slots", {
          method: "POST",
          body: JSON.stringify({ audience: tab, days: newSlot.days, time: newSlot.time }),
        }),
      "Send time added.",
    );
  }

  function saveDraft(event) {
    event.preventDefault();
    const body = JSON.stringify({ audience: tab, title: draft.title, body: draft.body });
    run(async () => {
      await customerApiRequest(draft.id ? `/api/admin/schedule/messages/${draft.id}` : "/api/admin/schedule/messages", {
        method: draft.id ? "PATCH" : "POST",
        body,
      });
      setDraft(null);
    }, "Message saved.");
  }

  const toggleDay = (day) =>
    setNewSlot((previous) => ({
      ...previous,
      days: previous.days.includes(day) ? previous.days.filter((item) => item !== day) : [...previous.days, day],
    }));

  return (
    <div className="admin-announcements admin-schedule">
      <div className="admin-section-header">
        <h2>
          <Clock size={18} /> Automatic messages
        </h2>
        {data && (
          <button
            type="button"
            className={`admin-schedule-switch ${data.on ? "on" : ""}`}
            onClick={() => switchOn(!data.on)}
            disabled={busy}
          >
            {data.on ? <Pause size={15} /> : <Play size={15} />}
            {data.on ? "Pause all" : "Turn on"}
          </button>
        )}
      </div>
      <Notice error={error || notice.error} message={notice.message} />
      {data && (
        <>
          <p className={`admin-schedule-status ${data.on ? "on" : ""}`}>
            {data.on ? "On" : "Off"} · Customers get at most {limits.customers} a day, riders {limits.riders} a day · only 07:00–20:00 · notification only, never shown in the app
            {data.on && next && (
              <>
                <br />
                Next: <b>{next.ahead === 0 ? "Today" : next.ahead === 1 ? "Tomorrow" : WEEK_DAYS[next.day]}</b> at{" "}
                <b>{next.slot.send_time.slice(0, 5)}</b> to {next.slot.audience}
                {nextMessage(next.slot.audience) && <> · “{nextMessage(next.slot.audience).title}”</>}
              </>
            )}
          </p>

          <div className="admin-chips" role="tablist">
            {SCHEDULE_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={tab === item.id ? "active" : ""}
                onClick={() => {
                  setTab(item.id);
                  setDraft(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "offline_riders" && data.offline && (
            <OfflineReminders
              offline={data.offline}
              choices={data.offlineChoices}
              busy={busy}
              onSave={(value) =>
                run(
                  () => customerApiRequest("/api/admin/schedule/offline", { method: "POST", body: JSON.stringify(value) }),
                  value.on ? "Go-online reminders saved." : "Go-online reminders are off.",
                )
              }
            />
          )}

          {tab !== "offline_riders" && (
            <>
          <h3 className="admin-subhead">Send times</h3>
          <ul className="admin-schedule-slots">
            {slots.map((slot) => (
              <li key={slot.id} className={slot.active ? "" : "paused"}>
                <strong>{slot.send_time.slice(0, 5)}</strong>
                <span>{slotDaysLabel(slot.days)}</span>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      customerApiRequest(`/api/admin/schedule/slots/${slot.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ active: !slot.active }),
                      }),
                    )
                  }
                >
                  {slot.active ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  className="admin-icon-button"
                  aria-label="Delete send time"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete the ${slot.send_time.slice(0, 5)} send time?`)) {
                      run(() => customerApiRequest(`/api/admin/schedule/slots/${slot.id}`, { method: "DELETE" }));
                    }
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
            {slots.length === 0 && <li className="admin-empty">No send times yet.</li>}
          </ul>
          <form className="admin-card admin-schedule-add" onSubmit={addSlot}>
            <div className="admin-chips admin-schedule-days">
              {WEEK_DAYS.map((label, day) => (
                <button key={label} type="button" className={newSlot.days.includes(day) ? "active" : ""} onClick={() => toggleDay(day)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="admin-actions">
              <input
                type="time"
                min="07:00"
                max="20:00"
                value={newSlot.time}
                onChange={(event) => setNewSlot((previous) => ({ ...previous, time: event.target.value }))}
                required
              />
              <button type="submit" className="primary-button" disabled={busy || newSlot.days.length === 0}>
                <Plus size={16} /> Add time
              </button>
            </div>
          </form>
            </>
          )}

          <div className="admin-section-header">
            <h3 className="admin-subhead">Messages ({messages.length})</h3>
            {!draft && (
              <button type="button" className="admin-add-button" onClick={() => setDraft({ title: "", body: "" })}>
                <Plus size={16} /> New
              </button>
            )}
          </div>
          {draft && (
            <form className="admin-card admin-add-form" onSubmit={saveDraft}>
              <label>
                Title
                <input
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Message
                <textarea
                  value={draft.body}
                  onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                  maxLength={500}
                  rows={3}
                  required
                />
              </label>
              <div className="admin-actions">
                <button type="submit" className="primary-button" disabled={busy}>
                  Save
                </button>
                <button type="button" className="secondary-button" onClick={() => setDraft(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="admin-list">
            {messages.map((item) => (
              <article key={item.id} className={`admin-card admin-announcement ${item.active ? "" : "paused"}`}>
                <div className="admin-card-top">
                  <strong>{item.title}</strong>
                  {upcoming?.id === item.id && <span className="kyc-status verified">Next</span>}
                  {!item.active && <span className="kyc-status">Paused</span>}
                </div>
                <p>{item.body}</p>
                <small>
                  {item.sent_count ? `Sent ${item.sent_count}× · last ${whenLabel(item.last_sent_at)}` : "Not sent yet"}
                </small>
                <div className="admin-actions">
                  <button type="button" className="secondary-button" onClick={() => setDraft({ id: item.id, title: item.title, body: item.body })}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        customerApiRequest(`/api/admin/schedule/messages/${item.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ active: !item.active }),
                        }),
                      )
                    }
                  >
                    {item.active ? "Skip it" : "Use it"}
                  </button>
                  <button
                    type="button"
                    className="admin-icon-button"
                    aria-label="Delete message"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Delete "${item.title}"?`)) {
                        run(() => customerApiRequest(`/api/admin/schedule/messages/${item.id}`, { method: "DELETE" }));
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, wide, onClick, icon, tone }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      className={`admin-stat ${wide ? "wide" : ""} ${onClick ? "clickable" : ""} ${tone ? `tone-${tone}` : ""}`}
      onClick={onClick}
    >
      {icon && <span className="admin-stat-icon">{createElement(icon, { size: 20 })}</span>}
      <span className="admin-stat-label">{label}</span>
      <strong>{value}</strong>
    </Tag>
  );
}

/* ---------------------------------------------------------------- */

function ConfirmEmailButton({ userId, onConfirmed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (!window.confirm("Confirm this email without the link? Only do this if you know the person.")) return;
    setBusy(true);
    setError("");
    try {
      await customerApiRequest(`/api/admin/users/${userId}/confirm-email`, { method: "POST" });
      onConfirmed();
    } catch (confirmError) {
      setError(confirmError.message);
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="secondary-button" disabled={busy} onClick={confirm}>
        {busy ? "Confirming…" : "Confirm email"}
      </button>
      <Notice error={error} />
    </>
  );
}

// Email a rider who hasn't finished signing up (sent by HOKADA, like the
// verification email). At most once every 12 hours per rider.
function RemindRiderButton({ rider, onSent }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const lastSent = rider.reminder_sent_at
    ? new Date(rider.reminder_sent_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  async function remind() {
    if (!window.confirm(`Email ${rider.full_name || "this rider"} a reminder to finish their sign-up?`)) return;
    setBusy(true);
    setError("");
    try {
      await customerApiRequest(`/api/admin/riders/${rider.id}/remind`, { method: "POST" });
      setSent(true);
      onSent?.();
    } catch (remindError) {
      setError(remindError.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="secondary-button" disabled={busy || sent} onClick={remind}>
        {busy ? "Sending…" : sent ? "Reminder sent ✓" : "Send reminder email"}
      </button>
      <p className="admin-footnote">
        {lastSent ? `Reminders sent: ${rider.reminder_count || 1} · last ${lastSent}. ` : ""}
        {(rider.reminder_count || 0) < 3
          ? "HOKADA emails them by itself 12 hours after sign-up, then every 24 hours (3 at most)."
          : "All 3 automatic reminders sent. Try calling or WhatsApp."}
      </p>
      <Notice error={error} />
    </>
  );
}

const CUSTOMER_FILTERS = [
  { id: "all", label: "All" },
  { id: "online", label: "Online" },
  { id: "ordered", label: "Ordered" },
  { id: "new", label: "New this week" },
  { id: "unconfirmed", label: "Email not confirmed" },
];

// Which cards are open (tap a short card to see everything).
// "#/riders/<id>", "#/money/banks/rider-<id>", "#/activity/changes/12":
// the last part of a notification's link is the exact thing it was about.
function focusFromHash() {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const last = decodeURIComponent(parts[parts.length - 1]);
  return ["banks", "changes"].includes(last) ? null : last;
}

function useHashFocus() {
  const [focus, setFocus] = useState(focusFromHash);
  useEffect(() => {
    const onHashChange = () => setFocus(focusFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  return focus;
}

// Once the list has loaded, scroll to the row marked data-focus="<id>" and
// outline it in orange, so the admin lands on exactly what happened.
function FocusFinder() {
  const focus = useHashFocus();
  useEffect(() => {
    document.querySelectorAll("[data-focused]").forEach((element) => element.removeAttribute("data-focused"));
    if (!focus) return undefined;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      const element = document.querySelector(`[data-focus="${CSS.escape(focus)}"]`);
      if (element) {
        clearInterval(timer);
        element.setAttribute("data-focused", "");
        element.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (tries > 80) {
        clearInterval(timer);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [focus]);
  return null;
}

function useOpenCards(focus = null) {
  const [open, setOpen] = useState(() => new Set(focus ? [focus] : []));
  // A notification about this person opens their card.
  useEffect(() => {
    if (focus) setOpen((previous) => (previous.has(focus) ? previous : new Set(previous).add(focus)));
  }, [focus]);
  const toggle = (id) =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return [open, toggle];
}

// Tiny icons for the short card: app or browser, notifications on or off.
function UsageIcons({ usage }) {
  if (!usage) return null;
  return (
    <span className="admin-summary-icons" aria-label="How they use HOKADA">
      <span
        className={`usage-icon ${usage.mode === "app" ? "on" : "off"}`}
        title={usage.mode === "app" ? "Uses the app" : usage.mode === "browser" ? "Uses the browser" : "Not seen yet"}
      >
        {usage.mode === "browser" ? <Globe size={14} /> : <Smartphone size={14} />}
      </span>
      <span
        className={`usage-icon ${usage.notifications ? "on" : "warn"}`}
        title={usage.notifications ? "Notifications on" : "Notifications off"}
      >
        {usage.notifications ? <Bell size={14} /> : <BellOff size={14} />}
      </span>
    </span>
  );
}

// How someone uses HOKADA: installed app or browser, notifications, Face ID, last seen.
function UsageChips({ usage }) {
  if (!usage) return null;
  const mode =
    usage.mode === "app"
      ? { label: "App", icon: Smartphone, tone: "mode-app" }
      : usage.mode === "browser"
        ? { label: usage.usedApp ? "Browser (has app)" : "Browser", icon: Globe, tone: "mode-web" }
        : { label: "Not seen yet", icon: null, tone: "mode-none" };
  return (
    <div className="usage-chips">
      <span className={`act-tag icon-tag ${mode.tone}`}>
        {mode.icon && createElement(mode.icon, { size: 13, "aria-hidden": true })} {mode.label}
      </span>
      <span className={`act-tag icon-tag ${usage.notifications ? "mode-app" : "mode-off"}`}>
        {usage.notifications ? <Bell size={13} /> : <BellOff size={13} />}{" "}
        {usage.notifications ? "Notifications on" : "Notifications off"}
      </span>
      {usage.faceId && (
        <span className="act-tag icon-tag mode-app">
          <ScanFace size={13} /> Face ID on
        </span>
      )}
      {usage.lastSeen && (
        <small>
          Last seen {whenLabel(usage.lastSeen)} · {usage.device}
          {usage.browser ? ` · ${usage.browser}` : ""}
        </small>
      )}
    </div>
  );
}

const TOPUP_STATUS = { pending: "Waiting", credited: "Added", refunding: "Sending back", refunded: "Sent back", refund_failed: "Refund failed", abandoned: "Not paid" };

function CopyText({ value }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="admin-copy"
      onClick={async () => {
        await navigator.clipboard?.writeText(value).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      <b>{value}</b> <small>{copied ? "Copied ✓" : "Copy"}</small>
    </button>
  );
}

function BankFact({ title, bank }) {
  return (
    <div>
      <dt>{title}</dt>
      <dd>
        {bank ? (
          <span className="admin-bank-fact">
            <strong>{bank.accountName}</strong>
            <span>{bank.bankName}</span>
            <CopyText value={bank.accountNumber} />
            {!bank.nameMatches && <span className="admin-warning-text">⚠️ Name doesn’t match their profile</span>}
          </span>
        ) : (
          "Not added"
        )}
      </dd>
    </div>
  );
}

// When a rider last had the app open.
function seenText(value) {
  const at = value ? Date.parse(value) : 0;
  if (!at) return "not seen yet";
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 2) return "in the app now";
  if (minutes < 60) return `seen ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `seen ${hours}h ago` : `seen ${Math.round(hours / 24)}d ago`;
}

// Send one customer or rider a notification from HOKADA. It pops up on
// their phone if notifications are on, and stays in their app's bell.
function MessagePerson({ userId, role, name }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ error: "", message: "" });
  const first = String(name || "").trim().split(/\s+/)[0] || (role === "rider" ? "the rider" : "the customer");

  async function send(event) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setResult({ error: "", message: "" });
    try {
      const { devices, emailed } = await customerApiRequest(`/api/admin/users/${userId}/message`, {
        method: "POST",
        body: JSON.stringify({ role, body: text }),
      });
      setText("");
      setOpen(false);
      setResult({
        error: "",
        message: `${
          devices > 0
            ? `✓ Sent to ${first}. It popped up on ${devices === 1 ? "their phone" : `${devices} of their devices`}.`
            : `✓ Saved in ${first}'s app (the bell). Their notifications are off, so it won't pop up.`
        } ${emailed ? "Also sent to their email." : "Not emailed (no confirmed email): call or WhatsApp them too."}`,
      });
    } catch (sendError) {
      setResult({ error: sendError.message, message: "" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-message-person">
      {open ? (
        <form onSubmit={send}>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={400}
            rows={3}
            placeholder={`Message to ${first}, e.g. Sorry no rider was free yesterday. A rider is ready now, book again!`}
            autoFocus
          />
          <div className="admin-message-actions">
            <button type="button" className="secondary-button" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={busy || !text.trim()}>
              <Send size={15} /> {busy ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="secondary-button admin-message-open" onClick={() => setOpen(true)}>
          <Send size={15} /> Send {first} a notification
        </button>
      )}
      <Notice error={result.error} message={result.message} />
    </div>
  );
}

// An order nobody has taken yet: the riders HOKADA can phone, the ones
// with the app open first.
function RidersToCall() {
  const { data, loading } = useAdminData("/api/admin/riders");
  const riders = (data?.riders || [])
    .filter((rider) => rider.approval_status === "approved")
    .sort(
      (a, b) =>
        Number(b.is_online) - Number(a.is_online) ||
        (Date.parse(b.last_seen_at || 0) || 0) - (Date.parse(a.last_seen_at || 0) || 0)
    )
    .slice(0, 6);
  return (
    <div className="admin-call-riders">
      <p>
        <strong>No rider yet.</strong> Call one before the order closes:
      </p>
      {loading && riders.length === 0 && <small>Loading riders…</small>}
      {!loading && riders.length === 0 && <small>No approved riders yet.</small>}
      <ul>
        {riders.map((rider) => (
          <li key={rider.id}>
            <span>
              <strong>{rider.full_name || "Rider"}</strong>
              <small className={rider.is_online ? "is-online" : ""}>
                {rider.is_online ? "● Online" : "Offline"} · {seenText(rider.last_seen_at)}
              </small>
            </span>
            {rider.phone ? (
              <a href={`tel:${rider.phone}`} className="admin-call">
                <Phone size={13} /> Call
              </a>
            ) : (
              <small>No phone</small>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Full details of a customer or rider, loaded when their card is opened.
function PersonDetails({ userId, role }) {
  const { data, error, loading } = useAdminData(`/api/admin/people/${userId}/details`);
  if (loading && !data) return <HokadaLoader compact message="Loading details…" />;
  if (error) return <Notice error={error} />;
  if (!data) return null;
  const { account, profile, customerBank, rider, kyc, wallet, orders, addresses } = data;
  return (
    <div className="admin-person">
      <h4>Account</h4>
      <dl className="admin-facts">
        <div><dt>Full name</dt><dd>{profile.fullName || "—"}{profile.nameLockedAt ? " 🔒" : ""}</dd></div>
        {account.signUpName && account.signUpName !== profile.fullName && (
          <div><dt>Sign-up name</dt><dd>{account.signUpName}</dd></div>
        )}
        <div><dt>Email</dt><dd>{account.email || "—"} {account.emailConfirmed ? "✓" : "(not confirmed)"}</dd></div>
        <div><dt>Phone</dt><dd>{profile.phone || "Not given"}</dd></div>
        <div><dt>Signs in with</dt><dd>{account.signInMethods.join(", ") || "email"}</dd></div>
        <div><dt>Joined</dt><dd>{whenLabel(account.createdAt)}</dd></div>
        <div><dt>Last signed in</dt><dd>{account.lastSignInAt ? whenLabel(account.lastSignInAt) : "Never"}</dd></div>
        {profile.referralCode && <div><dt>Invite code</dt><dd>{profile.referralCode}</dd></div>}
      </dl>

      <h4>Bank account</h4>
      <dl className="admin-facts">
        {role !== "rider" && <BankFact title="For Hokada Change" bank={customerBank} />}
        {rider && <BankFact title="For rider pay" bank={rider.bank} />}
      </dl>

      {rider && (
        <>
          <h4>Vehicle</h4>
          <dl className="admin-facts">
            <div><dt>Type</dt><dd>{rider.vehicleType || "—"}</dd></div>
            <div><dt>Model</dt><dd>{rider.bikeModel || "—"}</dd></div>
            <div><dt>Plate</dt><dd>{rider.plateNumber || "—"}</dd></div>
          </dl>
        </>
      )}

      {kyc && (
        <>
          <h4>ID form ({kyc.status})</h4>
          <dl className="admin-facts">
            <div><dt>Legal name</dt><dd>{kyc.legalName || "—"}</dd></div>
            <div><dt>Date of birth</dt><dd>{kyc.dateOfBirth || "—"}</dd></div>
            <div><dt>Phone</dt><dd>{kyc.phone || "—"}</dd></div>
            <div><dt>Home address</dt><dd>{kyc.homeAddress || "—"}</dd></div>
            <div><dt>NIN</dt><dd>{kyc.ninLast4 ? `••••••• ${kyc.ninLast4} (full in Verification)` : "—"}</dd></div>
            {kyc.licenceNumber && <div><dt>Licence</dt><dd>{kyc.licenceNumber}</dd></div>}
            {kyc.guarantor && (
              <div><dt>Guarantor</dt><dd>{kyc.guarantor.name} ({kyc.guarantor.relationship}) · {kyc.guarantor.phone}<br />{kyc.guarantor.address}</dd></div>
            )}
            {kyc.emergency && <div><dt>Emergency</dt><dd>{kyc.emergency.name} · {kyc.emergency.phone}</dd></div>}
          </dl>
        </>
      )}

      <h4>Orders & money</h4>
      <dl className="admin-facts">
        <div>
          <dt>Orders</dt>
          <dd>{orders.count} total · {orders.paid} paid · {orders.delivered} delivered · {orders.cancelled} cancelled</dd>
        </div>
        <div><dt>Spent</dt><dd>{formatNaira(orders.spentKobo / 100)}</dd></div>
        <div><dt>Hokada Change</dt><dd>{formatNaira(wallet.balanceKobo / 100)}</dd></div>
        {wallet.topups.length > 0 && (
          <div>
            <dt>Money added</dt>
            <dd>
              {wallet.topups.map((topup) => (
                <span key={topup.created_at} className="admin-person-line">
                  {formatNaira(topup.amount_kobo / 100)} · {TOPUP_STATUS[topup.status] || topup.status}
                  {topup.sender_name ? ` · from ${topup.sender_name}${topup.sender_bank ? ` (${topup.sender_bank})` : ""}` : ""} · {whenLabel(topup.created_at)}
                </span>
              ))}
            </dd>
          </div>
        )}
        {wallet.withdrawals.length > 0 && (
          <div>
            <dt>Withdrawals</dt>
            <dd>
              {wallet.withdrawals.map((entry) => (
                <span key={entry.created_at} className="admin-person-line">
                  {formatNaira(entry.amount_kobo / 100)} · {entry.status} · {entry.bank_name} ····{String(entry.account_number).slice(-4)} · {whenLabel(entry.created_at)}
                </span>
              ))}
            </dd>
          </div>
        )}
        {orders.recent.length > 0 && (
          <div>
            <dt>Latest orders</dt>
            <dd>
              {orders.recent.map((order) => (
                <span key={order.id} className="admin-person-line">
                  #{order.id.slice(0, 8).toUpperCase()} · {order.kind === "errand" ? "Shopping" : "Parcel"} · {order.status}
                  {order.paid ? " · paid" : ""} · {whenLabel(order.createdAt)}
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>

      {addresses.length > 0 && (
        <>
          <h4>Addresses used</h4>
          <ul className="admin-person-addresses">
            {addresses.map((place) => (
              <li key={place.address}>
                <MapPin size={14} /> {place.address} <small>· {place.times}×</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Customers() {
  const { data, setData, error, loading, reload } = useAdminData("/api/admin/customers");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [openCards, toggleCard] = useOpenCards(useHashFocus());

  // Who's online changes by the minute: look again every minute while open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const totals = data?.totals;
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const search = query.trim().toLowerCase();
  const list = (data?.customers || []).filter((customer) => {
    if (filter === "online" && !customer.online) return false;
    if (filter === "ordered" && customer.orders === 0) return false;
    if (filter === "new" && Date.parse(customer.createdAt) < weekAgo) return false;
    if (filter === "unconfirmed" && customer.emailConfirmed) return false;
    // Until they confirm their email they only show under "Waiting for email check".
    if (filter !== "unconfirmed" && !customer.emailConfirmed) return false;
    if (!search) return true;
    return [customer.name, customer.email, customer.phone]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(search));
  });

  function markConfirmed(id) {
    setData((previous) => ({
      totals: { ...previous.totals, customers: previous.totals.customers + 1, unconfirmed: Math.max(0, previous.totals.unconfirmed - 1) },
      customers: previous.customers.map((item) => (item.id === id ? { ...item, emailConfirmed: true } : item)),
    }));
  }

  return (
    <section>
      <SectionHeader title="Customers" loading={loading} onReload={reload} />
      <Notice error={error} />

      <div className="admin-search">
        <Search size={17} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name, phone or email"
          aria-label="Search customers"
        />
      </div>
      <div className="admin-chips act-filters" role="tablist">
        {CUSTOMER_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? "active" : ""}
            onClick={() => setFilter(item.id)}
          >
            {item.label}{" "}
            {totals && <span>{{ all: totals.customers, online: totals.online ?? 0, ordered: totals.ordered, new: totals.newThisWeek, unconfirmed: totals.unconfirmed }[item.id] ?? ""}</span>}
          </button>
        ))}
      </div>

      {loading && list.length === 0 && <HokadaLoader compact message="Loading customers…" />}
      {!loading && list.length === 0 && <p className="admin-empty">No customers match.</p>}

      <div className="admin-list">
        {list.map((customer) => (
          <article key={customer.id} data-focus={customer.id} className={`admin-card admin-card-short${openCards.has(customer.id) ? " is-open" : ""}`}>
            <button
              type="button"
              className="admin-card-summary"
              onClick={() => toggleCard(customer.id)}
              aria-expanded={openCards.has(customer.id)}
            >
              <span className="admin-summary-main">
                <strong className="admin-rider-name">
                  {customer.online && <span className="customer-online-dot" title="Online now" aria-label="Online now" />}
                  {customer.name || "No name"}
                  {customer.isAdmin && <span className="admin-online">Admin</span>}
                </strong>
                <small>
                  {customer.phone || customer.email || "No contact"} ·{" "}
                  {customer.orders === 0 ? "no orders" : `${customer.orders} order${customer.orders === 1 ? "" : "s"}`}
                </small>
              </span>
              <span className="admin-summary-side">
                <span className={`kyc-status ${customer.emailConfirmed ? "verified" : "submitted"}`}>
                  {customer.emailConfirmed ? "Confirmed" : "Not confirmed"}
                </span>
                <UsageIcons usage={customer.usage} />
              </span>
              <ChevronDown size={18} className="admin-summary-chevron" aria-hidden="true" />
            </button>
            {openCards.has(customer.id) && (
            <>
            <UsageChips usage={customer.usage} />
            <MessagePerson userId={customer.id} role="customer" name={customer.name} />
            <dl className="admin-facts">
              <div>
                <dt>Phone</dt>
                <dd className="admin-contact">
                  {customer.phone ? (
                    <>
                      <a href={`tel:${customer.phone}`} className="admin-call">
                        <Phone size={13} /> {customer.phone}
                      </a>
                      {customer.whatsApp && (
                        <a
                          href={`https://wa.me/${customer.whatsApp}`}
                          target="_blank"
                          rel="noreferrer"
                          className="admin-whatsapp"
                          aria-label={`WhatsApp ${customer.name || "customer"}`}
                        >
                          <WhatsAppIcon size={18} />
                        </a>
                      )}
                    </>
                  ) : (
                    "Not given"
                  )}
                </dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{customer.email || "—"}</dd>
              </div>
              <div>
                <dt>Orders</dt>
                <dd>
                  {customer.orders === 0
                    ? "No orders yet"
                    : `${customer.orders} (${customer.paidOrders} paid) · last ${whenLabel(customer.lastOrderAt)}`}
                </dd>
              </div>
              {customer.walletKobo > 0 && (
                <div>
                  <dt>Wallet</dt>
                  <dd>{formatNaira(customer.walletKobo / 100)}</dd>
                </div>
              )}
              <div>
                <dt>Joined</dt>
                <dd>{whenLabel(customer.createdAt)}</dd>
              </div>
            </dl>
            <PersonDetails userId={customer.id} role="customer" />
            {!customer.emailConfirmed && (
              <div className="admin-actions">
                <ConfirmEmailButton userId={customer.id} onConfirmed={() => markConfirmed(customer.id)} />
              </div>
            )}
            </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */

// "#/orders/<id>" (from a notification): the order it was about.
function orderFromHash() {
  const match = window.location.hash.match(/^#\/?orders\/([0-9a-f-]{36})$/i);
  return match ? match[1] : null;
}

function Orders() {
  const [focusId, setFocusId] = useState(orderFromHash);
  const [filter, setFilter] = useState(() => (orderFromHash() ? "all" : "attention"));
  useEffect(() => {
    const onHashChange = () => {
      const id = orderFromHash();
      if (!id) return;
      setFocusId(id);
      setFilter("all");
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const { data, error, loading, reload } = useAdminData(`/api/admin/deliveries?filter=${filter}`);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });

  async function recordFloat(delivery) {
    const answer = window.prompt(
      `How much grocery money did you send to ${delivery.rider_name || "the rider"}? (₦)`,
      String(Math.round(Number(delivery.goods_budget) || 0))
    );
    if (answer === null) return;
    const amount = Number(String(answer).replace(/[₦,\s]/g, ""));
    if (!Number.isInteger(amount) || amount < 1) {
      setNotice({ error: "Enter the amount in whole naira, e.g. 25000.", message: "" });
      return;
    }
    setBusy(`${delivery.id}:float`);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest(`/api/admin/deliveries/${delivery.id}/float`, {
        method: "POST",
        body: JSON.stringify({ amount }),
      });
      setNotice({ error: "", message: `Recorded ${formatNaira(amount)} sent to ${delivery.rider_name || "the rider"}. They've been told.` });
      await reload();
    } catch (floatError) {
      setNotice({ error: floatError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  async function act(delivery, action) {
    if (
      action === "mark-delivered" &&
      !window.confirm(
        `Mark order ${shortId(delivery.id)} as delivered without the delivery code? Only do this if you've confirmed with the receiver (e.g. by phone) that they have it.`
      )
    ) {
      return;
    }
    if (
      action === "cancel" &&
      !window.confirm(
        `Cancel order ${shortId(delivery.id)}?` +
          (delivery.payment_status === "paid" ? " The customer will be refunded in full." : "") +
          (delivery.payment_status === "pending"
            ? " The customer never finished paying. HOKADA checks with Paystack first and won't cancel if the money came in."
            : "")
      )
    ) {
      return;
    }
    setBusy(`${delivery.id}:${action}`);
    setNotice({ error: "", message: "" });
    try {
      const result = await customerApiRequest(`/api/admin/deliveries/${delivery.id}/${action}`, {
        method: "POST",
      });
      const message =
        action === "check-payment"
          ? result.message || `Payment is now: ${PAYMENT_LABELS[result.paymentStatus] || result.paymentStatus}.`
          : action === "retry-refund"
            ? `Refund ${result.refundStatus}.`
            : action === "mark-delivered"
              ? `Order ${shortId(delivery.id)} marked delivered. The customer and rider were told.`
            : `Order ${shortId(delivery.id)} cancelled${result.refundStatus ? `, refund ${result.refundStatus}` : ""}.`;
      setNotice({ error: "", message });
      await reload();
    } catch (actionError) {
      setNotice({ error: actionError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  const deliveries = data?.deliveries || [];

  return (
    <section>
      <SectionHeader title="Orders" loading={loading} onReload={reload} />
      <div className="admin-chips" role="tablist">
        {ORDER_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={filter === item.id ? "active" : ""}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <Notice error={error || notice.error} message={notice.message} />

      {loading && deliveries.length === 0 && <HokadaLoader compact message="Loading orders…" />}
      {!loading && deliveries.length === 0 && !error && (
        <p className="admin-empty">
          {filter === "attention" ? "Nothing needs your attention. 🎉" : "No orders here."}
        </p>
      )}

      {focusId && !loading && deliveries.length > 0 && !deliveries.some((d) => d.id === focusId) && (
        <p className="admin-empty">Order {shortId(focusId)} isn't in the recent list. It may be older.</p>
      )}

      <div className="admin-list">
        {deliveries.map((delivery) => (
          <OrderRow
            key={delivery.id}
            delivery={delivery}
            busy={busy}
            onAct={act}
            onFloat={recordFloat}
            focused={delivery.id === focusId}
          />
        ))}
      </div>
    </section>
  );
}

function OrderRow({ delivery, busy, onAct, onFloat, focused = false }) {
  const rowRef = useRef(null);
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focused]);
  const status = describeOrder(delivery);
  const errand = delivery.delivery_kind === "errand";
  const isBusy = (action) => busy === `${delivery.id}:${action}`;
  // The rider is at the door but the receiver can't give the code: HOKADA can confirm it.
  const canMarkDelivered = delivery.status === "arrived_at_dropoff" && delivery.payment_status === "paid";
  const canCancel =
    delivery.status !== "cancelled" &&
    delivery.status !== "delivered" &&
    (delivery.payment_status === "unpaid" ||
      // Checkout started but never finished: the server asks Paystack first.
      (delivery.payment_status === "pending" && ["awaiting_payment", "searching", "pending"].includes(delivery.status) && !delivery.rider_id) ||
      (errand && delivery.payment_status === "paid" && delivery.status === "searching" && !delivery.rider_id));

  return (
    <article className={`admin-card${focused ? " is-focused" : ""}`} ref={rowRef}>
      <div className="admin-card-top">
        <span className="admin-kind">
          {errand ? <ShoppingBasket size={15} /> : "📦"} {errand ? "Shopping" : "Parcel"} ·{" "}
          {shortId(delivery.id)}
        </span>
        <span className={`admin-pill tone-${status.tone}`}>{status.label}</span>
      </div>

      {delivery.attention && (
        <p className="admin-attention">
          <AlertTriangle size={15} /> {delivery.attention}
        </p>
      )}

      <dl className="admin-facts with-icons">
        <div>
          <dt title="Customer">
            <UserRound size={16} aria-hidden="true" />
            <span className="sr-only">Customer</span>
          </dt>
          <dd>
            {delivery.customer_full_name || "Unknown"}
            {delivery.customer_phone && (
              <a href={`tel:${delivery.customer_phone}`} className="admin-call">
                <Phone size={13} /> {delivery.customer_phone}
              </a>
            )}
          </dd>
        </div>
        <div>
          <dt title="Rider">
            <Bike size={16} aria-hidden="true" />
            <span className="sr-only">Rider</span>
          </dt>
          <dd>
            {delivery.rider_name || "Not assigned"}
            {delivery.rider_phone && (
              <a href={`tel:${delivery.rider_phone}`} className="admin-call">
                <Phone size={13} /> {delivery.rider_phone}
              </a>
            )}
          </dd>
        </div>
        {errand && delivery.rider_id && (
          <div>
            <dt title="Grocery money">
            <ShoppingBasket size={16} aria-hidden="true" />
            <span className="sr-only">Grocery money</span>
          </dt>
            <dd>
              {delivery.float_sent != null
                ? `${formatNaira(delivery.float_sent)} sent`
                : delivery.goods_spent != null
                  ? "None sent (rider paid)"
                  : "Not sent yet"}
              {delivery.goods_spent != null && ` · receipt ${formatNaira(delivery.goods_spent)}`}
            </dd>
          </div>
        )}
        <div>
          <dt title="From">
            <MapPin size={16} aria-hidden="true" />
            <span className="sr-only">From</span>
          </dt>
          <dd>
            {errandStops(delivery)
              ? errandStops(delivery).map((stop, index) => (
                  <div key={stop.name}>
                    {index + 1}. {stop.name} — {stop.address}
                    {stop.receiptPath ? ` · receipt ${formatNaira(stop.spent)}` : stop.skipped ? " · nothing found" : ""}
                  </div>
                ))
              : delivery.pickup_address}
          </dd>
        </div>
        <div>
          <dt title="To">
            <Flag size={16} aria-hidden="true" />
            <span className="sr-only">To</span>
          </dt>
          <dd>{delivery.dropoff_address}</dd>
        </div>
        <div>
          <dt title="Amount">
            <Banknote size={16} aria-hidden="true" />
            <span className="sr-only">Amount</span>
          </dt>
          <dd>
            {formatNaira(orderTotal(delivery))} ·{" "}
            <span className={delivery.payment_status === "paid" ? "admin-paid" : "admin-unpaid"}>
              {PAYMENT_LABELS[delivery.payment_status] || delivery.payment_status}
            </span>
            {delivery.refund_status && delivery.refund_status !== "none" && ` · Refund ${delivery.refund_status}`}
          </dd>
        </div>
        {Number(delivery.wallet_paid_kobo) > 0 && (
          <div>
            <dt title="Hokada Change">
            <Wallet size={16} aria-hidden="true" />
            <span className="sr-only">Hokada Change</span>
          </dt>
            <dd>{formatNaira(Number(delivery.wallet_paid_kobo) / 100)} paid from wallet</dd>
          </div>
        )}
        {delivery.scheduled_start && (
          <div>
            <dt title="Scheduled">
            <CalendarClock size={16} aria-hidden="true" />
            <span className="sr-only">Scheduled</span>
          </dt>
            <dd>{describeSchedule(delivery.delivery_type, delivery.scheduled_start, delivery.scheduled_end)}</dd>
          </div>
        )}
        <div>
          <dt title="Placed">
            <Clock size={16} aria-hidden="true" />
            <span className="sr-only">Placed</span>
          </dt>
          <dd>{whenLabel(delivery.created_at)}</dd>
        </div>
      </dl>

      {delivery.status === "searching" && !delivery.rider_id && <RidersToCall />}

      {delivery.needs_grocery_money && (
        <div className="admin-float">
          <p>
            Send <strong>{formatNaira(delivery.goods_budget)}</strong> to the rider so they can shop:
          </p>
          {delivery.rider_bank ? (
            <BankDetails bank={delivery.rider_bank} />
          ) : (
            <p className="admin-float-missing">
              The rider hasn’t added bank details. Call them to get their account number.
            </p>
          )}
          <button
            type="button"
            className="primary-button full-width"
            disabled={!!busy}
            onClick={() => onFloat(delivery)}
          >
            {isBusy("float") ? "Saving…" : "I’ve sent it, record grocery money"}
          </button>
        </div>
      )}

      {(delivery.payment_status === "pending" ||
        ["failed", "pending"].includes(delivery.refund_status) ||
        canMarkDelivered ||
        canCancel) && (
        <div className="admin-actions">
          {canMarkDelivered && (
            <button type="button" className="primary-button" disabled={!!busy} onClick={() => onAct(delivery, "mark-delivered")}>
              {isBusy("mark-delivered") ? "Saving…" : "Mark delivered"}
            </button>
          )}
          {delivery.payment_status === "pending" && (
            <button type="button" className="secondary-button" disabled={!!busy} onClick={() => onAct(delivery, "check-payment")}>
              {isBusy("check-payment") ? "Checking…" : "Check with Paystack"}
            </button>
          )}
          {["failed", "pending"].includes(delivery.refund_status) && (
            <button type="button" className="secondary-button" disabled={!!busy} onClick={() => onAct(delivery, "retry-refund")}>
              {isBusy("retry-refund") ? "Retrying…" : "Retry refund"}
            </button>
          )}
          {canCancel && (
            <button type="button" className="secondary-button danger" disabled={!!busy} onClick={() => onAct(delivery, "cancel")}>
              {isBusy("cancel") ? "Cancelling…" : "Cancel order"}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/* ---------------------------------------------------------------- */

const RIDER_GROUPS = [
  { id: "pending", label: "Ready for you to check" },
  { id: "signing_up", label: "Still signing up" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

const KYC_LABELS = {
  incomplete: "ID not sent",
  submitted: "ID to check",
  verified: "Full check ✓",
  rejected: "ID sent back",
};

// Pending riders who haven't sent (or re-sent) their details aren't ready to
// approve yet, so they're listed apart. With checks off, everyone pending is ready.
function riderGroup(rider, checkLevel) {
  if (rider.approval_status !== "pending") return rider.approval_status;
  if (checkLevel === "off") return "pending";
  return rider.kyc_status === "incomplete" || rider.kyc_status === "rejected" ? "signing_up" : "pending";
}

function signUpNote(rider) {
  if (rider.kyc_status === "rejected") {
    return "⏳ Sign-up in progress: you sent their details back. Waiting for them to fix and resend them.";
  }
  const steps = [];
  if (rider.email && !rider.email_confirmed) steps.push("confirm their email");
  steps.push("fill in and send their details form (phone, photo, vehicle, address)");
  return `⏳ Sign-up in progress: they still need to ${steps.join(", ")}. You can approve or reject once they send it.`;
}

function KycRow({ label, children }) {
  if (!children) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function CallLink({ phone }) {
  if (!phone) return null;
  return (
    <a href={`tel:${phone}`} className="admin-call">
      <Phone size={13} /> {phone}
    </a>
  );
}

const PART_OF_DAY = { morning: "mostly mornings", afternoon: "mostly afternoons", evening: "mostly evenings", night: "mostly at night" };
const mapsLink = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
function hoursLabel(minutes) {
  if (minutes < 60) return `about ${Math.max(minutes, 4)} min`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

// "Sun 21 Dec, 2:10 pm – 4:05 pm" in Lagos time.
function stayTimeLabel(start, end) {
  const zone = { timeZone: "Africa/Lagos" };
  const day = new Date(start).toLocaleDateString("en-GB", { ...zone, weekday: "short", day: "numeric", month: "short" });
  const time = (value) =>
    new Date(value).toLocaleTimeString("en-US", { ...zone, hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${day}, ${time(start)} – ${time(end)}`;
}

// Where a rider has been while online or on a job (last 90 days).
function RiderLocations({ rider }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    customerApiRequest(`/api/admin/riders/${rider.id}/locations`)
      .then((result) => active && setData(result))
      .catch((error) => active && setLoadError(error.message));
    return () => {
      active = false;
    };
  }, [rider.id]);

  if (loadError) return <Notice error={loadError} />;
  if (!data) return <p className="rider-locations-muted">Loading locations…</p>;
  return (
    <div className="rider-locations">
      <p className="rider-locations-muted">
        Recorded only while {rider.full_name || "this rider"} is online or on a job, kept {data.keepDays} days. Each look is saved in Activity.
      </p>
      {!data.last ? (
        <p className="rider-locations-muted">No locations yet. They appear once the rider goes online with location turned on.</p>
      ) : (
        <>
          <a className="rider-location-last" href={mapsLink(data.last.lat, data.last.lng)} target="_blank" rel="noopener noreferrer">
            <MapPin size={16} />
            <span>
              <strong>Last seen {whenLabel(data.last.at)}</strong>
              <small>{data.last.onJob ? "On a job" : "Online"} · Open in Google Maps</small>
            </span>
          </a>
          <h4>Places they stayed 1 hour or more</h4>
          {!data.stayPlaces?.length ? (
            <p className="rider-locations-muted">None yet. A place shows here once the rider stays in one spot for an hour or more.</p>
          ) : (
            <ol className="rider-location-places">
              {data.stayPlaces.map((place, index) => (
                <li key={`stay-${place.lat},${place.lng}`}>
                  <a href={mapsLink(place.lat, place.lng)} target="_blank" rel="noopener noreferrer">
                    <strong>
                      {index + 1}. {hoursLabel(place.totalMinutes)} in total · {place.times} time{place.times === 1 ? "" : "s"}
                    </strong>
                    <small>
                      Longest {hoursLabel(place.longestMinutes)} · {PART_OF_DAY[place.mostly]}
                    </small>
                    <small>Last stay: {stayTimeLabel(place.lastStay.start, place.lastStay.end)}</small>
                    <small className="rider-location-open">Open in Google Maps</small>
                  </a>
                </li>
              ))}
            </ol>
          )}
          {data.recentStays?.length > 0 && (
            <details>
              <summary>Latest long stays ({data.recentStays.length})</summary>
              <ul className="rider-location-recent">
                {data.recentStays.map((stay) => (
                  <li key={stay.start}>
                    <a href={mapsLink(stay.lat, stay.lng)} target="_blank" rel="noopener noreferrer">
                      {stayTimeLabel(stay.start, stay.end)}
                    </a>{" "}
                    · {hoursLabel(stay.minutes)}
                    {stay.onJob ? " · on a job" : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <h4>Where they spend most time</h4>
          <ol className="rider-location-places">
            {data.places.map((place, index) => (
              <li key={`${place.lat},${place.lng}`}>
                <a href={mapsLink(place.lat, place.lng)} target="_blank" rel="noopener noreferrer">
                  <strong>
                    {index + 1}. {hoursLabel(place.minutes)} · {place.days} day{place.days === 1 ? "" : "s"}
                  </strong>
                  <small>
                    {PART_OF_DAY[place.mostly]}
                    {place.onJobShare >= 50 ? " · mostly on jobs" : ""} · last {whenLabel(place.lastSeen)}
                  </small>
                  <small className="rider-location-open">Open in Google Maps</small>
                </a>
              </li>
            ))}
          </ol>
          <details>
            <summary>Latest points ({data.points} in total)</summary>
            <ul className="rider-location-recent">
              {data.recent.map((point) => (
                <li key={point.at}>
                  <a href={mapsLink(point.lat, point.lng)} target="_blank" rel="noopener noreferrer">
                    {whenLabel(point.at)}
                  </a>{" "}
                  · {point.onJob ? "on a job" : "online"}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function KycReview({ rider, onDone }) {
  const [kyc, setKyc] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);

  useEffect(() => {
    let active = true;
    customerApiRequest(`/api/admin/riders/${rider.id}/kyc`)
      .then((result) => active && setKyc(result.kyc || false))
      .catch((error) => active && setLoadError(error.message));
    return () => {
      active = false;
    };
  }, [rider.id]);

  async function decide(decision, note = null) {
    if (decision === "rejected") {
      if (!note?.trim()) return;
    } else if (
      !window.confirm(
        kyc.full
          ? `Verify ${kyc.legalName} (full check) and approve them as a rider?`
          : `Verify ${kyc.legalName}'s basic check and approve them for deliveries?\n\nThey won't get shopping jobs until they add: ${kyc.missingFull.join(", ")}.`
      )
    ) {
      return;
    }
    setSaving(true);
    setLoadError("");
    try {
      await customerApiRequest(`/api/admin/riders/${rider.id}/kyc`, {
        method: "POST",
        body: JSON.stringify({ decision, note }),
      });
      onDone();
    } catch (error) {
      setLoadError(error.message);
      setSaving(false);
    }
  }

  if (loadError && !kyc) return <Notice error={loadError} />;
  if (kyc === null) return <HokadaLoader compact message="Loading verification…" />;
  if (kyc === false) return <p className="admin-empty">This rider hasn't sent their ID yet.</p>;

  const photoLabels = { selfie: "Selfie", id_front: "ID", vehicle: "Vehicle" };
  return (
    <div className="admin-kyc">
      <div className="admin-kyc-photos">
        {Object.entries(photoLabels).map(([kind, label]) =>
          kyc.photos?.[kind] ? (
            <a key={kind} href={kyc.photos[kind]} target="_blank" rel="noreferrer">
              <img src={kyc.photos[kind]} alt={label} />
              <span>{label}</span>
            </a>
          ) : null
        )}
      </div>
      <p className={`admin-kyc-level ${kyc.full ? "full" : "basic"}`}>
        {kyc.full ? "Full check: NIN and ID sent" : `Basic check. Not sent yet: ${kyc.missingFull.join(", ")}`}
      </p>
      <p className="admin-kyc-tip">
        {kyc.full
          ? "Check: the selfie matches the ID photo, the name matches, the NIN is on the ID."
          : "Check: the selfie is clear, the vehicle and plate match."}
      </p>
      <dl className="admin-facts">
        <KycRow label="Legal name">{kyc.legalName}</KycRow>
        <KycRow label="Date of birth">{kyc.dateOfBirth}</KycRow>
        <KycRow label="NIN">{kyc.nin}</KycRow>
        <KycRow label="ID type">{kyc.idType}</KycRow>
        <KycRow label="Licence no.">{kyc.licenceNumber}</KycRow>
        <KycRow label="Phone"><CallLink phone={kyc.phone} /></KycRow>
        <KycRow label="Home">{kyc.homeAddress}</KycRow>
        {/* Only riders who signed up before 24 Dec 2026 have one. */}
        {kyc.guarantorName && (
          <KycRow label="Guarantor">
            {kyc.guarantorName} ({kyc.guarantorRelationship}) <CallLink phone={kyc.guarantorPhone} />
            <br />
            {kyc.guarantorAddress}
          </KycRow>
        )}
        <KycRow label="Emergency">
          {kyc.emergencyName && (
            <>
              {kyc.emergencyName} <CallLink phone={kyc.emergencyPhone} />
            </>
          )}
        </KycRow>
        <KycRow label="Sent">{whenLabel(kyc.submittedAt)}</KycRow>
        <KycRow label="Last note">{kyc.reviewNote}</KycRow>
      </dl>
      <Notice error={loadError} />
      {kyc.status === "rejected" && (
        <div className="admin-sent-back">
          <strong>Sent back. Waiting for the rider to fix it</strong>
          <span>You’ll get an email and a notification when they send it again. You asked them to fix:</span>
          <ul>
            {String(kyc.reviewNote || "").split(" • ").filter(Boolean).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="admin-actions">
        {kyc.status === "submitted" && (
          <button type="button" className="primary-button" disabled={saving} onClick={() => decide("verified")}>
            {kyc.full ? "Verify & approve" : "Approve basic check"}
          </button>
        )}
        {!sendingBack && kyc.status !== "rejected" && (
          <button type="button" className="secondary-button danger" disabled={saving} onClick={() => setSendingBack(true)}>
            Send back
          </button>
        )}
      </div>
      {sendingBack && (
        <SendBackReasons
          full={kyc.full}
          saving={saving}
          onCancel={() => setSendingBack(false)}
          onSend={(note) => decide("rejected", note)}
        />
      )}
    </div>
  );
}

// Reasons HOKADA most often sends a rider's details back for. The rider sees the ticked ones as a list.
const SEND_BACK_REASONS = [
  { id: "selfie", text: "Retake your selfie: clear face, no cap or sunglasses" },
  { id: "vehicle", text: "Retake the vehicle photo: show the whole vehicle" },
  { id: "plate", text: "Plate number not clear in the vehicle photo" },
  { id: "name", text: "Enter your full name as on your ID" },
  { id: "dob", text: "Check your date of birth" },
  { id: "phone", text: "Your phone number didn't work. Check it" },
  { id: "address", text: "Add your full home address" },
  { id: "id_photo", text: "Retake the ID photo: whole ID, readable", full: true },
  { id: "nin", text: "Your NIN doesn't match your ID", full: true },
];
const NOTE_LIMIT = 300;
const NOTE_JOIN = " • ";

function SendBackReasons({ full, saving, onCancel, onSend }) {
  const [picked, setPicked] = useState([]);
  const [other, setOther] = useState("");
  const reasons = SEND_BACK_REASONS.filter((reason) => !reason.full || full);
  const parts = [...reasons.filter((reason) => picked.includes(reason.id)).map((reason) => reason.text), other.trim()].filter(Boolean);
  const note = parts.join(NOTE_JOIN);
  const tooLong = note.length > NOTE_LIMIT;
  const toggle = (id) => setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <div className="admin-send-back">
      <strong>Why are you sending it back?</strong>
      <span className="admin-send-back-hint">Tick everything the rider needs to fix. They’ll see this list.</span>
      <div className="admin-send-back-list">
        {reasons.map((reason) => (
          <label key={reason.id} className={picked.includes(reason.id) ? "picked" : ""}>
            <input type="checkbox" checked={picked.includes(reason.id)} onChange={() => toggle(reason.id)} />
            <span>{reason.text}</span>
          </label>
        ))}
      </div>
      <label className="admin-send-back-other">
        Something else (optional)
        <textarea value={other} onChange={(event) => setOther(event.target.value)} rows={2} maxLength={NOTE_LIMIT} placeholder="e.g. Your vehicle photo must show the plate number." />
      </label>
      {tooLong && <p className="admin-send-back-warn">Too long: untick a reason or shorten your note ({note.length}/{NOTE_LIMIT}).</p>}
      <div className="admin-actions">
        <button type="button" className="primary-button" disabled={saving || !note || tooLong} onClick={() => onSend(note)}>
          {saving ? "Sending…" : `Send back${parts.length ? ` (${parts.length})` : ""}`}
        </button>
        <button type="button" className="secondary-button" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

const CHECK_LEVEL_QUESTIONS = {
  off: "Turn OFF rider checks?\n\nYou can approve riders without checking them, and any approved rider can take shopping jobs.",
  basic:
    "Turn ON the basic rider check?\n\nNew riders must send their name, phone, address, selfie and vehicle photo before you approve them. NIN and ID can come later, but only riders with a verified NIN and ID get shopping jobs.",
  full:
    "Require the FULL check for every rider?\n\nRiders must add their NIN, ID photo, date of birth and an emergency contact. Approved riders without them stop getting jobs until you verify them.",
};

function AdminSwitch({ on, label, title, text, disabled, onToggle, children }) {
  return (
    <div className={`admin-switch-card ${on ? "on" : "off"}`}>
      <div>
        <strong>{title}</strong>
        <span>{text}</span>
        {children}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        className="admin-switch"
        disabled={disabled}
        onClick={onToggle}
      >
        <span />
      </button>
    </div>
  );
}

function VerificationSwitch({ level, onChange }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(next) {
    if (!window.confirm(CHECK_LEVEL_QUESTIONS[next])) return;
    setSaving(true);
    setError("");
    try {
      const result = await customerApiRequest("/api/admin/settings", {
        method: "POST",
        body: JSON.stringify({ riderCheckLevel: next }),
      });
      onChange(result.riderCheckLevel);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  const on = level === "basic" || level === "full";
  return (
    <>
      <AdminSwitch
        on={on}
        label="Rider check"
        title={`Rider check ${on ? "is ON" : "is OFF"}`}
        text={
          on
            ? "Riders need a checked selfie and vehicle before approval. Only riders with a verified NIN and ID get shopping jobs."
            : "Testing mode: you can approve riders without checking them."
        }
        disabled={saving || level == null}
        onToggle={() => save(on ? "off" : "basic")}
      >
        <Notice error={error} />
      </AdminSwitch>
      {on && (
        <AdminSwitch
          on={level === "full"}
          label="Require full check"
          title={`Full check (NIN and ID) ${level === "full" ? "required for everyone" : "is optional"}`}
          text={
            level === "full"
              ? "Every rider needs a verified NIN, ID, date of birth and emergency contact to get any job."
              : "Turn on when you have about 10 riders: every rider will then need their NIN and ID to get jobs."
          }
          disabled={saving}
          onToggle={() => save(level === "full" ? "basic" : "full")}
        />
      )}
    </>
  );
}

function Riders() {
  const { data, setData, error, loading, reload } = useAdminData("/api/admin/riders");
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState("");
  // { riderId, text }: shown on that rider's card after a change.
  const [cardMessage, setCardMessage] = useState(null);
  const setActionMessage = (text, riderId) => setCardMessage(text ? { riderId, text } : null);
  const [openCards, toggleCard] = useOpenCards(useHashFocus());
  const [reviewing, setReviewing] = useState(null);
  const [locating, setLocating] = useState(null);
  const [checkLevel, setCheckLevel] = useState(null);

  useEffect(() => {
    customerApiRequest("/api/admin/settings")
      .then((result) => setCheckLevel(result.riderCheckLevel || (result.riderVerificationRequired ? "basic" : "off")))
      .catch(() => setCheckLevel("off"));
  }, []);

  async function setApproval(rider, status) {
    if (status === "rejected" && !window.confirm(`Reject ${rider.full_name || "this rider"}? They will go offline.`)) {
      return;
    }
    setBusy(rider.id);
    setActionError("");
    try {
      const result = await customerApiRequest(`/api/admin/riders/${rider.id}/approval`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setData((previous) => ({
        riders: previous.riders.map((item) => (item.id === rider.id ? { ...item, ...result.rider } : item)),
      }));
    } catch (approvalError) {
      setActionError(approvalError.message);
    } finally {
      setBusy(null);
    }
  }

  async function setLevel(rider, level) {
    setBusy(rider.id);
    setActionError("");
    setActionMessage("");
    try {
      const result = await customerApiRequest(`/api/admin/riders/${rider.id}/level`, {
        method: "POST",
        body: JSON.stringify({ level }),
      });
      setData((previous) => ({
        riders: previous.riders.map((item) =>
          item.id === rider.id ? { ...item, rider_level: result.rider_level } : item
        ),
      }));
      setActionMessage(
        `✓ ${rider.full_name || "Rider"} is now ${result.rider_level.label}: shopping up to ${formatNaira(result.rider_level.limit)}.`,
        rider.id
      );
    } catch (levelError) {
      setActionError(levelError.message);
    } finally {
      setBusy(null);
    }
  }

  async function changeName(rider) {
    const fullName = window.prompt(
      "New name, exactly as on the rider's ID (surname and first name). Their bank account must be in this name.",
      rider.full_name || ""
    );
    if (!fullName?.trim()) return;
    setBusy(rider.id);
    setActionError("");
    setActionMessage("");
    try {
      const result = await customerApiRequest(`/api/admin/riders/${rider.id}/name`, {
        method: "POST",
        body: JSON.stringify({ fullName }),
      });
      setData((previous) => ({
        riders: previous.riders.map((item) => (item.id === rider.id ? { ...item, ...result.rider } : item)),
      }));
      setActionMessage(
        `✓ Name changed to “${result.rider.full_name}”. Their bank account must now be in this name.${
          result.rider.bank_checked_at ? "" : " If they had a confirmed bank account in another name, they need to add it again."
        }`,
        rider.id
      );
    } catch (nameError) {
      setActionError(nameError.message);
    } finally {
      setBusy(null);
    }
  }

  const riders = data?.riders || [];

  return (
    <section>
      <SectionHeader title="Riders" loading={loading} onReload={reload} />
      <VerificationSwitch level={checkLevel} onChange={setCheckLevel} />
      <Notice error={error || actionError} />
      {loading && riders.length === 0 && <HokadaLoader compact message="Loading riders…" />}
      {!loading && riders.length === 0 && <p className="admin-empty">No riders have signed up yet.</p>}

      {RIDER_GROUPS.map((group) => {
        const list = riders.filter((rider) => riderGroup(rider, checkLevel) === group.id);
        if (list.length === 0) return null;
        return (
          <div key={group.id} className="admin-group">
            <h2>
              {group.label} <span>{list.length}</span>
            </h2>
            <div className="admin-list">
              {list.map((rider) => {
                const vehicle = VEHICLE_TYPES[rider.vehicle_type];
                return (
                  <article key={rider.id} data-focus={rider.id} className={`admin-card admin-card-short${openCards.has(rider.id) ? " is-open" : ""}`}>
                    <button
                      type="button"
                      className="admin-card-summary"
                      onClick={() => toggleCard(rider.id)}
                      aria-expanded={openCards.has(rider.id)}
                    >
                      <span className="admin-summary-main">
                        <strong className="admin-rider-name">
                          {rider.full_name || "No name"}
                          {rider.is_online && <span className="admin-online">● Online</span>}
                        </strong>
                        <small>
                          {vehicle?.emoji} {vehicle?.label || rider.vehicle_type} · {rider.phone || "No phone"}
                        </small>
                        {rider.approval_status === "approved" && (
                          <small className={`admin-seen${rider.is_online ? " is-online" : ""}`}>
                            {rider.is_online ? "" : "Offline · "}
                            {seenText(rider.last_seen_at)}
                          </small>
                        )}
                      </span>
                      <span className="admin-summary-side">
                        <span className={`kyc-status ${rider.kyc_status}`}>
                          {rider.approval_status === "rejected"
                            ? "Suspended"
                            : rider.kyc_status === "verified" && !rider.identity_verified
                              ? "Basic check ✓"
                              : KYC_LABELS[rider.kyc_status] || rider.kyc_status}
                        </span>
                        <UsageIcons usage={rider.usage} />
                      </span>
                      <ChevronDown size={18} className="admin-summary-chevron" aria-hidden="true" />
                    </button>
                    {openCards.has(rider.id) && (
                    <>
                    <span className="admin-verify-level" title="Email → Bank confirmed → NIN and ID approved">
                      <VerificationBars steps={riderVerificationSteps(rider)} compact />
                      {rider.bank_checked_at ? "Bank ✓" : "No bank"}
                    </span>
                    <UsageChips usage={rider.usage} />
                    <MessagePerson userId={rider.id} role="rider" name={rider.full_name} />
                    <details className="admin-person-more">
                      <summary>All details (bank, ID form, orders)</summary>
                      <PersonDetails userId={rider.id} role="rider" />
                    </details>
                    <dl className="admin-facts">
                      <div>
                        <dt>Phone</dt>
                        <dd>
                          {rider.phone ? (
                            <a href={`tel:${rider.phone}`} className="admin-call">
                              <Phone size={13} /> {rider.phone}
                            </a>
                          ) : (
                            "Not given"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Email</dt>
                        <dd>
                          {rider.email || "—"}
                          {rider.email && !rider.email_confirmed && " (not confirmed)"}
                        </dd>
                      </div>
                      <div>
                        <dt>Vehicle</dt>
                        <dd>
                          {[rider.bike_model, rider.plate_number].filter(Boolean).join(" · ") || "No details"}
                        </dd>
                      </div>
                      <div>
                        <dt>Record</dt>
                        <dd>
                          {rider.jobs_done ?? rider.total_deliveries ?? 0} deliveries · ⭐{" "}
                          {rider.rating_count > 0
                            ? `${Number(rider.rating).toFixed(1)} (${rider.rating_count} rating${rider.rating_count === 1 ? "" : "s"})`
                            : "no ratings yet"}{" "}
                          ·{" "}
                          {formatNaira(rider.total_earnings || 0)} earned
                        </dd>
                      </div>
                      {rider.booking_strikes > 0 && (
                        <div>
                          <dt>Bookings</dt>
                          <dd className="admin-warn-text">
                            ⚠️ {rider.booking_strikes} late drop{rider.booking_strikes === 1 ? "" : "s"} or no-show
                            {rider.booking_strikes === 1 ? "" : "s"}
                          </dd>
                        </div>
                      )}
                      {rider.rider_level && (
                        <div>
                          <dt>Level</dt>
                          <dd>
                            <select
                              className="admin-level-select"
                              value={rider.rider_level.setByHokada ? rider.rider_level.level : "auto"}
                              disabled={busy === rider.id}
                              onChange={(event) => setLevel(rider, event.target.value)}
                              aria-label="Rider level"
                            >
                              <option value="auto">
                                Let the app decide (now {RIDER_LEVELS[rider.rider_level.auto].label})
                              </option>
                              {Object.entries(RIDER_LEVEL_TEXT).map(([key, text]) => (
                                <option key={key} value={key}>
                                  {text}
                                </option>
                              ))}
                            </select>
                            <small className="admin-level-help">
                              {rider.rider_level.setByHokada
                                ? "You set this. The app won't change it."
                                : "Rises by itself with finished jobs and good ratings."}{" "}
                              Bigger shopping orders reach higher levels first.
                            </small>
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt>Joined</dt>
                        <dd>{whenLabel(rider.created_at)}</dd>
                      </div>
                      {rider.id_name && rider.id_name.trim() !== (rider.full_name || "").trim() && (
                        <div>
                          <dt>Name on ID</dt>
                          <dd className="admin-warn-text">
                            {rider.id_name} (bank accounts are checked against this. Tap Change name to fix it)
                          </dd>
                        </div>
                      )}
                    </dl>
                    {riderGroup(rider, checkLevel) === "signing_up" && (
                      <p className="admin-signup-note">{signUpNote(rider)}</p>
                    )}
                    {cardMessage?.riderId === rider.id && <p className="admin-notice">{cardMessage.text}</p>}
                    {reviewing === rider.id && (
                      <KycReview
                        rider={rider}
                        onDone={() => {
                          setReviewing(null);
                          reload();
                        }}
                      />
                    )}
                    {locating === rider.id && <RiderLocations rider={rider} />}
                    <div className="admin-actions">
                      {rider.email && !rider.email_confirmed && (
                        <ConfirmEmailButton userId={rider.id} onConfirmed={reload} />
                      )}
                      {rider.email &&
                        rider.approval_status !== "approved" &&
                        (rider.kyc_status === "incomplete" || !rider.phone) && (
                          <RemindRiderButton rider={rider} />
                        )}
                      {rider.kyc_status !== "incomplete" && (
                        <button
                          type="button"
                          className={rider.kyc_status === "submitted" ? "primary-button" : "secondary-button"}
                          onClick={() => setReviewing(reviewing === rider.id ? null : rider.id)}
                        >
                          {reviewing === rider.id ? "Hide details" : rider.kyc_status === "submitted" ? "Check details" : "View details"}
                        </button>
                      )}
                      {(rider.approval_status === "approved" || rider.approval_status === "rejected") && (
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setLocating(locating === rider.id ? null : rider.id)}
                        >
                          <MapPin size={15} /> {locating === rider.id ? "Hide locations" : "Locations"}
                        </button>
                      )}
                      {rider.approval_status !== "approved" && (rider.kyc_status === "verified" || checkLevel === "off") && (
                        <button
                          type="button"
                          className="primary-button"
                          disabled={busy === rider.id}
                          onClick={() => setApproval(rider, "approved")}
                        >
                          Approve
                        </button>
                      )}
                      {nameChangeAllowed(rider) && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy === rider.id}
                          onClick={() => changeName(rider)}
                        >
                          Change name
                        </button>
                      )}
                      {rider.approval_status !== "rejected" && (
                        <button
                          type="button"
                          className="secondary-button danger"
                          disabled={busy === rider.id}
                          onClick={() => setApproval(rider, "rejected")}
                        >
                          {rider.approval_status === "approved" ? "Suspend" : "Reject"}
                        </button>
                      )}
                    </div>
                    </>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/* ---------------------------------------------------------------- */

// Delivery prices and the rider's share, used for every new order.
function DeliveryPrices() {
  const { data, setData, error, loading } = useAdminData("/api/admin/prices");
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ error: "", message: "" });
  const [open, setOpen] = useState(false);

  const fields = data?.fields || [];
  const values = draft || data?.rates || {};
  const changed = Boolean(draft) && fields.some((field) => Number(draft[field.key]) !== data.rates[field.key]);

  async function save() {
    setSaving(true);
    setNotice({ error: "", message: "" });
    try {
      const rates = Object.fromEntries(fields.map((field) => [field.key, Number(values[field.key])]));
      const result = await customerApiRequest("/api/admin/prices", { method: "POST", body: JSON.stringify({ rates }) });
      setData(result);
      setDraft(null);
      applyPrices(result.rates);
      setNotice({ error: "", message: "✓ Saved. New prices apply to new orders from now on." });
    } catch (saveError) {
      setNotice({ error: saveError.message, message: "" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-delivery-prices">
      <button type="button" className="admin-delivery-prices-toggle" onClick={() => setOpen((value) => !value)}>
        <span>
          <strong>Delivery prices & rider share</strong>
          <small>Base fee, per km, sizes, pets, shopping fee, rider %</small>
        </span>
        <span>{open ? "Hide" : "Edit"}</span>
      </button>
      {open && (
        <>
          {loading && !data && <HokadaLoader compact message="Loading prices…" />}
          <div className="admin-price-grid">
            {fields.map((field) => (
              <label key={field.key}>
                <span>{field.label}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={field.min}
                  max={field.max}
                  value={values[field.key] ?? ""}
                  onChange={(event) => setDraft({ ...values, [field.key]: event.target.value })}
                />
              </label>
            ))}
          </div>
          {data && (
            <p className="admin-footnote">
              HOKADA keeps {100 - Number(values.riderPercent)}% of normal delivery fees and{" "}
              {100 - Number(values.petRiderPercent)}% of pet delivery fees. Prices are in naira. Changes apply to new
              orders only; orders already booked keep their price and rider share.
            </p>
          )}
          <Notice error={error || notice.error} message={notice.message} />
          <div className="admin-actions">
            <button type="button" className="primary-button" disabled={!changed || saving} onClick={save}>
              {saving ? "Saving…" : "Save prices"}
            </button>
            {changed && (
              <button type="button" className="secondary-button" disabled={saving} onClick={() => setDraft(null)}>
                Undo changes
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Promo codes: money off the delivery & service fees (never the groceries).
// HOKADA pays for it; the rider's share doesn't change.
function PromoCodes() {
  const { data, error, loading, reload } = useAdminData("/api/admin/promo-codes");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", amount: "500", maxUses: "", days: "", firstOrderOnly: false });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState({ error: "", message: "" });

  async function create(event) {
    event.preventDefault();
    setSaving(true);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest("/api/admin/promo-codes", {
        method: "POST",
        body: JSON.stringify({ ...form, amount: Number(form.amount) }),
      });
      setForm({ code: "", amount: form.amount, maxUses: "", days: "", firstOrderOnly: false });
      setNotice({ error: "", message: "✓ Code created. Customers can use it now." });
      reload();
    } catch (createError) {
      setNotice({ error: createError.message, message: "" });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(code) {
    try {
      await customerApiRequest(`/api/admin/promo-codes/${code.id}`, {
        method: "POST",
        body: JSON.stringify({ active: !code.active }),
      });
      reload();
    } catch (toggleError) {
      setNotice({ error: toggleError.message, message: "" });
    }
  }

  const codes = data?.codes || [];
  return (
    <div className="admin-delivery-prices">
      <button type="button" className="admin-delivery-prices-toggle" onClick={() => setOpen((value) => !value)}>
        <span>
          <strong>Promo codes</strong>
          <small>
            {codes.filter((code) => code.active).length
              ? `${codes.filter((code) => code.active).length} active`
              : "Money off for customers, e.g. FRIENDS500"}
          </small>
        </span>
        <span>{open ? "Hide" : "Edit"}</span>
      </button>
      {open && (
        <>
          <form className="admin-price-grid" onSubmit={create}>
            <label>
              <span>Code</span>
              <input
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) })}
                placeholder="FRIENDS500"
                required
              />
            </label>
            <label>
              <span>Amount off (₦)</span>
              <input type="number" inputMode="numeric" min="100" max="10000" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} required />
            </label>
            <label>
              <span>Total uses (empty = no limit)</span>
              <input type="number" inputMode="numeric" min="1" value={form.maxUses} onChange={(event) => setForm({ ...form, maxUses: event.target.value })} />
            </label>
            <label>
              <span>Ends after (days, empty = never)</span>
              <input type="number" inputMode="numeric" min="1" max="365" value={form.days} onChange={(event) => setForm({ ...form, days: event.target.value })} />
            </label>
            <label className="admin-promo-check">
              <input type="checkbox" checked={form.firstOrderOnly} onChange={(event) => setForm({ ...form, firstOrderOnly: event.target.checked })} />
              <span>New customers only (first order)</span>
            </label>
            <div className="admin-actions">
              <button type="submit" className="primary-button" disabled={saving || form.code.length < 3}>
                {saving ? "Creating…" : "Create code"}
              </button>
            </div>
          </form>
          <p className="admin-footnote">
            Each customer can use a code once. It comes off the delivery & service fees only, never the grocery
            money, and always leaves at least ₦100 to pay. HOKADA pays for it; the rider is paid as normal.
          </p>
          <Notice error={error || notice.error} message={notice.message} />
          {loading && !data && <HokadaLoader compact message="Loading codes…" />}
          {codes.length > 0 && (
            <ul className="admin-promo-list">
              {codes.map((code) => (
                <li key={code.id} className={code.active ? "" : "off"}>
                  <span>
                    <strong>{code.code}</strong>
                    <small>
                      {formatNaira(code.amount)} off · used {code.used}
                      {code.maxUses ? ` of ${code.maxUses}` : ""}
                      {code.firstOrderOnly ? " · first order" : ""}
                      {code.expiresAt ? ` · ends ${new Date(code.expiresAt).toLocaleDateString("en-GB")}` : ""}
                    </small>
                  </span>
                  <button type="button" className="secondary-button" onClick={() => toggle(code)}>
                    {code.active ? "Turn off" : "Turn on"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

// Uploads a picture for a grocery item or shop, then saves it on the record.
async function uploadCatalogPicture(target, id, file) {
  const blob = await compressPhoto(file, 800);
  const { path, token, bucket } = await customerApiRequest("/api/admin/catalog-image-upload", {
    method: "POST",
    body: JSON.stringify({ target, id, contentType: "image/jpeg" }),
  });
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, blob, { contentType: "image/jpeg" });
  if (error) throw error;
  return path;
}

function PictureButton({ imageUrl, fallback, label, busy, onPick, onRemove }) {
  return (
    <div className="admin-picture">
      {imageUrl ? (
        <a className="admin-picture-thumb" href={imageUrl} target="_blank" rel="noopener noreferrer" title={`Open the picture of ${label}`}>
          <img src={imageUrl} alt={label} loading="lazy" />
        </a>
      ) : (
        <span className="admin-picture-thumb admin-picture-empty" aria-hidden="true">
          {fallback}
        </span>
      )}
      <div className="admin-picture-actions">
        <label className={`admin-picture-btn ${busy ? "busy" : ""}`} title={`Upload a picture of ${label}`}>
          <ImagePlus size={15} aria-hidden="true" />
          <span>{busy ? "…" : imageUrl ? "Change" : "Add photo"}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            disabled={busy}
            aria-label={`Upload picture of ${label}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onPick(file);
            }}
          />
        </label>
        {imageUrl && onRemove && (
          <button type="button" className="admin-picture-btn danger" onClick={onRemove} disabled={busy} aria-label={`Remove picture of ${label}`} title="Remove picture">
            <Trash2 size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

const STORE_KIND_LABELS = { supermarket: "Supermarket", restaurant: "Restaurant", bakery: "Bakery / cakes", pharmacy: "Pharmacy" };

// Shops: opening hours (only 24-hour shops take orders at night), type and picture.
function Shops() {
  const { data, setData, error, loading, reload } = useAdminData("/api/admin/supermarkets");
  const [busy, setBusy] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState({});
  const stores = (data?.stores || []).filter((store) => store.name.toLowerCase().includes(query.trim().toLowerCase()));

  async function save(store, change) {
    setBusy(store.id);
    setSaveError("");
    try {
      const result = await customerApiRequest(`/api/admin/supermarkets/${store.id}`, {
        method: "PATCH",
        body: JSON.stringify(change),
      });
      setData((previous) => ({ stores: previous.stores.map((entry) => (entry.id === store.id ? result.store : entry)) }));
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[store.id];
        return next;
      });
    } catch (saveFailure) {
      setSaveError(`${store.name}: ${saveFailure.message}`);
    } finally {
      setBusy(null);
    }
  }

  async function picture(store, file) {
    setBusy(store.id);
    setSaveError("");
    try {
      const imagePath = await uploadCatalogPicture("store", store.id, file);
      await save(store, { imagePath });
    } catch (uploadError) {
      setSaveError(`${store.name}: ${uploadError.message}`);
      setBusy(null);
    }
  }

  return (
    <section>
      <SectionHeader title="Shops & opening hours" loading={loading} onReload={reload} />
      <p className="admin-footnote">
        Customers can only order from a shop while it’s open (orders stop 45 minutes before closing). At night only
        shops marked 24 hours show as open. Times are Lagos time.
      </p>
      <div className="admin-search">
        <Search size={17} />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search shops" aria-label="Search shops" />
      </div>
      <Notice error={error || saveError} />
      <div className="admin-shops">
        {stores.map((store) => {
          const draft = drafts[store.id] || {};
          const opensAt = draft.opensAt ?? store.opens_at?.slice(0, 5);
          const closesAt = draft.closesAt ?? store.closes_at?.slice(0, 5);
          const changed = opensAt !== store.opens_at?.slice(0, 5) || closesAt !== store.closes_at?.slice(0, 5);
          const branches = store.supermarket_branches || [];
          return (
            <div key={store.id} className={`admin-shop ${store.is_active ? "" : "hidden-item"}`}>
              <PictureButton
                imageUrl={store.image_url}
                fallback={<Store size={20} />}
                label={store.name}
                busy={busy === store.id}
                onPick={(file) => picture(store, file)}
                onRemove={() => save(store, { imagePath: null })}
              />
              <div className="admin-shop-main">
                <div className="admin-shop-title">
                  <strong>{store.name}</strong>
                  <span className={store.status?.open ? "admin-shop-open" : "admin-shop-closed"}>
                    {store.status?.open ? "Open now" : "Closed now"}
                  </span>
                </div>
                <small>
                  {branches.filter((branch) => branch.is_active).length} branches ·{" "}
                  <select
                    value={store.kind || "supermarket"}
                    disabled={busy === store.id}
                    onChange={(event) => save(store, { kind: event.target.value })}
                    aria-label={`Type of ${store.name}`}
                  >
                    {Object.entries(STORE_KIND_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </small>
                <div className="admin-shop-hours">
                  <label className="admin-shop-24">
                    <input
                      type="checkbox"
                      checked={store.open_24h}
                      disabled={busy === store.id}
                      onChange={(event) => save(store, { open24h: event.target.checked })}
                    />
                    24 hours
                  </label>
                  {!store.open_24h && (
                    <>
                      <input
                        type="time"
                        value={opensAt || ""}
                        onChange={(event) => setDrafts((previous) => ({ ...previous, [store.id]: { ...draft, opensAt: event.target.value } }))}
                        aria-label={`${store.name} opens`}
                      />
                      <span>to</span>
                      <input
                        type="time"
                        value={closesAt || ""}
                        onChange={(event) => setDrafts((previous) => ({ ...previous, [store.id]: { ...draft, closesAt: event.target.value } }))}
                        aria-label={`${store.name} closes`}
                      />
                      {changed && (
                        <button type="button" className="admin-save" disabled={busy === store.id} onClick={() => save(store, { opensAt, closesAt })}>
                          Save
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className="admin-toggle"
                    disabled={busy === store.id}
                    onClick={() => save(store, { isActive: !store.is_active })}
                  >
                    {store.is_active ? "Hide" : "Show"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Prices() {
  const { data, setData, error, loading, reload } = useAdminData("/api/admin/grocery-items");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState("");
  const [editing, setEditing] = useState(null);

  const items = useMemo(() => data?.items || [], [data]);
  const categories = useMemo(() => [...new Set(items.map((item) => item.category))], [items]);
  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(
      (item) =>
        (category === "all" || item.category === category) &&
        words.every((word) => `${item.name} ${item.size} ${item.category}`.toLowerCase().includes(word))
    );
  }, [items, query, category]);

  async function save(item, change) {
    setSaving(item.id);
    setSaveError("");
    try {
      const result = await customerApiRequest(`/api/admin/grocery-items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify(change),
      });
      setData((previous) => ({
        items: previous.items.map((entry) => (entry.id === item.id ? result.item : entry)),
      }));
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[item.id];
        return next;
      });
      return true;
    } catch (updateError) {
      setSaveError(`${item.name}: ${updateError.message}`);
      return false;
    } finally {
      setSaving(null);
    }
  }

  async function picture(item, file) {
    setSaving(item.id);
    setSaveError("");
    try {
      const imagePath = await uploadCatalogPicture("item", item.id, file);
      await save(item, { imagePath });
    } catch (uploadError) {
      setSaveError(`${item.name}: ${uploadError.message}`);
      setSaving(null);
    }
  }

  return (
    <section>
      <DeliveryPrices />
      <PromoCodes />
      <Shops />
      <SectionHeader title="Grocery prices" loading={loading} onReload={reload}>
        <button type="button" className="admin-add-button" onClick={() => setAdding((open) => !open)}>
          {adding ? "Close" : <><Plus size={16} /> Add item</>}
        </button>
      </SectionHeader>
      {adding && (
        <AddItemForm
          categories={categories}
          defaultCategory={category === "all" ? "" : category}
          onAdded={(item) => {
            setData((previous) => ({ items: [item, ...(previous?.items || [])] }));
            setAdded(`${item.name}${item.size ? ` (${item.size})` : ""} added to ${item.category}. Customers can see it now.`);
            setQuery("");
            setCategory(item.category);
            setAdding(false);
          }}
        />
      )}
      <div className="admin-search">
        <Search size={17} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search e.g. rice, Indomie"
          aria-label="Search grocery items"
        />
      </div>
      <select
        className="admin-select"
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        aria-label="Category"
      >
        <option value="all">All categories ({items.length})</option>
        {categories.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <Notice error={error || saveError} message={added} />
      <p className="admin-footnote">
        Change a price and tap Save. Tap an item’s name to fix its name, size or category. Hidden items don’t show to customers. Prices apply to new orders
        only.
      </p>

      <div className="admin-price-list">
        {visible.slice(0, 200).map((item) => {
          const draft = drafts[item.id];
          const changed = draft !== undefined && Number(draft) !== Number(item.estimated_price);
          return (
            <div key={item.id} className={`admin-price-row ${item.is_active ? "" : "hidden-item"}`}>
              <PictureButton
                imageUrl={item.image_url}
                fallback={productEmoji(item.name, item.category)}
                label={item.name}
                busy={saving === item.id}
                onPick={(file) => picture(item, file)}
                onRemove={() => save(item, { imagePath: null })}
              />
              <button
                type="button"
                className="admin-price-name"
                onClick={() => setEditing((open) => (open === item.id ? null : item.id))}
                aria-expanded={editing === item.id}
                title="Edit name, size or category"
              >
                <strong>{item.name}</strong>
                <span>
                  {item.size} · {item.category} <PencilLine size={12} aria-hidden="true" />
                </span>
              </button>
              <label className="admin-price-input">
                ₦
                <input
                  type="number"
                  inputMode="numeric"
                  min="100"
                  step="50"
                  value={draft ?? item.estimated_price}
                  onChange={(event) => setDrafts((previous) => ({ ...previous, [item.id]: event.target.value }))}
                  aria-label={`Price of ${item.name} ${item.size}`}
                />
              </label>
              <div className="admin-price-actions">
                {changed ? (
                  <button
                    type="button"
                    className="admin-save"
                    disabled={saving === item.id}
                    onClick={() => save(item, { estimatedPrice: Number(draft) })}
                  >
                    {saving === item.id ? "…" : "Save"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="admin-toggle"
                    disabled={saving === item.id}
                    onClick={() => save(item, { isActive: !item.is_active })}
                  >
                    {item.is_active ? "Hide" : "Show"}
                  </button>
                )}
              </div>
              {editing === item.id && (
                <EditItemForm
                  item={item}
                  categories={categories}
                  busy={saving === item.id}
                  onCancel={() => setEditing(null)}
                  onSave={async (change) => {
                    if (await save(item, change)) setEditing(null);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      {visible.length > 200 && <p className="admin-footnote">Showing 200 of {visible.length}. Search to narrow down.</p>}
    </section>
  );
}

const NEW_CATEGORY = "__new__";

function EditItemForm({ item, categories, busy, onCancel, onSave }) {
  const [form, setForm] = useState({ name: item.name, size: item.size || "", category: item.category, newCategory: "" });
  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));

  function submit(event) {
    event.preventDefault();
    const category = form.category === NEW_CATEGORY ? form.newCategory.trim() : form.category;
    const change = {};
    if (form.name.trim() !== item.name) change.name = form.name;
    if (form.size.trim() !== (item.size || "")) change.size = form.size;
    if (category && category !== item.category) change.category = category;
    if (Object.keys(change).length === 0) {
      onCancel();
      return;
    }
    onSave(change);
  }

  return (
    <form className="admin-edit-item" onSubmit={submit}>
      <label>
        Name
        <input value={form.name} onChange={update("name")} maxLength={120} required />
      </label>
      <label>
        Size
        <input value={form.size} onChange={update("size")} maxLength={60} placeholder="e.g. 1 pack, 50cl" />
      </label>
      <label>
        Category
        <select value={form.category} onChange={update("category")}>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={NEW_CATEGORY}>New category…</option>
        </select>
      </label>
      {form.category === NEW_CATEGORY && (
        <label>
          New category
          <input value={form.newCategory} onChange={update("newCategory")} maxLength={60} required />
        </label>
      )}
      <div className="admin-edit-item-actions">
        <button type="button" className="admin-toggle" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="admin-save" disabled={busy}>
          {busy ? "…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function AddItemForm({ categories, defaultCategory, onAdded }) {
  const [form, setForm] = useState({ name: "", size: "", category: defaultCategory, newCategory: "", price: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    const category = form.category === NEW_CATEGORY ? form.newCategory.trim() : form.category;
    if (!form.name.trim() || !category) {
      setError("Enter the item name and choose a category.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await customerApiRequest("/api/admin/grocery-items", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          size: form.size,
          category,
          estimatedPrice: Number(form.price),
        }),
      });
      onAdded(result.item);
    } catch (addError) {
      setError(addError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-card admin-add-form" onSubmit={submit}>
      <h2>Add a grocery item</h2>
      <label>
        Item name
        <input value={form.name} onChange={update("name")} placeholder="e.g. Mama Gold Rice" maxLength={120} required />
      </label>
      <label>
        Size <span>(optional)</span>
        <input value={form.size} onChange={update("size")} placeholder="e.g. 5kg, 1 litre, pack of 6" maxLength={60} />
      </label>
      <label>
        Category
        <select value={form.category} onChange={update("category")} required>
          <option value="">Choose a category</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={NEW_CATEGORY}>＋ New category…</option>
        </select>
      </label>
      {form.category === NEW_CATEGORY && (
        <label>
          New category name
          <input value={form.newCategory} onChange={update("newCategory")} placeholder="e.g. Baby food" maxLength={60} required />
        </label>
      )}
      <label>
        Estimated price (₦)
        <input
          type="number"
          inputMode="numeric"
          min="100"
          step="50"
          value={form.price}
          onChange={update("price")}
          placeholder="e.g. 9500"
          required
        />
      </label>
      {error && <p className="admin-notice error">{error}</p>}
      <button type="submit" className="primary-button full-width" disabled={saving}>
        {saving ? "Adding…" : "Add item"}
      </button>
    </form>
  );
}

/* ---------------------------------------------------------------- */

function BankDetails({ bank }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(bank.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="admin-bank">
      <span>
        <strong>{bank.accountNumber}</strong>
        {bank.bankName} · {bank.accountName}
      </span>
      <button type="button" onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

// Customers asking for their Hokada Change by bank transfer.
const BANK_FILTERS = [
  { id: "all", label: "All" },
  { id: "customer", label: "Customers" },
  { id: "rider", label: "Riders" },
  { id: "check", label: "Check" },
];

const needsCheck = (row) => !row.nameMatches || row.sharedWith > 0;

// Every customer's and rider's saved bank account, in full.
function BankAccounts() {
  const { data, error, loading, reload } = useAdminData("/api/admin/bank-accounts");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState("");
  const sectionRef = useRef(null);
  const all = data?.accounts || [];

  // Opened from a "bank account added" notification: go straight here.
  useEffect(() => {
    if (data && /\/banks$/.test(window.location.hash)) {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [data]);

  const words = search.trim().toLowerCase();
  const shown = all.filter(
    (row) =>
      (filter === "all" || (filter === "check" ? needsCheck(row) : row.role === filter)) &&
      (!words ||
        [row.name, row.accountName, row.bankName, row.accountNumber, row.phone].some((value) =>
          String(value || "").toLowerCase().includes(words)
        ))
  );
  const counts = {
    all: all.length,
    customer: all.filter((row) => row.role === "customer").length,
    rider: all.filter((row) => row.role === "rider").length,
    check: all.filter(needsCheck).length,
  };

  async function copy(number) {
    try {
      await navigator.clipboard.writeText(number);
      setCopied(number);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      // Older browsers: the number is on screen to copy by hand.
    }
  }

  return (
    <section className="admin-banks" id="banks" ref={sectionRef}>
      <SectionHeader title="Bank accounts" loading={loading} onReload={reload} />
      <p className="admin-banks-intro">
        Where each customer's Hokada Change and each rider's earnings are paid. Every account was confirmed with the bank
        when it was added.
      </p>
      <Notice error={error} />
      <div className="admin-banks-tools">
        <Segmented
          options={BANK_FILTERS.map((item) => ({ ...item, count: counts[item.id] }))}
          value={filter}
          onChange={setFilter}
          label="Show bank accounts for"
        />
        <input
          type="search"
          className="admin-banks-search"
          placeholder="Search name, bank or number"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {!loading && shown.length === 0 && <p className="admin-empty">No bank accounts here yet.</p>}
      <ul className="admin-banks-list">
        {shown.map((row) => (
          <li key={`${row.role}-${row.userId}`} data-focus={`${row.role}-${row.userId}`} className="admin-card admin-bank-card">
            <div className="admin-bank-top">
              <strong>{row.name}</strong>
              <span className={`admin-bank-role ${row.role}`}>{row.role === "rider" ? "🛵 Rider" : "🛒 Customer"}</span>
            </div>
            <div className="admin-bank-number">
              <span>{row.bankName}</span>
              <button type="button" onClick={() => copy(row.accountNumber)} aria-label={`Copy account number ${row.accountNumber}`}>
                <b>{row.accountNumber}</b>
                <small>{copied === row.accountNumber ? "Copied ✓" : "Copy"}</small>
              </button>
            </div>
            <div className="admin-bank-name">
              Account name: <b>{row.accountName}</b>
              {!row.nameMatches && <em className="admin-bank-warn">⚠️ Doesn't match their HOKADA name</em>}
            </div>
            {row.sharedWith > 0 && (
              <em className="admin-bank-warn">
                ⚠️ Same account as {row.sharedWith} other HOKADA user{row.sharedWith === 1 ? "" : "s"}
              </em>
            )}
            <small className="admin-bank-meta">
              {row.confirmedAt ? `Confirmed by the bank ${whenLabel(row.confirmedAt)}` : "Not confirmed yet"}
              {row.phone ? (
                <>
                  {" · "}
                  <a href={`tel:${row.phone}`}>{row.phone}</a>
                </>
              ) : null}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CustomerWithdrawals() {
  const { data, error, loading, reload } = useAdminData("/api/admin/withdrawals");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });
  const rows = data?.withdrawals || [];
  const open = rows.filter((row) => row.status === "requested");
  const done = rows.filter((row) => row.status !== "requested").slice(0, 10);

  async function settle(row, action) {
    let note = null;
    if (action === "paid") {
      if (!window.confirm(`Have you sent ${formatNaira(row.amount)} to ${row.bank.accountName} (${row.bank.bankName})?`)) return;
    } else {
      note = window.prompt("Why can't it be sent? The customer will see this. Their money goes back to Hokada Change.", "");
      if (note === null) return;
    }
    setBusy(row.id);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest(`/api/admin/withdrawals/${row.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({ note }),
      });
      setNotice({
        error: "",
        message:
          action === "paid"
            ? `Marked ${formatNaira(row.amount)} to ${row.customerName} as paid. They've been told.`
            : `Rejected. ${formatNaira(row.amount)} went back to ${row.customerName}'s Hokada Change.`,
      });
      await reload();
    } catch (settleError) {
      setNotice({ error: settleError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <SectionHeader title="Customer withdrawals" loading={loading} onReload={reload} />
      <Notice error={error || notice.error} message={notice.message} />
      <p className="admin-footnote">
        Customers can send their Hokada Change to their bank. Transfer the amount from HOKADA's account, then tap
        “Mark as paid”. The money already left their wallet when they asked.
      </p>
      {loading && open.length === 0 && <HokadaLoader compact message="Loading money…" />}
      {!loading && open.length === 0 && <p className="admin-empty">No withdrawals waiting.</p>}

      <div className="admin-list">
        {open.map((row) => (
          <article key={row.id} data-focus={row.id} className="admin-card">
            <div className="admin-card-top">
              <strong className="admin-rider-name">{row.customerName}</strong>
              <span className="admin-pill tone-orange">Send {formatNaira(row.amount)}</span>
            </div>
            <dl className="admin-facts">
              <div>
                <dt>Asked</dt>
                <dd>{whenLabel(row.createdAt)}</dd>
              </div>
              {row.customerPhone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${row.customerPhone}`} className="admin-call">
                      <Phone size={13} /> {row.customerPhone}
                    </a>
                  </dd>
                </div>
              )}
            </dl>
            <BankDetails bank={row.bank} />
            <div className="admin-actions">
              <button type="button" className="primary-button" disabled={busy === row.id} onClick={() => settle(row, "paid")}>
                Mark as paid
              </button>
              <button type="button" className="secondary-button" disabled={busy === row.id} onClick={() => settle(row, "rejected")}>
                Reject
              </button>
            </div>
          </article>
        ))}
      </div>

      {done.length > 0 && (
        <ul className="admin-payments">
          {done.map((row) => (
            <li key={row.id} data-focus={row.id}>
              <span>
                {row.customerName} · {row.status === "paid" ? "Paid" : "Rejected"}
              </span>
              <span>
                {formatNaira(row.amount)} · {whenLabel(row.handledAt || row.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Riders' Rider Change (invite rewards). HOKADA approves each one by paying it.
const RIDER_WITHDRAWAL_LOOK = {
  sending: { label: "Sending", tone: "tone-blue" },
  paid: { label: "Paid", tone: "tone-green" },
  failed: { label: "Failed · money back", tone: "tone-red" },
  review: { label: "Needs you", tone: "tone-orange" },
};

// Riders' instant earnings withdrawals (sent by Paystack). Shows the ones that
// need an admin: over the daily automatic amount, or Paystack refused.
function RiderEarningsWithdrawals() {
  const { data, error, loading, reload } = useAdminData("/api/admin/rider-withdrawals");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });
  const rows = data?.withdrawals || [];
  const waiting = rows.filter((row) => row.status === "review");
  const sending = rows.filter((row) => row.status === "sending");
  const done = rows.filter((row) => row.status === "paid" || row.status === "failed").slice(0, 10);

  async function act(row, action) {
    let note = null;
    if (action === "send" && !window.confirm(`Send ${formatNaira(row.amount)} to ${row.accountName} through Paystack now?`)) return;
    if (action === "paid" && !window.confirm(`Have you already sent ${formatNaira(row.amount)} to ${row.accountName} yourself?`)) return;
    if (action === "reject") {
      note = window.prompt("Why not? The money goes back to the rider's earnings.", "");
      if (note === null) return;
    }
    setBusy(row.id);
    setNotice({ error: "", message: "" });
    try {
      const result = await customerApiRequest(`/api/admin/rider-withdrawals/${row.id}`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      const status = result.withdrawal?.status;
      setNotice({
        error: "",
        message:
          result.note ||
          (status === "paid"
            ? `${formatNaira(row.amount)} to ${row.riderName} is paid. They've been told.`
            : status === "sending"
              ? `Paystack is sending ${formatNaira(row.amount)} to ${row.riderName}.`
              : status === "failed"
                ? `Not sent. ${formatNaira(row.amount)} is back in ${row.riderName}'s earnings.`
                : "Paystack still couldn't send it. See the reason on the card."),
      });
      await reload();
    } catch (actError) {
      setNotice({ error: actError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <SectionHeader title="Rider earnings withdrawals" loading={loading} onReload={reload} />
      <Notice error={error || notice.error} message={notice.message} />
      <p className="admin-footnote">
        Riders withdraw their earnings themselves and Paystack sends it in seconds (HOKADA pays the small Paystack fee).
        Up to {formatNaira(50000)} a day per rider goes automatically; bigger amounts, or anything Paystack refuses,
        wait here for you.
      </p>
      {loading && rows.length === 0 && <HokadaLoader compact message="Loading withdrawals…" />}
      {!loading && waiting.length === 0 && <p className="admin-empty">No rider withdrawals waiting for you.</p>}

      <div className="admin-list">
        {waiting.map((row) => (
          <article key={row.id} data-focus={row.id} className="admin-card">
            <div className="admin-card-top">
              <strong className="admin-rider-name">{row.riderName}</strong>
              <span className="admin-pill tone-orange">Send {formatNaira(row.amount)}</span>
            </div>
            {row.reason && (
              <div className="admin-fraud-warning" role="note">
                <strong>Why it's waiting</strong>
                <span>{row.reason}</span>
              </div>
            )}
            <dl className="admin-facts">
              <div>
                <dt>Asked</dt>
                <dd>{whenLabel(row.createdAt)}</dd>
              </div>
              <div>
                <dt>Bank</dt>
                <dd>
                  {row.bankName} ···{row.accountLast4} · {row.accountName}
                </dd>
              </div>
              {row.riderPhone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${row.riderPhone}`} className="admin-call">
                      <Phone size={13} /> {row.riderPhone}
                    </a>
                  </dd>
                </div>
              )}
            </dl>
            <div className="admin-actions">
              <button type="button" className="primary-button" disabled={busy === row.id} onClick={() => act(row, "send")}>
                Send via Paystack
              </button>
              <button type="button" className="secondary-button" disabled={busy === row.id} onClick={() => act(row, "paid")}>
                I paid it myself
              </button>
              <button type="button" className="secondary-button" disabled={busy === row.id} onClick={() => act(row, "reject")}>
                Reject
              </button>
            </div>
          </article>
        ))}
      </div>

      {[...sending, ...done].length > 0 && (
        <ul className="admin-payments">
          {[...sending, ...done].map((row) => (
            <li key={row.id} data-focus={row.id}>
              <span>
                {row.riderName} · <span className={`admin-pill ${RIDER_WITHDRAWAL_LOOK[row.status]?.tone || ""}`}>{RIDER_WITHDRAWAL_LOOK[row.status]?.label || row.status}</span>
              </span>
              <span>
                {formatNaira(row.amount)} · {whenLabel(row.paidAt || row.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RiderChangeWithdrawals() {
  const { data, error, loading, reload } = useAdminData("/api/admin/rider-bonus-withdrawals");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });
  const rows = data?.withdrawals || [];
  const open = rows.filter((row) => row.status === "requested");
  const done = rows.filter((row) => row.status !== "requested").slice(0, 10);

  async function settle(row, status) {
    let note = null;
    if (status === "paid") {
      if (!window.confirm(`Have you sent ${formatNaira(row.amount)} to ${row.bank.accountName} (${row.bank.bankName})?`)) return;
    } else {
      note = window.prompt("Why can't it be sent? The money goes back to the rider's Rider Change.", "");
      if (note === null) return;
    }
    setBusy(row.id);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest(`/api/admin/rider-bonus-withdrawals/${row.id}`, {
        method: "POST",
        body: JSON.stringify({ status, note }),
      });
      setNotice({
        error: "",
        message:
          status === "paid"
            ? `Marked ${formatNaira(row.amount)} to ${row.riderName} as paid. They've been told.`
            : `Rejected. ${formatNaira(row.amount)} went back to ${row.riderName}'s Rider Change.`,
      });
      await reload();
    } catch (settleError) {
      setNotice({ error: settleError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <SectionHeader title="Rider Change withdrawals" loading={loading} onReload={reload} />
      <Notice error={error || notice.error} message={notice.message} />
      <p className="admin-footnote">
        Riders earn Rider Change by inviting new riders and customers. Nothing is sent until you approve it: transfer
        the amount from HOKADA's account, then tap “Mark as paid”.
      </p>
      {loading && open.length === 0 && <HokadaLoader compact message="Loading money…" />}
      {!loading && open.length === 0 && <p className="admin-empty">No Rider Change withdrawals waiting.</p>}

      <div className="admin-list">
        {open.map((row) => (
          <article key={row.id} data-focus={row.id} className="admin-card">
            <div className="admin-card-top">
              <strong className="admin-rider-name">{row.riderName}</strong>
              <span className="admin-pill tone-orange">Send {formatNaira(row.amount)}</span>
            </div>
            <dl className="admin-facts">
              <div>
                <dt>Asked</dt>
                <dd>{whenLabel(row.createdAt)}</dd>
              </div>
              {row.riderPhone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${row.riderPhone}`} className="admin-call">
                      <Phone size={13} /> {row.riderPhone}
                    </a>
                  </dd>
                </div>
              )}
            </dl>
            {row.warnings?.length > 0 && (
              <div className="admin-fraud-warning" role="note">
                <strong>⚠️ Check before paying</strong>
                {row.warnings.map((warning) => (
                  <span key={warning}>{warning}</span>
                ))}
                <span>They may have invited themselves to earn the bonus. Reject if it's not a real friend.</span>
              </div>
            )}
            <BankDetails bank={row.bank} />
            <div className="admin-actions">
              <button type="button" className="primary-button" disabled={busy === row.id} onClick={() => settle(row, "paid")}>
                Mark as paid
              </button>
              <button type="button" className="secondary-button" disabled={busy === row.id} onClick={() => settle(row, "rejected")}>
                Reject
              </button>
            </div>
          </article>
        ))}
      </div>

      {done.length > 0 && (
        <ul className="admin-payments">
          {done.map((row) => (
            <li key={row.id} data-focus={row.id}>
              <span>
                {row.riderName} · {row.status === "paid" ? "Paid" : "Rejected"}
              </span>
              <span>
                {formatNaira(row.amount)} · {whenLabel(row.handledAt || row.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Money() {
  const { data, error, loading, reload } = useAdminData("/api/admin/money");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });
  const riders = data?.riders || [];
  const totalToPay = riders.reduce((sum, rider) => sum + Math.max(0, rider.balance.netToPay), 0);
  const totalHeld = riders.reduce((sum, rider) => sum + Math.max(0, rider.balance.groceryHeld), 0);

  async function record(rider, kind) {
    const suggested = kind === "payout" ? Math.max(0, rider.balance.netToPay) : Math.max(0, rider.balance.groceryHeld);
    const question =
      kind === "payout"
        ? `How much did you pay ${rider.fullName || "this rider"}? (₦)`
        : `How much grocery money did ${rider.fullName || "this rider"} send back? (₦)`;
    const answer = window.prompt(question, String(Math.round(suggested)));
    if (answer === null) return;
    const amount = Number(String(answer).replace(/[₦,\s]/g, ""));
    if (!Number.isInteger(amount) || amount < 1) {
      setNotice({ error: "Enter the amount in whole naira, e.g. 12000.", message: "" });
      return;
    }

    setBusy(rider.id);
    setNotice({ error: "", message: "" });
    try {
      await customerApiRequest(`/api/admin/riders/${rider.id}/payments`, {
        method: "POST",
        body: JSON.stringify({ kind, amount }),
      });
      setNotice({
        error: "",
        message:
          kind === "payout"
            ? `Recorded ${formatNaira(amount)} paid to ${rider.fullName}. They've been told.`
            : `Recorded ${formatNaira(amount)} returned by ${rider.fullName}.`,
      });
      await reload();
    } catch (recordError) {
      setNotice({ error: recordError.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <SectionHeader title="Rider money" loading={loading} onReload={reload} />
      <Notice error={error || notice.error} message={notice.message} />

      {data && (
        <div className="admin-stats">
          <Stat label="To pay riders" value={formatNaira(totalToPay)} />
          <Stat label="Grocery money with riders" value={formatNaira(totalHeld)} />
        </div>
      )}
      <p className="admin-footnote">
        Riders keep 80% of each delivery fee and withdraw it themselves any time; HOKADA sends it through Paystack
        straight away. If you pay a rider another way, tap “Record payout”. Unspent grocery money is taken off what
        they can withdraw automatically.
      </p>

      {loading && riders.length === 0 && <HokadaLoader compact message="Loading riders…" />}
      {!loading && riders.length === 0 && <p className="admin-empty">No approved riders yet.</p>}

      <div className="admin-list">
        {riders.map((rider) => {
          const { balance } = rider;
          return (
            <article key={rider.id} className="admin-card">
              <div className="admin-card-top">
                <strong className="admin-rider-name">{rider.fullName || "No name"}</strong>
                <span className={`admin-pill ${balance.netToPay > 0 ? "tone-orange" : balance.netToPay < 0 ? "tone-amber" : "tone-green"}`}>
                  {balance.netToPay > 0
                    ? `Pay ${formatNaira(balance.netToPay)}`
                    : balance.netToPay < 0
                      ? `Owes ${formatNaira(-balance.netToPay)}`
                      : "All settled"}
                </span>
              </div>

              <dl className="admin-facts">
                <div>
                  <dt>Earned</dt>
                  <dd>
                    {formatNaira(balance.earned)} total · {formatNaira(balance.paidOut)} paid
                  </dd>
                </div>
                <div>
                  <dt>Groceries</dt>
                  <dd>
                    {balance.groceryHeld > 0
                      ? `${formatNaira(balance.groceryHeld)} unspent, with rider`
                      : balance.groceryHeld < 0
                        ? `Rider paid ${formatNaira(-balance.groceryHeld)} of their own`
                        : "Nothing outstanding"}
                    {balance.floatInUse > 0 && ` · ${formatNaira(balance.floatInUse)} for shopping in progress`}
                  </dd>
                </div>
                {rider.phone && (
                  <div>
                    <dt>Phone</dt>
                    <dd>
                      <a href={`tel:${rider.phone}`} className="admin-call">
                        <Phone size={13} /> {rider.phone}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>

              {rider.bank ? (
                <BankDetails bank={rider.bank} />
              ) : (
                <p className="admin-float-missing">No bank details yet. The rider can add them under My money.</p>
              )}

              {rider.payments.length > 0 && (
                <ul className="admin-payments">
                  {rider.payments.map((payment) => (
                    <li key={payment.id}>
                      <span>
                        {payment.kind === "payout"
                          ? "Paid to rider"
                          : payment.kind === "grocery_reimbursed"
                            ? "Groceries paid back to rider"
                            : "Grocery money returned"}
                      </span>
                      <span>
                        {formatNaira(payment.amount)} · {whenLabel(payment.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="admin-actions">
                <button type="button" className="primary-button" disabled={busy === rider.id} onClick={() => record(rider, "payout")}>
                  Record payout
                </button>
                {balance.groceryHeld > 0 && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy === rider.id}
                    onClick={() => record(rider, "float_returned")}
                  >
                    Record money returned
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
