import { createElement, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePricesVersion } from "./lib/prices";
import HokadaLoader from "./components/HokadaLoader";

import GoogleAddressInput from "./components/GoogleAddressInput";
import TrackingChat from "./components/TrackingChat";
import CustomerAuth from "./components/CustomerAuth";
import { openedFromPasswordReset, supabase } from "./lib/supabase";
import SetNewPassword from "./components/SetNewPassword";
import { customerApiRequest as paymentApiRequest } from "./lib/customerApi";
import {
  canPayDeliveryFee,
  getDeliveryPaymentStatus,
  getDisplayDeliveryStatus,
  isChatAvailableStatus,
  isDeliveryComplete,
  isErrand,
} from "../shared/deliveryState.js";
import { VEHICLE_TYPES } from "../shared/vehicles.js";
import { canCustomerCancel, canRefundCancel, cancellationFeeFor } from "../shared/cancellation.js";
import ErrandBookingPage from "./components/Errand/ErrandBookingPage";
import { CustomerBankAccount, HokadaChangeBadge, HokadaChangeCard } from "./components/Wallet/HokadaChange";
import RiderArt from "./components/RiderArt.jsx";
import LagosSkyline from "./components/LagosSkyline.jsx";
import HomeSearch from "./components/HomeSearch";
import NotificationBell from "./components/NotificationBell";
import MyAddresses from "./components/MyAddresses";
import { supportWhatsAppLink } from "../shared/support.js";
import { WhatsAppIcon } from "./components/WhatsAppButton";
import { rememberAccount } from "./lib/recentAccounts";
import { APP_VERSION } from "./lib/appVersion";
import DeleteAccount from "./components/DeleteAccount";
import CompleteProfile from "./components/CompleteProfile";
import NotificationPrompt from "./components/NotificationPrompt";
import PaidNudge from "./components/PaidNudge";
import { PasskeyOffer } from "./components/PasskeyButtons";
import InstallPrompt from "./components/InstallPrompt";
import { scrollToTop } from "./lib/scrollToTop";
import OrdersPage from "./components/Orders/OrdersPage";
import { describeOrder } from "./components/Orders/orderStatus";
import OrderDetailsPage from "./components/Orders/OrderDetailsPage";
import DiscountCode from "./components/DiscountCode";
import InviteFriends from "./components/InviteFriends";
import RateRider from "./components/Orders/RateRider";
import ErrandSummary from "./components/Errand/ErrandSummary";
import WalletPayToggle from "./components/WalletPayToggle";
import { walletSplit } from "./lib/walletSplit";
import LiveAlerts from "./components/LiveAlerts";
import DeliverTo from "./components/DeliverTo";
import { seedAddressesFromOrders, setAddressOwner } from "./lib/savedAddresses";
import AnnouncementBanner from "./components/AnnouncementBanner";
import { DELIVERY_SLOTS, describeSchedule, findSlot } from "../shared/deliverySlots.js";
import {
  BASE_FEE,
  MIN_DELIVERY_FEE,
  shortTripTopUp,
  PACKAGE_FEES,
  PET_FEES,
  PET_RULES,
  PET_TYPES,
  PRICE_PER_KM,
  isPet,
  packageLabel,
} from "../shared/pricing.js";
import AppUpdateButton from "./components/AppUpdateButton";
import { appOnScreen, trackVisit, trackVisitsOnReturn } from "./lib/visits";
import HandoverCard from "./components/Orders/HandoverCard";
import { addressProblem } from "../shared/addressCheck.js";

import {
  ArrowLeft,
  Bike,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  MapPin,
  Search,
  Package,
  Phone,
  User,
  Wallet,
  ShoppingBasket,
  Navigation,
  Flag,
  Home,
  LoaderCircle,
  MessageCircle,
  XCircle,
} from "lucide-react";


const TrackingMap = lazy(() => import("./components/TrackingMap"));

// Columns the customer may read (see the per-column grants in migrations).
const CUSTOMER_DELIVERY_COLUMNS =
  "id, pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, delivery_type, package_type, recipient_name, recipient_phone, notes, status, delivery_fee, payment_status, created_at, rider_name, delivery_kind, shopping_list, goods_budget, goods_spent, goods_estimate, errand_items, refund_status, refund_amount_kobo, wallet_paid_kobo, scheduled_start, scheduled_end, service_fee, cancellation_fee_kobo, errand_stops, discount_kobo, discount_label, tip_amount, tip_status, rider_found_at";

const ERRAND_FIELDS = [
  "delivery_kind",
  "shopping_list",
  "goods_budget",
  "goods_spent",
  "goods_estimate",
  "errand_items",
  "errand_stops",
  "refund_status",
  "refund_amount_kobo",
  "service_fee",
  "cancellation_fee_kobo",
  "delivery_type",
  "scheduled_start",
  "scheduled_end",
  "rider_found_at",
  "wallet_paid_kobo",
];

function pickErrandFields(delivery) {
  return Object.fromEntries(
    ERRAND_FIELDS.filter((field) => field in (delivery || {})).map((field) => [
      field,
      delivery[field],
    ])
  );
}

const APP_BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, "");
// The customer app lives at /hokada/app/ (its own address, so it installs
// separately from the rider and admin apps).
const APP_HOME_PATH = `${APP_BASE_PATH}/app/`;
// Paystack sends people back here; older payments use the address without /app.
const isPaymentCallback = () => /\/payment-callback\/?$/.test(window.location.pathname);

/*
 * =========================================================
 * DELIVERY PRICING
 * =========================================================
 */

function estimateDistance(pickup, dropoff) {
  const locationText = `${pickup} ${dropoff}`.toLowerCase();

  const knownRoutes = [
    { keywords: ["ikeja", "yaba"], distance: 12 },
    { keywords: ["ikeja", "lekki"], distance: 24 },
    { keywords: ["ikeja", "ajah"], distance: 28 },
    { keywords: ["yaba", "lekki"], distance: 17 },
    { keywords: ["yaba", "ajah"], distance: 21 },
    { keywords: ["lekki", "ajah"], distance: 14 },
    { keywords: ["lekki", "victoria island"], distance: 9 },
    { keywords: ["ikeja", "victoria island"], distance: 20 },
    { keywords: ["surulere", "ikeja"], distance: 11 },
    { keywords: ["surulere", "yaba"], distance: 8 },
    { keywords: ["surulere", "lekki"], distance: 19 },
  ];

  const matchedRoute = knownRoutes.find(
    (route) =>
      locationText.includes(route.keywords[0]) &&
      locationText.includes(route.keywords[1])
  );

  if (matchedRoute) {
    return matchedRoute.distance;
  }

  const combinedLength = pickup.length + dropoff.length;

  return Math.max(5, Math.min(Math.round(combinedLength / 3), 30));
}

function calculateDeliveryFee(pickup, dropoff, packageSize) {
  const distance = estimateDistance(pickup, dropoff);
  const distanceFee = distance * PRICE_PER_KM;
  const packageFee = PACKAGE_FEES[packageSize] ?? PET_FEES[packageSize] ?? 0;
  // Parcels no longer add an express fee (scheduled windows get discounts).
  const expressFee = 0;

  const price = BASE_FEE + distanceFee + packageFee + expressFee;
  const minimumTopUp = shortTripTopUp(price);

  return {
    distance,
    baseFee: BASE_FEE,
    distanceFee,
    packageFee,
    expressFee,
    minimumTopUp,
    total: price + minimumTopUp,
  };
}

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

function mapDeliveryHistory(delivery) {
  return {
    id: delivery.id,
    pickup: delivery.pickup_address,
    dropoff: delivery.dropoff_address,
    deliveryType: delivery.delivery_type,
    scheduledStart: delivery.scheduled_start || null,
    scheduledEnd: delivery.scheduled_end || null,
    walletPaidKobo: Number(delivery.wallet_paid_kobo || 0),
    discount_kobo: Number(delivery.discount_kobo || 0),
    discount_label: delivery.discount_label || null,
    tip_amount: Number(delivery.tip_amount || 0),
    tip_status: delivery.tip_status || "none",
    packageSize: delivery.package_type,
    recipientName: delivery.recipient_name,
    recipientPhone: delivery.recipient_phone,
    notes: delivery.notes || "",
    status: getDisplayDeliveryStatus(delivery),
    deliveryFee: delivery.delivery_fee,
    paymentStatus: delivery.payment_status,
    pricing: {
      total: Number(delivery.delivery_fee || 0),
    },
    createdAt: delivery.created_at,
    riderName: delivery.rider_name,
    ...pickErrandFields(delivery),
    pickupLat: delivery.pickup_lat,
    pickupLng: delivery.pickup_lng,
    dropoffLat: delivery.dropoff_lat,
    dropoffLng: delivery.dropoff_lng,
  };
}


async function fetchAssignedRiderProfile(deliveryId) {
  if (!supabase || !deliveryId) return null;

  try {
    const { rider } = await paymentApiRequest(
      `/api/deliveries/${encodeURIComponent(deliveryId)}/rider`
    );
    return rider || null;
  } catch (error) {
    console.error("Could not load assigned rider profile:", error);
    return null;
  }
}

/*
 * =========================================================
 * AUTHENTICATED PAYMENT API
 * =========================================================
 */

/*
 * =========================================================
 * PAYSTACK VERIFICATION REQUEST DEDUPLICATION
 * =========================================================
 */

const paymentVerificationRequests = new Map();

function verifyPaystackReference(reference) {
  if (paymentVerificationRequests.has(reference)) {
    return paymentVerificationRequests.get(reference);
  }

  const request = (async () => {
    const result = await paymentApiRequest(
      `/api/payments/verify/${encodeURIComponent(reference)}`
    );

    if (result.success && result.topup) {
      return { success: true, topup: true, returned: result.returned === true, message: result.message };
    }

    if (!result.success || !result.deliveryId) {
      const error = new Error(
        result.error || "Your payment could not be confirmed."
      );
      error.paymentStatus = result.status || "unverified";
      throw error;
    }

    return {
      success: true,
      deliveryId: result.deliveryId,
      tip: result.tip === true,
    };
  })();

  paymentVerificationRequests.set(reference, request);

  request
    .finally(() => {
      if (paymentVerificationRequests.get(reference) === request) {
        paymentVerificationRequests.delete(reference);
      }
    })
    .catch(() => {});

  return request;
}

/*
 * =========================================================
 * PAYMENT CALLBACK PAGE
 * =========================================================
 */

function PaymentCallback({ onVerified, onTipVerified, onTopupVerified, onReturnHome }) {
  const [message, setMessage] = useState("Verifying your payment...");
  const [error, setError] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const hasCompleted = useRef(false);

  useEffect(() => {
    let active = true;

    async function verifyPayment() {
      if (!supabase) {
        setError("HOKADA could not connect to Supabase.");
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const reference = params.get("reference") || params.get("trxref");

      if (!reference) {
        setError(
          "No Paystack payment reference was found. Check your delivery history before attempting another payment."
        );
        return;
      }

      try {
        setError("");
        setIsPending(false);
        setMessage("Verifying your payment...");

        const payment = await verifyPaystackReference(reference);

        if (!active) return;

        if (payment.topup) {
          setMessage(payment.message || "Money added to your Hokada Change.");
          if (payment.returned) {
            setError(payment.message);
            return;
          }
          hasCompleted.current = true;
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (!active) return;
          onTopupVerified();
          return;
        }

        setMessage(
          payment.tip ? "Payment confirmed! Thank you for tipping your rider." : "Payment confirmed! Opening your delivery..."
        );

        await (payment.tip ? onTipVerified(payment.deliveryId) : onVerified(payment.deliveryId));

        if (!active) return;

        hasCompleted.current = true;

        window.history.replaceState({}, "", APP_HOME_PATH);
      } catch (err) {
        if (!active) return;

        console.error("Payment callback error:", err);

        setIsPending(err?.paymentStatus === "pending");
        setError(
          err?.message || "Something went wrong verifying your payment."
        );
      }
    }

    if (!hasCompleted.current) {
      verifyPayment();
    }

    return () => {
      active = false;
    };
  }, [onVerified, onTipVerified, onTopupVerified, retryKey]);

  return (
    <main className="payment-callback">
      <div className="payment-callback-card">
        {isPending ? (
          <LoaderCircle size={54} color="#d97706" className="payment-spinner" />
        ) : error ? (
          <XCircle size={54} color="#ef4444" />
        ) : message.startsWith("Payment confirmed") ? (
          <CheckCircle2 size={54} color="#16a34a" />
        ) : (
          <LoaderCircle size={54} color="#16a34a" className="payment-spinner" />
        )}

        <h1>
          {isPending
            ? "Payment still processing"
            : error
              ? "Payment verification failed"
              : "HOKADA Payment"}
        </h1>

        <p>{error || message}</p>

        {error && (
          <div className="payment-callback-actions">
            <button
              type="button"
              className="primary-button full-width"
              onClick={() => {
                setError("");
                setIsPending(false);
                setMessage("Retrying payment verification...");
                setRetryKey((value) => value + 1);
              }}
            >
              Try verification again
            </button>

            <button
              type="button"
              className="secondary-button full-width"
              onClick={onReturnHome}
            >
              Return to HOKADA
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

/*
 * =========================================================
 * MAIN APP
 * =========================================================
 */

function App() {
  usePricesVersion();
  const [page, setPage] = useState(() =>
    isPaymentCallback()
      ? "payment-callback"
      : "home"
  );

  const [customerUser, setCustomerUser] = useState(null);
  // Google/Apple accounts arrive without a phone number; ask once.
  const [needsPhone, setNeedsPhone] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [resettingPassword, setResettingPassword] = useState(openedFromPasswordReset);

  const [booking, setBooking] = useState({
    pickup: "",
    dropoff: "",
    pickupCoords: null,
    dropoffCoords: null,
    recipientName: "",
    recipientPhone: "",
    packageSize: "Small",
    deliveryType: "Express",
    petAgreed: false,
    notes: "",
  });

  // Promo / friend's code or reward credit for the parcel being booked.
  const [parcelDiscount, setParcelDiscount] = useState({ code: "", amount: 0, label: null });
  const [currentBooking, setCurrentBooking] = useState(null);
  const [selectedDelivery, setSelectedDelivery] = useState(null);

  // Every page (and every order opened) starts at the top.
  const selectedDeliveryId = selectedDelivery?.id;
  useEffect(() => {
    scrollToTop();
  }, [page, selectedDeliveryId]);
  const [deliveries, setDeliveries] = useState([]);
  const [serverQuote, setServerQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [isMatching, setIsMatching] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  // Back from Paystack without paying: the browser can restore this page from
  // its cache still showing "Opening secure checkout…". Unlock the Pay buttons.
  useEffect(() => {
    const onShow = (event) => event.persisted && setIsPaying(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const [assignedRider, setAssignedRider] = useState(null);
  const [walletBalanceKobo, setWalletBalanceKobo] = useState(0);
  const [useWalletPay, setUseWalletPay] = useState(false);
  const walletPay = { balanceKobo: walletBalanceKobo, use: useWalletPay, setUse: setUseWalletPay };

  const refreshWallet = useCallback(async () => {
    try {
      const wallet = await paymentApiRequest("/api/wallet");
      setWalletBalanceKobo(Number(wallet?.balanceKobo || 0));
    } catch {
      // The Pay button still works by card.
    }
  }, []);

  /*
   * =========================================================
   * CUSTOMER AUTH SESSION
   * =========================================================
   */

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    async function loadCustomerSession() {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      if (!mounted) return;

      if (error) {
        console.error("Could not load session:", error);
      }

      setCustomerUser(session?.user || null);
      setAuthLoading(false);
    }

    loadCustomerSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) rememberAccount(session.user);
      if (event === "PASSWORD_RECOVERY") setResettingPassword(true);
      setCustomerUser(session?.user || null);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Count the visit for HOKADA's Visitors list (after we know who's signed in).
  const visitUserId = customerUser?.id || "";
  useEffect(() => {
    if (authLoading) return;
    // A sign-in change while the app sits paused in the background (e.g.
    // signing in to Admin on the same phone) isn't a visit.
    if (!appOnScreen()) return;
    trackVisit("customer", supabase);
  }, [authLoading, visitUserId]);

  useEffect(() => trackVisitsOnReturn("customer", supabase), []);

  // New customers get a welcome email (the server sends it once).
  useEffect(() => {
    if (!customerUser?.id || !customerUser.email_confirmed_at) return;
    if (customerUser.app_metadata?.emails?.customer_welcome) return;
    paymentApiRequest("/api/welcome", { method: "POST" }).catch(() => {});
  }, [customerUser?.id, customerUser?.email_confirmed_at, customerUser?.app_metadata?.emails?.customer_welcome]);

  useEffect(() => {
    if (!supabase || !customerUser?.id) {
      setNeedsPhone(false);
      return undefined;
    }

    let active = true;
    supabase
      .from("customer_profiles")
      .select("phone")
      .eq("id", customerUser.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error) setNeedsPhone(!data?.phone?.trim());
      });
    return () => {
      active = false;
    };
  }, [customerUser?.id]);

  /*
   * =========================================================
   * LOAD CUSTOMER DELIVERY HISTORY
   * =========================================================
   */

  useEffect(() => {
    if (!supabase || !customerUser?.id) return;

    let active = true;

    async function loadCustomerDeliveries() {
      const { data, error } = await supabase
        .from("deliveries")
        .select(CUSTOMER_DELIVERY_COLUMNS)
        .eq("customer_id", customerUser.id)
        .order("created_at", {
          ascending: false,
        });

      if (!active) return;

      if (error) {
        console.error("Could not load customer deliveries:", error);
        return;
      }

      setDeliveries((data || []).map(mapDeliveryHistory));
    }

    loadCustomerDeliveries();

    return () => {
      active = false;
    };
  }, [customerUser?.id]);

  /*
   * =========================================================
   * PRICING
   * =========================================================
   */

  const pricing = serverQuote?.pricing || null;

  useEffect(() => {
    let active = true;

    setServerQuote(null);
    setQuoteError("");

    const pickup = booking.pickupCoords;
    const dropoff = booking.dropoffCoords;

    if (!pickup || !dropoff) {
      setQuoteLoading(false);
      return () => {
        active = false;
      };
    }

    async function loadQuote() {
      setQuoteLoading(true);

      try {
        const result = await paymentApiRequest("/api/delivery-quote", {
          method: "POST",
          body: JSON.stringify({
            pickup_lat: Number(pickup.lat),
            pickup_lng: Number(pickup.lng),
            dropoff_lat: Number(dropoff.lat),
            dropoff_lng: Number(dropoff.lng),
            package_type: booking.packageSize,
            delivery_type: booking.deliveryType,
          }),
        });

        if (active) {
          setServerQuote({
            ...result,
            pricing: {
              ...result.pricing,
              distance: result.pricing.distanceKm,
            },
          });
        }
      } catch (error) {
        if (active) {
          setQuoteError(
            error?.message || "Could not calculate the road-route price."
          );
        }
      } finally {
        if (active) setQuoteLoading(false);
      }
    }

    loadQuote();

    return () => {
      active = false;
    };
  }, [
    booking.pickupCoords,
    booking.dropoffCoords,
    booking.packageSize,
    booking.deliveryType,
    customerUser?.id,
  ]);

  // Saved addresses belong to the signed-in account; past orders fill the list.
  useEffect(() => {
    setAddressOwner(customerUser?.id);
  }, [customerUser?.id]);

  useEffect(() => {
    if (customerUser?.id && deliveries.length > 0) seedAddressesFromOrders(deliveries);
  }, [customerUser?.id, deliveries]);

  /*
   * =========================================================
   * LIVE DELIVERY UPDATES
   * =========================================================
   */

  useEffect(() => {
    if (!supabase || !currentBooking?.id) return;

    let active = true;
    let lastFetchedRiderId = null;

    const channel = supabase
      .channel(`customer-delivery:${currentBooking.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "deliveries",
          filter: `id=eq.${currentBooking.id}`,
        },
        (payload) => {
          const updatedDelivery = payload.new;
          const riderId = updatedDelivery.rider_id || null;
          const riderChanged = riderId !== lastFetchedRiderId;

          if (riderChanged) {
            lastFetchedRiderId = riderId;
            setAssignedRider(null);
          }

          setCurrentBooking((previous) => {
            if (!previous) return previous;

            return {
              ...previous,
              status: updatedDelivery.status,
              delivery: {
                ...previous.delivery,
                id: updatedDelivery.id,
                status: updatedDelivery.status,
                payment_status: updatedDelivery.payment_status,
                delivery_fee: updatedDelivery.delivery_fee,
                rider_name: updatedDelivery.rider_name,
                ...pickErrandFields(updatedDelivery),
              },
              rider: riderChanged ? null : previous.rider,
            };
          });

          setDeliveries((previous) =>
            previous.map((item) =>
              item.id === updatedDelivery.id
                ? {
                    ...item,
                    status: updatedDelivery.status,
                    paymentStatus: updatedDelivery.payment_status,
                    riderName: updatedDelivery.rider_name,
                    deliveryFee: updatedDelivery.delivery_fee,
                    ...pickErrandFields(updatedDelivery),
                  }
                : item
            )
          );

          setSelectedDelivery((previous) =>
            previous?.id === updatedDelivery.id
              ? {
                  ...previous,
                  status: updatedDelivery.status,
                  paymentStatus: updatedDelivery.payment_status,
                  payment_status: updatedDelivery.payment_status,
                  riderName: updatedDelivery.rider_name,
                  deliveryFee: updatedDelivery.delivery_fee,
                  ...pickErrandFields(updatedDelivery),
                }
              : previous
          );

          if (riderId && riderChanged) {
            fetchAssignedRiderProfile(updatedDelivery.id).then((profile) => {
              if (!active || lastFetchedRiderId !== riderId || !profile) {
                return;
              }

              setAssignedRider(profile);
              setCurrentBooking((previous) =>
                previous?.id === updatedDelivery.id
                  ? { ...previous, rider: profile }
                  : previous
              );
            });
          }

          if (
            [
              "booked",
              "accepted",
              "in_transit",
              "arrived",
              "collected",
              "going_to_dropoff",
              "arrived_at_dropoff",
              "delivered",
            ].includes(updatedDelivery.status)
          ) {
            setIsMatching(false);
            setPage("tracking");
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [currentBooking?.id]);

  /*
   * =========================================================
   * BOOKING HELPERS
   * =========================================================
   */

  function updateBooking(field, value) {
    setBooking((previous) => {
      const next = { ...previous, [field]: value };

      // Typing a new address invalidates its previously selected coordinates.
      if (field === "pickup") next.pickupCoords = null;
      if (field === "dropoff") next.dropoffCoords = null;

      return next;
    });
  }

  function goHome() {
    setPage("home");
  }

  function openBooking() {
    setPage("booking");
  }

  // "Order again": copy a past order (today's prices) into a new booking.
  const [errandRepeat, setErrandRepeat] = useState(null);
  // From search: a shop opens shopping with it chosen; an item starts a list.
  function shopFromSearch(store) {
    setErrandRepeat({ supermarketIds: [store.id], lines: [], note: "", at: Date.now() });
    setPage("errand");
  }
  function itemFromSearch(line) {
    setErrandRepeat({
      supermarketIds: [],
      lines: [line],
      note: `${line.name} is on your list. Add anything else you need.`,
      at: Date.now(),
    });
    setPage("errand");
  }

  // Cancelling a paid order: asking where the money should go.
  const [cancelAsk, setCancelAsk] = useState(null);
  const [repeating, setRepeating] = useState(false);
  async function orderAgain(delivery) {
    if (repeating) return;
    setRepeating(true);
    try {
      const { kind, draft, missing } = await paymentApiRequest(
        `/api/deliveries/${encodeURIComponent(delivery.id)}/reorder`
      );
      if (kind === "errand") {
        setErrandRepeat({ ...draft, missing: Number(missing || 0), at: Date.now() });
        setPage("errand");
      } else {
        setBooking((previous) => ({
          ...previous,
          ...draft,
          deliveryType: "Express",
          petAgreed: false,
        }));
        setPage("booking");
      }
    } catch (error) {
      alert(error?.message || "Could not copy this order. Try again.");
    } finally {
      setRepeating(false);
    }
  }

  function handleContinueToReview() {
    if (
      !booking.pickup.trim() ||
      !booking.dropoff.trim() ||
      !booking.recipientName.trim() ||
      !booking.recipientPhone.trim()
    ) {
      alert("Please fill in all required delivery details.");
      return;
    }

    const digits = booking.recipientPhone.replace(/\D/g, "");
    const localPhone = digits.startsWith("234")
      ? `0${digits.slice(3)}`
      : digits;

    if (!/^0[789]\d{9}$/.test(localPhone)) {
      alert("Enter a valid Nigerian mobile number, for example 08012345678.");
      return;
    }

    if (isPet(booking.packageSize) && !booking.petAgreed) {
      alert("Tick the box to agree to the pet travel rules.");
      return;
    }

    if (!booking.pickupCoords || !booking.dropoffCoords) {
      alert("Please confirm both pickup and drop-off locations using map search or GPS.");
      return;
    }

    const addressGap = addressProblem(booking.pickup) || addressProblem(booking.dropoff);
    if (addressGap) {
      alert(`${addressProblem(booking.pickup) ? "Pickup" : "Drop-off"}: ${addressGap}`);
      return;
    }

    if (quoteLoading) {
      alert("Please wait while HOKADA calculates the road-route price.");
      return;
    }

    if (!serverQuote?.pricing) {
      alert(quoteError || "HOKADA could not confirm the road-route price. Please try selecting your locations again.");
      return;
    }

    setPage("review");
  }

  /*
   * =========================================================
   * CREATE DELIVERY, THEN PAY (riders only see paid orders)
   * =========================================================
   */

  async function confirmBooking() {
    if (!supabase) {
      alert("HOKADA could not connect to Supabase.");
      return;
    }

    if (!customerUser?.id) {
      alert("Please log in before creating a delivery.");
      return;
    }

    if (isPaying) return;

    try {
      setIsPaying(true);
      setAssignedRider(null);
      setIsMatching(false);

      const pickupCoords = booking.pickupCoords;
      const dropoffCoords = booking.dropoffCoords;

      if (!pickupCoords || !dropoffCoords || !serverQuote?.pricing) {
        throw new Error("Please confirm both locations and wait for the road-route quote before booking.");
      }

      const { delivery } = await paymentApiRequest("/api/deliveries", {
        method: "POST",
        body: JSON.stringify({
          pickup_address: booking.pickup.trim(),
          dropoff_address: booking.dropoff.trim(),

          pickup_lat: pickupCoords.lat,
          pickup_lng: pickupCoords.lng,
          dropoff_lat: dropoffCoords.lat,
          dropoff_lng: dropoffCoords.lng,

          recipient_name: booking.recipientName.trim(),
          recipient_phone: booking.recipientPhone.trim(),

          package_type: booking.packageSize,
          package_description: packageLabel(booking.packageSize),
          delivery_type: booking.deliveryType,
          pet_agreed: isPet(booking.packageSize) ? booking.petAgreed === true : undefined,
          notes: booking.notes.trim() || null,
          discount_code: parcelDiscount.code || undefined,
        }),
      });
      setParcelDiscount({ code: "", amount: 0, label: null });

      const newBooking = {
        id: delivery.id,
        ...booking,
        pricing: {
          ...serverQuote.pricing,
          total: Number(delivery.delivery_fee),
        },
        status: delivery.status,
        createdAt: delivery.created_at,
        delivery: {
          id: delivery.id,
          status: delivery.status,
          payment_status: "unpaid",
          delivery_fee: delivery.delivery_fee,
          discount_kobo: delivery.discount_kobo ?? 0,
          discount_label: delivery.discount_label ?? null,
          rider_name: delivery.rider_name ?? null,
          delivery_type: delivery.delivery_type,
          scheduled_start: delivery.scheduled_start,
          scheduled_end: delivery.scheduled_end,
        },
        rider: null,
      };

      setCurrentBooking(newBooking);

      setDeliveries((previous) => [
        mapDeliveryHistory(delivery),
        ...previous.filter((item) => item.id !== delivery.id),
      ]);

      // Express: riders see it now and the customer pays once one accepts
      // (the tracking page shows the Pay button then). Scheduled: pay now;
      // if the customer leaves checkout, the order waits with a Pay button.
      setPage("tracking");
      if (delivery.status === "awaiting_payment") await startCheckout(delivery.id);
      else setIsPaying(false);
    } catch (error) {
      console.error("HOKADA booking error:", error);

      setIsPaying(false);
      setPage("review");

      alert(
        error?.message || "Could not create your delivery. Please try again."
      );
    }
  }

  /*
   * =========================================================
   * PAY FOR AN ORDER (at booking; older parcels at the drop-off)
   * =========================================================
   */

  async function payForDelivery(deliveryId) {
    if (!supabase || !customerUser?.id) {
      alert("Please sign in before paying.");
      return;
    }

    if (isPaying) return;
    await startCheckout(deliveryId);
  }

  async function startCheckout(deliveryId) {
    try {
      setIsPaying(true);
      const payment = await paymentApiRequest("/api/payments/initialize", {
        method: "POST",
        body: JSON.stringify({
          deliveryId,
          useWallet: useWalletPay && walletBalanceKobo > 0,
        }),
      });

      if (payment.paidWithWallet) {
        refreshWallet();
        await handlePaymentVerified(deliveryId);
        setIsPaying(false);
        return;
      }

      if (!payment.authorizationUrl) {
        throw new Error("Paystack did not return a checkout URL.");
      }

      window.location.assign(payment.authorizationUrl);
    } catch (error) {
      console.error("HOKADA payment error:", error);

      setIsPaying(false);

      alert(error?.message || "Could not start payment. Please try again.");
    }
  }

  /*
   * =========================================================
   * HANDLE VERIFIED PAYMENT
   * =========================================================
   */

  const handlePaymentVerified = useCallback(
    async (deliveryId, { requirePaid = true } = {}) => {
      if (!supabase || !customerUser?.id) {
        throw new Error("Please sign in to continue.");
      }

      const { data: delivery, error } = await supabase
        .from("deliveries")
        .select(CUSTOMER_DELIVERY_COLUMNS)
        .eq("id", deliveryId)
        .eq("customer_id", customerUser.id)
        .single();

      if (error || !delivery) {
        throw new Error(
          "Payment was verified, but the delivery could not be loaded."
        );
      }

      if (requirePaid && delivery.payment_status !== "paid") {
        throw new Error(
          "Payment is still being confirmed. Please retry verification shortly."
        );
      }

      const restoredPricing = {
        ...calculateDeliveryFee(
          delivery.pickup_address,
          delivery.dropoff_address,
          delivery.package_type,
          delivery.delivery_type
        ),
        total: Number(delivery.delivery_fee),
      };

      const restoredRider = await fetchAssignedRiderProfile(delivery.id);

      const restoredBooking = {
        id: delivery.id,
        pickup: delivery.pickup_address,
        dropoff: delivery.dropoff_address,
        recipientName: delivery.recipient_name,
        recipientPhone: delivery.recipient_phone,
        packageSize: delivery.package_type,
        deliveryType: delivery.delivery_type,
        notes: delivery.notes || "",
        pricing: restoredPricing,
        status: delivery.status,
        createdAt: delivery.created_at,
        pickupLat: delivery.pickup_lat,
        pickupLng: delivery.pickup_lng,
        dropoffLat: delivery.dropoff_lat,
        dropoffLng: delivery.dropoff_lng,
        delivery: {
          id: delivery.id,
          status: delivery.status,
          payment_status: delivery.payment_status,
          delivery_fee: delivery.delivery_fee,
          discount_kobo: delivery.discount_kobo ?? 0,
          discount_label: delivery.discount_label ?? null,
          rider_name: delivery.rider_name,
          pickup_lat: delivery.pickup_lat,
          pickup_lng: delivery.pickup_lng,
          dropoff_lat: delivery.dropoff_lat,
          dropoff_lng: delivery.dropoff_lng,
          wallet_paid_kobo: delivery.wallet_paid_kobo,
          scheduled_start: delivery.scheduled_start,
          scheduled_end: delivery.scheduled_end,
          delivery_type: delivery.delivery_type,
          ...pickErrandFields(delivery),
        },
        rider: restoredRider,
      };

      setBooking({
        pickup: restoredBooking.pickup,
        dropoff: restoredBooking.dropoff,
        recipientName: restoredBooking.recipientName,
        recipientPhone: restoredBooking.recipientPhone,
        packageSize: restoredBooking.packageSize,
        deliveryType: restoredBooking.deliveryType,
        notes: restoredBooking.notes,
      });

      setCurrentBooking(restoredBooking);
      setAssignedRider(restoredBooking.rider);
      setIsPaying(false);
      setIsMatching(false);

      setDeliveries((previous) => [
        mapDeliveryHistory(delivery),
        ...previous.filter((item) => item.id !== delivery.id),
      ]);

      setPage("tracking");
    },
    [customerUser?.id]
  );

  // Back from adding money: show the wallet with its new balance.
  const openWalletAfterTopup = useCallback(() => {
    window.history.replaceState({}, "", `${APP_HOME_PATH}#/wallet`);
    setPage("wallet");
  }, []);

  // Back from paying a tip by card: show the order with its thank-you.
  const handleTipVerified = useCallback(
    async (deliveryId) => {
      if (!supabase || !customerUser?.id) throw new Error("Please sign in to continue.");
      const { data, error } = await supabase
        .from("deliveries")
        .select(CUSTOMER_DELIVERY_COLUMNS)
        .eq("id", deliveryId)
        .eq("customer_id", customerUser.id)
        .single();
      if (error || !data) throw new Error("Your tip was paid, but the order could not be loaded.");
      const order = mapDeliveryHistory(data);
      setDeliveries((previous) => [order, ...previous.filter((item) => item.id !== order.id)]);
      setSelectedDelivery(order);
      setPage("delivery-details");
    },
    [customerUser?.id]
  );

  // Keep the Hokada Change balance fresh for the Pay buttons.
  useEffect(() => {
    if (customerUser?.id) refreshWallet();
  }, [customerUser?.id, page, refreshWallet]);

  /*
   * =========================================================
   * URL ROUTES
   * Keep the current page in the address (…/hokada/app/#/orders) so a reload
   * reopens it and the phone's back button moves between pages.
   * =========================================================
   */
  const [routeReady, setRouteReady] = useState(false);

  let currentRoute = "#/";
  if (page === "booking" || page === "review") currentRoute = "#/send";
  else if (page === "errand") currentRoute = "#/shop";
  else if (page === "deliveries") currentRoute = "#/orders";
  else if (page === "delivery-details") {
    currentRoute = selectedDelivery?.id ? `#/orders/${selectedDelivery.id}` : "#/orders";
  } else if (page === "tracking" || page === "matching") {
    currentRoute = currentBooking?.id ? `#/track/${currentBooking.id}` : "#/";
  } else if (page === "profile") currentRoute = "#/profile";
  else if (page === "wallet") currentRoute = "#/wallet";
  else if (page === "search") currentRoute = "#/search";

  const openRoute = useCallback(
    async (hash) => {
      const [section, id] = String(hash || "").replace(/^#\/?/, "").split("/");
      const validId = id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;

      try {
        if (section === "send") return setPage("booking");
        if (section === "shop") return setPage("errand");
        if (section === "profile") return setPage("profile");
        if (section === "wallet") return setPage("wallet");
        if (section === "search") return setPage("search");
        if (section === "track" && validId) {
          // A finished or cancelled order opens on its details instead.
          const { data: state } = await supabase
            .from("deliveries")
            .select("status")
            .eq("id", validId)
            .eq("customer_id", customerUser.id)
            .maybeSingle();
          if (!["delivered", "cancelled"].includes(state?.status)) {
            return await handlePaymentVerified(validId, { requirePaid: false });
          }
        }
        if ((section === "orders" || section === "track") && validId) {
          const { data, error } = await supabase
            .from("deliveries")
            .select(CUSTOMER_DELIVERY_COLUMNS)
            .eq("id", validId)
            .eq("customer_id", customerUser.id)
            .single();
          if (error) throw error;
          setSelectedDelivery(mapDeliveryHistory(data));
          return setPage("delivery-details");
        }
        if (section === "orders") return setPage("deliveries");
        return setPage("home");
      } catch (error) {
        console.error("Could not reopen that page:", error);
        setPage(section === "track" || section === "orders" ? "deliveries" : "home");
      }
    },
    [customerUser?.id, handlePaymentVerified]
  );

  // After sign-in, reopen the page that was in the address bar.
  useEffect(() => {
    if (!customerUser?.id) {
      setRouteReady(false);
      return;
    }
    if (routeReady) return;
    if (page === "payment-callback") {
      setRouteReady(true);
      return;
    }
    let active = true;
    openRoute(window.location.hash).finally(() => active && setRouteReady(true));
    return () => {
      active = false;
    };
    // Run once per sign-in; page changes after that are written to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerUser?.id, routeReady]);

  // Write the current page into the address bar.
  useEffect(() => {
    if (!routeReady || !customerUser || page === "payment-callback") return;
    if ((window.location.hash || "#/") === currentRoute && window.location.pathname === APP_HOME_PATH) return;
    window.history.pushState(null, "", `${APP_HOME_PATH}${currentRoute === "#/" ? "" : currentRoute}`);
  }, [currentRoute, routeReady, customerUser, page]);

  // Phone/browser back and forward buttons.
  useEffect(() => {
    if (!routeReady) return undefined;
    const onPopState = () => {
      if (!isPaymentCallback()) openRoute(window.location.hash);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [routeReady, openRoute]);

  /*
   * =========================================================
   * SETTLE "PENDING" PAYMENTS
   * A payment stays "pending" if the customer left Paystack before coming
   * back. Ask the server to check with Paystack: it records a successful
   * payment, or releases a failed one so the Pay button returns.
   * =========================================================
   */
  const [paymentCheck, setPaymentCheck] = useState({ id: null, checking: false, message: "" });
  const checkedPaymentsRef = useRef(new Set());

  const checkPayment = useCallback(
    async (deliveryId) => {
      if (!supabase || !customerUser?.id || !deliveryId) return;
      setPaymentCheck({ id: deliveryId, checking: true, message: "" });
      try {
        const result = await paymentApiRequest(
          `/api/deliveries/${encodeURIComponent(deliveryId)}/check-payment`,
          { method: "POST" }
        );
        const { data } = await supabase
          .from("deliveries")
          .select(CUSTOMER_DELIVERY_COLUMNS)
          .eq("id", deliveryId)
          .eq("customer_id", customerUser.id)
          .single();
        if (data) {
          const latest = mapDeliveryHistory(data);
          setDeliveries((previous) => previous.map((item) => (item.id === latest.id ? latest : item)));
          setSelectedDelivery((previous) => (previous?.id === latest.id ? latest : previous));
          setCurrentBooking((previous) =>
            previous?.id === latest.id
              ? {
                  ...previous,
                  status: latest.status,
                  delivery: { ...previous.delivery, status: data.status, payment_status: data.payment_status },
                }
              : previous
          );
        }
        setPaymentCheck({
          id: deliveryId,
          checking: false,
          message: result.paymentStatus === "pending" ? result.message || "" : "",
        });
      } catch (error) {
        setPaymentCheck({ id: deliveryId, checking: false, message: error.message });
      }
    },
    [customerUser?.id]
  );

  // Check automatically, once per order, when a pending order is opened.
  useEffect(() => {
    const target =
      page === "delivery-details" ? selectedDelivery : page === "tracking" ? currentBooking?.delivery : null;
    const pending = (target?.payment_status ?? target?.paymentStatus) === "pending";
    if (!target?.id || !pending || checkedPaymentsRef.current.has(target.id)) return;
    checkedPaymentsRef.current.add(target.id);
    checkPayment(target.id);
  }, [page, selectedDelivery, currentBooking, checkPayment]);

  function returnHomeFromPayment() {
    window.history.replaceState({}, "", APP_HOME_PATH);
    setIsPaying(false);
    setPage("home");
  }

  // Cancels the order being tracked, or `target` (from the order details page).
  async function cancelBooking(target) {
    const order = target?.id ? target : currentBooking;
    if (!supabase || !customerUser?.id || !order?.id) {
      alert("Unable to cancel this delivery. Please try again.");
      return;
    }

    const orderData = order.delivery || order;
    const orderInfo = {
      ...orderData,
      status: orderData.status ?? order.status,
      payment_status: orderData.payment_status ?? orderData.paymentStatus,
      delivery_kind: orderData.delivery_kind ?? orderData.deliveryKind,
    };
    const errandOrder = orderInfo.delivery_kind === "errand";
    const refundCancel = canRefundCancel(orderInfo);
    const fee = cancellationFeeFor(orderInfo);
    const walletPaidKobo = Number(orderData.wallet_paid_kobo ?? orderData.walletPaidKobo ?? 0);
    const usedChange = walletPaidKobo > 0;
    // Paid by card: the customer chooses where the money goes back.
    const paidNaira =
      Number(orderData.delivery_fee ?? orderData.deliveryFee ?? 0) +
      (errandOrder ? Number(orderData.goods_budget ?? 0) : 0) +
      Number(orderData.service_fee ?? 0) -
      Number(orderData.discount_kobo ?? 0) / 100;
    const cardNaira = Math.max(0, Math.round(paidNaira - walletPaidKobo / 100));
    if ((refundCancel || fee > 0) && cardNaira > 0) {
      setCancelAsk({ order, errand: errandOrder, fee, backNaira: Math.max(0, cardNaira - fee), target });
      return;
    }
    const confirmed = window.confirm(
      fee > 0
        ? `Cancel this delivery? Your rider is already on the way, so ₦${fee.toLocaleString("en-NG")} goes to them for their time. The rest goes back to your Hokada Change straight away.`
        : refundCancel
          ? `Cancel this ${errandOrder ? "errand" : "delivery"}? Everything you paid goes back to your Hokada Change straight away. You can use it on your next order or withdraw it to your bank.`
          : `Cancel this order? Nothing will be charged.${usedChange ? " The Hokada Change you used goes back to your wallet." : ""}`
    );

    if (!confirmed) return;
    await sendCancel(order, target, "change");
  }

  // refundTo: "change" (Hokada Change, instant) or "card" (Paystack, days).
  async function sendCancel(order, target, refundTo) {
    try {
      const { delivery, refundStatus, cardRefused } = await paymentApiRequest(
        `/api/deliveries/${encodeURIComponent(order.id)}/cancel`,
        { method: "POST", body: JSON.stringify({ refundTo }) }
      );

      if (refundStatus === "failed") {
        alert("Your order was cancelled. The refund is delayed — HOKADA support will complete it.");
      } else if (cardRefused) {
        alert("Your order was cancelled. Paystack couldn't send it back to your card, so your money is in your Hokada Change instead. You can withdraw it to your bank.");
      } else if (refundStatus === "processing") {
        alert("Your order was cancelled. Your money is on its way back to your card or bank account. Paystack usually takes 5–10 working days.");
      }

      setDeliveries((previous) =>
        previous.map((item) =>
          item.id === delivery.id
            ? {
                ...item,
                status: "cancelled",
                ...(refundStatus ? { refund_status: refundStatus } : { paymentStatus: "unpaid" }),
              }
            : item
        )
      );

      setCurrentBooking(null);
      setAssignedRider(null);
      setIsMatching(false);
      setIsPaying(false);
      refreshWallet();
      setPage(target?.id ? "deliveries" : "home");
    } catch (error) {
      console.error("Could not cancel delivery:", error);
      alert(`Could not cancel delivery: ${error.message}`);
    }
  }

  /*
   * =========================================================
   * AUTH LOADING SCREEN
   * =========================================================
   */

  if (authLoading) {
    return (
      <div className="app-shell">
        <HokadaLoader full message="Loading your account" />
      </div>
    );
  }

  /*
   * =========================================================
   * CUSTOMER LOGIN / SIGNUP
   * =========================================================
   */

  if (!customerUser) {
    return (
      <CustomerAuth
        onAuthenticated={(user) => {
          setCustomerUser(user);

          setPage(
            isPaymentCallback()
              ? "payment-callback"
              : "home"
          );
        }}
      />
    );
  }

  if (resettingPassword) {
    return (
      <SetNewPassword
        client={supabase}
        onDone={() => {
          setResettingPassword(false);
          window.history.replaceState(null, "", APP_HOME_PATH);
        }}
      />
    );
  }

  if (needsPhone) {
    return <CompleteProfile user={customerUser} onDone={() => setNeedsPhone(false)} />;
  }

  /*
   * =========================================================
   * PAYMENT CALLBACK ROUTE
   * =========================================================
   */

  if (page === "payment-callback") {
    return (
      <div className="app-shell">
        <PaymentCallback
          onVerified={handlePaymentVerified}
          onTipVerified={handleTipVerified}
          onTopupVerified={openWalletAfterTopup}
          onReturnHome={returnHomeFromPayment}
        />
      </div>
    );
  }

  /*
   * =========================================================
   * MAIN HOKADA APP
   * =========================================================
   */

  const hasActiveOrder = deliveries.some((item) => describeOrder(item).group === "active");

  return (
    <div className="app-shell customer-app">
      <header className="topbar">
        <button className="brand-button" onClick={goHome}>
          <div className="brand-icon">
            <Bike size={24} />
          </div>

          <div className="brand-text">
            <span>HOKADA</span>
          </div>
        </button>

        <span className="topbar-actions">
          {customerUser?.id && (
            <NotificationBell
              apiRequest={paymentApiRequest}
              path="/api/notifications"
              storageKey={`customer:${customerUser.id}`}
            />
          )}
          <AppUpdateButton className="topbar-update" />
        </span>
      </header>

      {cancelAsk && (
        <RefundChoice
          ask={cancelAsk}
          onClose={() => setCancelAsk(null)}
          onChoose={(refundTo) => {
            const { order, target } = cancelAsk;
            setCancelAsk(null);
            void sendCancel(order, target, refundTo);
          }}
        />
      )}

      {customerUser?.id && (
        <LiveAlerts customerId={customerUser.id} onOpen={(deliveryId) => openRoute(`#/track/${deliveryId}`)} />
      )}

      <main className="main-content">
        {page === "home" && (
          <HomePage
            name={customerUser?.user_metadata?.full_name}
            onWallet={() => setPage("wallet")}
            onShop={() => {
              setErrandRepeat(null);
              setPage("errand");
            }}
            onBook={openBooking}
          />
        )}

        {page === "errand" && (
          <ErrandBookingPage
            key={errandRepeat?.at || "new"}
            repeat={errandRepeat}
            ownerId={customerUser?.id}
            onBack={goHome}
            isPaying={isPaying}
            onPay={payForDelivery}
            onFindingRider={(deliveryId) => handlePaymentVerified(deliveryId, { requirePaid: false })}
            onCreated={(delivery) =>
              setDeliveries((previous) => [
                mapDeliveryHistory(delivery),
                ...previous.filter((item) => item.id !== delivery.id),
              ])
            }
          />
        )}

        {page === "booking" && (
          <BookingPage
            booking={booking}
            updateBooking={updateBooking}
            pricing={pricing}
            quoteLoading={quoteLoading}
            quoteError={quoteError}
            onBack={goHome}
            onContinue={handleContinueToReview}
          />
        )}

        {page === "review" && (
          <ReviewPage
            booking={booking}
            pricing={pricing}
            isPaying={isPaying}
            wallet={walletPay}
            discount={parcelDiscount}
            onDiscount={setParcelDiscount}
            onBack={() => setPage("booking")}
            onConfirm={confirmBooking}
          />
        )}

        {page === "matching" && (
          <MatchingPage
            booking={booking}
            pricing={currentBooking?.pricing || pricing}
            isMatching={isMatching}
            onCancel={cancelBooking}
          />
        )}

        {page === "tracking" && (
          <TrackingPage
            booking={currentBooking}
            rider={assignedRider}
            onViewDeliveries={() => setPage("deliveries")}
            onBackHome={goHome}
            onPayDelivery={payForDelivery}
            onCancel={cancelBooking}
            isPaying={isPaying}
            wallet={walletPay}
          />
        )}

        {page === "deliveries" && (
          <OrdersPage
            deliveries={deliveries}
            ownerId={customerUser?.id}
            onOpenCart={(cart) => {
              setErrandRepeat({ cart, at: Date.now() });
              setPage("errand");
            }}
            onBack={goHome}
            onNewOrder={goHome}
            onSelectDelivery={async (delivery) => {
              try {
                if (!supabase || !customerUser?.id) {
                  throw new Error("Please sign in again to refresh this delivery.");
                }

                const { data, error } = await supabase
                  .from("deliveries")
                  .select(CUSTOMER_DELIVERY_COLUMNS)
                  .eq("id", delivery.id)
                  .eq("customer_id", customerUser.id)
                  .single();

                if (error) throw error;

                const latestDelivery = mapDeliveryHistory(data);
                setDeliveries((previous) =>
                  previous.map((item) =>
                    item.id === latestDelivery.id ? latestDelivery : item
                  )
                );
                setSelectedDelivery(latestDelivery);
                setPage("delivery-details");
              } catch (error) {
                console.error("Could not refresh delivery details:", error);
                alert(error?.message || "Could not refresh this delivery. Please try again.");
              }
            }}
          />
        )}

        {page === "delivery-details" && selectedDelivery && (
          <OrderDetailsPage
            delivery={selectedDelivery}
            paymentCheck={paymentCheck.id === selectedDelivery?.id ? paymentCheck : null}
            onCheckPayment={() => checkPayment(selectedDelivery.id)}
            onBack={() => setPage("deliveries")}
            onPay={() => payForDelivery(selectedDelivery.id)}
            isPaying={isPaying}
            wallet={walletPay}
            onCancel={() => cancelBooking(selectedDelivery)}
            onOrderAgain={() => orderAgain(selectedDelivery)}
            repeating={repeating}
            onTrack={() => {
              setCurrentBooking(selectedDelivery);
              setPage("tracking");
            }}
          />
        )}

        {page === "wallet" && <WalletPage onBack={goHome} />}

        {page === "search" && (
          <div className="page search-page">
            <PageHeader
              title="Search"
              subtitle="Shops, restaurants, cakes, pharmacies and items."
              onBack={goHome}
            />
            <HomeSearch variant="page" onPickStore={shopFromSearch} onPickItem={itemFromSearch} />
          </div>
        )}

        {page === "profile" && (
          <ProfilePage
            customerUser={customerUser}
            onBack={goHome}
            repeating={repeating}
            onOrderAgain={(deliveryId) => orderAgain({ id: deliveryId })}
            onDeliverHere={goHome}
            onLogout={async () => {
              if (supabase) {
                // Local sign-out also works after the account was deleted.
                await supabase.auth.signOut({ scope: "local" }).catch(() => {});
              }

              setCustomerUser(null);
              setDeliveries([]);
              setCurrentBooking(null);
              setAssignedRider(null);
              setIsMatching(false);
              setIsPaying(false);
              setPage("home");
            }}
          />
        )}
      </main>

      {CUSTOMER_TAB_PAGES.includes(page) && (
        <nav className="customer-tabs" aria-label="Main">
          {CUSTOMER_TABS.map(({ id, label, icon, pages }) => {
            const active = pages.includes(page);
            return (
              <button
                key={id}
                type="button"
                className={active ? "active" : ""}
                aria-current={active ? "page" : undefined}
                onClick={() => (id === "home" ? goHome() : setPage(id === "orders" ? "deliveries" : id))}
              >
                <span className="customer-tab-icon">
                  {createElement(icon, { size: 21 })}
                  {id === "orders" && hasActiveOrder && !active && (
                    <span className="customer-tab-dot" aria-label="Order in progress" />
                  )}
                </span>
                {label}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

/*
 * =========================================================
 * HOME PAGE
 * =========================================================
 */

const HOME_MARQUEE = ["🛒 Supermarket lists", "📦 Parcels", "🍗 Chicken Republic", "💊 Pharmacy", "🎂 Cakes", "🥫 Tin tomatoes", "🧻 Tissue paper", "📄 Documents", "🐶 Pets", "🎁 Gifts"];

function lagosGreeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Lagos" }).format(new Date()));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

// Animated background of the home screen, in the same style as hokada.ng:
// glows, the moving rider and the scrolling strip sit behind the buttons.
function HomeBackdrop() {
  return (
    <div className="home-bg">
      <span className="home-bg-blob home-bg-blob-a" aria-hidden="true" />
      <span className="home-bg-blob home-bg-blob-b" aria-hidden="true" />
      <span className="home-bg-blob home-bg-blob-c" aria-hidden="true" />
      <div className="home-bg-bottom">
        <div className="home-bg-lagos" aria-hidden="true">
          <div className="home-bg-lagos-track">
            <LagosSkyline className="home-bg-skyline" />
            <LagosSkyline className="home-bg-skyline" />
          </div>
        </div>
        <div className="home-bg-road" aria-hidden="true">
          <div className="home-bg-rider">
            <RiderArt />
          </div>
        </div>
        <div className="home-bg-marquee" aria-hidden="true">
          <div className="home-bg-marquee-track">
            {[...HOME_MARQUEE, ...HOME_MARQUEE].map((item, index) => (
              <span key={index}>{item}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// Greeting on the background, straight under "Deliver to" (no box).
function HomeGreeting({ name }) {
  const first = String(name || "").trim().split(/\s+/)[0];
  return (
    <div className="home-bg-text">
      <span className="home-bg-pill">
        {lagosGreeting()}
        {first ? `, ${first}` : ""} 👋
      </span>
      <h1>
        What can we <em>deliver</em> today?
      </h1>
    </div>
  );
}

function HomePage({ name, onShop, onBook, onWallet }) {
  return (
    <div className="page home-choice-page">
      <HomeBackdrop />
      <DeliverTo />
      <HomeGreeting name={name} />
      <AnnouncementBanner audience="customers" apiRequest={paymentApiRequest} />
      <HokadaChangeBadge onOpen={onWallet} />
      {/* Both cards share the space and are always the same height. */}
      <div className="home-choice-cards">
        <button className="home-choice-card home-choice-dispatch" onClick={onBook}>
          <span className="home-choice-icon">
            <Bike size={34} />
          </span>
          <span className="home-choice-text">
            <strong>DELIVERY</strong>
            <span className="home-choice-tagline">Send anything, anywhere.</span>
            <span>You’ve got it, we’ll deliver it.</span>
          </span>
          <span className="home-choice-go" aria-hidden="true">
            <ChevronRight size={22} />
          </span>
        </button>

        <button className="home-choice-card home-choice-errand" onClick={onShop}>
          <span className="home-choice-icon">
            <ShoppingBasket size={34} />
          </span>
          <span className="home-choice-text">
            <strong>SHOPPING AND ERRANDS</strong>
            <span className="home-choice-tagline">Need anything? We’ll get it.</span>
            <span>We’ll shop, pick up and run errands for you.</span>
          </span>
          <span className="home-choice-go" aria-hidden="true">
            <ChevronRight size={22} />
          </span>
        </button>
      </div>
      <InstallPrompt app="customer" />
      <NotificationPrompt app="customer" apiRequest={paymentApiRequest} />
      <PasskeyOffer client={supabase} app="customer" />
    </div>
  );
}

/*
 * =========================================================
 * BOOKING PAGE
 * =========================================================
 */

// Express now, or a cheaper time window (riders group those trips).
function DeliveryTimePicker({ selected, slots, onSelect }) {
  const options = useMemo(
    () => slots || DELIVERY_SLOTS.map((slot) => ({ ...slot, available: true, total: null })),
    [slots]
  );
  const current = findSlot(selected)?.id;

  useEffect(() => {
    // A window that has closed since the page opened can't stay selected.
    const chosen = options.find((option) => option.id === current);
    if (chosen && !chosen.available) onSelect("Express");
  }, [options, current, onSelect]);

  return (
    <div className="delivery-time-picker" role="radiogroup" aria-label="Delivery time">
      <span className="delivery-time-title">When should we deliver?</span>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={current === option.id}
          className={`delivery-time-option ${current === option.id ? "active" : ""}`}
          disabled={!option.available}
          onClick={() => onSelect(option.id)}
        >
          <span className="delivery-time-text">
            <strong>
              {option.id === "Express" ? "⚡ " : "🗓️ "}
              {option.label}
            </strong>
            <small>{option.available ? option.hint : "Closed for today"}</small>
          </span>
          <span className="delivery-time-price">
            {option.total != null && <strong>{formatNaira(option.total)}</strong>}
            {option.saving > 0 && <small>Save {formatNaira(option.saving)}</small>}
          </span>
        </button>
      ))}
      <p className="delivery-time-note">
        Scheduled deliveries cost less because your rider plans one trip for several orders.
      </p>
    </div>
  );
}

function BookingPage({ booking, updateBooking, pricing, quoteLoading, quoteError, onBack, onContinue }) {
  const packageSizes = ["Small", "Medium", "Large"];
  const sendingPet = isPet(booking.packageSize);

  return (
    <div className="page">
      <PageHeader
        title="New delivery"
        subtitle="Add your route and recipient to get a delivery quote."
        onBack={onBack}
      />

      <section className="simple-booking-card">
        <div className="simple-booking-route">
          <div className="simple-booking-field">
            <label htmlFor="booking-pickup">Pickup</label>
            <GoogleAddressInput
              id="booking-pickup"
              value={booking.pickup}
              placeholder="e.g. 12 Adeola Street, Ikotun"
              onChange={(value) => updateBooking("pickup", value)}
              onSelect={({ address, coords }) => {
                updateBooking("pickup", address);
                updateBooking("pickupCoords", coords);
              }}
            />
          </div>

          <div className="simple-booking-field">
            <label htmlFor="booking-dropoff">Drop-off</label>
            <GoogleAddressInput
              id="booking-dropoff"
              value={booking.dropoff}
              placeholder="e.g. 12 Adeola Street, Ikotun"
              onChange={(value) => updateBooking("dropoff", value)}
              onSelect={({ address, coords }) => {
                updateBooking("dropoff", address);
                updateBooking("dropoffCoords", coords);
              }}
            />
          </div>
          <p className="simple-booking-help">Each address needs a house number, street name and area. Type it, or pick a suggestion and add the number.</p>
        </div>

        <div className="simple-booking-fields-grid">
          <label className="simple-booking-field">
            <span>Recipient name</span>
            <input
              value={booking.recipientName}
              onChange={(event) => updateBooking("recipientName", event.target.value)}
              placeholder="Who will receive it?"
              autoComplete="name"
            />
          </label>

          <label className="simple-booking-field">
            <span>Recipient phone</span>
            <input
              value={booking.recipientPhone}
              onChange={(event) => updateBooking("recipientPhone", event.target.value)}
              placeholder="08012345678"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={14}
            />
          </label>
        </div>

        <div className="send-kind" role="radiogroup" aria-label="What are you sending?">
          <span className="delivery-time-title">What are you sending?</span>
          <div className="send-kind-options">
            <button
              type="button"
              role="radio"
              aria-checked={!sendingPet}
              className={!sendingPet ? "active" : ""}
              onClick={() => updateBooking("packageSize", "Small")}
            >
              📦 A package
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={sendingPet}
              className={sendingPet ? "active" : ""}
              onClick={() => {
                updateBooking("packageSize", "Small pet");
                updateBooking("deliveryType", "Express");
              }}
            >
              🐾 A pet
            </button>
          </div>
        </div>

        {!sendingPet && (
          <div className="simple-booking-options">
            <label className="simple-booking-field">
              <span>Package size</span>
              <select
                value={booking.packageSize}
                onChange={(event) => updateBooking("packageSize", event.target.value)}
              >
                {packageSizes.map((size) => (
                  <option key={size} value={size}>
                    {size}{PACKAGE_FEES[size] ? ` · +${formatNaira(PACKAGE_FEES[size])}` : " · included"}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {sendingPet && (
          <div className="pet-options">
            {Object.entries(PET_TYPES).map(([key, pet]) => (
              <button
                key={key}
                type="button"
                className={`pet-option ${booking.packageSize === key ? "active" : ""}`}
                onClick={() => updateBooking("packageSize", key)}
              >
                <strong>{pet.label}</strong>
                <small>{pet.examples}</small>
                <span>+{formatNaira(pet.fee)}</span>
              </button>
            ))}
            <div className="pet-rules">
              <strong>Pet travel rules</strong>
              <ul>
                {PET_RULES.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
              <p>Pets go Express with a rider who chose to carry pets. Large dogs can&apos;t travel by bike yet.</p>
              <label className="pet-agree">
                <input
                  type="checkbox"
                  checked={booking.petAgreed}
                  onChange={(event) => updateBooking("petAgreed", event.target.checked)}
                />
                <span>My pet meets these rules</span>
              </label>
            </div>
          </div>
        )}

        <DeliveryTimePicker
          selected={booking.deliveryType}
          slots={pricing?.slots}
          onSelect={(id) => updateBooking("deliveryType", id)}
        />

        <details className="simple-booking-notes">
          <summary>Add delivery note <span>Optional</span></summary>
          <textarea
            value={booking.notes}
            onChange={(event) => updateBooking("notes", event.target.value)}
            placeholder="Anything the rider should know?"
            rows="3"
          />
        </details>
      </section>

      <section className="live-price-card" aria-live="polite">
        <div>
          <span>Delivery fee</span>
          <strong>
            {quoteLoading
              ? "Calculating..."
              : pricing
                ? formatNaira(pricing.total)
                : "—"}
          </strong>
        </div>

        {pricing && !quoteLoading && (
          <div className="live-price-distance">
            <MapPin size={15} />
            {pricing.distance} km by road
          </div>
        )}

        {!pricing && !quoteLoading && !quoteError && (
          <p className="live-price-hint">
            Add the pickup and drop-off to see your price.
          </p>
        )}

        {quoteError && (
          <p className="live-price-hint live-price-error">
            {quoteError}
          </p>
        )}
      </section>

      <button
        className="primary-button full-width bottom-action"
        onClick={onContinue}
        disabled={quoteLoading || !pricing || (sendingPet && !booking.petAgreed)}
      >
        Review booking
        <ChevronRight size={19} />
      </button>
    </div>
  );
}

/*
 * =========================================================
 * REVIEW PAGE
 * =========================================================
 */

function ReviewPage({ booking, pricing, isPaying, wallet, discount, onDiscount, onBack, onConfirm }) {
  const discountOff = Math.min(Number(discount?.amount || 0), Math.max(0, pricing.total - 100));
  const toPay = pricing.total - discountOff;
  const split = walletSplit(wallet, toPay);
  // Express finds the rider first and is paid once one accepts; scheduled
  // deliveries are paid when booked.
  const payFirst = findSlot(booking.deliveryType)?.startHour != null;
  const payLabel = !payFirst
    ? "Find my rider"
    : split.usedNaira > 0
      ? split.cardNaira === 0
        ? "Pay with Hokada Change & book"
        : `Pay ${formatNaira(split.cardNaira)} by card & book`
      : `Pay ${formatNaira(toPay)} & book`;
  return (
    <div className="page">
      <PageHeader
        title="Review delivery"
        subtitle="Check everything before booking."
        onBack={onBack}
      />

      <section className="review-card">
        <div className="review-route">
          <div className="review-location">
            <div className="review-dot pickup"></div>

            <div>
              <small>Pickup</small>
              <strong>{booking.pickup}</strong>
            </div>
          </div>

          <div className="review-route-line"></div>

          <div className="review-location">
            <div className="review-dot dropoff"></div>

            <div>
              <small>Drop-off</small>
              <strong>{booking.dropoff}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="review-card">
        <div className="review-row">
          <span>Recipient</span>
          <strong>{booking.recipientName}</strong>
        </div>

        <div className="review-row">
          <span>Phone</span>
          <strong>{booking.recipientPhone}</strong>
        </div>

        <div className="review-row">
          <span>{isPet(booking.packageSize) ? "Sending" : "Package"}</span>
          <strong>{isPet(booking.packageSize) ? packageLabel(booking.packageSize) : booking.packageSize}</strong>
        </div>

        <div className="review-row">
          <span>Delivery time</span>
          <strong className="green-text">
            {findSlot(booking.deliveryType)?.label}
            {findSlot(booking.deliveryType)?.startHour != null && ` · ${findSlot(booking.deliveryType).hint}`}
          </strong>
        </div>

        <div className="review-row">
          <span>Estimated distance</span>
          <strong>{pricing.distance} km</strong>
        </div>

        {booking.notes.trim() && (
          <div className="review-row">
            <span>Notes</span>
            <strong>{booking.notes}</strong>
          </div>
        )}
      </section>

      <section className="price-breakdown-card">
        <div className="price-card-heading">
          <div>
            <span className="eyebrow">PRICE BREAKDOWN</span>
            <h3>Delivery fee</h3>
          </div>

          <Wallet size={21} />
        </div>

        <div className="price-line">
          <span>Base booking fee</span>
          <strong>{formatNaira(pricing.baseFee)}</strong>
        </div>

        <div className="price-line">
          <span>Distance ({pricing.distance} km)</span>
          <strong>{formatNaira(pricing.distanceFee)}</strong>
        </div>

        <div className="price-line">
          <span>{isPet(booking.packageSize) ? `${packageLabel(booking.packageSize)} care` : `${booking.packageSize} package`}</span>
          <strong>
            {pricing.packageFee === 0
              ? "Included"
              : formatNaira(pricing.packageFee)}
          </strong>
        </div>

        {pricing.minimumTopUp > 0 && (
          <div className="price-line">
            <span>Short trip (smallest price {formatNaira(MIN_DELIVERY_FEE)})</span>
            <strong>{formatNaira(pricing.minimumTopUp)}</strong>
          </div>
        )}

        {pricing.saving > 0 && (
          <div className="price-line saving">
            <span>Scheduled delivery saving</span>
            <strong>−{formatNaira(pricing.saving)}</strong>
          </div>
        )}

        {discountOff > 0 && (
          <div className="price-line saving">
            <span>{discount.label || "Discount"}</span>
            <strong>−{formatNaira(discountOff)}</strong>
          </div>
        )}

        <div className="price-total">
          <span>Total</span>
          <strong>{formatNaira(toPay)}</strong>
        </div>

        <DiscountCode feeNaira={pricing.total} value={discount} onChange={onDiscount} />

        {payFirst ? (
          <p className="price-note">
            You pay now, and riders see your order once it’s paid. Cancel before
            a rider accepts and you get it all back in Hokada Change. After a
            rider accepts (before pickup), ₦300 goes to the rider for their time.
            If no rider is free, we refund you automatically.
          </p>
        ) : (
          <p className="price-note">
            <strong>You don’t pay yet.</strong> We find your rider first. When
            one accepts, you pay and they set off. If no rider is free, you pay
            nothing. After you’ve paid, cancelling before pickup costs ₦300 (it
            goes to the rider for their time).
          </p>
        )}

        {payFirst && <WalletPayToggle wallet={wallet} amountNaira={toPay} />}
      </section>

      <button
        className="primary-button full-width bottom-action"
        onClick={onConfirm}
        disabled={isPaying}
      >
        {isPaying ? (payFirst ? "Opening secure checkout..." : "Sending to riders…") : payLabel}
        {!isPaying && (payFirst ? <Wallet size={19} /> : <Bike size={19} />)}
      </button>
    </div>
  );
}

/*
 * =========================================================
 * MATCHING PAGE
 * =========================================================
 */

function MatchingPage({ booking, pricing, isMatching, onCancel }) {
  const slot = findSlot(booking.deliveryType);
  if (slot?.startHour != null) {
    return (
      <div className="page centered-page">
        <div className="matching-icon scheduled">🗓️</div>
        <span className="eyebrow">DELIVERY SCHEDULED</span>
        <h1 className="matching-title">{slot.label}</h1>
        <p className="matching-text">
          We'll send a HOKADA rider for pickup {slot.hint.toLowerCase()}. You'll get a notification when
          your rider is on the way.
        </p>
        <div className="matching-summary">
          <div>
            <span>Delivery fee</span>
            <strong>{formatNaira(pricing.total)}</strong>
          </div>
          <div>
            <span>Delivery time</span>
            <strong>{slot.hint}</strong>
          </div>
        </div>
        <button className="secondary-button full-width" onClick={onCancel}>
          Cancel delivery
        </button>
      </div>
    );
  }

  return (
    <div className="page centered-page">
      <div className="matching-animation">
        <div className="matching-ring ring-one"></div>
        <div className="matching-ring ring-two"></div>

        <div className="matching-icon">
          <Bike size={45} />
        </div>
      </div>

      <span className="eyebrow">
        {isMatching ? "FINDING A RIDER" : "DELIVERY UPDATE"}
      </span>

      <h1 className="matching-title">
        Looking for a rider
        <br />
        near you...
      </h1>

      <p className="matching-text">
        We're finding an available HOKADA rider. If nobody is free within an
        hour, we cancel and refund you automatically.
      </p>

      <div className="matching-summary">
        <div>
          <span>Delivery fee</span>
          <strong>{formatNaira(pricing.total)}</strong>
        </div>

        <div>
          <span>Delivery time</span>
          <strong>{describeSchedule(booking.deliveryType)}</strong>
        </div>
      </div>

      <button className="secondary-button full-width" onClick={onCancel}>
        Cancel delivery request
      </button>
    </div>
  );
}

/*
 * =========================================================
 * TRACKING PAGE
 * =========================================================
 */

// Back from Paystack after tapping "Cancel payment" (see cancel_action).
function paymentCancelledFor() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("paystack") === "cancelled" ? params.get("order") || "" : "";
  } catch {
    return "";
  }
}
const PAYMENT_CANCELLED_ORDER = typeof window !== "undefined" ? paymentCancelledFor() : "";

// Cancelling a paid order: Hokada Change now, or back to the card.
function RefundChoice({ ask, onChoose, onClose }) {
  const amount = formatNaira(ask.backNaira);
  return createPortal(
    <div className="payment-cancelled-backdrop" onClick={onClose}>
      <section
        className="payment-cancelled refund-choice"
        role="dialog"
        aria-modal="true"
        aria-labelledby="refund-choice-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="refund-choice-title">Cancel this {ask.errand ? "order" : "delivery"}?</h2>
        <p>
          {ask.fee > 0
            ? `Your rider is already on the way, so ${formatNaira(ask.fee)} goes to them for their time. Where should the other ${amount} go?`
            : `Where should your ${amount} go?`}
        </p>
        <button type="button" className="refund-choice-option" onClick={() => onChoose("change")}>
          <strong>Hokada Change · instant</strong>
          <span>Use it on your next order, or withdraw it to your bank any time.</span>
        </button>
        <button type="button" className="refund-choice-option" onClick={() => onChoose("card")}>
          <strong>Back to my card or bank account</strong>
          <span>Paystack sends it back. It usually takes 5–10 working days.</span>
        </button>
        <button type="button" className="secondary-button full-width" onClick={onClose}>
          Keep my order
        </button>
      </section>
    </div>,
    document.body
  );
}

function PaymentCancelledPrompt({ errand, onPayAgain, onCancelOrder, onLater, canCancel }) {
  return createPortal(
    <div className="payment-cancelled-backdrop" role="dialog" aria-modal="true" aria-labelledby="payment-cancelled-title">
      <section className="payment-cancelled">
        <span className="payment-cancelled-icon" aria-hidden="true">
          <Wallet size={28} />
        </span>
        <h2 id="payment-cancelled-title">Payment cancelled</h2>
        <p>You haven't been charged. What would you like to do with this {errand ? "shopping order" : "delivery"}?</p>
        <button type="button" className="primary-button full-width" onClick={onPayAgain}>
          Try paying again
        </button>
        {canCancel && (
          <button type="button" className="payment-cancelled-cancel" onClick={onCancelOrder}>
            Cancel this order
          </button>
        )}
        <button type="button" className="payment-cancelled-later" onClick={onLater}>
          Decide later
        </button>
      </section>
    </div>,
    document.body
  );
}

// Time left to pay once a rider has accepted (the server closes the order
// after 10 minutes, without charging anything).
const PAY_WITHIN_MS = 10 * 60 * 1000;

function PayCountdown({ foundAt }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Date.parse(foundAt) + PAY_WITHIN_MS - now);
  if (!Number.isFinite(left)) return null;
  const minutes = Math.floor(left / 60000);
  const seconds = Math.floor((left % 60000) / 1000);
  return (
    <div className={`pay-countdown${left < 2 * 60 * 1000 ? " is-urgent" : ""}`} role="timer" aria-live="off">
      <Clock3 size={18} />
      <span>
        {left > 0 ? (
          <>
            Pay within <strong>{minutes}:{String(seconds).padStart(2, "0")}</strong> to keep your rider
          </>
        ) : (
          "Time’s up. If you haven’t paid, this order will close shortly (you won’t be charged)."
        )}
      </span>
    </div>
  );
}

function TrackingPage({
  booking,
  rider,
  onViewDeliveries,
  onBackHome,
  onPayDelivery,
  onCancel,
  isPaying,
  wallet,
}) {
  const delivery = booking?.delivery || booking;
  const errand = isErrand(delivery) || isErrand(booking);
  const walletAlreadyKobo = Number(delivery?.wallet_paid_kobo ?? delivery?.walletPaidKobo ?? 0);
  const serviceFee = Number(delivery?.service_fee ?? 0);
  const discountNaira = Number(delivery?.discount_kobo ?? delivery?.discountKobo ?? 0) / 100;
  const amountDue =
    Number(delivery?.delivery_fee ?? delivery?.deliveryFee ?? 0) +
    (errand ? Number(delivery?.goods_budget ?? 0) : 0) +
    serviceFee -
    discountNaira -
    walletAlreadyKobo / 100;
  const walletToggle =
    walletAlreadyKobo > 0 ? (
      <p className="wallet-pay-note">₦{(walletAlreadyKobo / 100).toLocaleString("en-NG")} already paid from Hokada Change.</p>
    ) : (
      <WalletPayToggle wallet={wallet} amountNaira={amountDue} />
    );
  const split = walletAlreadyKobo > 0 ? { usedNaira: 0, cardNaira: amountDue } : walletSplit(wallet, amountDue);
  const payLabel = (fallback) =>
    split.usedNaira > 0
      ? split.cardNaira === 0
        ? "Pay with Hokada Change"
        : `Pay ${formatNaira(split.cardNaira)} by card`
      : fallback;
  const status = getDisplayDeliveryStatus(delivery);
  const paymentStatus = getDeliveryPaymentStatus(delivery);
  const paymentIsPaid = paymentStatus === "paid";
  // Payment confirmation completes the customer-facing delivery even if a
  // delayed realtime status update still says arrived_at_dropoff.
  const isDelivered = isDeliveryComplete(delivery);
  const riderAtDestination = ["arrived_at_dropoff", "delivered"].includes(status);
  const paymentIsPending = paymentStatus === "pending";
  const isMatchingRider = ["searching", "pending"].includes(status) && !rider;
  // Find the rider first: nothing is paid while we look for a rider...
  const findingBeforePay = isMatchingRider && paymentStatus !== "paid";
  // ...and once one accepts, they wait while the customer pays.
  const riderWaitingForPay = status === "awaiting_payment" && Boolean(delivery?.rider_name || rider);
  const waitingRiderName = rider?.name || delivery?.rider_name || "Your rider";
  const liveTrackingActive = !riderAtDestination && !isDelivered && status !== "booked";
  // Customers only see the rider on the map once the rider is at the
  // store / pickup or carrying the order to them (the database enforces this too).
  const riderMapVisible = liveTrackingActive && ["arrived", "collected", "going_to_dropoff"].includes(status);
  // Orders are prepaid, so payment must not switch off chat or the map.
  const trackingPaymentStatus = null;
  const parcelCancelFee = cancellationFeeFor(delivery);
  const paymentIsAvailable = canPayDeliveryFee(delivery);
  const [paymentCancelled, setPaymentCancelled] = useState(false);
  const askedAboutPayment = useRef(false);
  useEffect(() => {
    if (askedAboutPayment.current || !PAYMENT_CANCELLED_ORDER || PAYMENT_CANCELLED_ORDER !== delivery?.id) return;
    askedAboutPayment.current = true;
    setPaymentCancelled(true);
  }, [delivery?.id]);
  function closePaymentCancelled() {
    setPaymentCancelled(false);
    // Take ?paystack=cancelled off the address so a reload doesn't ask again.
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  }

  const trackingStatus = {
    booked: {
      title: `Rider booked: ${describeSchedule(
        delivery?.delivery_type ?? booking?.deliveryType,
        delivery?.scheduled_start,
        delivery?.scheduled_end
      )}`,
      description: `${delivery?.rider_name || "A HOKADA rider"} has booked your delivery and will come for pickup in your time window. You'll get a notification when they set off.`,
      icon: <CheckCircle2 size={22} />,
    },

    accepted: {
      title: "Rider accepted your delivery",
      description:
        "Your rider has accepted the delivery and is preparing to head to pickup.",
      icon: <CheckCircle2 size={22} />,
    },

    in_transit: {
      title: "Rider is heading to pickup",
      description: "Your rider is on the way to collect your package.",
      icon: <Navigation size={22} />,
    },

    arrived: {
      title: "Rider has arrived at pickup",
      description: "Your rider has arrived and is collecting your package.",
      icon: <MapPin size={22} />,
    },

    collected: {
      title: "Package collected",
      description:
        "Your package has been collected and the rider is ready for drop-off.",
      icon: <Package size={22} />,
    },

    going_to_dropoff: {
      title: "Rider is heading to you",
      description:
        "Your package is with the rider and is on the way to your location.",
      icon: <Navigation size={22} />,
    },

    arrived_at_dropoff: {
      title: "Delivery reached drop-off",
      description: paymentIsPaid
        ? "Your rider is at the drop-off with your package."
        : paymentIsPending
          ? "Your delivery is at the destination. We’re confirming the payment status."
          : canPayDeliveryFee(delivery)
            ? "Your rider has reached the delivery location. You can now pay your delivery fee."
            : "Your rider has reached the destination. The final delivery status is being confirmed.",
      icon: <Flag size={22} />,
    },
  };

  if (errand) {
    Object.assign(trackingStatus, {
      accepted: {
        ...trackingStatus.accepted,
        description: "Your rider accepted the errand and is getting ready to go shopping.",
      },
      in_transit: {
        title: "Rider is heading to the supermarket",
        description: "Your rider is on the way to the store.",
        icon: <Navigation size={22} />,
      },
      arrived: {
        title: "Rider is shopping",
        description: "Your rider is at the store picking your items. Use the chat for substitutions.",
        icon: <ShoppingBasket size={22} />,
      },
      collected: {
        title: "Groceries bought",
        description: "Your rider has paid and uploaded the receipt.",
        icon: <Package size={22} />,
      },
      going_to_dropoff: {
        title: "Rider is bringing your groceries",
        description: "Your groceries are on the way to you.",
        icon: <Navigation size={22} />,
      },
      arrived_at_dropoff: {
        title: "Your groceries have arrived",
        description: "Your rider is at the drop-off location. Collect your groceries.",
        icon: <Flag size={22} />,
      },
    });
  }

  const currentStatus = (riderWaitingForPay ? {
    title: `Rider found: ${waitingRiderName}`,
    description: paymentIsPending
      ? "We’re confirming your payment with Paystack. Don’t pay again."
      : `${waitingRiderName} is waiting. Pay now and they’ll set off${errand ? " to the shop" : " to the pickup"}.`,
    icon: <Bike size={22} />,
  } : findingBeforePay ? {
    title: "Finding your rider...",
    description: "You haven’t paid anything. When a rider accepts, you pay and they set off. If no rider is free, you pay nothing.",
    icon: <Bike size={22} />,
  } : null) || trackingStatus[status] || (status === "awaiting_payment" ? {
    title: "Waiting for payment",
    description: errand
      ? "Complete payment to send a rider to the supermarket."
      : paymentIsPending
        ? "We’re confirming your payment with Paystack. Don’t pay again."
        : "Pay to book your rider. Riders see your order once it’s paid.",
    icon: <Wallet size={22} />,
  } : null) || {
    title: "Finding your rider...",
    description: "We're waiting for a rider to accept your delivery.",
    icon: <Bike size={22} />,
  };

  if (isDelivered) {
    return (
      <div className="page centered-page">
        <div className="delivery-complete-icon">
          <CheckCircle2 size={58} />
        </div>

        <span className="eyebrow">
          {paymentIsPaid ? "DELIVERY COMPLETE" : "DELIVERY REACHED DESTINATION"}
        </span>

        <h1 className="matching-title">
          {errand ? "Your groceries" : "Your package"}
          <br />
          {errand ? "have been delivered!" : "has been delivered!"}
        </h1>

        <p className="matching-text">
          Your HOKADA rider has completed this delivery.
        </p>

        {delivery?.id && <RateRider deliveryId={delivery.id} />}

        <div className="delivery-complete-card">
          <div className="delivery-complete-header">
            <div className="delivery-complete-package">
              <Package size={23} />
            </div>

            <div>
              <span>DELIVERY</span>
              <strong>#{delivery?.id?.slice(0, 8)}</strong>
            </div>
          </div>

          <div className="delivery-complete-route">
            <div>
              <span>Pickup</span>
              <strong>{booking?.pickup || "Pickup location"}</strong>
            </div>

            <div className="delivery-complete-arrow">→</div>

            <div>
              <span>Drop-off</span>
              <strong>{booking?.dropoff || "Drop-off location"}</strong>
            </div>
          </div>

          <div className="delivery-complete-divider"></div>

          <div className="delivery-complete-rider">
            <div className="rider-avatar">
              <Bike size={23} />
            </div>

            <div>
              <span>Delivered by</span>
              <strong>{rider?.name || "HOKADA rider"}</strong>

              <small>
                {[rider?.bike, rider?.plate].filter(Boolean).join(" • ") ||
                  "Vehicle details unavailable"}
              </small>
            </div>

            <div className="delivery-rating">
              <span>★</span>
              <strong>{rider?.rating ?? "Not rated yet"}</strong>
            </div>
          </div>
        </div>

        {paymentIsAvailable && (
          <section className="review-card">
            <span className="eyebrow">PAYMENT DUE</span>
            <h3>Complete your delivery payment</h3>
            <p>Your delivery fee is ready to be paid securely with Paystack.</p>

            <div className="review-row">
              <span>Delivery fee</span>
              <strong>{formatNaira(delivery?.delivery_fee)}</strong>
            </div>

            {discountNaira > 0 && (
              <div className="review-row">
                <span>{delivery?.discount_label || "Discount"}</span>
                <strong>−{formatNaira(discountNaira)}</strong>
              </div>
            )}

            {walletToggle}
            <button
              className="primary-button full-width"
              onClick={() => onPayDelivery(delivery.id)}
              disabled={isPaying}
            >
              <Wallet size={18} />
              {isPaying ? "Opening secure checkout..." : payLabel("Pay delivery fee")}
            </button>
          </section>
        )}

        {paymentIsPaid && (
          <div className="tracking-status-card">
            <CheckCircle2 size={22} color="#16a34a" />
            <div className="tracking-status-text">
              <strong>Payment completed</strong>
              <span>
                {formatNaira(Number(delivery?.delivery_fee || 0) - discountNaira)} paid successfully.
              </span>
            </div>
          </div>
        )}

        <div className="delivery-complete-actions">
          <button
            className="primary-button full-width"
            onClick={onViewDeliveries}
          >
            <Package size={18} />
            View my deliveries
          </button>

          <button className="secondary-button full-width" onClick={onBackHome}>
            Book another delivery
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page page-shell tracking-page">
      <div className="page-content">
        {isMatchingRider && (
          <div className="success-banner">
            <div className="success-icon">
              <Check size={20} />
            </div>
            <div>
              <strong>Rider matching in progress</strong>
              <span>
                {findingBeforePay
                  ? "Riders nearby can see your order now. Nothing to pay yet."
                  : "We’re finding an available rider for your delivery."}
              </span>
            </div>
          </div>
        )}

        <div className="section-heading">
          <div>
            <span className="eyebrow">
              {isDelivered
                ? "DELIVERY COMPLETE"
                : riderAtDestination
                  ? "AT DROP-OFF"
                  : "LIVE TRACKING"}
            </span>
            <h1>{currentStatus.title}</h1>
          </div>
        </div>


        {delivery?.id && !isDelivered && (delivery.payment_status ?? delivery.paymentStatus) === "paid" && (
          <PaidNudge deliveryId={delivery.id} apiRequest={paymentApiRequest} />
        )}

        {delivery?.id && !isDelivered && (
          <NotificationPrompt
            app="customer"
            apiRequest={paymentApiRequest}
            message="Get a notification when your rider accepts, arrives and delivers, even with HOKADA closed."
          />
        )}

        {delivery?.id && liveTrackingActive && !riderMapVisible && !isMatchingRider && (
          <div className="tracking-map-hidden">
            <MapPin size={20} />
            <span>
              {errand
                ? "You’ll see your rider on the map once they reach the store."
                : "You’ll see your rider on the map once they reach the pickup point."}
            </span>
          </div>
        )}

        {delivery?.id && riderMapVisible && (
          <Suspense fallback={<HokadaLoader compact message="Loading the map…" />}>
          <TrackingMap
            deliveryId={delivery.id}
            pickup={{
              lat: delivery.pickup_lat ?? booking?.pickupLat ?? booking?.pickupCoords?.lat,
              lng: delivery.pickup_lng ?? booking?.pickupLng ?? booking?.pickupCoords?.lng,
              label: booking?.pickup || delivery.pickup_address || "Pickup location",
            }}
            dropoff={{
              lat: delivery.dropoff_lat ?? booking?.dropoffLat ?? booking?.dropoffCoords?.lat,
              lng: delivery.dropoff_lng ?? booking?.dropoffLng ?? booking?.dropoffCoords?.lng,
              label: booking?.dropoff || delivery.dropoff_address || "Drop-off location",
            }}
            riderName={rider?.name || booking?.riderName || delivery.rider_name || "HOKADA rider"}
            status={status}
            paymentStatus={trackingPaymentStatus}
          />
          </Suspense>
        )}

        <div className="tracking-status-card">
          <div className="tracking-status-icon">{currentStatus.icon}</div>

          <div className="tracking-status-text">
            <strong>{currentStatus.title}</strong>
            <span>{currentStatus.description}</span>
          </div>

          {liveTrackingActive && <span className="live-dot">LIVE</span>}
        </div>

        {riderWaitingForPay && !paymentIsPending && delivery?.rider_found_at && (
          <PayCountdown foundAt={delivery.rider_found_at} />
        )}

        {paymentCancelled && delivery?.payment_status !== "paid" && (
          <PaymentCancelledPrompt
            errand={errand}
            canCancel={Boolean(onCancel) && canCustomerCancel(delivery)}
            onPayAgain={() => {
              closePaymentCancelled();
              onPayDelivery(delivery.id);
            }}
            onCancelOrder={() => {
              closePaymentCancelled();
              onCancel();
            }}
            onLater={closePaymentCancelled}
          />
        )}

        {errand && <ErrandSummary delivery={delivery} onCancel={onCancel} />}

        {paymentIsAvailable && (
          <section className="review-card">
            <span className="eyebrow">PAYMENT DUE</span>
            <h3>
              {riderWaitingForPay
                ? `Pay so ${waitingRiderName} can set off`
                : errand
                ? "Pay to send your rider shopping"
                : status === "awaiting_payment"
                  ? "Pay to book your rider"
                  : "Your rider has reached the destination"}
            </h3>
            <p>
              {riderWaitingForPay
                ? "Your rider is holding this job for you. If it isn’t paid in 10 minutes, it closes and you’re not charged."
                : errand
                ? "Riders see your errand once the fee and grocery budget are paid through Paystack."
                : status === "awaiting_payment"
                  ? "Riders see your delivery once it’s paid. If no rider is free, you get it all back in Hokada Change."
                  : "Your delivery fee is now due. Complete payment securely through Paystack."}
            </p>

            <div className="review-row">
              <span>{errand ? "Errand & delivery fee" : "Delivery fee"}</span>
              <strong>{formatNaira(delivery?.delivery_fee ?? delivery?.deliveryFee)}</strong>
            </div>

            {discountNaira > 0 && (
              <div className="review-row">
                <span>{delivery?.discount_label || "Discount"}</span>
                <strong>−{formatNaira(discountNaira)}</strong>
              </div>
            )}

            {errand && (
              <div className="review-row">
                <span>Grocery budget</span>
                <strong>{formatNaira(delivery?.goods_budget)}</strong>
              </div>
            )}

            {serviceFee > 0 && (
              <div className="review-row">
                <span>Service fee</span>
                <strong>{formatNaira(serviceFee)}</strong>
              </div>
            )}

            {walletToggle}
            <button
              className="primary-button full-width"
              onClick={() => onPayDelivery(delivery.id)}
              disabled={isPaying}
            >
              <Wallet size={18} />
              {isPaying
                ? "Opening secure checkout..."
                : payLabel(errand || riderWaitingForPay ? "Pay & send rider" : status === "awaiting_payment" ? "Pay & book rider" : "Pay delivery fee")}
            </button>
          </section>
        )}

        {!errand && onCancel && canCustomerCancel(delivery) && (
          <button type="button" className="secondary-button full-width" onClick={() => onCancel()}>
            {parcelCancelFee > 0
              ? `Cancel delivery (₦${parcelCancelFee.toLocaleString("en-NG")} goes to the rider)`
              : "Cancel delivery"}
          </button>
        )}

        {paymentIsPaid && (
          <div className="tracking-status-card">
            <CheckCircle2 size={22} color="#16a34a" />
            <div className="tracking-status-text">
              <strong>Payment confirmed</strong>
              <span>
                {errand
                  ? "Your errand fee and grocery budget were prepaid."
                  : "Your delivery is paid. Nothing to pay the rider."}
              </span>
            </div>
          </div>
        )}

        <div className="customer-journey-card">
          <div className="customer-journey-header">
            <span className="eyebrow">DELIVERY JOURNEY</span>

            <strong>
              {["going_to_dropoff", "arrived_at_dropoff"].includes(status)
                ? "DROP-OFF"
                : "PICKUP"}
            </strong>
          </div>

          <div className="customer-journey">
            {[
              {
                title: "Rider accepted",
                description: "Delivery accepted",
                icon: <CheckCircle2 size={16} />,
                statuses: [
                  "accepted",
                  "in_transit",
                  "arrived",
                  "collected",
                  "going_to_dropoff",
                  "arrived_at_dropoff",
                  "delivered",
                ],
              },
              {
                title: "Going to pickup",
                description: "Rider is travelling to pickup",
                icon: <Navigation size={16} />,
                statuses: [
                  "in_transit",
                  "arrived",
                  "collected",
                  "going_to_dropoff",
                  "arrived_at_dropoff",
                  "delivered",
                ],
              },
              {
                title: "Arrived at pickup",
                description: "Rider is collecting the package",
                icon: <MapPin size={16} />,
                statuses: [
                  "arrived",
                  "collected",
                  "going_to_dropoff",
                  "arrived_at_dropoff",
                  "delivered",
                ],
              },
              {
                title: "Package collected",
                description: "Package is with the rider",
                icon: <Package size={16} />,
                statuses: [
                  "collected",
                  "going_to_dropoff",
                  "arrived_at_dropoff",
                  "delivered",
                ],
              },
              {
                title: "Going to you",
                description: "Rider is heading to drop-off",
                icon: <Navigation size={16} />,
                statuses: [
                  "going_to_dropoff",
                  "arrived_at_dropoff",
                  "delivered",
                ],
                dropoff: true,
              },
              {
                title: "Arrived at drop-off",
                description: "Rider has reached your location",
                icon: <Flag size={16} />,
                statuses: ["arrived_at_dropoff", "delivered"],
                dropoff: true,
              },
            ].map((step) => (
              <div
                key={step.title}
                className={`customer-journey-step ${
                  step.statuses.includes(status) ? "complete" : ""
                } ${step.dropoff ? "dropoff" : ""}`}
              >
                <div className="customer-journey-icon">{step.icon}</div>

                <div>
                  <strong>{step.title}</strong>
                  <span>{step.description}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="route-card">
          <div className="route-row">
            <div className="route-icon pickup">
              <MapPin size={18} />
            </div>

            <div>
              <span>Pickup</span>
              <strong>{booking?.pickup || "Pickup location"}</strong>
            </div>
          </div>

          <div className="route-line" />

          <div className="route-row">
            <div className="route-icon dropoff">
              <MapPin size={18} />
            </div>

            <div>
              <span>Drop-off</span>
              <strong>{booking?.dropoff || "Drop-off location"}</strong>
            </div>
          </div>
        </div>

        {rider && <AssignedRiderCard rider={rider} chatAvailable={isChatAvailableStatus(status)} />}

        {delivery?.id && <HandoverCard deliveryId={delivery.id} status={status} recipientName={booking?.recipientName} />}

        {isChatAvailableStatus(status) && (
          <div id="order-chat">
            <TrackingChat
              deliveryId={delivery?.id}
              status={status}
              paymentStatus={trackingPaymentStatus}
            />
          </div>
        )}

        <div className="tracking-actions">
          <button className="primary-button" onClick={onViewDeliveries}>
            <Clock3 size={18} />
            View deliveries
          </button>

          <button className="secondary-button" onClick={onBackHome}>
            Back to home
          </button>
        </div>
      </div>
    </div>
  );
}

/*
 * =========================================================
 * PROFILE PAGE
 * =========================================================
 */

/*
 * =========================================================
 * BOTTOM TABS
 * =========================================================
 */

const CUSTOMER_TABS = [
  { id: "home", label: "Home", icon: Home, pages: ["home"] },
  { id: "search", label: "Search", icon: Search, pages: ["search"] },
  { id: "orders", label: "Orders", icon: Package, pages: ["deliveries", "delivery-details", "tracking"] },
  { id: "wallet", label: "Wallet", icon: Wallet, pages: ["wallet"] },
  { id: "profile", label: "Profile", icon: User, pages: ["profile"] },
];

// Booking and checkout have their own buttons at the bottom; tabs hide there.
const CUSTOMER_TAB_PAGES = CUSTOMER_TABS.flatMap((tab) => tab.pages);

function WalletPage({ onBack }) {
  return (
    <div className="page wallet-page">
      <PageHeader title="Wallet" subtitle="Your Hokada Change balance." onBack={onBack} />
      <HokadaChangeCard />
      <section className="wallet-explainer">
        <h2>How Hokada Change works</h2>
        <ol>
          <li>You pay an estimate for your shopping before the rider goes to the shop.</li>
          <li>The rider uploads the receipt, so you see exactly what was spent.</li>
          <li>Anything not spent, including items that weren’t available, comes back here as Hokada Change.</li>
        </ol>
      </section>
    </div>
  );
}

/*
 * =========================================================
 * YOUR RIDER (tracking page)
 * =========================================================
 */

function AssignedRiderCard({ rider, chatAvailable }) {
  const vehicle = VEHICLE_TYPES[rider.vehicleType];
  const joined = rider.joinedAt
    ? new Date(rider.joinedAt).toLocaleDateString("en-NG", { month: "short", year: "numeric" })
    : null;

  function openChat() {
    const chat = document.getElementById("order-chat");
    chat?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (chat && !chat.querySelector(".hokada-chat-box")) {
      chat.querySelector(".hokada-chat-open-button")?.click();
    }
  }

  return (
    <section className="assigned-rider">
      <div className="assigned-rider-top">
        <div className="assigned-rider-avatar" aria-hidden="true">
          {(rider.name || "H").trim().charAt(0).toUpperCase()}
        </div>
        <div className="assigned-rider-name">
          <span>Your rider</span>
          <strong>{rider.name || "HOKADA rider"}</strong>
          {rider.fullyVerified && <em className="verified-rider-badge">Verified rider ✓</em>}
          <small>
            ⭐ {rider.rating != null ? `${Number(rider.rating).toFixed(1)} (${rider.ratingCount})` : "New rider"} ·{" "}
            {rider.totalDeliveries || 0} deliveries{joined ? ` · since ${joined}` : ""}
          </small>
        </div>
      </div>

      <div className="assigned-rider-vehicle">
        <span>
          {vehicle?.emoji || "🏍️"} {vehicle?.label || "Motorcycle"}
          {rider.bike ? ` · ${rider.bike}` : ""}
        </span>
        {rider.plate && <strong className="assigned-rider-plate">{rider.plate}</strong>}
      </div>

      {chatAvailable && (
        <div className="assigned-rider-actions">
          <button type="button" className="primary-button" onClick={openChat}>
            <MessageCircle size={18} />
            Chat with rider
          </button>
          {rider.phone && (
            <a className="assigned-rider-call" href={`tel:${rider.phone}`} aria-label="Call rider" title="Call rider">
              <Phone size={18} />
            </a>
          )}
        </div>
      )}
    </section>
  );
}

// A customer may change their sign-up name once (the database enforces it).
function CustomerNameChange({ customerUser, profile, onChanged }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const locked = Boolean(profile?.name_locked_at);

  async function save(event) {
    event.preventDefault();
    const fullName = name.trim().replace(/\s+/g, " ");
    if (fullName.split(" ").length < 2) return setError("Enter your surname and first name.");
    if (fullName === (profile?.full_name || "").trim()) return setError("That’s already your name.");
    if (!window.confirm(`You can only change your name once. Change it to “${fullName}”?`)) return;
    setSaving(true);
    setError("");
    const { data, error: saveError } = await supabase
      .from("customer_profiles")
      .update({ full_name: fullName.slice(0, 150), updated_at: new Date().toISOString() })
      .eq("id", customerUser.id)
      .select("full_name, phone, name_locked_at")
      .single();
    setSaving(false);
    if (saveError) {
      setError(/contact HOKADA support/.test(saveError.message) ? saveError.message : "Could not change your name. Try again.");
      return;
    }
    await supabase.auth.updateUser({ data: { full_name: data.full_name } }).catch(() => {});
    onChanged(data);
    setName("");
    setDone("✓ Name changed.");
  }

  return (
    <div className="customer-name-change">
      <p className="customer-bank-note">
        Name: <strong>{profile?.full_name || "Not added"}</strong>
      </p>
      {done && <p className="live-price-hint">{done}</p>}
      {locked ? (
        <p className="customer-bank-note">
          Your name can’t be changed in the app any more. To change it, contact HOKADA support.
        </p>
      ) : (
        <form className="hokada-withdraw-form" onSubmit={save}>
          <label>
            New name (surname and first name)
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={150} autoComplete="name" />
          </label>
          <small className="account-own-name">You can change your name once. Use your real name: bank refunds must match it.</small>
          {error && <p className="live-price-hint live-price-error">{error}</p>}
          <button type="submit" className="secondary-button full-width" disabled={saving || !name.trim()}>
            {saving ? "Saving…" : "Change my name"}
          </button>
        </form>
      )}
    </div>
  );
}

function ProfilePage({ customerUser, onBack, onLogout, onOrderAgain, onDeliverHere, repeating }) {
  const [profile, setProfile] = useState(null);
  const [showAddresses, setShowAddresses] = useState(false);
  const [showBank, setShowBank] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (!supabase || !customerUser?.id) return;

    let active = true;

    async function loadProfile() {
      const { data, error } = await supabase
        .from("customer_profiles")
        .select("full_name, phone, name_locked_at")
        .eq("id", customerUser.id)
        .maybeSingle();

      if (!active) return;

      if (error) {
        console.error("Could not load customer profile:", error);
        return;
      }

      setProfile(data);
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [customerUser?.id]);

  const displayName =
    profile?.full_name ||
    customerUser?.user_metadata?.full_name ||
    "HOKADA Customer";

  return (
    <div className="page">
      <PageHeader
        title="My profile"
        subtitle="Manage your HOKADA account."
        onBack={onBack}
      />

      <section className="profile-hero">
        <div className="profile-large">
          <User size={32} />
        </div>

        <div>
          <span className="eyebrow">CUSTOMER ACCOUNT</span>
          <h2>{displayName}</h2>
          <p>{customerUser?.email}</p>
        </div>
      </section>

      <InviteFriends />

      <section className="profile-menu">
        <button
          type="button"
          className={`profile-menu-item profile-menu-button${showDetails ? " open" : ""}`}
          onClick={() => setShowDetails((open) => !open)}
          aria-expanded={showDetails}
        >
          <User size={20} />

          <div>
            <strong>Personal details</strong>
            <span>{profile?.phone || "Phone number not added"}</span>
          </div>

          <ChevronRight size={18} className="profile-menu-caret" />
        </button>
        {showDetails && (
          <div className="profile-menu-panel">
            <CustomerNameChange
              customerUser={customerUser}
              profile={profile}
              onChanged={(next) => setProfile((previous) => ({ ...previous, ...next }))}
            />
          </div>
        )}

        <button
          type="button"
          className={`profile-menu-item profile-menu-button${showAddresses ? " open" : ""}`}
          onClick={() => setShowAddresses((open) => !open)}
          aria-expanded={showAddresses}
        >
          <MapPin size={20} />

          <div>
            <strong>My addresses</strong>
            <span>Places you’ve delivered to · order again</span>
          </div>

          <ChevronRight size={18} className="profile-menu-caret" />
        </button>
        {showAddresses && (
          <div className="profile-menu-panel">
            <MyAddresses onOrderAgain={onOrderAgain} onDeliverHere={onDeliverHere} repeating={repeating} />
          </div>
        )}

        <button
          type="button"
          className={`profile-menu-item profile-menu-button${showBank ? " open" : ""}`}
          onClick={() => setShowBank((open) => !open)}
          aria-expanded={showBank}
        >
          <Wallet size={20} />

          <div>
            <strong>Bank account</strong>
            <span>For withdrawing your Hokada Change</span>
          </div>

          <ChevronRight size={18} className="profile-menu-caret" />
        </button>
        {showBank && (
          <div className="profile-menu-panel">
            <CustomerBankAccount profileName={profile?.full_name} />
          </div>
        )}

        <a
          className="profile-menu-item"
          href={supportWhatsAppLink("Hello HOKADA, I need help with my account.")}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="whatsapp-inline">
            <WhatsAppIcon size={20} />
          </span>

          <div>
            <strong>Help & support</strong>
            <span>Chat with us on WhatsApp</span>
          </div>

          <ChevronRight size={18} />
        </a>
      </section>

      <button
        className="secondary-button full-width bottom-action"
        onClick={onLogout}
      >
        Log out
      </button>

      <DeleteAccount apiRequest={paymentApiRequest} onDeleted={onLogout} />
      <p className="app-build-label">App version {APP_VERSION}</p>
    </div>
  );
}

/*
 * =========================================================
 * PAGE HEADER
 * =========================================================
 */

function PageHeader({ title, subtitle, onBack }) {
  return (
    <div className="page-header">
      <button className="back-button" onClick={onBack}>
        <ArrowLeft size={19} />
      </button>

      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}


export default App;
