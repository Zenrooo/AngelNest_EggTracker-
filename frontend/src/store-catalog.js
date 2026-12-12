// Pure helpers for the public egg storefront (no DOM), so they can be unit tested.
export const TRAY_SIZE = 30;
export function availability(trays) {
  const count = Number(trays) || 0;
  if (count <= 0) return { kind: 'out', label: 'Sold out' };
  if (count <= 3) return { kind: 'low', label: `Only ${count} tray${count === 1 ? '' : 's'} left` };
  return { kind: 'in', label: `${count} trays available` };
}
export async function fetchCatalog(fetcher = fetch) {
  let response;
  try { response = await fetcher('/api/public/catalog', { signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error("Can't reach the farm right now. Check your connection and try again."); }
  if (!response.ok) throw new Error('The egg list is unavailable right now. Please try again in a moment.');
  const body = await response.json().catch(() => null);
  if (!Array.isArray(body?.catalog)) throw new Error('The egg list is unavailable right now. Please try again in a moment.');
  return body.catalog;
}
