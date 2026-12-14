// Shared layout for the customer sign-in, sign-up, profile and password-recovery screens.
// Markup only: each page keeps its own Supabase calls. This module must not import api.js,
// because recovery.js uses its own memory-only Supabase client and must not create another.
import { escapeHtml as esc } from './ui.js';
import { brand } from './config/brand.js';
import { alert, brandLogo, icon, setFieldError } from './components.js';

// ---- Signup progress ---------------------------------------------------------------------
export const SIGNUP_STEPS = ['Create account', 'Verify email', 'Complete profile', 'Start ordering'];
// current: 1-4. Completed steps show a check, the current one is marked aria-current="step".
export function signupProgress(current) {
  const items = SIGNUP_STEPS.map((label, index) => {
    const step = index + 1;
    const state = step < current ? 'done' : step === current ? 'current' : 'todo';
    const marker = state === 'done' ? icon('check') : String(step);
    const prefix = state === 'done' ? '<span class="ui-sr-only">Completed: </span>' : '';
    return `<li class="auth-steps__item is-${state}"${state === 'current' ? ' aria-current="step"' : ''}><span class="auth-steps__marker" aria-hidden="true">${marker}</span><span class="auth-steps__label">${prefix}${esc(label)}</span></li>`;
  }).join('');
  return `<ol class="auth-steps" aria-label="Account setup, step ${current} of ${SIGNUP_STEPS.length}">${items}</ol>`;
}

// Facts the customer screens can state about ordering (no marketing claims or numbers).
export const ORDERING_POINTS = [
  'Order fresh eggs by the full tray.',
  'The farm confirms every order before it is completed.',
  'No online payment. You arrange payment and pickup or delivery with the farm.',
];

// ---- Page layout -------------------------------------------------------------------------
// Two columns on desktop (brand panel + form), one column on small screens.
// body and footer are html (build them from helpers or escaped text). tagline: brand panel line
// (the staff sign-in passes its own; customer screens keep the brand tagline).
export function authLayout({ title, titleId = 'auth-title', lead = '', step = 0, back = { href: '/', label: 'Back to shop' }, points = [], body = '', footer = '', tagline = brand.tagline } = {}) {
  const pointList = points.length
    ? `<ul class="auth__points">${points.map(point => `<li>${icon('check')}<span>${esc(point)}</span></li>`).join('')}</ul>`
    : '';
  return `<main class="ui-base auth" id="main-content"><div class="auth__grid">
<aside class="auth__brand" aria-label="About ${esc(brand.name)}">${brandLogo({ size: 'lg', href: '/' })}<p class="auth__tagline">${esc(tagline)}</p>${pointList}</aside>
<section class="auth__panel" aria-labelledby="${esc(titleId)}"><div class="auth__content">
${back ? `<a class="auth__back" href="${esc(back.href)}">${icon('arrowLeft')}<span>${esc(back.label)}</span></a>` : ''}
${step ? signupProgress(step) : ''}
<div class="auth__heading"><h1 id="${esc(titleId)}" tabindex="-1">${esc(title)}</h1>${lead ? `<p class="auth__lead">${esc(lead)}</p>` : ''}</div>
${body}
${footer ? `<div class="auth__footer">${footer}</div>` : ''}
</div></section>
</div></main>`;
}

// ---- Messages ----------------------------------------------------------------------------
// kind: error | warning | success | status (the names the existing pages already use).
const tones = { error: 'danger', warning: 'warning', success: 'success' };
export const authMessage = (kind, text) => (text ? alert({ tone: tones[kind] || 'info', body: text }) : '');
// For a persistent message region (not re-rendered): the role change makes it announce.
export function showAuthMessage(host, kind, text) {
  if (!host) return;
  host.dataset.kind = kind;
  host.setAttribute('role', kind === 'error' || kind === 'warning' ? 'alert' : 'status');
  host.innerHTML = authMessage(kind, text);
}

// Friendlier wording for Supabase Auth error codes. Returns the fallback for anything else,
// so each page keeps its existing messages (for example api.js signInMessage).
export const EMAIL_NOT_VERIFIED = 'Email not verified yet — check your inbox (and spam folder) for the confirmation link, then sign in.';
export function friendlyAuthError(error, fallback) {
  switch (error?.code) {
    case 'email_not_confirmed': return EMAIL_NOT_VERIFIED;
    case 'user_banned': return 'This account is suspended. Contact the farm for help.';
    case 'user_already_exists':
    case 'email_exists': return 'An account with this email already exists. Sign in instead, or reset your password.';
    default: return fallback;
  }
}

// ---- Inline validation -------------------------------------------------------------------
// Inputs opt in with data-validate: email | password | new-password | match:<id> | name | phone.
// data-mismatch overrides the text shown when a match:<id> field differs.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function fieldProblem(input) {
  const value = input.value;
  const rule = input.dataset.validate || '';
  if (rule === 'email') return !value.trim() ? 'Enter your email address.' : EMAIL.test(value.trim()) ? '' : 'Enter a valid email address, like name@example.com.';
  if (rule === 'password') return value ? '' : 'Enter your password.';
  if (rule === 'new-password') return value.length >= 8 ? '' : value ? 'Use at least 8 characters.' : 'Choose a password with at least 8 characters.';
  if (rule.startsWith('match:')) {
    if (!value) return 'Enter the password again to confirm it.';
    const other = document.getElementById(rule.slice(6));
    return other && other.value !== value ? input.dataset.mismatch || 'The passwords do not match.' : '';
  }
  if (rule === 'name') {
    const name = value.trim();
    // eslint-disable-next-line no-control-regex
    return !name ? 'Enter your full name.' : [...name].length > 50 ? 'Use 50 characters or fewer.' : /[\u0000-\u001f\u007f]/.test(name) ? 'Remove the special characters from your name.' : '';
  }
  if (rule === 'phone') return !value ? 'Enter your mobile number.' : /^09\d{9}$/.test(value) ? '' : 'Enter an 11-digit mobile number that starts with 09, like 09171234567.';
  return '';
}
// Checks every opted-in field, shows the messages under them and focuses the first problem.
export function validateForm(form) {
  let first = null;
  for (const input of form.querySelectorAll('[data-validate]')) {
    const problem = fieldProblem(input);
    setFieldError(input, problem);
    if (problem && !first) first = input;
  }
  first?.focus();
  return !first;
}
// Inline messages from a page's own validation: messages maps input names to text. Every named
// input is updated (a missing name clears it). Returns the first invalid input, or null.
export function showFieldErrors(form, messages = {}) {
  let first = null;
  for (const input of form.querySelectorAll('input[name]')) {
    const message = messages[input.name] || '';
    setFieldError(input, message);
    if (message && !first) first = input;
  }
  return first;
}
// Editing a field clears its inline message; the form's own check runs again on submit.
export function clearFieldErrorsOnInput(form) {
  form.addEventListener('input', event => {
    if (event.target.getAttribute?.('aria-invalid') === 'true') setFieldError(event.target, '');
  });
}
// Live feedback after the first attempt: a field re-checks while it shows an error, and when it
// is left with something typed in. Installed once per container (the container is not replaced).
export function liveValidation(container) {
  if (!container || container.dataset.authValidation) return;
  container.dataset.authValidation = 'true';
  const check = input => {
    setFieldError(input, fieldProblem(input));
    // A changed password can fix (or break) its confirmation field.
    const confirm = input.form?.querySelector(`[data-validate="match:${input.id}"]`);
    if (confirm && confirm.value && confirm.getAttribute('aria-invalid') === 'true') setFieldError(confirm, fieldProblem(confirm));
  };
  container.addEventListener('input', event => {
    const input = event.target;
    if (input.dataset?.validate && input.getAttribute('aria-invalid') === 'true') check(input);
  });
  container.addEventListener('focusout', event => {
    const input = event.target;
    if (input.dataset?.validate && input.value) check(input);
  });
}
