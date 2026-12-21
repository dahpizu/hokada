// Supabase returns at most 1000 rows per request, whatever .limit() says.
// fetchAll pages through with .range() so totals and balances stay right
// once a table grows past that. `build` must return a fresh query each call,
// ordered by something unique (add .order("id")) so pages don't overlap.
export const PAGE_SIZE = 1000;

export async function fetchAll(build, { max = 100000 } = {}) {
  const rows = [];
  for (let from = 0; from < max; from += PAGE_SIZE) {
    const to = Math.min(from + PAGE_SIZE, max) - 1;
    const { data, error } = await build().range(from, to);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < to - from + 1) break;
  }
  return rows;
}

// Same, shaped like a Supabase result so callers can keep `{ data, error }`.
export async function fetchAllResult(build, options) {
  try {
    return { data: await fetchAll(build, options), error: null };
  } catch (error) {
    return { data: null, error };
  }
}
