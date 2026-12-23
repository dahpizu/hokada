// A short HOKADA explanation before the phone's own "Allow / Don't allow"
// pop-up, so fewer people tap "Don't allow" without knowing why we ask.
// (Once someone taps "Don't allow", the phone never shows that pop-up again.)
//
// askFirst(kind) answers:
//   "go"     ask the phone now (also when there's nothing to explain:
//            already allowed, already blocked, or explained before)
//   "alt"    they chose the other way (gallery / type the address)
//   "cancel" they closed it

const SEEN_KEY = (kind) => `hokada-primer-${kind}`;
const listeners = new Set();
const waiting = new Map(); // kind -> { promise, resolve }

async function phoneAnswer(kind) {
  try {
    const result = await navigator.permissions.query({ name: kind === "camera" ? "camera" : "geolocation" });
    return result.state; // "granted" | "denied" | "prompt"
  } catch {
    return null; // This browser won't say.
  }
}

export function onPrimer(listener) {
  listeners.add(listener);
  listener(currentKind());
  return () => listeners.delete(listener);
}

function currentKind() {
  return waiting.keys().next().value || null;
}

function notify() {
  const kind = currentKind();
  listeners.forEach((listener) => listener(kind));
}

export async function askFirst(kind) {
  if (!listeners.size) return "go"; // No screen to show it on.
  const state = await phoneAnswer(kind);
  if (state === "granted" || state === "denied") return "go";
  // When the browser won't say, explain only once on this phone.
  if (state === null) {
    try {
      if (localStorage.getItem(SEEN_KEY(kind))) return "go";
    } catch {
      return "go";
    }
  }
  if (!waiting.has(kind)) {
    let resolve;
    const promise = new Promise((done) => (resolve = done));
    waiting.set(kind, { promise, resolve });
    notify();
  }
  return waiting.get(kind).promise;
}

export function answerPrimer(kind, answer) {
  const entry = waiting.get(kind);
  if (!entry) return;
  waiting.delete(kind);
  if (answer === "go") {
    try {
      localStorage.setItem(SEEN_KEY(kind), "1");
    } catch {
      // Private mode: fine, it may show again.
    }
  }
  entry.resolve(answer);
  notify();
}
