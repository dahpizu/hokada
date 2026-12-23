import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, History, LocateFixed, MapPin, Search, Trash2, X } from "lucide-react";
import { forgetAddress, rememberAddress, useSavedAddresses } from "../lib/savedAddresses";
import { customerApiRequest } from "../lib/customerApi";
import { permissionSteps } from "../lib/permissionHelp";
import { askFirst } from "../lib/permissionPrimer";
import AddressMatches from "./AddressMatches";
import { matchAddresses } from "../lib/addressMatches";
import { ADDRESS_PART_LABELS, addressParts, addressProblem } from "../../shared/addressCheck.js";

function newSessionToken() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Free address search (Photon, built on OpenStreetMap data). If a Google
// key is ever added to the server (GOOGLE_MAPS_API_KEY), Google is used first.
const PHOTON_URL = "https://photon.komoot.io/api/";
const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
// Nigeria's bounding box: keeps results inside the country.
const NIGERIA_BBOX = "2.67,4.27,14.68,13.89";

function photonParts(properties = {}) {
  const street = [properties.housenumber, properties.street].filter(Boolean).join(" ");
  const area = [properties.district, properties.locality, properties.city, properties.county, properties.state];
  const parts = [properties.name, street, ...area].filter(Boolean);
  const unique = parts.filter(
    (part, index) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index
  );
  return { mainText: unique[0] || "", secondaryText: unique.slice(1).join(", "), description: unique.join(", ") };
}

async function searchGoogle(input, sessionToken, signal) {
  try {
    const data = await customerApiRequest("/api/places/autocomplete", {
      method: "POST",
      body: JSON.stringify({ input, sessionToken }),
      signal,
    });
    if (data.provider !== "google") return null;
    return data.suggestions.map((entry) => ({ ...entry, id: entry.placeId, source: "google" }));
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return null;
  }
}

async function searchFree(input, signal) {
  const nearIkotun = /ikotun|igando|idimu|egbe|isheri/i.test(input);
  const params = new URLSearchParams({
    q: /lagos|nigeria/i.test(input) ? input : `${input}, Lagos`,
    limit: "10",
    lang: "en",
    lat: nearIkotun ? "6.55" : "6.5244",
    lon: nearIkotun ? "3.27" : "3.3792",
    location_bias_scale: "0.5",
    bbox: nearIkotun ? "3.18,6.45,3.36,6.68" : NIGERIA_BBOX,
  });

  const response = await fetch(`${PHOTON_URL}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Address search is busy. Try again in a moment.");
  const data = await response.json();

  const seen = new Set();
  return (data.features || [])
    .filter((feature) => (feature.properties?.countrycode || "NG").toUpperCase() === "NG")
    .map((feature) => {
      const properties = feature.properties || {};
      const [lng, lat] = feature.geometry?.coordinates || [];
      return {
        id: `${properties.osm_type || "p"}-${properties.osm_id || Math.random()}`,
        ...photonParts(properties),
        coords: { lat: Number(lat), lng: Number(lng) },
        source: "free",
      };
    })
    .filter((item) => {
      if (!item.description || !Number.isFinite(item.coords.lat) || !Number.isFinite(item.coords.lng)) return false;
      const key = item.description.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);
}

async function reverseGeocode(lat, lng) {
  try {
    const data = await customerApiRequest(`/api/places/reverse?lat=${lat}&lng=${lng}`);
    if (data.address) return data.address;
  } catch {
    // Try the free service below.
  }
  try {
    const response = await fetch(`${PHOTON_REVERSE_URL}?lat=${lat}&lon=${lng}&lang=en`);
    const data = await response.json();
    const { description } = photonParts(data.features?.[0]?.properties);
    if (description) return description;
  } catch {
    // Use the pinned coordinates below.
  }
  return `My current location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
}

// Find roughly where a typed address is, for pricing only: try the whole
// text, then drop the house/street parts until the area is recognised.
function searchAttempts(text) {
  const attempts = [text];
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  for (let i = 1; i < parts.length; i++) attempts.push(parts.slice(i).join(", "));
  const words = text.replace(/,/g, " ").split(/\s+/).filter(Boolean);
  for (const size of [3, 2, 1]) {
    if (words.length > size) attempts.push(words.slice(-size).join(" "));
  }
  return [...new Set(attempts.filter((attempt) => attempt.length >= 3))].slice(0, 6);
}

async function approximateLocation(text, sessionToken) {
  for (const attempt of searchAttempts(text)) {
    const google = await searchGoogle(attempt, sessionToken);
    if (google?.length) {
      try {
        const params = new URLSearchParams({ placeId: google[0].placeId, sessionToken });
        const place = await customerApiRequest(`/api/places/details?${params}`);
        if (place?.coords) return { coords: place.coords, matched: place.address };
      } catch {
        // Fall through to the free search.
      }
    }
    try {
      const free = await searchFree(attempt);
      if (free.length) return { coords: free[0].coords, matched: free[0].description };
    } catch {
      // Try the next, shorter attempt.
    }
  }
  return null;
}

function getPosition(options) {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, options)
  );
}

// Phones answer quickly with GPS; computers have no GPS and often time out
// on a high-accuracy request, so retry with Wi-Fi/network positioning.
async function findPosition() {
  try {
    return await getPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  } catch (error) {
    if (error.code === 1) throw error; // Permission denied: retrying won't help.
    return getPosition({ enableHighAccuracy: false, timeout: 20000, maximumAge: 10 * 60 * 1000 });
  }
}

function locationErrorMessage(error) {
  const isApple = /Mac|iPhone|iPad/i.test(navigator.userAgent);
  if (error.code === 1) {
    return `Location is blocked for HOKADA, so type your address instead. ${permissionSteps("location", "tap the location button again")}`;
  }
  if (error.code === 2) {
    return isApple
      ? "Your device couldn’t find your position. Turn on Location Services for your browser (Settings → Privacy & Security → Location Services), then try again."
      : "Your device couldn’t find your position. Turn on Location (GPS) in your phone settings, then try again.";
  }
  return "Finding your location took too long. Check that Location is on and try again, or type your address.";
}

/**
 * Simple address picker: type to search, or use the phone's location.
 * Once an address is chosen it shows as a confirmed card with "Change".
 * Pass `confirmed` when the parent already holds coordinates for `value`.
 */
export default function GoogleAddressInput({ id, value, placeholder, onChange, onSelect, confirmed }) {
  const [suggestions, setSuggestions] = useState([]);
  const [provider, setProvider] = useState(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [message, setMessage] = useState("");
  const [locating, setLocating] = useState(false);
  const [pickedAddress, setPickedAddress] = useState(null);
  const [approxNote, setApproxNote] = useState("");
  const [placing, setPlacing] = useState(false);
  // A picked place that still needs a house number etc.: where it is on the map.
  const [pendingPlace, setPendingPlace] = useState(null);
  const pickerRef = useRef(null);
  const sessionRef = useRef(newSessionToken());
  const requestRef = useRef(0);
  const inputRef = useRef(null);
  const { recent: savedAddresses } = useSavedAddresses();
  const [savedOpen, setSavedOpen] = useState(false);
  const [focused, setFocused] = useState(false);

  const isConfirmed = confirmed ?? (pickedAddress !== null && pickedAddress === value);
  const parts = addressParts(value);
  // Past addresses that fit what's typed so far, e.g. "22" → "22 Adeola Street…".
  const typedMatches = focused ? matchAddresses(savedAddresses.map((entry) => entry.address), value) : [];

  // Delete a saved address: gone from this phone, and from the account's
  // address list too (it comes back only if a new order goes there).
  async function removeSaved(address) {
    if (!window.confirm(`Delete this saved address?\n\n${address}`)) return;
    forgetAddress(address);
    try {
      await customerApiRequest("/api/my-addresses", { method: "DELETE", body: JSON.stringify({ address }) });
    } catch {
      // Not signed in, or never ordered there: removing it from this phone is enough.
    }
  }

  function pickSaved(address) {
    const entry = savedAddresses.find((item) => item.address === address);
    if (entry) confirm(entry.address, entry.coords);
  }

  useEffect(() => {
    const search = query.trim();
    if (search.length < 3) {
      setSuggestions([]);
      setLoading(false);
      return undefined;
    }

    const requestId = ++requestRef.current;
    const controller = new AbortController();
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const results =
          (await searchGoogle(search, sessionRef.current, controller.signal)) ||
          (await searchFree(search, controller.signal));
        if (requestId !== requestRef.current) return;
        setSuggestions(results);
        setProvider(results[0]?.source || null);
        setMessage("");
        setHighlight(-1);
        setOpen(true);
      } catch (error) {
        if (error.name !== "AbortError" && requestId === requestRef.current) {
          setSuggestions([]);
          setMessage(error.message || "Address search is unavailable. Try again.");
        }
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function confirm(address, coords, matched = "") {
    const problem = addressProblem(address);
    if (problem) {
      // Keep where it is on the map, and let them finish the address.
      setPendingPlace({ coords, base: address.trim().toLowerCase() });
      setSuggestions([]);
      setOpen(false);
      setQuery("");
      setPickedAddress(null);
      onChange(address);
      setMessage(problem);
      window.setTimeout(() => {
        inputRef.current?.focus();
        if (!addressParts(address).number) inputRef.current?.setSelectionRange(0, 0);
      }, 0);
      return;
    }
    setPendingPlace(null);
    setApproxNote(matched);
    setPickedAddress(address);
    setSuggestions([]);
    setOpen(false);
    setQuery("");
    setMessage("");
    onChange(address);
    onSelect({ address, coords });
    rememberAddress({ address, coords });
  }

  async function choose(suggestion) {
    if (suggestion.source !== "google") return confirm(suggestion.description, suggestion.coords);
    try {
      setMessage("");
      setLoading(true);
      const params = new URLSearchParams({ placeId: suggestion.placeId, sessionToken: sessionRef.current });
      const place = await customerApiRequest(`/api/places/details?${params}`);
      sessionRef.current = newSessionToken();
      confirm(place.address, place.coords);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  // Keep the address exactly as typed; locate it only roughly for the price.
  async function keepTyped() {
    const typed = value.trim().replace(/\s+/g, " ");
    if (typed.length < 6 || placing) {
      if (typed.length > 0 && typed.length < 6) setMessage("Type a bit more of the address (street and area).");
      return;
    }
    const problem = addressProblem(typed);
    if (problem) {
      setMessage(problem);
      return;
    }
    // They finished a place they picked: it's still in the same spot.
    if (pendingPlace && typed.toLowerCase().includes(pendingPlace.base.split(",")[0].trim())) {
      setOpen(false);
      confirm(typed, pendingPlace.coords);
      return;
    }
    setOpen(false);
    setPlacing(true);
    setMessage("");
    try {
      const found = await approximateLocation(typed, sessionRef.current);
      sessionRef.current = newSessionToken();
      if (!found) {
        setMessage("We couldn’t find this area on the map. Add the area or bus stop (e.g. “…, Ikotun”) or use your location.");
        return;
      }
      const sameAsTyped = found.matched?.toLowerCase().includes(typed.toLowerCase());
      confirm(typed, found.coords, sameAsTyped ? "" : found.matched);
    } finally {
      setPlacing(false);
    }
  }

  async function useMyLocation() {
    if (!navigator.geolocation) {
      setMessage("This browser can’t share your location. Please type your address.");
      return;
    }
    if (!window.isSecureContext) {
      setMessage("Location only works on a secure (https) link. Please type your address.");
      return;
    }

    const answer = await askFirst("location");
    if (answer === "alt") {
      inputRef.current?.focus();
      return;
    }
    if (answer !== "go") return;

    setLocating(true);
    setMessage("");
    try {
      const position = await findPosition();
      const { latitude: lat, longitude: lng } = position.coords;
      const address = await reverseGeocode(lat, lng);
      confirm(address, { lat, lng });
    } catch (error) {
      setMessage(locationErrorMessage(error));
    } finally {
      setLocating(false);
    }
  }

  function change() {
    setPendingPlace(null);
    setPickedAddress(null);
    setApproxNote("");
    onChange("");
    setMessage("");
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function onKeyDown(event) {
    if (event.key === "Enter" && highlight < 0) {
      event.preventDefault();
      keepTyped();
      return;
    }
    if (!open || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter" && highlight >= 0) {
      event.preventDefault();
      choose(suggestions[highlight]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  if (isConfirmed && value) {
    return (
      <div className="address-picker">
        <div className="address-confirmed">
          <span className="address-confirmed-icon">
            <Check size={16} />
          </span>
          <span className="address-confirmed-text">{value}</span>
          <button type="button" className="address-change" onClick={change}>
            Change
          </button>
        </div>
        {addressProblem(value) && (
          <p className="address-message" role="alert">
            {addressProblem(value)} Tap Change to fix it.
          </p>
        )}
        {approxNote && (
          <p className="address-approx">
            📍 Price based on nearest match: {approxNote}. Your rider gets the full address you typed.
          </p>
        )}
      </div>
    );
  }

  const listId = `${id}-suggestions`;

  return (
    <div className="address-picker" ref={pickerRef}>
      <div className="address-search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          autoComplete="off"
          enterKeyHint="search"
          value={value}
          placeholder={placeholder || "Full address, e.g. 12 Adeola St, Ikotun"}
          role="combobox"
          aria-expanded={open && suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          onChange={(event) => {
            setPickedAddress(null);
            onChange(event.target.value);
            setQuery(event.target.value);
            if (message && !addressProblem(event.target.value)) setMessage("");
          }}
          onFocus={() => {
            setFocused(true);
            if (value.trim().length >= 3) {
              setQuery(value);
              setOpen(true);
            }
          }}
          onBlur={(event) => {
            window.setTimeout(() => {
              setOpen(false);
              setFocused(false);
            }, 180);
            // Leaving the box keeps what was typed (unless they tapped a suggestion or "use my location").
            if (!pickerRef.current?.contains(event.relatedTarget) && value.trim().length >= 6) keepTyped();
          }}
          onKeyDown={onKeyDown}
        />
        {(loading || placing) && <span className="address-spinner" aria-label="Searching" />}
        {value && !loading && (
          <button
            type="button"
            className="address-clear"
            onClick={() => {
              setPendingPlace(null);
              onChange("");
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear address"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {value.trim().length >= 3 && (
        <ul className="address-checklist" aria-label="Address check">
          {ADDRESS_PART_LABELS.map(([key, label]) => (
            <li key={key} className={parts[key] ? "done" : ""}>
              {parts[key] ? <Check size={13} aria-hidden="true" /> : <span aria-hidden="true">•</span>}
              {label}
            </li>
          ))}
        </ul>
      )}

      {typedMatches.length > 0 && !(open && value.trim().length >= 6) && (
        <div className="address-suggestions">
          <AddressMatches matches={typedMatches} onPick={pickSaved} />
        </div>
      )}

      {open && value.trim().length >= 6 && (
        <div className="address-suggestions" id={listId} role="listbox">
          <AddressMatches matches={typedMatches} onPick={pickSaved} />
          {addressProblem(value) ? (
            <div className="address-use-typed incomplete" role="note">
              <MapPin size={18} aria-hidden="true" />
              <span>
                <strong>Finish the address first</strong>
                <small>{addressProblem(value)}</small>
              </span>
            </div>
          ) : (
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="address-use-typed"
              onMouseDown={(event) => event.preventDefault()}
              onClick={keepTyped}
            >
              <Check size={18} aria-hidden="true" />
              <span>
                <strong>Use exactly what I typed</strong>
                <small>{value.trim()}</small>
              </span>
            </button>
          )}
          {suggestions.length > 0 && <div className="address-suggest-label">Or pick a suggestion</div>}
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion.id}
              type="button"
              role="option"
              aria-selected={index === highlight}
              className={index === highlight ? "highlighted" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(suggestion)}
            >
              <MapPin size={18} aria-hidden="true" />
              <span>
                <strong>{suggestion.mainText}</strong>
                {suggestion.secondaryText && <small>{suggestion.secondaryText}</small>}
              </span>
            </button>
          ))}
          {suggestions.length > 0 && (
            <div className="address-attribution">
              {provider === "google" ? "Powered by Google" : "© OpenStreetMap"}
            </div>
          )}
        </div>
      )}

      {placing && <p className="address-hint">Finding it on the map…</p>}

      {value.trim().length < 3 && savedAddresses.length > 0 && (
        <div className="address-saved">
          <button
            type="button"
            className="address-saved-toggle"
            aria-expanded={savedOpen}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setSavedOpen((open) => !open)}
          >
            <History size={17} aria-hidden="true" />
            <span>Use a saved address ({Math.min(savedAddresses.length, 4)})</span>
            <ChevronDown size={17} aria-hidden="true" className={savedOpen ? "flipped" : ""} />
          </button>
          {savedOpen && savedAddresses.slice(0, 4).map((entry) => (
            <div key={entry.address} className="address-saved-row">
              <button
                type="button"
                className="address-saved-pick"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => confirm(entry.address, entry.coords)}
              >
                <History size={17} aria-hidden="true" />
                <span>{entry.address}</span>
              </button>
              <button
                type="button"
                className="address-saved-delete"
                aria-label={`Delete ${entry.address}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => removeSaved(entry.address)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      <button type="button" className="address-locate" onClick={useMyLocation} disabled={locating}>
        <LocateFixed size={17} />
        {locating ? "Finding your location…" : "Use my current location"}
      </button>

      {message && <p className="address-message" role="alert">{message}</p>}
    </div>
  );
}
