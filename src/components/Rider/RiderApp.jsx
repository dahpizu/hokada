import { createElement, useEffect, useRef, useState } from "react";
import { usePricesVersion } from "../../lib/prices";
import HokadaLoader from "../HokadaLoader";
import RiderLocationBroadcaster from "../RiderLocationBroadcaster";
import { openedFromPasswordReset, riderSupabase as supabase } from "../../lib/supabase";
import { PasskeyOffer } from "../PasskeyButtons";
import SetNewPassword from "../SetNewPassword";
import { riderApiRequest } from "../../lib/riderApi";
import NotificationBell from "../NotificationBell";
import LagosSkyline from "../LagosSkyline.jsx";
import { VEHICLE_TYPES } from "../../../shared/vehicles.js";
import RiderTrackingChat from "./RiderTrackingChat";
import RiderAuth from "./RiderAuth";
import { ErrandJobDetails, ReceiptCapture } from "./ErrandRiderPanel";
import { pickupLabel } from "../../../shared/errandStops.js";
import RiderMoneyCard from "./RiderMoneyCard";
import RiderInvite from "./RiderInvite";
import RiderHandover from "./RiderHandover";
import { orderNeedsCode } from "../../../shared/handover.js";
import { appOnScreen, trackVisit, trackVisitsOnReturn } from "../../lib/visits";
import RiderProfilePage from "./RiderProfilePage";
import RiderVerification from "./RiderVerification";
import { askFirst } from "../../lib/permissionPrimer";
import AppUpdateButton from "../AppUpdateButton";
import UpcomingJobs from "./UpcomingJobs";
import TripPanel from "./TripPanel";
import { MAX_TRIP_JOBS } from "../../../shared/trips.js";
import { scrollToTop } from "../../lib/scrollToTop";
import NotificationPrompt from "../NotificationPrompt";
import InstallPrompt from "../InstallPrompt";
import AnnouncementBanner from "../AnnouncementBanner";
import RiderJobAlert from "./RiderJobAlert";
import { describeSchedule } from "../../../shared/deliverySlots.js";
import { isChatAvailableStatus } from "../../../shared/deliveryState.js";
import { isPet, packageLabel } from "../../../shared/pricing.js";
import {
  Bike,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Power,
  RefreshCw,
  Truck,
  User,
  XCircle,
  Zap,
  Navigation,
  Flag,
  History,
  ShoppingBasket,
  Wallet,
} from "lucide-react";

const RIDER_TABS = [
  { id: "jobs", label: "Jobs", icon: Package },
  { id: "earnings", label: "Earnings", icon: Wallet },
  { id: "history", label: "History", icon: History },
  { id: "profile", label: "Profile", icon: User },
];

function tabFromHash() {
  const id = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  return RIDER_TABS.some((tab) => tab.id === id) ? id : "jobs";
}

// "#/jobs/<id>" (from a notification): the job it was about.
function jobFromHash() {
  const match = window.location.hash.match(/^#\/?jobs\/([0-9a-f-]{36})$/i);
  return match ? match[1] : null;
}

const ACTIVE_STATUSES = [
  "accepted",
  "in_transit",
  "arrived",
  "collected",
  "going_to_dropoff",
  "arrived_at_dropoff",
];



export default function RiderApp() {
  usePricesVersion();
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [resettingPassword, setResettingPassword] = useState(openedFromPasswordReset);
  const [riderProfile, setRiderProfile] = useState(null);
  const riderVehicle = riderProfile?.vehicle_type ? VEHICLE_TYPES[riderProfile.vehicle_type] : null;
  const [, setProfileLoading] = useState(false);
  const [deliveryHistory, setDeliveryHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [todayStats, setTodayStats] = useState({
    deliveries: 0,
    earnings: 0,
  });

  const [isOnline, setIsOnline] = useState(false);
  const [availableDelivery, setAvailableDelivery] = useState(null);
  const [activeDelivery, setActiveDeliveryState] = useState(null);
  // A combined scheduled trip: every delivery the rider is carrying.
  const [trip, setTrip] = useState([]);
  const [tripSuggestions, setTripSuggestions] = useState([]);
  const focusIdRef = useRef(null);

  // Show one delivery of the trip, and keep the trip list in step with it.
  function setActiveDelivery(next) {
    setActiveDeliveryState(next);
    if (next?.id) {
      focusIdRef.current = next.id;
      setTrip((list) => list.map((item) => (item.id === next.id ? next : item)));
    }
  }

  function focusDelivery(id) {
    const next = trip.find((item) => item.id === id);
    if (next) {
      setActiveDelivery(next);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTabState] = useState(tabFromHash);
  const [showVerification, setShowVerification] = useState(false);

  function setTab(next) {
    setTabState(next);
    window.history.replaceState(null, "", `#/${next}`);
    scrollToTop();
  }

  useEffect(() => {
    const onHashChange = () => {
      setTabState(tabFromHash());
      scrollToTop();
      // Opened from a notification about a job: show that job.
      if (jobFromHash()) void loadDeliveryRef.current?.(false);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // The whole screen (page behind the app and the phone's status bar) takes the online/offline colour.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("rider-online", isOnline);
    root.classList.toggle("rider-offline", !isOnline);
    const meta = document.querySelector('meta[name="theme-color"]');
    const previous = meta?.getAttribute("content");
    meta?.setAttribute("content", isOnline ? "#0a3a34" : "#1e293b");
    return () => {
      root.classList.remove("rider-online", "rider-offline");
      if (meta && previous) meta.setAttribute("content", previous);
    };
  }, [isOnline]);

  // New riders get a welcome email after verifying their email (the server sends it once).
  const sessionUser = session?.user;
  useEffect(() => {
    if (!sessionUser?.id || !sessionUser.email_confirmed_at) return;
    if (sessionUser.app_metadata?.emails?.rider_welcome) return;
    riderApiRequest("/api/welcome", { method: "POST" }).catch(() => {});
  }, [sessionUser?.id, sessionUser?.email_confirmed_at, sessionUser?.app_metadata?.emails?.rider_welcome]);

  const activeDeliveryRef = useRef(null);
  const riderProfileRef = useRef(null);
  const loadDeliveryRef = useRef(null);
  // Where the rider is, so jobs near them come first. Only while online.
  const positionRef = useRef(null);
  const lastLocationSentRef = useRef(0);
  useEffect(() => {
    if (!isOnline || !navigator.geolocation) return undefined;
    let active = true;
    const locate = () =>
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (!active) return;
          positionRef.current = { lat: coords.latitude, lng: coords.longitude };
          // Every few minutes, HOKADA keeps where you are while online (for safety).
          if (Date.now() - lastLocationSentRef.current < 4 * 60 * 1000) return;
          lastLocationSentRef.current = Date.now();
          riderApiRequest("/api/rider/location", {
            method: "POST",
            body: JSON.stringify({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
          }).catch(() => {
            lastLocationSentRef.current = 0;
          });
        },
        () => {},
        { maximumAge: 60000, timeout: 15000 }
      );
    let timer;
    // Explain first (once) so the rider taps Allow on the phone's pop-up.
    askFirst("location").then((answer) => {
      if (!active || answer !== "go") return;
      locate();
      timer = window.setInterval(locate, 30000);
    });
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOnline]);

  useEffect(() => {
    activeDeliveryRef.current = activeDelivery;
  }, [activeDelivery]);

  useEffect(() => {
    riderProfileRef.current = riderProfile;
  }, [riderProfile]);

  /*
   * =========================================
   * RIDER PROFILE
   * =========================================
   */

  async function loadRiderProfile(userId) {
    if (!supabase || !userId) return null;

    try {
      setProfileLoading(true);
      const { profile: data } = await riderApiRequest("/api/rider/profile");

      setRiderProfile(data);
      riderProfileRef.current = data;

      const approved = data?.approval_status === "approved";
      setIsOnline(approved && Boolean(data?.is_online));

      if (!approved && !data?.verification_required) {
        setMessage("Your rider account is awaiting approval.");
      }

      return data;
    } catch (error) {
      console.error("Rider profile error:", error);
      return null;
    } finally {
      setProfileLoading(false);
    }
  }

  /*
   * =========================================
   * DELIVERY HISTORY
   * =========================================
   */

  async function loadDeliveryHistory(riderId) {
    if (!supabase || !riderId) return;

    try {
      setHistoryLoading(true);
      const { deliveries } = await riderApiRequest("/api/rider/history");
      setDeliveryHistory(deliveries || []);
    } catch (error) {
      console.error("Delivery history error:", error);
    } finally {
      setHistoryLoading(false);
    }
  }

  /*
   * =========================================
   * TODAY'S STATS
   * =========================================
   */

  async function loadTodayStats(riderId) {
    if (!supabase || !riderId) return;

    try {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const result = await riderApiRequest(
        `/api/rider/today-stats?start=${encodeURIComponent(startOfToday.toISOString())}`
      );
      setTodayStats(result);
    } catch (error) {
      console.error("Today's rider stats error:", error);
    }
  }

  /*
   * =========================================
   * RIDER AUTHENTICATION
   * =========================================
   */

  useEffect(() => {
    let mounted = true;

    async function loadSession() {
      if (!supabase) {
        if (mounted) setAuthLoading(false);
        return;
      }

      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      if (error) {
        console.error("Could not load rider session:", error);
      }

      if (mounted) {
        setSession(session || null);
        setAuthLoading(false);
      }
    }

    void loadSession();

    if (!supabase) {
      return () => {
        mounted = false;
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setResettingPassword(true);
      if (mounted) setSession(session);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Count the visit for HOKADA's Visitors list (after we know who's signed in).
  const visitUserId = session?.user?.id || "";
  useEffect(() => {
    if (authLoading) return;
    // A sign-in change while the app sits paused in the background (e.g.
    // signing in to Admin on the same phone) isn't a visit.
    if (!appOnScreen()) return;
    trackVisit("rider", supabase);
  }, [authLoading, visitUserId]);

  useEffect(() => trackVisitsOnReturn("rider", supabase), []);

  async function handleLogout() {
    if (!supabase) return;

    try {
      await riderApiRequest("/api/rider/online-status", {
        method: "POST",
        body: JSON.stringify({ isOnline: false }),
      });
    } catch (error) {
      console.error("Could not take rider offline before logout:", error);
      setMessage("Could not safely go offline. Try again before logging out.");
      return;
    }

    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Logout error:", error);
      setMessage("Could not log out. Please try again.");
      return;
    }

    clearRiderSession();
  }

  // The account no longer exists, so just drop the local session.
  async function handleAccountDeleted() {
    await supabase?.auth.signOut({ scope: "local" }).catch(() => {});
    clearRiderSession();
  }

  function clearRiderSession() {
    setSession(null);
    setRiderProfile(null);
    setAvailableDelivery(null);
    setActiveDelivery(null);
    setDeliveryHistory([]);
    setTodayStats({ deliveries: 0, earnings: 0 });
    setIsOnline(false);
    setMessage("");
  }

  /*
   * =========================================
   * LOAD DELIVERIES
   * =========================================
   */

  async function loadDelivery(showLoading = true, riderId = null) {
    if (!supabase) {
      setMessage("Supabase is not configured.");
      setLoading(false);
      return;
    }

    const currentRiderId =
      riderId || session?.user?.id || riderProfileRef.current?.id || null;

    if (!currentRiderId) {
      if (showLoading) setLoading(false);
      return;
    }

    try {
      if (showLoading) {
        setLoading(true);
        setMessage("");
      }

      const {
        activeDelivery: serverActive,
        activeDeliveries = [],
        availableDelivery: available,
        tripSuggestions: suggestions = [],
      } = await riderApiRequest(
        `/api/rider/deliveries?${new URLSearchParams({
          ...(positionRef.current
            ? { lat: positionRef.current.lat.toFixed(5), lng: positionRef.current.lng.toFixed(5) }
            : {}),
          ...(jobFromHash() ? { prefer: jobFromHash() } : {}),
        })}`
      );

      const allActive = activeDeliveries.length ? activeDeliveries : serverActive ? [serverActive] : [];
      setTrip(allActive);
      setTripSuggestions(suggestions);
      // Stay on the delivery the rider was looking at (or the one a
      // notification was about), if it's still active.
      const linked = allActive.find((item) => item.id === jobFromHash());
      if (linked) focusIdRef.current = linked.id;
      const active = allActive.find((item) => item.id === focusIdRef.current) || allActive[0] || null;
      if (active) focusIdRef.current = active.id;

      if (active) {
        setActiveDeliveryState((previous) => {
          if (
            previous?.id === active.id &&
            previous.status === active.status &&
            previous.payment_status === active.payment_status &&
            previous.updated_at === active.updated_at
          ) {
            return previous;
          }

          return active;
        });

        setAvailableDelivery(null);

        if (showLoading) setLoading(false);

        return;
      }

      setAvailableDelivery((previous) => {
        if (
          previous?.id === available?.id &&
          previous?.status === available?.status &&
          previous?.updated_at === available?.updated_at
        ) {
          return previous;
        }

        return available || null;
      });

      setActiveDeliveryState(null);
      focusIdRef.current = null;

      if (activeDeliveryRef.current?.id) {
        void Promise.all([
          loadDeliveryHistory(currentRiderId),
          loadTodayStats(currentRiderId),
        ]);
      }

      if (showLoading) setLoading(false);
    } catch (error) {
      console.error("Load delivery error:", error);

      if (showLoading) {
        setMessage(error.message || "Something went wrong while loading deliveries.");
        setLoading(false);
      }
    }
  }

  /*
   * =========================================
   * INITIAL RIDER DATA + SERVER POLLING
   * =========================================
   */

  useEffect(() => {
    if (!session || !supabase) return;

    let cancelled = false;
    const riderId = session.user.id;

    async function initializeRider() {
      await loadRiderProfile(riderId);

      if (cancelled) return;

      await Promise.all([
        loadDeliveryRef.current?.(true, riderId),
        loadDeliveryHistory(riderId),
        loadTodayStats(riderId),
      ]);
    }

    void initializeRider();

    const refreshTimer = window.setInterval(() => {
      if (!cancelled) {
        void loadDeliveryRef.current?.(false, riderId);
      }
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [session]);

  /*
   * =========================================
   * ACCEPT DELIVERY
   * =========================================
   */

  async function acceptDelivery() {
    if (!availableDelivery || !supabase || !session?.user?.id) {
      return;
    }

    try {
      setActionLoading(true);
      setMessage("");

      const { delivery } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(availableDelivery.id)}/accept`,
        { method: "POST", body: "{}" }
      );

      setActiveDelivery(delivery);
      setAvailableDelivery(null);
      setMessage(
        delivery?.status === "awaiting_payment"
          ? "It's yours! The customer is paying now. Wait for “Paid ✅” before you set off."
          : "Delivery accepted successfully."
      );
    } catch (error) {
      console.error("Accept delivery error:", error);
      setMessage(error.message || "Could not accept this delivery.");
    } finally {
      setActionLoading(false);
    }
  }

  loadDeliveryRef.current = loadDelivery;

  /*
   * =========================================
   * UPDATE DELIVERY STATUS
   * =========================================
   */

  async function updateDeliveryStatus(status, code) {
    if (!activeDelivery || !supabase || !session?.user?.id) {
      return;
    }

    /*
     * Never allow the rider interface to complete a delivery
     * before payment has been confirmed.
     */
    if (status === "delivered" && activeDelivery.payment_status !== "paid") {
      setMessage(
        "The delivery cannot be completed until the customer's payment is confirmed."
      );
      return;
    }

    try {
      setActionLoading(true);
      setMessage("");

      const { delivery } = await riderApiRequest(
        `/api/rider/deliveries/${encodeURIComponent(activeDelivery.id)}/status`,
        { method: "POST", body: JSON.stringify(code ? { status, code } : { status }) }
      );

      setActiveDelivery(delivery);
      if (delivery?.status === "delivered" && trip.length > 1) void loadDelivery(false);
      // A finished delivery can mean HOKADA now needs this rider's NIN and ID.
      if (delivery?.status === "delivered" && session?.user?.id) void loadRiderProfile(session.user.id);
    } catch (error) {
      console.error("Status update error:", error);
      setMessage(error.message || "Could not update delivery status.");
    } finally {
      setActionLoading(false);
    }
  }

  /*
   * =========================================
   * ONLINE / OFFLINE
   * =========================================
   */

  async function updateOnlineStatus(nextStatus) {
    if (!supabase || !session?.user?.id) return;

    const previousStatus = isOnline;
    setIsOnline(nextStatus);
    setMessage("");

    try {
      const result = await riderApiRequest("/api/rider/online-status", {
        method: "POST",
        body: JSON.stringify({ isOnline: nextStatus }),
      });
      setIsOnline(result.isOnline);
      setRiderProfile((profile) =>
        profile ? { ...profile, is_online: result.isOnline } : profile
      );
    } catch (error) {
      console.error("Could not update rider online status:", error);
      setIsOnline(previousStatus);
      setMessage(error.message || "Could not update your online status.");
    }
  }

  /*
   * =========================================
   * STATUS LABEL
   * =========================================
   */

  function getStatusLabel(status) {
    switch (status) {
      case "awaiting_payment":
        return "Waiting for payment";
      case "accepted":
        return "Accepted";
      case "in_transit":
        return "Going to pickup";
      case "arrived":
        return "Arrived at pickup";
      case "collected":
        return "Package collected";
      case "going_to_dropoff":
        return "Going to drop-off";
      case "arrived_at_dropoff":
        return "At drop-off";
      case "delivered":
        return "Delivered";
      default:
        return status || "Unknown";
    }
  }

  /*
   * =========================================
   * AUTH LOADING SCREEN
   * =========================================
   */

  if (authLoading) {
    return (
      <HokadaLoader full message="Checking your account" />
    );
  }

  /*
   * =========================================
   * LOGIN / SIGNUP
   * =========================================
   */

  if (session && resettingPassword) {
    return (
      <SetNewPassword
        client={supabase}
        isRider
        onDone={() => {
          setResettingPassword(false);
          window.history.replaceState(null, "", window.location.pathname);
        }}
      />
    );
  }

  if (!session) {
    return (
      <RiderAuth
        onLogin={(user) => {
          setSession({ user });
        }}
      />
    );
  }

  /*
   * =========================================
   * DELIVERY STAGES
   * =========================================
   */

  const isPickupStage =
    activeDelivery &&
    ["accepted", "in_transit", "arrived", "collected"].includes(
      activeDelivery.status
    );

  const isDropoffStage =
    activeDelivery &&
    ["collected", "going_to_dropoff", "arrived_at_dropoff"].includes(
      activeDelivery.status
    );

  /*
   * =========================================
   * RIDER APP
   * =========================================
   */

  // The verify step replaces Jobs while waiting for approval, when the rider opens it,
  // and (compulsory) once HOKADA needs their NIN and ID, but never mid-delivery.
  const idNowRequired =
    riderProfile?.approval_status === "approved" &&
    riderProfile.full_check_required &&
    !riderProfile.identity_verified &&
    !activeDelivery;
  const showIdStep = Boolean(
    (riderProfile?.verification_required && riderProfile.approval_status !== "approved") || showVerification || idNowRequired
  );

  return (
    <div className={`rider-app ${isOnline ? "is-online" : "is-offline"}`}>
      {/* hokada.ng background: navy sky, slow glowing colours, Lagos skyline. */}
      <div className="rider-bg" aria-hidden="true">
        <span className="rider-bg-blob rider-bg-blob-a" />
        <span className="rider-bg-blob rider-bg-blob-b" />
        <span className="rider-bg-blob rider-bg-blob-c" />
        <LagosSkyline className="rider-bg-skyline" />
      </div>
      <header className="rider-header">
        <div className="rider-header-brand">
          <img src={`${import.meta.env.BASE_URL}hokada-rider-icon.svg`} alt="" className="rider-header-icon" />
          <div>
            <div className="rider-brand">
              HOKADA <span>RIDER</span>
            </div>
            <div className="rider-subtitle">Delivery partner dashboard</div>
          </div>
        </div>

        <div className="rider-header-actions">
          {session?.user?.id && (
            <NotificationBell
              apiRequest={riderApiRequest}
              path="/api/rider/notifications"
              storageKey={`rider:${session.user.id}`}
            />
          )}
          <AppUpdateButton
            onRefresh={() =>
              session?.user?.id
                ? Promise.allSettled([loadRiderProfile(session.user.id), loadDelivery(false)])
                : undefined
            }
          />
        </div>
      </header>

      {riderProfile && riderProfile.approval_status !== "approved" ? (
        // Not approved yet: say what's left instead of offering to go online.
        <div className="rider-status-strip rider-status-waiting" role="status">
          {riderProfile.approval_status === "rejected"
            ? "Your rider account was not approved"
            : ["submitted", "verified"].includes(riderProfile.kyc_status)
              ? "⏳ HOKADA is checking your details. No jobs until you're approved."
              : "⏳ Not approved yet. Send the form below to get jobs."}
        </div>
      ) : (
        <button
          type="button"
          className="rider-status-strip"
          onClick={() => updateOnlineStatus(!isOnline)}
          aria-label={isOnline ? "You are online. Tap to go offline." : "You are offline. Tap to go online."}
        >
          <span className="rider-status-dot" aria-hidden="true" />
          {isOnline
            ? "You're online — new jobs will reach you"
            : "You're offline — tap here to go online and get jobs"}
        </button>
      )}

      <main className="rider-content rider-tabbed">
        {tab === "jobs" && riderProfile && showIdStep && (
          <>
            {showVerification && (
              <button type="button" className="rider-secondary-button kyc-back" onClick={() => setShowVerification(false)}>
                ← Back to jobs
              </button>
            )}
            {riderProfile.approval_status === "rejected" ? (
              <div className="rider-empty-card">
                <XCircle size={28} />
                <strong>Your rider account was not approved</strong>
                <span>Please contact HOKADA support.</span>
              </div>
            ) : (
              <>
                <RiderVerification
                  vehicleType={riderProfile.vehicle_type}
                  onSubmitted={() => loadRiderProfile(session.user.id)}
                />
                {riderProfile.approval_status !== "approved" && <RiderInvite />}
              </>
            )}
          </>
        )}

        {tab === "jobs" && !(riderProfile && showIdStep) && (
          <>
        {riderProfile && !riderProfile.phone && (
          <button type="button" className="rider-profile-alert" onClick={() => setTab("profile")}>
            Add your phone number in Profile so customers and HOKADA can reach you →
          </button>
        )}
        {riderProfile?.approval_status === "approved" && riderProfile.phone && !riderProfile.bank_checked_at && (
          <button type="button" className="rider-shopping-hint" onClick={() => setTab("earnings")}>
            🛒 Add your bank account in Earnings to also get shopping jobs →
          </button>
        )}

        <InstallPrompt app="rider" />
        <NotificationPrompt
          app="rider"
          apiRequest={riderApiRequest}
          urgent={riderProfile?.approval_status === "approved"}
          message={
            riderProfile?.approval_status === "approved"
              ? "You'll miss new jobs and customer messages when the app is closed. Turn them on so jobs reach you."
              : ""
          }
        />
        <PasskeyOffer client={supabase} app="rider" />
        <AnnouncementBanner audience="riders" apiRequest={riderApiRequest} />
        {isOnline && !activeDelivery && (
          <RiderJobAlert
            job={availableDelivery}
            onView={() => {
              setTab("jobs");
              window.setTimeout(() => document.querySelector(".rider-job-card")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
            }}
          />
        )}

        {riderProfile?.approval_status === "approved" && (
          <button
            type="button"
            className={`rider-big-switch ${isOnline ? "online" : "offline"}`}
            onClick={() => updateOnlineStatus(!isOnline)}
            role="switch"
            aria-checked={isOnline}
          >
            <span className="rider-big-switch-text">
              <strong>{isOnline ? "You're online" : "You're offline"}</strong>
              <span>{isOnline ? "Getting new jobs. Tap to go offline." : "Tap to go online and get jobs."}</span>
            </span>
            <span className="rider-big-switch-track" aria-hidden="true">
              <span className="rider-big-switch-knob">
                <Power size={16} />
              </span>
            </span>
          </button>
        )}

        {/* Shown just above the tab bar, so it's seen wherever the button was. */}
        {message && (
          <div className="rider-message rider-message-toast" role="alert">
            <span>{message}</span>
            <button type="button" onClick={() => setMessage("")} aria-label="Close message">
              ×
            </button>
          </div>
        )}

        <section className="rider-section-heading">
          <div>
            <span className="rider-eyebrow">RIDER DASHBOARD</span>

            <h1>
              {trip.length > 1
                ? `Your trip · ${trip.length} deliveries`
                : activeDelivery
                  ? "Your active delivery"
                  : "Available deliveries"}
            </h1>
          </div>

          <button
            className="rider-refresh-button"
            onClick={() => loadDelivery(true, session.user.id)}
            disabled={loading}
          >
            <RefreshCw size={18} className={loading ? "rider-spin" : ""} />
          </button>
        </section>

        {loading ? (
          <HokadaLoader compact message="Checking for deliveries…" />
        ) : activeDelivery ? (
          <>
            {(trip.length > 1 || tripSuggestions.length > 0) && (
              <TripPanel
                trip={trip}
                focusedId={activeDelivery.id}
                suggestions={isOnline ? tripSuggestions : []}
                onFocus={focusDelivery}
                onAdded={(delivery) => {
                  setActiveDelivery(delivery);
                  void loadDelivery(false);
                }}
              />
            )}
            <section className="rider-active-card">
              <div className="rider-active-top">
                <div className="rider-active-label">
                  <Truck size={19} />
                  <span>ACTIVE DELIVERY</span>
                </div>

                <span className="rider-status-pill">
                  {getStatusLabel(activeDelivery.status)}
                </span>
              </div>

              <div className="rider-delivery-id">
                Delivery #{activeDelivery.id.slice(0, 8)}
              </div>

              <div className="rider-route">
                <div className="rider-route-item">
                  <div className="rider-route-icon pickup">
                    <MapPin size={18} />
                  </div>

                  <div>
                    <span>Pickup</span>
                    <strong>
                      {pickupLabel(activeDelivery)}
                    </strong>
                  </div>
                </div>

                <div className="rider-route-line" />

                <div className="rider-route-item">
                  <div className="rider-route-icon dropoff">
                    <MapPin size={18} />
                  </div>

                  <div>
                    <span>Drop-off</span>
                    <strong>
                      {activeDelivery.dropoff_address || "Drop-off location"}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="rider-customer">
                <div className="rider-customer-icon">
                  <User size={19} />
                </div>

                <div>
                  <span>Customer</span>
                  <strong>
                    {activeDelivery.customer_name || "HOKADA Customer"}
                  </strong>
                </div>

                {isChatAvailableStatus(activeDelivery.status) && (
                  <button
                    type="button"
                    className="rider-call-button"
                    aria-label="Chat with customer"
                    title="Chat with customer"
                    onClick={() => window.dispatchEvent(new Event("hokada:open-rider-chat"))}
                  >
                    <MessageCircle size={18} />
                  </button>
                )}
                {activeDelivery.customer_phone && (
                  <a
                    href={`tel:${activeDelivery.customer_phone}`}
                    className="rider-call-button"
                    aria-label="Call customer"
                    title="Call customer"
                  >
                    <Phone size={18} />
                  </a>
                )}
              </div>

              {activeDelivery.recipient_phone &&
                activeDelivery.recipient_phone !== activeDelivery.customer_phone && (
                  <div className="rider-customer">
                    <div className="rider-customer-icon">
                      <MapPin size={19} />
                    </div>

                    <div>
                      <span>Receiver at drop-off</span>
                      <strong>{activeDelivery.recipient_name || "Receiver"}</strong>
                    </div>

                    <a
                      href={`tel:${activeDelivery.recipient_phone}`}
                      className="rider-call-button"
                      aria-label="Call receiver"
                      title="Call receiver"
                    >
                      <Phone size={18} />
                    </a>
                  </div>
                )}

              {activeDelivery.delivery_kind === "errand" && (
                <ErrandJobDetails
                  delivery={activeDelivery}
                  onUpdated={setActiveDelivery}
                  onClosed={(text) => {
                    setMessage(text);
                    void loadDelivery(false);
                  }}
                />
              )}
            </section>

            {activeDelivery.status === "awaiting_payment" && (
              <section className="rider-waiting-pay">
                <strong>Waiting for the customer to pay</strong>
                <span>
                  Don’t set off yet. We’ll buzz you as soon as it’s paid
                  {activeDelivery.rider_found_at
                    ? ` (they have until ${new Date(Date.parse(activeDelivery.rider_found_at) + 10 * 60 * 1000).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })})`
                    : ""}
                  . If they don’t pay, the job closes and you’re free for the next one.
                </span>
                <button
                  type="button"
                  className="rider-decline-button"
                  disabled={actionLoading}
                  onClick={async () => {
                    if (!window.confirm("Let go of this job? Another rider will get it.")) return;
                    try {
                      setActionLoading(true);
                      await riderApiRequest(
                        `/api/rider/deliveries/${encodeURIComponent(activeDelivery.id)}/release`,
                        { method: "POST", body: "{}" }
                      );
                      setActiveDelivery(null);
                      setMessage("You let go of the job. You're free for the next one.");
                      await loadDelivery(false);
                    } catch (error) {
                      setMessage(error.message || "Could not let go of this job.");
                    } finally {
                      setActionLoading(false);
                    }
                  }}
                >
                  I can’t wait, let it go
                </button>
              </section>
            )}

            {/* PICKUP SECTION */}

            {isPickupStage && (
              <section className="rider-pickup-section">
                <div className="rider-pickup-header">
                  <div className="rider-pickup-icon">
                    <MapPin size={24} />
                  </div>

                  <div>
                    <span>PICKUP JOURNEY</span>
                    <h2>
                      {activeDelivery.delivery_kind === "errand"
                        ? "Do the shopping"
                        : "Get the package"}
                    </h2>
                  </div>
                </div>

                <div className="rider-pickup-route">
                  <div className="rider-pickup-destination">
                    <div className="rider-pickup-dot">
                      <MapPin size={17} />
                    </div>

                    <div>
                      <span>PICKUP LOCATION</span>
                      <strong>
                        {pickupLabel(activeDelivery)}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="rider-pickup-progress">
                  {[
                    {
                      status: "accepted",
                      label: "Accepted",
                      icon: <CheckCircle2 size={18} />,
                      done: [
                        "accepted",
                        "in_transit",
                        "arrived",
                        "collected",
                      ].includes(activeDelivery.status),
                    },
                    {
                      status: "in_transit",
                      label: "Going to pickup",
                      icon: <Navigation size={18} />,
                      done: ["in_transit", "arrived", "collected"].includes(
                        activeDelivery.status
                      ),
                    },
                    {
                      status: "arrived",
                      label: "Arrived",
                      icon: <MapPin size={18} />,
                      done: ["arrived", "collected"].includes(
                        activeDelivery.status
                      ),
                    },
                    {
                      status: "collected",
                      label: "Package collected",
                      icon: <Package size={18} />,
                      done: activeDelivery.status === "collected",
                    },
                  ].map((step) => (
                    <div
                      className={`rider-pickup-step ${
                        step.done ? "completed" : ""
                      }`}
                      key={step.status}
                    >
                      <div className="rider-pickup-step-icon">{step.icon}</div>
                      <span>{step.label}</span>
                    </div>
                  ))}
                </div>

                <div className="rider-pickup-action">
                  {activeDelivery.status === "accepted" && (
                    <>
                      <div className="rider-pickup-action-icon">
                        <Zap size={25} />
                      </div>

                      <div className="rider-pickup-action-text">
                        <strong>Ready to go?</strong>
                        <span>Start your trip to the pickup location.</span>
                      </div>

                      <button
                        className="rider-pickup-button"
                        onClick={() => updateDeliveryStatus("in_transit")}
                        disabled={actionLoading}
                      >
                        <Bike size={18} />
                        Go to pickup
                      </button>
                    </>
                  )}

                  {activeDelivery.status === "in_transit" && (
                    <>
                      <div className="rider-pickup-action-icon">
                        <Navigation size={25} />
                      </div>

                      <div className="rider-pickup-action-text">
                        <strong>Heading to pickup</strong>
                        <span>
                          Your live location is being shared with the customer.
                        </span>
                      </div>

                      <button
                        className="rider-pickup-button"
                        onClick={() => updateDeliveryStatus("arrived")}
                        disabled={actionLoading}
                      >
                        <MapPin size={18} />I have arrived
                      </button>
                    </>
                  )}

                  {activeDelivery.status === "arrived" &&
                    activeDelivery.delivery_kind === "errand" && (
                      activeDelivery.receipt_path ? (
                        <>
                          <div className="rider-pickup-action-icon success">
                            <CheckCircle2 size={25} />
                          </div>

                          <div className="rider-pickup-action-text">
                            <strong>Receipt saved</strong>
                            <span>Pack the groceries and head to the customer.</span>
                          </div>

                          <button
                            className="rider-pickup-button"
                            onClick={() => updateDeliveryStatus("collected")}
                            disabled={actionLoading}
                          >
                            <Package size={18} />
                            Groceries bought
                          </button>
                        </>
                      ) : (
                        <ReceiptCapture
                          delivery={activeDelivery}
                          onSaved={setActiveDelivery}
                        />
                      )
                    )}

                  {activeDelivery.status === "arrived" &&
                    activeDelivery.delivery_kind !== "errand" && (
                    <>
                      <div className="rider-pickup-action-icon">
                        <Package size={25} />
                      </div>

                      <div className="rider-pickup-action-text">
                        <strong>You're at pickup</strong>
                        <span>Collect the package from the customer.</span>
                      </div>

                      <button
                        className="rider-pickup-button"
                        onClick={() => updateDeliveryStatus("collected")}
                        disabled={actionLoading}
                      >
                        <Package size={18} />
                        Package collected
                      </button>
                    </>
                  )}

                  {activeDelivery.status === "collected" && (
                    <>
                      <div className="rider-pickup-action-icon success">
                        <CheckCircle2 size={25} />
                      </div>

                      <div className="rider-pickup-action-text">
                        <strong>Package collected</strong>
                        <span>
                          The package is now with you. Proceed to the drop-off.
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </section>
            )}

            {/* DROP-OFF SECTION */}

            {isDropoffStage && (
              <section className="rider-dropoff-section">
                <div className="rider-dropoff-header">
                  <div className="rider-dropoff-icon">
                    <Flag size={24} />
                  </div>

                  <div>
                    <span>DROP-OFF JOURNEY</span>
                    <h2>Deliver the package</h2>
                  </div>
                </div>

                <div className="rider-dropoff-destination">
                  <div className="rider-dropoff-location-icon">
                    <Flag size={19} />
                  </div>

                  <div>
                    <span>DROP-OFF LOCATION</span>
                    <strong>
                      {activeDelivery.dropoff_address || "Drop-off location"}
                    </strong>
                  </div>
                </div>

                <div className="rider-dropoff-progress">
                  {[
                    {
                      status: "collected",
                      label: "Package collected",
                      icon: <Package size={18} />,
                      active: [
                        "collected",
                        "going_to_dropoff",
                        "arrived_at_dropoff",
                      ].includes(activeDelivery.status),
                    },
                    {
                      status: "going_to_dropoff",
                      label: "Going to drop-off",
                      icon: <Navigation size={18} />,
                      active: [
                        "going_to_dropoff",
                        "arrived_at_dropoff",
                      ].includes(activeDelivery.status),
                    },
                    {
                      status: "arrived_at_dropoff",
                      label: "Arrived",
                      icon: <MapPin size={18} />,
                      active: activeDelivery.status === "arrived_at_dropoff",
                    },
                    {
                      status: "delivered",
                      label: "Delivered",
                      icon: <CheckCircle2 size={18} />,
                      active: activeDelivery.status === "delivered",
                    },
                  ].map((step) => (
                    <div
                      className={`rider-dropoff-step ${
                        step.active ? "active" : ""
                      }`}
                      key={step.status}
                    >
                      <div className="rider-dropoff-step-icon">{step.icon}</div>
                      <span>{step.label}</span>
                    </div>
                  ))}
                </div>

                <div className="rider-dropoff-action">
                  {activeDelivery.status === "collected" && (
                    <>
                      <div className="rider-dropoff-action-icon">
                        <Navigation size={26} />
                      </div>

                      <div className="rider-dropoff-action-text">
                        <strong>Ready for drop-off</strong>
                        <span>
                          Start your trip to the customer's drop-off location.
                        </span>
                      </div>

                      <button
                        className="rider-dropoff-button"
                        onClick={() => updateDeliveryStatus("going_to_dropoff")}
                        disabled={actionLoading}
                      >
                        <Navigation size={18} />
                        Go to drop-off
                      </button>
                    </>
                  )}

                  {activeDelivery.status === "going_to_dropoff" && (
                    <>
                      <div className="rider-dropoff-action-icon">
                        <Navigation size={26} />
                      </div>

                      <div className="rider-dropoff-action-text">
                        <strong>Heading to drop-off</strong>
                        <span>
                          Your live location is being shared with the customer.
                        </span>
                      </div>

                      <button
                        className="rider-dropoff-button"
                        onClick={() =>
                          updateDeliveryStatus("arrived_at_dropoff")
                        }
                        disabled={actionLoading}
                      >
                        <MapPin size={18} />I have arrived
                      </button>
                    </>
                  )}

                  {activeDelivery.status === "arrived_at_dropoff" &&
                    activeDelivery.delivery_kind === "errand" && (
                      <>
                        <div className="rider-dropoff-action-icon">
                          <ShoppingBasket size={26} />
                        </div>

                        <div className="rider-dropoff-action-text">
                          <strong>Hand over the groceries</strong>
                          <span>
                            This errand is prepaid. Confirm once the customer has the groceries.
                          </span>
                        </div>

                        {orderNeedsCode(activeDelivery) ? (
                          <RiderHandover
                            deliveryId={activeDelivery.id}
                            label="Groceries handed over"
                            busy={actionLoading}
                            onConfirm={(code) => updateDeliveryStatus("delivered", code)}
                          />
                        ) : (
                          <button
                            className="rider-pickup-button"
                            onClick={() => updateDeliveryStatus("delivered")}
                            disabled={actionLoading}
                          >
                            <CheckCircle2 size={18} />
                            Groceries handed over
                          </button>
                        )}
                      </>
                    )}

                  {activeDelivery.status === "arrived_at_dropoff" &&
                    activeDelivery.delivery_kind !== "errand" &&
                    activeDelivery.payment_status === "paid" && (
                      <>
                        <div className="rider-dropoff-action-icon">
                          <Package size={26} />
                        </div>

                        <div className="rider-dropoff-action-text">
                          <strong>Hand over the package</strong>
                          <span>
                            This delivery is prepaid. Don't collect any money. Confirm once the recipient has the package.
                          </span>
                        </div>

                        {orderNeedsCode(activeDelivery) ? (
                          <RiderHandover
                            deliveryId={activeDelivery.id}
                            label="Package handed over"
                            busy={actionLoading}
                            onConfirm={(code) => updateDeliveryStatus("delivered", code)}
                          />
                        ) : (
                          <button
                            className="rider-pickup-button"
                            onClick={() => updateDeliveryStatus("delivered")}
                            disabled={actionLoading}
                          >
                            <CheckCircle2 size={18} />
                            Package handed over
                          </button>
                        )}
                      </>
                    )}

                  {activeDelivery.status === "arrived_at_dropoff" &&
                    activeDelivery.delivery_kind !== "errand" &&
                    activeDelivery.payment_status !== "paid" && (
                    <>
                      <div className="rider-dropoff-action-icon">
                        <Package size={26} />
                      </div>

                      <div className="rider-dropoff-action-text">
                        <strong>Waiting for customer payment</strong>
                        <span>
                          This older order is paid on arrival. It completes automatically once Paystack confirms the payment.
                        </span>
                      </div>

                      <span className="rider-status-pill">Payment pending</span>
                    </>
                  )}
                </div>
              </section>
            )}

            {/* GPS TRACKING */}

            <RiderLocationBroadcaster
              deliveryId={(trip.find((item) => ACTIVE_STATUSES.includes(item.status)) || activeDelivery).id}
              riderId={riderProfile?.id}
              enabled={trip.some((item) => ACTIVE_STATUSES.includes(item.status)) || ACTIVE_STATUSES.includes(activeDelivery.status)}
            />

            <RiderTrackingChat
              deliveryId={activeDelivery.id}
              status={activeDelivery.status}
            />
          </>
        ) : availableDelivery && isOnline ? (
          <section className="rider-job-card">
            <div className="rider-job-header">
              <div className="rider-job-icon">
                <Package size={26} />
              </div>

              <div>
                <span>
                  {availableDelivery.delivery_kind === "errand"
                    ? "NEW GROCERY ERRAND"
                    : "NEW DELIVERY REQUEST"}
                </span>
                <strong>Delivery #{availableDelivery.id.slice(0, 8)}</strong>
                {Number(availableDelivery.distance_km) > 0 && (
                  <small className="rider-job-distance">
                    {Number(availableDelivery.distance_km).toFixed(1)} km trip · {availableDelivery.package_type}
                  </small>
                )}
                {isPet(availableDelivery.package_type) && (
                  <small className="rider-job-pet">
                    🐾 Pet delivery: {packageLabel(availableDelivery.package_type).replace("🐾 ", "")} in a carrier. Ride gently.
                  </small>
                )}
                {availableDelivery.km_from_rider !== null && availableDelivery.km_from_rider !== undefined && (
                  <small className="rider-job-distance">
                    📍 {availableDelivery.km_from_rider < 1 ? "Under 1 km" : `${availableDelivery.km_from_rider} km`} from you
                    {availableDelivery.delivery_kind === "errand" ? " to the shop" : " to pickup"}
                  </small>
                )}
                {availableDelivery.scheduled_start && (
                  <small className="rider-job-schedule">
                    🗓️ Scheduled: {describeSchedule(availableDelivery.delivery_type, availableDelivery.scheduled_start, availableDelivery.scheduled_end)}
                  </small>
                )}
              </div>
            </div>

            <div className="rider-job-route">
              <div className="rider-route-item">
                <div className="rider-route-icon pickup">
                  <MapPin size={18} />
                </div>

                <div>
                  <span>Pickup</span>
                  <strong>
                    {pickupLabel(availableDelivery)}
                  </strong>
                </div>
              </div>

              <div className="rider-route-line" />

              <div className="rider-route-item">
                <div className="rider-route-icon dropoff">
                  <MapPin size={18} />
                </div>

                <div>
                  <span>Drop-off</span>
                  <strong>
                    {availableDelivery.dropoff_address || "Drop-off location"}
                  </strong>
                </div>
              </div>
            </div>

            <div className="rider-job-customer">
              <User size={18} />
              <span>
                {availableDelivery.customer_name || "HOKADA Customer"}
              </span>
            </div>

            {availableDelivery.delivery_kind === "errand" && (
              <ErrandJobDetails delivery={availableDelivery} />
            )}

            {availableDelivery.payment_status !== "paid" && (
              <p className="rider-pay-after-note">
                The customer pays as soon as you accept. Wait for “Paid ✅” before you set off.
              </p>
            )}

            <div className="rider-job-actions">
              <button
                className="rider-decline-button"
                onClick={async () => {
                  if (!availableDelivery?.id || !session?.user?.id) return;

                  const confirmed = window.confirm(
                    "Decline this delivery request?"
                  );

                  if (!confirmed) return;

                  const declinedId = availableDelivery.id;
                  const riderId = session.user.id;

                  setActionLoading(true);

                  try {
                    await riderApiRequest(
                      `/api/rider/deliveries/${encodeURIComponent(declinedId)}/decline`,
                      { method: "POST", body: "{}" }
                    );

                    setAvailableDelivery(null);
                    setMessage("Delivery request declined.");
                    await loadDelivery(false, riderId);
                  } catch (error) {
                    console.error("Could not decline delivery:", error);
                    setMessage(error.message || "Could not decline request.");
                  } finally {
                    setActionLoading(false);
                  }
                }}
                disabled={actionLoading}
              >
                Decline
              </button>

              <button
                className="rider-accept-button"
                onClick={acceptDelivery}
                disabled={actionLoading}
              >
                <CheckCircle2 size={18} />
                {actionLoading ? "Accepting..." : "Accept delivery"}
              </button>
            </div>
          </section>
        ) : !isOnline ? (
          <div className="rider-empty-card">
            <Power size={32} />
            <strong>You are offline</strong>
            <span>Go online to start receiving delivery requests.</span>

            <button
              className="rider-primary-button"
              onClick={() => updateOnlineStatus(true)}
            >
              Go online
            </button>
          </div>
        ) : (
          <div className="rider-empty-card">
            <Bike size={34} />
            <strong>No deliveries yet</strong>
            <span>
              New delivery requests will appear here when they become available.
            </span>

            <button
              className="rider-primary-button"
              onClick={() => loadDelivery(true, session.user.id)}
            >
              <RefreshCw size={18} />
              Check again
            </button>
          </div>
        )}

        <UpcomingJobs
          blockReason={
            !activeDelivery
              ? null
              : !trip.every((item) => item.scheduled_start)
                ? "Finish current job first"
                : trip.length >= MAX_TRIP_JOBS
                  ? "Trip is full"
                  : null
          }
          onTrip={trip.length > 0}
          onStarted={() => loadDelivery(false)}
        />

          </>
        )}

        {tab === "earnings" && (
          <>
        <h1 className="rider-tab-title">Earnings</h1>

        {/* TODAY'S STATS */}

        <section className="rider-bottom-info">
          <div>
            <span>Today's deliveries</span>
            <strong>{todayStats.deliveries}</strong>
          </div>

          <div>
            <span>Today's earnings</span>
            <strong>₦{todayStats.earnings.toLocaleString("en-NG")}</strong>
          </div>

          <div>
            <span>Rating</span>
            <strong>
              {riderProfile?.rating_count > 0 ? `★ ${Number(riderProfile.rating).toFixed(1)}` : "Not rated yet"}
            </strong>
          </div>
        </section>

        <RiderMoneyCard
          refreshKey={`${deliveryHistory.length}-${activeDelivery?.id || ""}-${activeDelivery?.status || ""}`}
          onBankSaved={() => loadRiderProfile(session.user.id)}
        />

        <RiderInvite />

          </>
        )}

        {tab === "history" && (
          <>
        {/* DELIVERY HISTORY */}

        <section className="rider-history-section">
          <div className="rider-history-header">
            <div>
              <span className="rider-eyebrow">DELIVERY HISTORY</span>
              <h3>Completed deliveries</h3>
            </div>

            <div className="rider-history-icon">
              <History size={20} />
            </div>
          </div>

          {historyLoading ? (
            <HokadaLoader compact message="Loading your delivery history…" />
          ) : deliveryHistory.length === 0 ? (
            <div className="rider-history-empty">
              <Package size={20} />

              <div>
                <strong>No completed deliveries yet</strong>
                <span>Your completed jobs will appear here.</span>
              </div>
            </div>
          ) : (
            <div className="rider-history-list">
              {deliveryHistory.map((delivery) => (
                <div className="rider-history-card" key={delivery.id}>
                  <div className="rider-history-card-top">
                    <div className="rider-history-status">
                      <CheckCircle2 size={16} />
                      Delivered
                    </div>

                    <strong>
                      ₦
                      {Number(delivery.rider_earnings || 0).toLocaleString(
                        "en-NG"
                      )}
                    </strong>
                  </div>

                  <div className="rider-history-route">
                    <div className="rider-history-location">
                      <span className="rider-history-dot pickup" />

                      <div>
                        <small>PICKUP</small>
                        <p>{pickupLabel(delivery)}</p>
                      </div>
                    </div>

                    <div className="rider-history-line" />

                    <div className="rider-history-location">
                      <span className="rider-history-dot dropoff" />

                      <div>
                        <small>DROP-OFF</small>
                        <p>{delivery.dropoff_address || "Drop-off location"}</p>
                      </div>
                    </div>
                  </div>

                  <div className="rider-history-footer">
                    <span>
                      {new Date(delivery.updated_at).toLocaleDateString(
                        "en-NG",
                        {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        }
                      )}
                    </span>

                    <span>
                      {new Date(delivery.updated_at).toLocaleTimeString(
                        "en-NG",
                        {
                          hour: "numeric",
                          minute: "2-digit",
                        }
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
          </>
        )}

        {tab === "profile" && (
          <RiderProfilePage
            profile={riderProfile}
            vehicle={riderVehicle}
            email={session?.user?.email}
            onSaved={(profile) => {
              const next = { ...riderProfileRef.current, ...profile };
              setRiderProfile(next);
              riderProfileRef.current = next;
            }}
            onOpenEarnings={() => setTab("earnings")}
            onOpenVerify={() => {
              setShowVerification(true);
              setTab("jobs");
            }}
            onLogout={handleLogout}
            onAccountDeleted={handleAccountDeleted}
          />
        )}
      </main>

      <nav className="rider-tabs" aria-label="Rider sections">
        {RIDER_TABS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
          >
            <span className="rider-tab-icon">
              {createElement(icon, { size: 21 })}
              {id === "jobs" && (activeDelivery || availableDelivery) && tab !== "jobs" && (
                <span className="rider-tab-dot" aria-label="New" />
              )}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
