import { useEffect, useRef, useState } from "react";
import { riderSupabase as supabase } from "../lib/supabase";
import { riderApiRequest } from "../lib/riderApi";
import { permissionSteps } from "../lib/permissionHelp";
import { askFirst } from "../lib/permissionPrimer";
import { Radio, ShieldCheck, Wifi, WifiOff } from "lucide-react";

export default function RiderLocationBroadcaster({
  deliveryId,
  riderId,
  enabled = true,
}) {
  const watchIdRef = useRef(null);
  const lastSentAtRef = useRef(0);

  const [status, setStatus] = useState("waiting");
  const [lastLocation, setLastLocation] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!deliveryId || !riderId || !enabled) {
      setStatus("waiting");
      setError("");
      return;
    }

    if (!supabase) {
      setStatus("offline");
      setError("Live tracking isn't available right now.");
      return;
    }

    if (!navigator.geolocation) {
      setStatus("error");
      setError("This device does not support GPS location.");
      return;
    }

    let active = true;

    const updateRiderLocation = async (location) => {
      if (!active) return;

      try {
        await riderApiRequest(
          `/api/rider/deliveries/${encodeURIComponent(deliveryId)}/location`,
          {
            method: "POST",
            body: JSON.stringify({
              latitude: location.lat,
              longitude: location.lng,
              heading: location.heading,
              speed: location.speed,
              accuracy: location.accuracy,
            }),
          }
        );

        if (!active) return;
        setStatus("connected");
        setError("");
      } catch (updateError) {
        if (!active) return;
        console.error("Rider location update error:", updateError);
        setStatus("error");
        setError(updateError.message);
      }
    };

    const startTracking = async () => {
      setStatus("connecting");
      setError("");

      watchIdRef.current = navigator.geolocation.watchPosition(
        async (position) => {
          if (!active) {
            return;
          }

          const location = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            heading: position.coords.heading ?? null,
            speed: position.coords.speed ?? null,
            accuracy: position.coords.accuracy ?? null,
            timestamp: new Date().toISOString(),
          };

          setLastLocation(location);
          if (Date.now() - lastSentAtRef.current < 10000) return;
          lastSentAtRef.current = Date.now();
          setStatus("connecting");
          setError("");

          await updateRiderLocation(location);
        },
        (locationError) => {
          if (!active) {
            return;
          }

          console.error(
            "HOKADA GPS error:",
            locationError.code,
            locationError.message
          );

          setStatus("error");
          setError(
            locationError.code === 1
              ? `Location is blocked for HOKADA Rider, so the customer can't follow the trip. ${permissionSteps("location", "close and reopen the app")}`
              : locationError.code === 2
                ? "Your phone can't find your location. Move somewhere with open sky."
                : "GPS is slow to answer. Still trying…"
          );
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 15000,
        }
      );
    };

    askFirst("location").then((answer) => {
      if (!active) return;
      if (answer === "go") {
        startTracking();
        return;
      }
      setStatus("error");
      setError("Location is off, so the customer can't follow the trip. Close and reopen the app to turn it on.");
    });

    return () => {
      active = false;

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

    };
  }, [deliveryId, riderId, enabled]);

  if (!deliveryId || !riderId || !enabled) {
    return null;
  }

  return (
    <div className="hokada-rider-gps-card">
      <div className="hokada-rider-gps-header">
        <div className="hokada-rider-gps-icon">
          <Radio size={18} />
        </div>

        <div className="hokada-rider-gps-title">
          <strong>Live GPS tracking</strong>

          <span>
            {status === "connected"
              ? "Your location is being shared"
              : status === "error"
              ? "GPS connection problem"
              : status === "offline"
              ? "Live tracking unavailable"
              : status === "connecting"
              ? "Starting GPS..."
              : "Connecting to GPS..."}
          </span>
        </div>

        <div className="hokada-rider-gps-status">
          {status === "connected" ? <Wifi size={17} /> : <WifiOff size={17} />}
        </div>
      </div>

      {status === "connected" && (
        <div className="hokada-rider-gps-secure">
          <ShieldCheck size={15} />
          <span>
            Location sharing is on
            {lastLocation?.accuracy ? ` · accurate to about ${Math.round(lastLocation.accuracy)} m` : ""}
          </span>
        </div>
      )}

      {error && <div className="hokada-rider-gps-error">{error}</div>}
    </div>
  );
}
