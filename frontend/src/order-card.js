// Customer order card, shared by the ordering page (My orders) and My Account (Overview, Orders).
// Styles live in order-card.css, imported by each page entry (not here, so the staff bundle never
// picks up customer styles).
import { escapeHtml as esc, formatPeso, formatDate } from './ui.js';
import { brand } from './config/brand.js';
import { badge } from './components.js';
import { TRAY_SIZE } from './store-catalog.js';

// Order status wording. "Confirmed" is not a sale yet; only "Completed" is recorded as a purchase.
// Payment is arranged directly with the farm and is never taken online.
export const ORDER_STATUS = {
  Pending: { label: 'Pending confirmation', tone: 'warning', text: 'Order received. It is waiting for confirmation from the farm and is not a completed sale yet.' },
  Confirmed: { label: 'Confirmed', tone: 'info', text: 'Your order has been confirmed. Please arrange pickup or delivery with the farm.' },
  Completed: { label: 'Completed', tone: 'success', text: `Your order has been completed. Thank you for choosing ${brand.name}!` },
  Rejected: { label: 'Not fulfilled', tone: 'danger', text: 'Your order could not be fulfilled. Please contact the farm for assistance.' },
};
export const ORDER_STATUSES = Object.keys(ORDER_STATUS);

// labels: 'friendly' ("Pending confirmation", "Not fulfilled") or 'status' (the status name).
export function orderCard(order, { labels = 'friendly' } = {}) {
  const info = ORDER_STATUS[order.status];
  const label = labels === 'status' ? order.status : info?.label || order.status;
  const items = (order.items || []).map(item => {
    const eggs = item.eggs ?? item.trays * TRAY_SIZE;
    return `<li>${esc(item.size_name)}: ${item.trays} tray${item.trays === 1 ? '' : 's'} (${eggs} eggs)</li>`;
  }).join('');
  return `<li class="customer-order order-card"><div class="order-card__top"><div><strong class="order-card__id">${esc(order.order_id)}</strong><p class="order-card__date">Placed ${esc(formatDate(order.created_at))}</p></div>${badge(label, { tone: info?.tone || 'neutral' })}</div><p class="order-card__status">${esc(info?.text || '')}</p><ul class="order-card__items">${items}</ul><p class="order-card__total"><span>Order total</span><strong>${esc(formatPeso(order.total_amount))}</strong></p>${order.notes ? `<p class="order-card__note">Note: ${esc(order.notes)}</p>` : ''}</li>`;
}
