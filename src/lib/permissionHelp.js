// Steps to unblock the camera or location, written for the phone in hand.
// Inside the installed app there is no web address bar, so "tap the icon
// next to the web address" only fits a browser tab.

const UA = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
const IS_ANDROID = /Android/i.test(UA);
const IS_APPLE = /iPhone|iPad|Macintosh/i.test(UA);

function isInstalled() {
  if (typeof window === "undefined") return false;
  return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);
}

// what: "camera" | "location". then: what to do once it's allowed.
export function permissionSteps(what, then = "try again") {
  const Name = what === "camera" ? "Camera" : "Location";
  const installed = isInstalled();
  if (IS_ANDROID && installed) {
    return `To allow it: open Chrome, tap ⋮ → Settings → Site settings → ${Name}, tap hokada.ng and choose Allow. Then come back and ${then}.`;
  }
  if (IS_ANDROID) {
    return `To allow it: tap the icon left of the web address → Permissions → ${Name} → Allow. Then ${then}.`;
  }
  if (IS_APPLE && installed) {
    return what === "camera"
      ? `To allow it: open your iPhone Settings → Apps → Safari → Camera → Allow. Then come back and ${then}.`
      : `To allow it: open your iPhone Settings → Privacy & Security → Location Services → Safari Websites → While Using the App. Then come back and ${then}.`;
  }
  if (IS_APPLE) {
    return `To allow it: tap aA next to the web address → Website Settings → ${Name} → Allow. Then ${then}.`;
  }
  return `To allow it: click the icon next to the web address, allow ${Name}, then ${then}.`;
}
