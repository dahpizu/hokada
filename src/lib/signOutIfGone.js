// After the server says "session invalid": if Supabase also says this sign-in
// no longer works (e.g. the account was deleted), sign out on this device so
// the app shows the login screen instead of errors. Network trouble is ignored.
export async function signOutIfGone(client) {
  try {
    const { error } = await client.auth.getUser();
    if (error && [401, 403].includes(error.status)) {
      await client.auth.signOut({ scope: "local" });
      return true;
    }
  } catch {
    // Offline or Supabase unreachable: keep the session.
  }
  return false;
}
