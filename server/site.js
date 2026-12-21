// HOKADA's web address. Links in notifications, emails, tracking and the
// payment return page all start here.
export const SITE_URL = (process.env.PUBLIC_SITE_URL || "https://hokada.ng").replace(/\/+$/, "");

// The apps used to live at dahpizu.github.io/hokada. Old settings that still
// say so are moved to the new address (the old one only forwards).
const OLD_SITE = /^https:\/\/dahpizu\.github\.io\/hokada/;
export function currentUrl(url) {
  return typeof url === "string" ? url.replace(OLD_SITE, SITE_URL) : url;
}

// Websites allowed to call the API: the new address, and the old one while
// apps added to Home Screens from it are still in use.
export const SITE_ORIGINS = [SITE_URL, "https://www.hokada.ng", "https://dahpizu.github.io"];
