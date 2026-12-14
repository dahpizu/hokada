// Accounts used on this device, so people can "Continue as …" next time.
// Only display details are stored (name, email, sign-in method, picture):
// never passwords or session tokens.

const STORAGE_KEY = "hokada-recent-accounts";
const MAX_ACCOUNTS = 3;

export function getRecentAccounts() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((entry) => entry?.email) : [];
  } catch {
    return [];
  }
}

function save(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_ACCOUNTS)));
  } catch {
    // Private browsing or storage full: recent accounts are a convenience only.
  }
}

export function rememberAccount(user) {
  const email = user?.email?.toLowerCase();
  if (!email) return;
  const metadata = user.user_metadata || {};
  const entry = {
    email,
    name: metadata.full_name || metadata.name || "",
    provider: user.app_metadata?.provider || "email",
    avatarUrl: typeof metadata.avatar_url === "string" && metadata.avatar_url.startsWith("https://")
      ? metadata.avatar_url
      : "",
    lastUsedAt: new Date().toISOString(),
  };
  save([entry, ...getRecentAccounts().filter((account) => account.email !== email)]);
}

export function forgetAccount(email) {
  save(getRecentAccounts().filter((account) => account.email !== email));
}
