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

// personNames: every name HOKADA knows for this person (e.g. legal name and profile name).
export function accountNameMatches(accountName, personNames) {
  const account = new Set(nameWords(accountName));
  if (account.size === 0) return false;
  for (const personName of [].concat(personNames)) {
    const person = [...new Set(nameWords(personName))];
    if (person.length === 0) continue;
    const found = person.filter((word) => account.has(word)).length;
    if (found >= Math.min(2, person.length)) return true;
  }
  return false;
}
