// Line icons for the viewing controls. Markup asks for one with
// <i data-icon="name"></i>; every icon shares the same 24px grid and stroke.
const PATHS = {
  broadcast: '<rect x="2.5" y="7" width="13" height="10.5" rx="2"/><path d="m15.5 11 6-3v8.5l-6-3M6 4.2h6"/>',
  follow: '<circle cx="12" cy="12" r="3"/><path d="M3.5 8V4.5H7M17 4.5h3.5V8M20.5 16v3.5H17M7 19.5H3.5V16"/>',
  tactical: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M12 5v14"/><circle cx="12" cy="12" r="2.6"/>',
  free: '<path d="M12 3v18M3 12h18M9.4 5.6 12 3l2.6 2.6M9.4 18.4 12 21l2.6-2.6M5.6 9.4 3 12l2.6 2.6M18.4 9.4 21 12l-2.6 2.6"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="on" d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8"/><path class="off" d="m15.5 9.5 5 5m0-5-5 5"/>',
  crowd: '<circle cx="12" cy="8" r="2.6"/><path d="M7 19v-2a5 5 0 0 1 10 0v2"/><circle cx="5" cy="10" r="1.8"/><circle cx="19" cy="10" r="1.8"/><path d="M2.4 17.5a3 3 0 0 1 2.7-3M21.6 17.5a3 3 0 0 0-2.7-3"/><path class="off" d="M4 3.5 20.5 20"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/><path class="off" d="M4 3.5 20.5 20"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M6.5 12h4M13 12h4.5M6.5 15.5h7M16 15.5h1.5"/><path class="off" d="M4 3.5 20.5 20"/>',
  cards: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10.5" r="1.9"/><path d="M5.6 16a3 3 0 0 1 5.8 0M14.5 10h3.5M14.5 13.5h3.5"/><path class="off" d="M4 3.5 20.5 20"/>',
  settings: '<path d="M4 7h9M17.5 7H20M4 12h2.5M11 12h9M4 17h9M17.5 17H20"/><circle cx="15.2" cy="7" r="2.2"/><circle cx="8.8" cy="12" r="2.2"/><circle cx="15.2" cy="17" r="2.2"/>',
  expand: '<path d="M14.5 3.5h6v6M20.5 3.5 14 10M9.5 20.5h-6v-6M3.5 20.5 10 14"/>',
  shrink: '<path d="M20 10h-6V4M14 10l6.5-6.5M4 14h6v6M10 14l-6.5 6.5"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="3.4"/>',
  play: '<path d="M7.5 5 19 12 7.5 19z" fill="currentColor"/>',
  reset: '<path d="M5 5v5h5"/><path d="M5.4 10a7.5 7.5 0 1 1-.6 4.6"/>',
};
export const iconNames = Object.keys(PATHS);
export const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;

export function fillIcons(root = document) {
  for (const slot of root.querySelectorAll('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);
}
