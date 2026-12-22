// Checks that a bank account name belongs to the person HOKADA pays, to stop
// payouts going to someone else's account. Banks often write names in a
// different order or add a middle name ("BELLO ADE JOHN"), so we compare words:
// the account name must contain at least two of the person's names (or their
// only name, if HOKADA has just one).

const TITLES = new Set([
  "mr", "mrs", "miss", "ms", "dr", "alhaji", "alhaja", "chief", "engr", "pastor", "prof", "rev", "sir", "madam",
]);

export function nameWords(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s'-]/g, " ")
    .replace(/'/g, "")
    .split(/[\s-]+/)
    .filter((word) => word.length > 1 && !TITLES.has(word));
}

// True when the person's name has both a first name and a surname.
export function hasFirstAndSurname(personName) {
  return nameWords(personName).length >= 2;
}

// personNames: every name HOKADA knows for this person (e.g. legal name and profile name).
// The account name must contain BOTH the first name and the surname (the first
// and last words of the person's name), in any order; middle names are optional.
// A one-word name never matches: HOKADA needs both names to check the account.
export function accountNameMatches(accountName, personNames) {
  const account = new Set(nameWords(accountName));
  if (account.size === 0) return false;
  for (const personName of [].concat(personNames)) {
    const person = nameWords(personName);
    if (person.length < 2) continue;
    if (account.has(person[0]) && account.has(person[person.length - 1])) return true;
  }
  return false;
}
