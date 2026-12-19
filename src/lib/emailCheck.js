// Checks an email address as it's typed and catches common typos in big providers.

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

const DOMAIN_TYPOS = {
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "gmaill.com": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhoo.com": "yahoo.com",
  "yahoo.co": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "yahoo.cm": "yahoo.com",
  "hotmal.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "iclod.com": "icloud.com",
  "icloud.con": "icloud.com",
};

// Returns null when the email looks right, otherwise a message to show under the box.
export function emailProblem(value) {
  const email = String(value || "").trim().toLowerCase();
  if (!email) return "Enter your email address.";
  if (/\s/.test(email)) return "An email address can't have spaces.";
  if (!email.includes("@")) return "Your email is missing the @, e.g. name@gmail.com.";
  if (!EMAIL_PATTERN.test(email)) return "Enter a correct email address, e.g. name@gmail.com.";
  const [name, domain] = email.split("@");
  if (DOMAIN_TYPOS[domain]) return `Did you mean ${name}@${DOMAIN_TYPOS[domain]}?`;
  return null;
}
