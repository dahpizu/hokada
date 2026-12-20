/*
 * How far a rider has gone to prove who they are, as 3 bars:
 * email verified → bank account confirmed by the bank → NIN and ID approved.
 * Not a rating: customers rate riders with stars, this is about trust.
 */
export function riderVerificationSteps(profile) {
  return [
    { id: "email", label: "Email verified", done: true },
    { id: "bank", label: "Bank account confirmed", done: Boolean(profile?.bank_checked_at) },
    { id: "id", label: "NIN and ID approved", done: Boolean(profile?.identity_verified) },
  ];
}
