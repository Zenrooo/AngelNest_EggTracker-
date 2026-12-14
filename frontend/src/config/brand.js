// Business identity: the ONLY place these strings live. Import `brand` instead of typing names.
//
// Internal / academic name of the business: Golden Nest Poultry Farm (ITCC coursework).
// It is intentionally not exported or shown anywhere in the interface; customers and staff
// see the trading name below.
//
// Contact, address and social fields stay empty until real details are provided.
// Components render nothing for an empty field, so never fill these with placeholders.
export const brand = Object.freeze({
  appName: 'EggTrack',
  name: 'AngelNest Eggs',
  tagline: 'Farm-fresh eggs, ready for your table.',
  // Vite serves frontend/public at the site root, so this file lives at
  // frontend/public/brand/angelnest-logo.png. A text wordmark is shown until it exists.
  logo: '/brand/angelnest-logo.png',
  logoAlt: 'AngelNest Eggs',
  contact: Object.freeze({ phone: '', email: '', address: '' }),
  social: Object.freeze({ facebook: '', instagram: '' }),
});

// "Page | AngelNest Eggs" style document titles.
export const pageTitle = (page = '') => (page ? `${page} | ${brand.name}` : `${brand.name} | ${brand.appName}`);
