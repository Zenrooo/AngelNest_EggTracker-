// EggTrack reusable components (Phase 1). Styles: components.css, tokens: tokens.css.
//
// Render helpers return HTML strings. Text arguments are escaped; arguments documented as
// "html" (body, footer, control, action, panel, cells) are inserted as-is and must come from
// other helpers or escaped text. Behaviour (password toggle, steppers, tabs, dismissible
// alerts, broken-logo fallback) is wired once through delegated document listeners, so markup
// works wherever it is rendered. toast() and confirmDialog() are imperative.
import { escapeHtml as esc } from './ui.js';
import { brand } from './config/brand.js';

let sequence = 0;
export const uid = (prefix = 'ui') => `${prefix}-${++sequence}`;
// Extra attributes as an object: {'data-id': 'SZ01', disabled: true}. Values are escaped.
function attrList(attrs = {}) {
  return Object.entries(attrs).map(([name, value]) => {
    if (value === undefined || value === null || value === false) return '';
    return value === true ? ` ${name}` : ` ${name}="${esc(value)}"`;
  }).join('');
}
const classes = (...names) => names.filter(Boolean).join(' ');

// ---- Icons: one stroke set (24px grid, 1.75 stroke) --------------------------------------
const iconPaths = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
  alert: '<path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4M12 17v.5"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  egg: '<path d="M12 21c-3.9 0-7-2.9-7-7.2C5 8.5 8.4 3 12 3s7 5.5 7 10.8C19 18.1 15.9 21 12 21Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 14 0v1"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  cart: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9.5" cy="19.5" r="1.25"/><circle cx="16.5" cy="19.5" r="1.25"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4.4L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.4L20 16M20 20v-4h-4"/>',
  inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6Z"/>',
  // Staff navigation (Phase 6)
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  box: '<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6m-6 4h3"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18m-6 5h3M7 5V3h10v2"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-3-5.2"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  logOut: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  // Reports (Phase 8)
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
};
export function icon(name, { label = '', className = 'ui-icon' } = {}) {
  const a11y = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true" focusable="false"';
  return `<svg class="${esc(className)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"${a11y}>${iconPaths[name] || ''}</svg>`;
}

// ---- Brand -------------------------------------------------------------------------------
// The logo image falls back to a text wordmark if the file is missing (see logo listener below).
export function brandLogo({ size = 'md', href = '', showAppName = false } = {}) {
  const inner = `<img class="ui-brand__img" src="${esc(brand.logo)}" alt="${esc(brand.logoAlt)}" data-ui-logo><span class="ui-brand__text" hidden>${esc(brand.name)}</span>${showAppName ? `<span class="ui-brand__app">${esc(brand.appName)}</span>` : ''}`;
  const cls = `ui-brand ui-brand--${esc(size)}`;
  return href ? `<a class="${cls}" href="${esc(href)}">${inner}</a>` : `<span class="${cls}">${inner}</span>`;
}
let fontsRequested = false;
// Heading + body fonts (Nunito / Inter). Call once on pages that use the new design.
export function loadBrandFonts() {
  if (fontsRequested || typeof document === 'undefined') return;
  fontsRequested = true;
  for (const [rel, href, cross] of [
    ['preconnect', 'https://fonts.googleapis.com', false],
    ['preconnect', 'https://fonts.gstatic.com', true],
    ['stylesheet', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Nunito:wght@700;800&display=swap', false],
  ]) {
    const link = document.createElement('link');
    link.rel = rel; link.href = href;
    if (cross) link.crossOrigin = '';
    document.head.append(link);
  }
}

// ---- Buttons -----------------------------------------------------------------------------
// variant: primary | secondary | accent | danger | ghost. Pass href to render a link.
export function button({ label, variant = 'primary', type = 'button', href = '', size = '', block = false, disabled = false, iconName = '', srLabel = '', attrs = {} } = {}) {
  const cls = classes('ui-btn', `ui-btn--${variant}`, size && `ui-btn--${size}`, block && 'ui-btn--block');
  const inner = `${iconName ? icon(iconName) : ''}<span>${esc(label)}</span>${srLabel ? `<span class="ui-sr-only"> ${esc(srLabel)}</span>` : ''}`;
  if (href) return `<a class="${cls}" href="${esc(href)}"${attrList(attrs)}>${inner}</a>`;
  return `<button class="${cls}" type="${esc(type)}"${disabled ? ' disabled' : ''}${attrList(attrs)}>${inner}</button>`;
}

// ---- Form fields -------------------------------------------------------------------------
function fieldParts({ id, label, hint, error, required }) {
  const describedBy = [hint && `${id}-hint`, `${id}-error`].filter(Boolean).join(' ');
  return {
    label: `<label class="ui-label" for="${esc(id)}">${esc(label)}${required ? '<span class="ui-required" aria-hidden="true"> *</span>' : ''}</label>`,
    hint: hint ? `<p class="ui-hint" id="${esc(id)}-hint">${esc(hint)}</p>` : '',
    error: `<p class="ui-error" id="${esc(id)}-error"${error ? '' : ' hidden'}>${esc(error)}</p>`,
    aria: ` aria-describedby="${esc(describedBy)}"${error ? ' aria-invalid="true"' : ''}${required ? ' required' : ''}`,
  };
}
export function textField({ id = uid('field'), name = '', label, type = 'text', value = '', hint = '', error = '', required = false, attrs = {} } = {}) {
  const p = fieldParts({ id, label, hint, error, required });
  return `<div class="ui-field${error ? ' has-error' : ''}">${p.label}<input class="ui-input" id="${esc(id)}" name="${esc(name || id)}" type="${esc(type)}" value="${esc(value)}"${p.aria}${attrList(attrs)}>${p.hint}${p.error}</div>`;
}
// options: [{value, label, disabled}]
export function selectField({ id = uid('select'), name = '', label, options = [], value = '', hint = '', error = '', required = false, placeholder = '', attrs = {} } = {}) {
  const p = fieldParts({ id, label, hint, error, required });
  const opts = (placeholder ? `<option value="">${esc(placeholder)}</option>` : '') + options.map(o =>
    `<option value="${esc(o.value)}"${String(o.value) === String(value) ? ' selected' : ''}${o.disabled ? ' disabled' : ''}>${esc(o.label)}</option>`).join('');
  return `<div class="ui-field${error ? ' has-error' : ''}">${p.label}<select class="ui-select" id="${esc(id)}" name="${esc(name || id)}"${p.aria}${attrList(attrs)}>${opts}</select>${p.hint}${p.error}</div>`;
}
export function passwordField({ id = uid('password'), name = 'password', label = 'Password', autocomplete = 'current-password', hint = '', error = '', required = true, attrs = {} } = {}) {
  const p = fieldParts({ id, label, hint, error, required });
  return `<div class="ui-field${error ? ' has-error' : ''}">${p.label}<div class="ui-password"><input class="ui-input" id="${esc(id)}" name="${esc(name)}" type="password" autocomplete="${esc(autocomplete)}"${p.aria}${attrList(attrs)}><button class="ui-password__toggle" type="button" data-ui-password-toggle aria-controls="${esc(id)}" aria-pressed="false">Show<span class="ui-sr-only"> password</span></button></div>${p.hint}${p.error}</div>`;
}
// Show or clear the inline error under a field rendered by the helpers above.
export function setFieldError(input, message = '') {
  if (!input) return;
  const error = document.getElementById(`${input.id}-error`);
  if (error) { error.textContent = message; error.hidden = !message; }
  if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  input.closest('.ui-field')?.classList.toggle('has-error', Boolean(message));
}

// Tray quantity stepper. − and + clamp to [min, max]; changes fire a bubbling "input" event.
// srLabel: fuller name for screen readers when several steppers share one visible label
// (for example "Medium trays to order"); it must contain the visible label text.
export function stepper({ id = uid('qty'), name = '', label = 'Trays', srLabel = '', value = 0, min = 0, max = 1000, disabled = false, describedBy = '', attrs = {} } = {}) {
  const v = Math.min(Math.max(Number(value) || 0, min), max);
  const off = disabled || max <= min;
  const spoken = srLabel || label;
  return `<div class="ui-stepper" data-ui-stepper><label class="ui-label" for="${esc(id)}">${esc(label)}</label><div class="ui-stepper__control"><button class="ui-stepper__btn" type="button" data-ui-step="-1" aria-controls="${esc(id)}"${off || v <= min ? ' disabled' : ''}><span aria-hidden="true">−</span><span class="ui-sr-only">Decrease ${esc(spoken)}</span></button><input class="ui-stepper__input" id="${esc(id)}" name="${esc(name || id)}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${v}"${srLabel ? ` aria-label="${esc(srLabel)}"` : ''}${describedBy ? ` aria-describedby="${esc(describedBy)}"` : ''}${off ? ' disabled' : ''}${attrList(attrs)}><button class="ui-stepper__btn" type="button" data-ui-step="1" aria-controls="${esc(id)}"${off || v >= max ? ' disabled' : ''}><span aria-hidden="true">+</span><span class="ui-sr-only">Increase ${esc(spoken)}</span></button></div></div>`;
}

// ---- Cards -------------------------------------------------------------------------------
export function card({ title = '', subtitle = '', body = '', footer = '', actions = '', level = 2, attrs = {} } = {}) {
  const id = title ? uid('card') : '';
  const header = title ? `<header class="ui-card__header"><div><h${level} id="${id}">${esc(title)}</h${level}>${subtitle ? `<p class="ui-card__subtitle">${esc(subtitle)}</p>` : ''}</div>${actions}</header>` : '';
  return `<section class="ui-card"${id ? ` aria-labelledby="${id}"` : ''}${attrList(attrs)}>${header}<div class="ui-card__body">${body}</div>${footer ? `<footer class="ui-card__footer">${footer}</footer>` : ''}</section>`;
}
// tone: default | primary | success | warning | danger | info
export function statCard({ label, value, hint = '', tone = 'default', href = '' } = {}) {
  const inner = `<span class="ui-stat__label">${esc(label)}</span><strong class="ui-stat__value">${esc(value)}</strong>${hint ? `<span class="ui-stat__hint">${esc(hint)}</span>` : ''}`;
  const cls = `ui-stat${tone === 'default' ? '' : ` ui-stat--${esc(tone)}`}`;
  return href ? `<a class="${cls}" href="${esc(href)}">${inner}</a>` : `<div class="${cls}">${inner}</div>`;
}
// stock: {kind: 'available'|'low'|'out', label} from store-catalog.js availability().
// Prices are pre-formatted strings. control (html) is usually a stepper().
export function productCard({ name, pricePerEgg, pricePerTray, stock, meta = '', control = '', selected = false, tag = 'article' } = {}) {
  const id = uid('product');
  const kind = stock?.kind || 'available';
  return `<${tag} class="ui-product ui-product--${esc(kind)}${selected ? ' is-selected' : ''}" aria-labelledby="${id}"><div class="ui-product__visual">${icon('egg', { className: 'ui-product__egg' })}</div><div class="ui-product__body"><h3 class="ui-product__name" id="${id}">${esc(name)}</h3><p class="ui-product__price">${esc(pricePerTray)} <small>per tray of 30</small></p><p class="ui-product__meta">${esc(pricePerEgg)} per egg${meta ? ` · ${esc(meta)}` : ''}</p>${stock ? stockBadge(stock) : ''}${control ? `<div class="ui-product__control">${control}</div>` : ''}</div></${tag}>`;
}

// ---- Badges ------------------------------------------------------------------------------
// tone: neutral | primary | info | success | warning | danger
export function badge(label, { tone = 'neutral', size = '', dot = true, id = '' } = {}) {
  return `<span class="${classes('ui-badge', `ui-badge--${tone}`, size && `ui-badge--${size}`, !dot && 'ui-badge--plain')}"${id ? ` id="${esc(id)}"` : ''}>${esc(label)}</span>`;
}
const statusTones = {
  Pending: 'warning', Confirmed: 'info', Completed: 'success', Rejected: 'danger',
  'Walk-in': 'neutral', Online: 'primary', Active: 'success', Inactive: 'neutral',
};
// Order status, sale type or employee status. Text is always shown, colour only supports it.
export const statusBadge = (status, options = {}) => badge(status, { tone: statusTones[status] || 'neutral', ...options });
const stockTones = { available: 'success', low: 'warning', out: 'danger' };
export const stockBadge = (stock, options = {}) => badge(stock.label, { tone: stockTones[stock.kind] || 'neutral', ...options });

// ---- Table -------------------------------------------------------------------------------
// columns: [{label, numeric}] · rows: array of arrays of cell html · footer: array of cell html
export function table({ caption, columns, rows, empty = null, footer = null } = {}) {
  if (!rows.length) return empty ?? emptyState({ title: 'Nothing to show yet' });
  const cell = (tag, html, i) => `<${tag}${columns[i]?.numeric ? ' class="is-numeric"' : ''}>${html}</${tag}>`;
  return `<div class="ui-table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="ui-table"><caption class="ui-sr-only">${esc(caption)}</caption><thead><tr>${columns.map((c, i) => `<th scope="col"${c.numeric ? ' class="is-numeric"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((html, i) => cell('td', html, i)).join('')}</tr>`).join('')}</tbody>${footer ? `<tfoot><tr>${footer.map((html, i) => cell(i === 0 ? 'th' : 'td', html, i)).join('')}</tr></tfoot>` : ''}</table></div>`;
}

// ---- Tabs --------------------------------------------------------------------------------
// items: [{id, label, count, panel(html)}]. Arrow keys / Home / End move between tabs.
// Fires "ui-tabchange" (detail: {id}) on the .ui-tabs element when the tab changes.
export function tabs({ id = uid('tabs'), label, items, selected = items[0]?.id } = {}) {
  const tabsHtml = items.map(item => {
    const on = item.id === selected;
    return `<button class="ui-tabs__tab" type="button" role="tab" id="${esc(id)}-tab-${esc(item.id)}" aria-controls="${esc(id)}-panel-${esc(item.id)}" aria-selected="${on}" tabindex="${on ? 0 : -1}" data-ui-tab="${esc(item.id)}">${esc(item.label)}${item.count !== undefined ? `<span class="ui-tabs__count">${esc(item.count)}</span>` : ''}</button>`;
  }).join('');
  const panels = items.map(item => `<div class="ui-tabs__panel" role="tabpanel" id="${esc(id)}-panel-${esc(item.id)}" aria-labelledby="${esc(id)}-tab-${esc(item.id)}" tabindex="0"${item.id === selected ? '' : ' hidden'}>${item.panel ?? ''}</div>`).join('');
  return `<div class="ui-tabs" id="${esc(id)}" data-ui-tabs><div class="ui-tabs__list" role="tablist" aria-label="${esc(label)}">${tabsHtml}</div>${panels}</div>`;
}
export function selectTab(container, tabId, { focus = false } = {}) {
  const tabsEl = container.closest('[data-ui-tabs]') || container;
  const list = [...tabsEl.querySelectorAll(':scope > .ui-tabs__list [role="tab"]')];
  const target = list.find(t => t.dataset.uiTab === tabId);
  if (!target) return;
  for (const tab of list) {
    const on = tab === target;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (panel) panel.hidden = !on;
  }
  if (focus) target.focus();
  tabsEl.dispatchEvent(new CustomEvent('ui-tabchange', { bubbles: true, detail: { id: tabId } }));
}

// ---- Alerts ------------------------------------------------------------------------------
// tone: info | success | warning | danger. body: string or array of strings (escaped).
// live: announce when inserted (role alert for danger/warning, status otherwise).
export function alert({ tone = 'info', title = '', body = '', dismissible = false, live = false } = {}) {
  const lines = [].concat(body).filter(Boolean);
  const role = live ? ` role="${tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}"` : '';
  const iconName = { info: 'info', success: 'check', warning: 'alert', danger: 'error' }[tone] || 'info';
  const content = lines.length > 1 ? `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : lines.length ? `<p>${esc(lines[0])}</p>` : '';
  return `<div class="ui-alert ui-alert--${esc(tone)}"${role}>${icon(iconName, { className: 'ui-icon ui-alert__icon' })}<div class="ui-alert__content">${title ? `<strong class="ui-alert__title">${esc(title)}</strong>` : ''}${content}</div>${dismissible ? '<button class="ui-alert__close" type="button" data-ui-dismiss>Dismiss<span class="ui-sr-only"> message</span></button>' : ''}</div>`;
}

// ---- Empty state and loading skeleton -----------------------------------------------------
export function emptyState({ title, body = '', action = '', iconName = 'inbox' } = {}) {
  return `<div class="ui-empty">${icon(iconName, { className: 'ui-empty__icon' })}<p class="ui-empty__title">${esc(title)}</p>${body ? `<p class="ui-empty__body">${esc(body)}</p>` : ''}${action ? `<div class="ui-empty__action">${action}</div>` : ''}</div>`;
}
// variant: text | cards | table. Screen readers hear the label once; bars are hidden from them.
export function skeleton({ variant = 'text', count = 3, label = 'Loading…' } = {}) {
  const bar = (mod = '') => `<span class="ui-skeleton__bar${mod ? ` ui-skeleton__bar--${mod}` : ''}"></span>`;
  let shapes;
  if (variant === 'cards') shapes = Array.from({ length: count }, () => `<div class="ui-skeleton__card"><span class="ui-skeleton__block"></span>${bar('title')}${bar()}${bar('short')}</div>`).join('');
  else if (variant === 'table') shapes = bar('title') + Array.from({ length: count }, () => bar()).join('');
  else shapes = bar('title') + Array.from({ length: Math.max(count - 1, 1) }, (_, i) => bar(i % 2 ? 'short' : '')).join('');
  return `<div class="ui-skeleton" role="status" aria-live="polite"><span class="ui-sr-only">${esc(label)}</span><div class="ui-skeleton__shapes${variant === 'cards' ? ' ui-skeleton__shapes--cards' : ''}" aria-hidden="true">${shapes}</div></div>`;
}

// ---- Toasts ------------------------------------------------------------------------------
// Short, non-blocking confirmations. success/info close after `timeout` (paused while hovered
// or focused); warning/danger stay until dismissed so a critical message can be read.
// The same message is never stacked twice: showing it again restarts the existing toast.
let toastRegion = null;
function region() {
  if (toastRegion?.isConnected) return toastRegion;
  toastRegion = document.createElement('div');
  toastRegion.className = 'ui-toast-region';
  toastRegion.setAttribute('aria-live', 'polite');
  toastRegion.setAttribute('aria-relevant', 'additions');
  document.body.append(toastRegion);
  return toastRegion;
}
export function toast(message, { tone = 'success', title = '', timeout = 5000 } = {}) {
  const host = region();
  const key = `${tone}|${title}|${message}`;
  const existing = [...host.children].find(el => el.dataset.key === key);
  if (existing) { existing._restart?.(); return existing._close; }
  const el = document.createElement('div');
  el.className = `ui-toast ui-toast--${tone}`;
  el.dataset.key = key;
  if (tone === 'danger' || tone === 'warning') el.setAttribute('role', 'alert');
  const iconName = { success: 'check', info: 'info', warning: 'alert', danger: 'error' }[tone] || 'info';
  el.innerHTML = `${icon(iconName)}<div class="ui-toast__content">${title ? `<strong class="ui-toast__title">${esc(title)}</strong>` : ''}<span>${esc(message)}</span></div><button class="ui-toast__close" type="button" aria-label="Dismiss notification">${icon('x')}</button>`;
  let timer = null;
  const persistent = tone === 'danger' || tone === 'warning' || !timeout;
  const close = () => { clearTimeout(timer); el.remove(); };
  const start = () => { if (!persistent) { clearTimeout(timer); timer = setTimeout(close, timeout); } };
  el._close = close; el._restart = start;
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', start);
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', start);
  el.querySelector('.ui-toast__close').addEventListener('click', close);
  host.append(el);
  while (host.children.length > 3) host.firstElementChild.remove();
  start();
  return close;
}

// ---- Confirmation dialog -----------------------------------------------------------------
// Resolves true (confirmed) or false (cancelled, Escape, backdrop never closes it).
// Uses a modal <dialog>: the page behind is inert, Tab is kept inside, and focus returns to
// the element that opened it. tone 'danger' focuses Cancel first.
export function confirmDialog({ title, message = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary' } = {}) {
  if (typeof HTMLDialogElement === 'undefined') return Promise.resolve(window.confirm([title, ...[].concat(message)].join('\n\n')));
  return new Promise(resolve => {
    const opener = document.activeElement;
    const titleId = uid('dialog-title'), messageId = uid('dialog-message');
    const dialog = document.createElement('dialog');
    dialog.className = 'ui-dialog';
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('aria-describedby', messageId);
    const lines = [].concat(message).filter(Boolean);
    dialog.innerHTML = `<form class="ui-dialog__form" method="dialog"><h2 class="ui-dialog__title" id="${titleId}">${esc(title)}</h2><div id="${messageId}">${lines.map(l => `<p class="ui-dialog__message">${esc(l)}</p>`).join('')}</div><div class="ui-dialog__actions">${button({ label: cancelLabel, variant: 'secondary', type: 'submit', attrs: { value: 'cancel', 'data-ui-dialog-cancel': true } })}${button({ label: confirmLabel, variant: tone === 'danger' ? 'danger' : 'primary', type: 'submit', attrs: { value: 'confirm', 'data-ui-dialog-confirm': true } })}</div></form>`;
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      resolve(confirmed);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector(tone === 'danger' ? '[data-ui-dialog-cancel]' : '[data-ui-dialog-confirm]')?.focus();
  });
}

// ---- Delegated behaviour (installed once) -------------------------------------------------
function clampStepper(input) {
  const min = Number(input.min || 0), max = Number(input.max || Infinity);
  let value = Math.floor(Number(input.value));
  if (!Number.isFinite(value)) value = min;
  return Math.min(Math.max(value, min), max);
}
function syncStepper(wrapper) {
  const input = wrapper.querySelector('.ui-stepper__input');
  const value = Number(input.value || 0), min = Number(input.min || 0), max = Number(input.max || Infinity);
  wrapper.querySelector('[data-ui-step="-1"]').disabled = input.disabled || value <= min;
  wrapper.querySelector('[data-ui-step="1"]').disabled = input.disabled || value >= max;
}
function install() {
  if (typeof document === 'undefined' || document.documentElement.dataset.uiInstalled) return;
  document.documentElement.dataset.uiInstalled = 'true';
  // Missing logo file: show the text wordmark instead of a broken image.
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-ui-logo')) return;
    img.hidden = true;
    if (img.nextElementSibling) img.nextElementSibling.hidden = false;
  }, true);
  document.addEventListener('click', event => {
    const toggle = event.target.closest('[data-ui-password-toggle]');
    if (toggle) {
      const input = document.getElementById(toggle.getAttribute('aria-controls'));
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(show));
      toggle.firstChild.textContent = show ? 'Hide' : 'Show';
      return;
    }
    const step = event.target.closest('[data-ui-step]');
    if (step) {
      const wrapper = step.closest('[data-ui-stepper]'), input = wrapper?.querySelector('.ui-stepper__input');
      if (!input || input.disabled) return;
      input.value = Math.min(Math.max(clampStepper(input) + Number(step.dataset.uiStep), Number(input.min || 0)), Number(input.max || Infinity));
      syncStepper(wrapper);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (step.disabled) input.focus();
      return;
    }
    const tab = event.target.closest('[data-ui-tab]');
    if (tab) { selectTab(tab, tab.dataset.uiTab); return; }
    const dismiss = event.target.closest('[data-ui-dismiss]');
    if (dismiss) dismiss.closest('.ui-alert')?.remove();
  });
  document.addEventListener('keydown', event => {
    const tab = event.target.closest?.('[data-ui-tab]');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const list = [...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
    const index = list.indexOf(tab);
    const next = { ArrowLeft: (index - 1 + list.length) % list.length, ArrowRight: (index + 1) % list.length, Home: 0, End: list.length - 1 }[event.key];
    event.preventDefault();
    selectTab(tab, list[next].dataset.uiTab, { focus: true });
  });
  // Typed stepper values: keep the −/+ buttons in sync, and clamp when the field is left.
  document.addEventListener('input', event => {
    const wrapper = event.target.closest?.('[data-ui-stepper]');
    if (wrapper) syncStepper(wrapper);
  });
  document.addEventListener('change', event => {
    const input = event.target;
    const wrapper = input.closest?.('[data-ui-stepper]');
    if (!wrapper || !input.classList.contains('ui-stepper__input')) return;
    const value = clampStepper(input);
    if (String(value) !== input.value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
    syncStepper(wrapper);
  });
}
install();
