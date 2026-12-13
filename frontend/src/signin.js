import './tokens.css';
import './components.css';
import './store.css';
import { escapeHtml as esc } from './ui.js';
import { brand, pageTitle } from './config/brand.js';
import { brandLogo, icon, loadBrandFonts } from './components.js';

// Account selection (/signin.html). Two destinations only; nobody chooses a role here.
// Customers go to the existing customer sign-in, staff to the existing staff sign-in, where
// the backend decides what each account may do.
document.body.classList.add('ui-base');
document.title = pageTitle('Sign in');
loadBrandFonts();

const option = ({ href, title, description, iconName, modifier = '' }) =>
  `<li><a class="choose-card${modifier}" href="${esc(href)}"><span class="choose-card__icon" aria-hidden="true">${icon(iconName)}</span><span><span class="choose-card__title">${esc(title)}</span><span class="choose-card__desc">${esc(description)}</span></span>${icon('arrowRight', { className: 'ui-icon choose-card__arrow' })}</a></li>`;

document.querySelector('#signin-app').innerHTML = `<main class="choose" id="main-content"><div class="choose__inner">
  ${brandLogo({ size: 'lg' })}
  <h1>Welcome to ${esc(brand.appName)}</h1>
  <p class="choose__lead">Choose how you want to continue.</p>
  <ul class="choose__options" role="list">
    ${option({ href: '/customer.html', title: 'Customer', description: 'Browse fresh eggs, place orders and manage your purchases.', iconName: 'cart' })}
    ${option({ href: '/index.html', title: 'Farm Employee', description: 'Access farm operations, inventory, sales and management tools.', iconName: 'briefcase', modifier: ' choose-card--staff' })}
  </ul>
  <a class="choose__back" href="/">${icon('arrowLeft')}Back to egg catalog</a>
</div></main>`;
