// Shared pictures: the floor pickups (as inline SVG for the page and as images for the recorder).
export const PICK = {
  ammo: {
    label: '+60 патронов', glow: 'rgba(255,210,63,.75)', color: '#ffd23f',
    svg: '<svg viewBox="0 0 80 62"><path d="M6 18 40 6l34 12v28L40 58 6 46z" fill="#59632a"/><path d="M6 18l34 12 34-12M40 30v28" fill="none" stroke="#2f3414" stroke-width="3"/><path d="M40 30 74 18v28L40 58z" fill="#000" opacity=".18"/><g fill="#ffcf3a"><rect x="13" y="29" width="5" height="13" rx="2"/><rect x="21" y="32" width="5" height="13" rx="2"/><rect x="29" y="35" width="5" height="13" rx="2"/></g></svg>'
  },
  med: {
    label: '+150 HP', glow: 'rgba(80,230,120,.8)', color: '#6dff9a',
    svg: '<svg viewBox="0 0 80 62"><rect x="27" y="4" width="26" height="12" rx="4" fill="none" stroke="#d9d9d9" stroke-width="4"/><rect x="8" y="12" width="64" height="46" rx="9" fill="#f4f4f4"/><rect x="8" y="44" width="64" height="14" rx="6" fill="#dcdcdc"/><path d="M34 21h12v10h10v12H46v10H34V43H24V31h10z" fill="#e5322d"/></svg>'
  },
  armor: {
    label: 'Броня +100', glow: 'rgba(70,150,255,.85)', color: '#7fb6ff',
    svg: '<svg viewBox="0 0 80 62"><path d="M40 3 66 12v18c0 15-11 24-26 29C25 54 14 45 14 30V12z" fill="#2369c9"/><path d="M40 9 60 16v14c0 11-8 19-20 23V9z" fill="#4f95f0"/><path d="M29 30l8 8 15-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  },
  nade: {
    label: 'Граната', glow: 'rgba(190,210,120,.8)', color: '#d4e58a',
    svg: '<svg viewBox="0 0 80 62"><ellipse cx="38" cy="39" rx="17" ry="20" fill="#4d5a2a"/><path d="M24 31h28M22 41h32M24 51h28M33 21v36M43 21v36" stroke="#2e361a" stroke-width="2.5"/><rect x="31" y="10" width="14" height="11" rx="2" fill="#7b8088"/><path d="M45 12q14 2 14 22" fill="none" stroke="#9aa0a8" stroke-width="4" stroke-linecap="round"/><circle cx="52" cy="8" r="5" fill="none" stroke="#c9ced6" stroke-width="2.5"/></svg>'
  }
};

const cache = {};
export function img(type) {
  if (!cache[type]) {
    const i = new Image();
    i.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(PICK[type].svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
    cache[type] = i;
  }
  return cache[type];
}
for (const k in PICK) img(k);
