// Simge dili: Uluslararası İşaret Sancakları (gerçek anlamlarıyla) ve birkaç çizgi simge.
const Y = '#FFC629', B = '#1C4E9E', Rr = '#DD3A2E', W = '#FFFFFF', K = '#2A1E45';
const F = {
  B: `<path d="M0 0H30L22 15L30 30H0Z" fill="${Rr}"/>`,                                                  // tehlikeli yük
  G: [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${i * 5}" width="5.1" height="30" fill="${i % 2 ? B : Y}"/>`).join(''),   // kılavuz istiyorum
  H: `<rect width="15" height="30" fill="${W}"/><rect x="15" width="15" height="30" fill="${Rr}"/>`,      // kılavuz gemide
  P: `<rect width="30" height="30" fill="${B}"/><rect x="9" y="9" width="12" height="12" fill="${W}"/>`,  // kalkıyorum
  Q: `<rect width="30" height="30" fill="${Y}"/>`,                                                         // giriş izni istiyorum
  L: `<rect width="30" height="30" fill="${Y}"/><rect x="15" width="15" height="15" fill="${K}"/><rect y="15" width="15" height="15" fill="${K}"/>`, // dur
  U: `<rect width="30" height="30" fill="${W}"/><rect width="15" height="15" fill="${Rr}"/><rect x="15" y="15" width="15" height="15" fill="${Rr}"/>`, // tehlikeye gidiyorsun
  K: `<rect width="15" height="30" fill="${Y}"/><rect x="15" width="15" height="30" fill="${B}"/>`,       // haberleşmek istiyorum
  C: `<rect width="30" height="30" fill="${B}"/><rect y="6" width="30" height="18" fill="${W}"/><rect y="12" width="30" height="6" fill="${Rr}"/>`, // evet
  D: `<rect width="30" height="30" fill="${Y}"/><rect y="7.5" width="30" height="15" fill="${B}"/>`,      // güç manevra
  W: `<rect width="30" height="30" fill="${B}"/><rect x="5" y="5" width="20" height="20" fill="${W}"/><rect x="10" y="10" width="10" height="10" fill="${Rr}"/>`, // yardım
  O: `<path d="M0 0H30L0 30Z" fill="${Y}"/><path d="M30 0V30H0Z" fill="${Rr}"/>`,
};
export const flag = (k, cls = 'flag') => `<svg class="${cls}" viewBox="-1.5 -1.5 33 33" aria-hidden="true">${F[k] || F.C}<path d="${k === 'B' ? 'M0 0H30L22 15L30 30H0Z' : 'M0 0H30V30H0Z'}" fill="none" stroke="#2A1E45" stroke-width="2" stroke-linejoin="round"/></svg>`;
const P = {
  build: '<path d="M4 28V11L20 4v24M4 11h24M20 4l8 7M24 11v8m-2.5 0h5v4h-5zM1.5 28h21"/>', lines: '<path d="M5 4h16l6 6v18H5zM21 4v6h6M10 16h12M10 21h7"/>', book: '<path d="M5 27V17h5v10M13.500 27V10h5v17M22 27V5h5v22M3 27.500h26"/>',
  gear: '<circle cx="16" cy="16" r="5"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5M6.800 6.800l3.500 3.500M21.700 21.700l3.500 3.500M6.800 25.200l3.500-3.500M21.700 10.300l3.500-3.500"/>', cam: '<path d="M4 10h6l2.500-4h7L22 10h6v16H4z"/><circle cx="16" cy="17.500" r="5"/>',
  pause: '<path d="M11 7v18M21 7v18" stroke-width="4"/>', bolt: '<path d="M18 3L7 18h8l-2 11L25 13h-8z"/>', x: '<path d="M7 7l18 18M25 7L7 25" stroke-width="3"/>', rot: '<path d="M25 11A10.500 10.500 0 1 0 26.500 18M26 4v8h-8"/>', left: '<path d="M20 6L10 16l10 10" stroke-width="3"/>', right: '<path d="M12 6l10 10-10 10" stroke-width="3"/>',
  sun: '<circle cx="16" cy="16" r="6"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M7 7l2.500 2.500M22.500 22.500L25 25M7 25l2.500-2.500M22.500 9.500L25 7"/>', moon: '<path d="M25 19.500A11 11 0 1 1 13 6a9 9 0 0 0 12 13.500z"/>', rain: '<path d="M9 18a6 6 0 1 1 1.500-11.800A7.500 7.500 0 0 1 24.500 9 4.700 4.700 0 0 1 24 18zM10 23l-1.500 5M16.500 23L15 28M23 23l-1.500 5"/>', fog: '<path d="M4 9h18M9 15h19M4 21h20M11 27h13"/>', storm: '<path d="M9 17a6 6 0 1 1 1.500-11.800A7.500 7.500 0 0 1 24.500 8 4.700 4.700 0 0 1 24 17M17 14l-5 8h6l-4 8"/>',
  lock: '<path d="M8 14h16v13H8zM11 14v-4a5 5 0 0 1 10 0v4"/>', star: '<path d="M16 4l3.700 8 8.300 1-6.200 5.800 1.700 8.700L16 23l-7.500 4.500 1.700-8.700L4 13l8.300-1z"/>',
};
export const ico = (k, cls = '') => `<svg class="${cls}" viewBox="0 0 32 32" fill="${k === 'star' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${P[k].replace(/(\d)\.(\d)00/g, '$1.$2')}</svg>`;
export const stars = (n) => `<span class="st" aria-label="${n}/3">${[0, 1, 2].map((i) => `<span style="color:${i < n ? '#FFC629' : 'rgba(42,30,69,.2)'}">${ico('star')}</span>`).join('')}</span>`;
export const ring = (k, bad) => { const c = 2 * Math.PI * 8; return `<svg class="rg" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8" fill="none" stroke="rgba(42,30,69,.18)" stroke-width="5"/><circle cx="11" cy="11" r="8" fill="none" stroke="${bad ? '#DD3A2E' : k > .7 ? '#F0781E' : '#37A85A'}" stroke-width="5" stroke-dasharray="${Math.max(0, Math.min(1, 1 - k)) * c} ${c}"/></svg>`; };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

export const coin = '<svg class="coin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.300" fill="#F0A018" stroke="#2A1E45" stroke-width="2.400"/><circle cx="12" cy="11" r="7.400" fill="#FFD24E"/><path d="M12 6.500v9M9.300 9h5.400M7.800 12.300c.6 2.300 2.200 3.400 4.200 3.400s3.600-1.100 4.200-3.400" fill="none" stroke="#8A4B00" stroke-width="1.800" stroke-linecap="round"/></svg>'.replace(/(\d)\.(\d)00/g, '$1.$2');
