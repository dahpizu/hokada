import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Customer and rider apps keep separate sessions. Only the app the browser
// is actually on may read sign-in tokens from the URL (Google/Apple sign-in,
// email links); otherwise a customer's Google sign-in would also log the
// rider app in.
const onRiderRoute =
  typeof window !== "undefined" && /\/rider(\/|$)/.test(window.location.pathname);

// A password-reset email link lands with "type=recovery" in the URL hash.
// Read it now, before the Supabase client signs in from the link and clears it.
export const openedFromPasswordReset =
  typeof window !== "undefined" &&
  /(^#|&)type=recovery(&|$)/.test(window.location.hash);

const clientOptions = {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: !onRiderRoute,
  },
};

export const supabase =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, clientOptions)
    : null;

export const riderSupabase =
  supabaseUrl && supabaseKey
    ? createClient(supabaseUrl, supabaseKey, {
        ...clientOptions,
        auth: {
          ...clientOptions.auth,
          detectSessionInUrl: onRiderRoute,
          storageKey: "hokada-rider-auth",
        },
      })
    : null;
