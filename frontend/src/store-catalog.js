// Egg stock helpers shared by the public catalog (/) and the customer ordering page. No DOM access.
import { apiBase } from './api-base.js';
export const TRAY_SIZE = 30;
export const LOW_STOCK_TRAYS = 3;
// Only full trays can be ordered: a few loose eggs never count as a tray. Never negative.
export function wholeTrays(value) {
  const count = Math.floor(Number(value));
  return Number.isFinite(count) && count > 0 ? count : 0;
}
// available: 4+ trays · low: 1–3 trays · out: 0 trays
export function availability(trays) {
  const count = wholeTrays(trays);
  if (count === 0) return { kind: 'out', count, label: 'Sold out' };
  if (count <= LOW_STOCK_TRAYS) return { kind: 'low', count, label: `Only ${count} tray${count === 1 ? '' : 's'} left` };
  return { kind: 'available', count, label: `${count} trays available` };
}
// Text label plus a colour dot, so the state never relies on colour alone.
export function stockBadge(stock, id = '') {
  return `<p class="stock-badge stock-${stock.kind}"${id ? ` id="${id}"` : ''}><span class="sr-only">Availability: </span>${stock.label}</p>`;
}
export const cardStateClass = stock => stock.kind === 'out' ? ' is-sold-out' : stock.kind === 'low' ? ' is-low' : '';
export async function fetchCatalog(fetcher = fetch, base = apiBase) {
  let response;
  try { response = await fetcher(base + '/api/public/catalog', { signal: AbortSignal.timeout(15000), cache: 'no-store' }); }
  catch { throw new Error("We can't reach the farm right now. Check your internet connection and try again."); }
  if (response.status === 429) throw new Error('Availability was refreshed too many times. Please wait a minute and try again.');
  if (!response.ok) throw new Error('Egg prices are unavailable right now. Please try again in a moment.');
  const body = await response.json().catch(() => null);
  if (!Array.isArray(body?.catalog)) throw new Error('Egg prices are unavailable right now. Please try again in a moment.');
  return body.catalog;
}
