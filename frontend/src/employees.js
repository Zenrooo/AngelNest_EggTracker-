import {escapeHtml as esc, setBusy, showStatus, renderError} from './ui.js';
import {mountEmployeeInvitations} from './invitations.js';
import {mountRegistrationReview} from './registration-review.js';
import {badge, statusBadge} from './components.js';

export const canManageEmployees = role => role === 'Farm Manager';
export const employeePositions = ['Farm Manager', 'Farm Worker', 'Inventory Staff', 'Sales Staff', 'Accountant'];
export function employeeErrors(data) {
  const errors = {};
  for (const key of ['fname', 'mname', 'lname']) {
    const value = data[key] || '';
    if (key === 'mname' && value === '') continue;
    if (!value.trim() || [...value.trim()].length > 20 || /[\u0000-\u001f\u007f]/.test(value))
      errors[key] = 'Enter 1 to 20 characters without control characters.';
  }
  if (!employeePositions.includes(data.position)) errors.position = 'Select an employee position.';
  if (!['Active', 'Inactive'].includes(data.status)) errors.status = 'Select Active or Inactive.';
  if (data.contact_no && !/^09\d{9}$/.test(data.contact_no)) errors.contact_no = 'Enter 11 digits beginning with 09, or leave blank.';
  return errors;
}
export function employeePatch(original, data) {
  const patch = {};
  for (const key of ['fname', 'mname', 'lname', 'position', 'status', 'contact_no']) {
    if (!Object.hasOwn(data, key)) continue;
    const value = ['fname', 'mname', 'lname'].includes(key) ? data[key].trim() : data[key];
    const normalized = (key === 'mname' || key === 'contact_no') && value === '' ? null : value;
    if (normalized !== original[key]) patch[key] = normalized;
  }
  return patch;
}
export function employeeMatches(employee, query) {
  const value = query.trim().toLocaleLowerCase();
  return [employee.employee_id, employee.fname + ' ' + employee.lname, employee.position, employee.status]
    .some(field => field.toLocaleLowerCase().includes(value));
}
export const changesEmployeeAccess = patch => Object.hasOwn(patch, 'position') || Object.hasOwn(patch, 'status');

function fields(prefix, value = {}, self = false) {
  const text = (key, label, optional = false) => `<div class="field"><label for="${prefix}-${key}">${label}</label><input id="${prefix}-${key}" name="${key}" value="${esc(value[key])}" ${optional ? '' : 'required'} ${key === 'contact_no' ? 'type="tel" inputmode="tel"' : ''} aria-describedby="${prefix}-${key}-error"><p class="field-error" id="${prefix}-${key}-error"></p></div>`;
  const select = (key, label, choices, fallback) => `<div class="field"><label for="${prefix}-${key}">${label}</label><select id="${prefix}-${key}" name="${key}" ${self ? 'disabled' : ''} aria-describedby="${prefix}-${key}-error">${choices.map(choice => `<option value="${esc(choice)}" ${choice === (value[key] || fallback) ? 'selected' : ''}>${esc(choice)}</option>`).join('')}</select><p class="field-error" id="${prefix}-${key}-error"></p></div>`;
  return text('fname', 'First name') + text('mname', 'Middle name (optional)', true) + text('lname', 'Last name') +
    text('contact_no', 'Mobile number (optional)', true) + '<p class="helper">Optional mobile number: 11 digits beginning with 09. Clearing an optional field removes its saved value.</p>' +
    select('position', 'Position', employeePositions, 'Farm Worker') + select('status', 'Employment status', ['Active', 'Inactive'], 'Inactive') +
    (self ? '<p class="helper">Your own position and active status are protected to preserve manager access.</p>' : '');
}
const status = '<p class="form-feedback" role="status" tabindex="-1"></p>';
function validate(form) {
  // Disabled self-access fields are retained for validation and omitted from PATCH.
  const data = Object.fromEntries([...form.elements].filter(element => element.name).map(element => [element.name, element.value]));
  const errors = employeeErrors(data);
  for (const [key] of Object.entries(data)) {
    const field = form.elements[key];
    field.setAttribute('aria-invalid', String(Boolean(errors[key])));
    form.querySelector('#' + field.id + '-error').textContent = errors[key] || '';
  }
  if (Object.keys(errors).length) { form.elements[Object.keys(errors)[0]].focus(); return null; }
  return data;
}

export function mountEmployees(host, api, identity, {onAccessDenied = () => {}, onSelfChanged = () => {}, confirmChange = message => window.confirm(message)} = {}) {
  let disposeInvitation=null,disposeRegistrationReview=null;
  let disposed = false, listVersion = 0, detailVersion = 0, records = [], current = null, saving = false, query = '', hasLoaded = false;
  if (!canManageEmployees(identity.position)) { host.innerHTML = '<p class="empty">Employee administration is limited to Farm Managers.</p>'; return () => {}; }
  host.innerHTML = `<p class="helper employee-account-note">An employee record stores work details and the position that decides permissions. The login itself is a Supabase Auth account; it only reaches EggTrack after it is linked to one employee record (through registration approval below). The Login column shows which records already have a linked account.</p>
    <div class="work-grid"><section class="panel form-panel"><h2>Add employee record</h2><form id="employee-create" novalidate>${fields('employee-create')}${status}<button class="button primary" type="submit">Save employee record</button></form></section>
    <section class="panel"><h2>Employee records</h2><form id="employee-filter" class="customer-search" role="search"><div class="field"><label for="employee-query">Find in loaded employees</label><input id="employee-query" type="search" maxlength="100" aria-describedby="employee-search-hint"></div><button class="button secondary" type="submit">Find</button><button class="text-button" type="button" data-clear-employees>Clear</button></form><p id="employee-search-hint" class="helper">Filters names, IDs, positions and status in the returned list only. The API returns up to 500 employees.</p><div data-employee-list aria-live="polite"></div></section></div>
    <section class="panel employee-profile" hidden><h2>Employee details</h2><div data-employee-detail></div></section>
    <section class="panel employee-profile employee-approvals"><h2>Registration approvals</h2><div data-registration-review></div></section>`;
  disposeRegistrationReview=mountRegistrationReview(host.querySelector('[data-registration-review]'),api,{onAccessDenied});
  const list = host.querySelector('[data-employee-list]'), search = host.querySelector('#employee-filter');
  function denied(error) {
    if (disposed || error.status !== 403) return false;
    // A revoked manager must no longer retain cached staff data or forms.
    records = []; current = null; listVersion++; detailVersion++;
    disposeInvitation?.();
    disposeRegistrationReview?.();
    host.innerHTML = '<p role="alert">Employee administration access was denied. Your employee permissions may have changed.</p>';
    onAccessDenied();
    return true;
  }
  function paintList() {
    const rows = records.filter(row => employeeMatches(row, query));
    list.innerHTML = rows.length ? `<div class="table-wrap" role="region" aria-label="Employees" tabindex="0"><table class="employee-table"><thead><tr><th scope="col">Employee ID</th><th scope="col">Name</th><th scope="col">Position</th><th scope="col">Status</th><th scope="col">Login</th><th scope="col">Action</th></tr></thead><tbody>${rows.map(row => `<tr data-row="${esc(row.employee_id)}"${current?.employee_id === row.employee_id ? ' class="is-selected"' : ''}><td>${esc(row.employee_id)}</td><td>${esc(row.fname)} ${esc(row.lname)}</td><td>${badge(row.position, {tone: row.position === 'Farm Manager' ? 'primary' : 'neutral', dot: false})}</td><td>${statusBadge(row.status)}</td><td>${row.account_linked === undefined ? '<span aria-label="Unknown">—</span>' : row.account_linked ? badge('Linked', {tone: 'success'}) : badge('No login', {tone: 'neutral'})}</td><td><button class="text-button" type="button" data-employee-id="${esc(row.employee_id)}">View / edit<span class="sr-only"> ${esc(row.employee_id)}</span></button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No employees match this filter.</p>';
    list.insertAdjacentHTML('beforeend', `<p class="history-count">${rows.length} ${rows.length === 1 ? 'employee' : 'employees'} shown of ${records.length} loaded${records.length >= 500 ? ' (API limit reached; additional employees may exist)' : ''}.</p>`);
  }
  async function load() {
    const ticket = ++listVersion;
    hasLoaded = false;
    list.innerHTML = '<p class="loading" role="status">Loading employees…</p>';
    try {
      const {users} = await api('/employees');
      if (disposed || ticket !== listVersion) return false;
      records = users; hasLoaded = true; paintList(); return true;
    } catch (error) {
      if (!disposed && ticket === listVersion && !denied(error)) renderError(list, error.message, load);
      return false;
    }
  }
  search.addEventListener('submit', event => {
    event.preventDefault(); event.stopPropagation();
    query = host.querySelector('#employee-query').value;
    if (hasLoaded) paintList();
  });
  host.querySelector('[data-clear-employees]').addEventListener('click', () => { search.reset(); query = ''; if (hasLoaded) paintList(); });
  async function open(id) {
    if (saving) return;
    disposeInvitation?.();disposeInvitation=null;
    const ticket = ++detailVersion, section = host.querySelector('.employee-profile'), detail = host.querySelector('[data-employee-detail]');
    section.hidden = false; current = null;
    detail.innerHTML = '<p role="status">Loading employee details…</p>';
    try {
      const {user} = await api('/employees/' + encodeURIComponent(id));
      if (disposed || ticket !== detailVersion) return;
      current = user;
      for (const row of list.querySelectorAll('tr[data-row]')) row.classList.toggle('is-selected', row.dataset.row === user.employee_id);
      detail.innerHTML = `<p class="helper">${esc(user.employee_id)}</p><form id="employee-edit" novalidate>${fields('employee-edit', user, user.employee_id === identity.employee_id)}${status}<button class="button primary" type="submit">Save employee corrections</button></form>`;
      detail.querySelector('input').focus();
      detail.querySelector('form').addEventListener('submit', saveEdit);
      detail.insertAdjacentHTML('beforeend','<section class="employee-invitation"><h3>Login invitation</h3><div data-employee-invitation></div></section>');
      disposeInvitation=mountEmployeeInvitations(detail.querySelector('[data-employee-invitation]'),api,user,identity.employee_id);
    } catch (error) { if (!disposed && ticket === detailVersion && !denied(error)) renderError(detail, error.message, () => open(id)); }
  }
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-employee-id]');
    if (button) void open(button.dataset.employeeId);
  });
  const create = host.querySelector('#employee-create');
  create.addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation();
    if (create.dataset.busy) return;
    const data = validate(create);
    if (!data) return;
    create.dataset.busy = 'true';
    const button = create.querySelector('button'), feedback = create.querySelector('.form-feedback');
    setBusy(button, true); showStatus(feedback, 'status', '');
    create.querySelectorAll('input,select').forEach(field => { field.disabled = true; });
    try {
      const body = {...data, fname:data.fname.trim(), lname:data.lname.trim(), mname:data.mname.trim() || null, contact_no:data.contact_no || null};
      const {user} = await api('/employees', {method:'POST', body:JSON.stringify(body)});
      if (disposed) return;
      create.reset(); search.reset(); query = '';
      showStatus(feedback, 'success', 'Employee record saved: ' + user.employee_id + '. To give this person a login, approve their registration request below once they create an account.');
      if (!await load() && !disposed) showStatus(feedback, 'warning', 'Employee saved: ' + user.employee_id + '. The list could not refresh. Retry the list before entering it again.');
    } catch (error) { if (!disposed && !denied(error)) showStatus(feedback, 'error', error.message); }
    finally { delete create.dataset.busy; setBusy(button, false); create.querySelectorAll('input,select').forEach(field => { field.disabled = false; }); }
  });
  async function saveEdit(event) {
    event.preventDefault(); event.stopPropagation();
    if (saving || !current) return;
    const form = event.target, data = validate(form);
    if (!data) return;
    const patch = employeePatch(current, data), feedback = form.querySelector('.form-feedback');
    if (current.employee_id === identity.employee_id) { delete patch.position; delete patch.status; }
    if (!Object.keys(patch).length) { showStatus(feedback, 'status', 'No changes to save.'); return; }
    if (changesEmployeeAccess(patch) && !confirmChange('Change access for ' + current.fname + ' ' + current.lname + ' (' + current.employee_id + ')? Position: ' + (patch.position || current.position) + '. Status: ' + (patch.status || current.status) + '. These changes affect permissions and may prevent access to EggTrack.')) return;
    saving = true;
    const button = form.querySelector('button'), id = current.employee_id;
    setBusy(button, true);
    form.querySelectorAll('input,select').forEach(field => { field.disabled = true; });
    try {
      const {user} = await api('/employees/' + encodeURIComponent(id), {method:'PATCH', body:JSON.stringify(patch)});
      if (disposed) return;
      current = user;
      for (const key of ['fname','mname','lname','contact_no','position','status']) form.elements[key].value = user[key] ?? '';
      disposeInvitation?.();
      disposeInvitation=mountEmployeeInvitations(host.querySelector('[data-employee-invitation]'),api,user,identity.employee_id);
      if (id === identity.employee_id) onSelfChanged(user);
      showStatus(feedback, 'success', 'Employee corrections saved.');
      if (!await load() && !disposed) showStatus(feedback, 'warning', 'Corrections saved. The list could not refresh. Use Try again.');
    } catch (error) { if (!disposed && !denied(error)) showStatus(feedback, 'error', error.message); }
    finally {
      saving = false; setBusy(button, false);
      form.querySelectorAll('input,select').forEach(field => { field.disabled = id === identity.employee_id && ['position','status'].includes(field.name); });
    }
  }
  void load();
  return () => { disposed = true; disposeInvitation?.(); disposeRegistrationReview?.(); records = []; current = null; listVersion++; detailVersion++; };
}

