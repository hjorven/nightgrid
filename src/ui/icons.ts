// Line icons, 1.5 px stroke, 44 x 44 viewBox (03-design.md 3.9). Fill accents only in --light.
const S = (body: string, cls = 'ico'): string =>
  `<svg class="${cls}" viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const COIN = `<svg class="coin" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width=".8" stroke-dasharray="1 1.2"/><path d="M6.5 7h7M10 7v7" stroke="currentColor" stroke-width="1.6"/></svg>`;
export const SEAL = `<svg class="coin" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l2 2.2 2.9-.6.6 2.9 2.2 2-2.2 2-.6 2.9-2.9-.6-2 2.2-2-2.2-2.9.6-.6-2.9L1.3 10l2.2-2 .6-2.9 2.9.6z" fill="none" stroke="#f5b04a" stroke-width="1.2"/><circle cx="10" cy="10" r="3" fill="#f5b04a"/></svg>`;

export const ICON_GEN: string[] = [
  S('<path d="M22 22v16M17 38h10"/><path d="M22 22l-9-6M22 22l6-9M22 22l9 6M22 22l-6 9"/>'),
  S('<circle cx="18" cy="24" r="10"/><path d="M18 14v20M8 24h20M11 17l14 14M25 17L11 31"/><path d="M30 12h8v12h-8z"/><path d="M4 38h36" stroke-dasharray="3 3"/>'),
  S('<rect x="8" y="20" width="22" height="14" rx="2"/><path d="M30 26h6M14 20v-6h6v6M28 20V8"/><path d="M27 6c2-2 4-1 5-3" stroke-dasharray="2 2"/>'),
  S('<path d="M6 14h32v8H6z"/><path d="M6 22c4 6 28 6 32 0"/><path d="M8 32c4 2 8-2 12 0s8 2 12 0" stroke-dasharray="3 2"/>'),
  S('<rect x="8" y="20" width="26" height="16"/><path d="M14 20V8h4v12M24 20v-8h4v8"/><path d="M19 30c0-3 3-4 3-7 1 3 3 4 3 7a3 3 0 0 1-6 0z" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M6 30l8-14h24l-8 14z"/><path d="M14 16l-4 14M22 16l-4 14M30 16l-4 14M8 23h26"/><circle cx="34" cy="8" r="3" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M12 18v20M22 14v24M32 18v20"/><path d="M12 18l-5-4M12 18l6-2M12 18l0 6M22 14l-5-4M22 14l6-2M22 14v6M32 18l-5-4M32 18l6-2M32 18v6"/>'),
  S('<path d="M4 26h36"/><path d="M8 26V16h28v10"/><path d="M12 16v-4M20 16v-4M28 16v-4"/><path d="M4 34c4-3 8 3 12 0s8 3 12 0 8 3 12 0" stroke-dasharray="3 2"/>'),
];

export const ICON_CON: string[] = [
  S('<path d="M22 8a8 8 0 0 1 5 14v5h-10v-5a8 8 0 0 1 5-14z"/><path d="M18 31h8M19 35h6"/><circle cx="22" cy="16" r="2.5" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M8 22l14-12 14 12"/><path d="M12 20v16h20V20"/><rect x="18" y="26" width="8" height="6" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M4 24l10-8 10 8"/><path d="M6 22v14h16V22"/><path d="M26 36V20h12v16"/><path d="M26 20l6-6 6 6"/><rect x="11" y="27" width="5" height="4" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M20 36V14l2-6 2 6v22"/><path d="M6 36V26l5-4 5 4v10M28 36V26l5-4 5 4v10"/><rect x="9" y="29" width="3" height="3" fill="#f5b04a" stroke="none"/><rect x="31" y="29" width="3" height="3" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M4 36V20l8 5v-5l8 5v-5l8 5V10h6v26z"/><rect x="10" y="29" width="4" height="3" fill="#f5b04a" stroke="none"/><rect x="20" y="29" width="4" height="3" fill="#f5b04a" stroke="none"/>'),
  S('<ellipse cx="22" cy="26" rx="17" ry="11"/><path d="M14 30v-8h5v8M23 30V18h6v12"/><rect x="24" y="21" width="2" height="2" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M4 30h36M4 34h36"/><path d="M8 30v4M14 30v4M20 30v4M26 30v4M32 30v4"/><rect x="10" y="18" width="24" height="10" rx="2"/><rect x="14" y="21" width="4" height="3" fill="#f5b04a" stroke="none"/><rect x="22" y="21" width="4" height="3" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M6 36V18h6v18M14 36V10h8v26M24 36V16h6v20M32 36V22h6v14"/><rect x="16" y="14" width="2" height="2" fill="#f5b04a" stroke="none"/><rect x="16" y="20" width="2" height="2" fill="#f5b04a" stroke="none"/><rect x="26" y="20" width="2" height="2" fill="#f5b04a" stroke="none"/>'),
  S('<rect x="6" y="6" width="14" height="14"/><rect x="24" y="6" width="14" height="14"/><rect x="6" y="24" width="14" height="14"/><rect x="24" y="24" width="14" height="14" stroke-dasharray="2 2"/><circle cx="22" cy="22" r="3" fill="#f5b04a" stroke="none"/>'),
];

export const ICON_STO: string[] = [
  S('<rect x="8" y="12" width="28" height="22" rx="2"/><path d="M16 12V8h12v4"/><rect x="12" y="24" width="20" height="6" fill="#f5b04a" stroke="none"/>'),
  S('<path d="M4 34l12-20 8 10 6-6 10 16z"/><path d="M8 34c4-2 8-2 12 0" /><path d="M22 20h10" stroke-dasharray="2 2"/>'),
  S('<circle cx="14" cy="24" r="9"/><circle cx="30" cy="24" r="9"/><path d="M14 33v5M30 33v5M8 38h28"/><path d="M10 26h8" stroke="#f5b04a"/>'),
];

export const ICON = {
  menu: S('<path d="M10 14h24M10 22h24M10 30h24"/>', 'ico sm'),
  close: S('<path d="M12 12l20 20M32 12L12 32"/>', 'ico sm'),
  crank: S('<circle cx="22" cy="22" r="6"/><path d="M22 22l12-10"/><circle cx="34" cy="12" r="3" fill="#f5b04a" stroke="none"/><path d="M10 34a16 16 0 0 1 0-24" stroke-dasharray="3 3"/>'),
  line: S('<path d="M8 36V10M36 36V10M4 14h8M32 14h8"/><path d="M8 14c8 8 20 8 28 0"/>'),
  sub: S('<rect x="10" y="10" width="24" height="24"/><path d="M10 10l24 24M34 10L10 34"/>'),
  crew: S('<circle cx="16" cy="14" r="4"/><path d="M8 32c0-6 4-10 8-10s8 4 8 10"/><path d="M28 20l8 8M30 30l6-6"/>'),
  control: S('<rect x="6" y="10" width="32" height="20" rx="2"/><path d="M10 24l6-6 6 4 8-8"/><path d="M16 34h12"/>'),
  stats: S('<path d="M8 36V8M8 36h30"/><path d="M12 30l8-10 6 6 10-14"/>'),
  dike: S('<path d="M4 30h14l6-10h16"/><path d="M4 36c4-2 8 2 12 0" stroke-dasharray="3 2"/>'),
  cool: S('<path d="M22 6v32M8 14l28 16M36 14L8 30"/>'),
  pass: S('<path d="M4 36l10-20 8 10 8-14 10 24"/><path d="M14 22h16" stroke="#f5b04a"/>'),
  star: (on: boolean): string => `<svg class="star" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.8l2.4 5.2 5.7.6-4.3 3.8 1.2 5.6L10 14.1 5 17l1.2-5.6L1.9 7.6l5.7-.6z" fill="${on ? '#f5b04a' : 'none'}" stroke="#f5b04a" stroke-width="1.2"/></svg>`,
  check: '<svg class="sym" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  tri: '<svg class="sym" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l6.5 12h-13z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 6.5v3.5M8 11.6v1" stroke="currentColor" stroke-width="1.6"/></svg>',
  bolt: '<svg class="sym" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 1L3 9h4.5L6 15l7-8.5H8.5z" fill="currentColor"/></svg>',
  up: '<svg class="sym" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  hand: '<svg viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="#ffe6b0" stroke-width="1.6"><path d="M18 26V12a3 3 0 0 1 6 0v10l8 2c3 1 4 3 3 6l-2 8H20l-6-8c-2-3 1-5 4-4z"/></svg>',
};
