const quantityFormat = new Intl.NumberFormat('en-PH');
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const formatQuantity = value => quantityFormat.format(BigInt(value || 0));
export function toCentavos(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new Error('Enter an amount with up to two decimal places.');
  return (match[1] ? -1n : 1n) * (BigInt(match[2]) * 100n + BigInt((match[3] || '').padEnd(2, '0')));
}
export function formatCentavos(value) {
  const n = BigInt(value), absolute = n < 0n ? -n : n;
  return `${n < 0n ? '-' : ''}₱${quantityFormat.format(absolute / 100n)}.${String(absolute % 100n).padStart(2,'0')}`;
}
export const formatPeso = value => formatCentavos(toCentavos(value));
export function todayLocalISO(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p => [p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const [y,m,d] = value.split('-').map(Number), date = new Date(y,m-1,d);
  return date.getFullYear() === y && date.getMonth() === m-1 && date.getDate() === d;
}
export function formatDate(value) {
  if (!isValidDate(value)) return 'Date unavailable';
  const [y,m,d] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-PH',{month:'short',day:'numeric',year:'numeric'}).format(new Date(y,m-1,d));
}
export function setBusy(button, busy, label = 'Saving…') {
  if (!button) return;
  if (busy && !button.dataset.idleLabel) button.dataset.idleLabel = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? label : (button.dataset.idleLabel || button.textContent);
}
export function showStatus(region, kind, message) {
  if (!region) return;
  region.dataset.kind = kind;
  region.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  region.textContent = message;
}
export const renderEmpty = message => `<p class="empty">${escapeHtml(message)}</p>`;
export function renderError(container, message, onRetry) {
  container.innerHTML = `<div class="region-state"><p role="alert">${escapeHtml(message)}</p><button class="button secondary" type="button">Try again</button></div>`;
  container.querySelector('button').addEventListener('click', onRetry);
}
export function validationErrors(kind, data, sizes = [], categories = []) {
  const errors = {};
  if (kind === 'login') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email?.trim() || '')) errors.email = 'Enter your email address.';
    if (!data.password) errors.password = 'Enter your password.';
    return errors;
  }
  if (kind !== 'edit' && !isValidDate(data.date || '')) errors.date = 'Enter a valid date.';
  if (kind === 'production') {
    let total = 0;
    for (const size of sizes) {
      const value = data[size.size_id];
      if (!/^\d+$/.test(value || '') || Number(value) > 1000000) errors[size.size_id] = 'Enter a whole number from 0 to 1,000,000.';
      else total += Number(value);
    }
    if (!Object.keys(errors).length && total === 0 && sizes[0]) errors[sizes[0].size_id] = 'Record at least one egg.';
  }
  if (kind === 'sale') {
    if (!sizes.some(s => s.size_id === data.size_id)) errors.size_id = 'Select an egg size.';
    if (!/^\d+$/.test(data.trays || '') || Number(data.trays) < 1 || Number(data.trays) > 33333) errors.trays = 'Enter a whole number from 1 to 33,333 trays.';
  }
  if (kind === 'expense' || kind === 'edit') {
    const description = data.description?.trim() || '';
    if (!description || [...description].length > 100 || description.includes('\0')) errors.description = 'Enter a description of 1 to 100 characters.';
  }
  if (kind === 'expense') {
    if (!categories.some(c => c.category_id === data.category_id)) errors.category_id = 'Select an expense category.';
    try { const cents = toCentavos(data.amount); if(cents <= 0n || cents > 999999999n) throw new Error(); }
    catch { errors.amount = 'Enter a positive amount up to ₱9,999,999.99 with at most two decimal places.'; }
  }
  return errors;
}
export function isDuplicateExpense(data, records) {
  try { return records.some(row => row.expense_date === data.date && row.category_id === data.category_id && row.expense_desc.trim() === data.description.trim() && toCentavos(row.amount) === toCentavos(data.amount)); }
  catch { return false; }
}
