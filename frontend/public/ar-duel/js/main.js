import { createVision } from './vision.js?v=2';
import { createRecorder, drawScene } from './recorder.js?v=2';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const U = Object.assign({
  mp: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21',
  poseModel: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  tf: 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js',
  coco: 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js',
  peer: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js',
  three: 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js'
}, window.AR_LIBS || {});
const MAXHP = 500, PFX = 'arduel-x7-';
const WPN = {
  ak: { name: 'АК-47', dmg: { head: 108, body: 36, limb: 24 }, rate: 100, auto: true, mag: 30, res: 90, reload: 2400, spread: 26, zoom: 1.6, crate: 60 },
  pistol: { name: 'Пистолет', dmg: { head: 84, body: 28, limb: 18 }, rate: 140, auto: false, mag: 15, res: 45, reload: 1500, spread: 16, zoom: 1.3, crate: 30 }
};
const ICON = {
  ak: '<svg viewBox="0 0 64 24"><path d="M2 9h10l2-2h22l1-2h3l1 2h12v2h9v3H50l-2 2h-4l-6 8-4-1 3-6h-6l-3 7h-5l2-8H14l-4 4H3l3-6H2z" fill="#fff"/></svg>',
  pistol: '<svg viewBox="0 0 40 28"><path d="M3 4h33v7H24l-1 3h-5l-3 11H7l3-14H3z" fill="#fff"/></svg>'
};

const cam = $('cam'), fx = $('fx');
const S = { mode: null, state: 'menu', hp: MAXHP, w: 'ak', ammo: null, kills: 0, deaths: 0, ehp: MAXHP, aim: false, reloading: false, switching: false, dead: false, shield: 0, t0: 0, dur: 180, shots: 0, hits: 0, lastShot: 0 };
let peer = null, conn = null, isHost = false, myReady = false, oppReady = false, sound = true, busy = false, loops = false, zones = false;
let timers = [], fireTimer = null, fireHeld = false, kick = 0, flashUntil = 0, shakeUntil = 0, nextCrate = 0, gunY = null, lastLeft = -1, lastSeen = 0, lastHit = null, blockToast = 0;
let hurtT = -1e9, hmT = -1e9, hmHead = false, bannerT = -1e9, bannerText = '', ovRec = null, lightT = 0, prevDir = null;
const dmgList = [], crates = [];
const V = createVision(cam, U);
const R = createRecorder();
let vm = null, vmTried = false;

/* ---------- small helpers ---------- */
const loadJS = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src)); document.head.appendChild(s); });
const peerLib = loadJS(U.peer); peerLib.catch(() => {});
const setSt = t => { $('st').textContent = t; };
function showScreen(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); }
function showOv(html, dark, rec) { const o = $('ov'); o.innerHTML = html; o.className = 'on' + (dark ? ' dark' : ''); ovRec = rec || null; }
function hideOv() { $('ov').className = ''; $('ov').innerHTML = ''; ovRec = null; }
let toastT = 0;
function toast(t, ms = 2200) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms); }
function retrig(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function banner(t) { const b = $('ban'); b.textContent = t; retrig(b, 'show'); bannerT = performance.now(); bannerText = t; }
function clearTimers() { timers.forEach(clearInterval); timers = []; stopFire(); }
const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
const every = (fn, ms) => { const id = setInterval(fn, ms); timers.push(id); return id; };
const mmss = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const other = w => (w === 'ak' ? 'pistol' : 'ak');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- sound (synthesized, also fed to the recorder) ---------- */
let ac = null, noise = null, out = null, recDest = null;
function initAudio() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      noise = ac.createBuffer(1, ac.sampleRate * 0.4, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      out = ac.createGain(); out.connect(ac.destination);
      try { recDest = ac.createMediaStreamDestination(); out.connect(recDest); } catch (e) { recDest = null; }
    }
    ac.resume();
  } catch (e) {}
}
function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
function tone(f1, f2, dur, type = 'sine', vol = 0.2, delay = 0) {
  if (!ac || !sound) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  env(g, t, 0.005, vol, dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function burst(c1, c2, dur, vol, delay = 0, type = 'lowpass') {
  if (!ac || !sound) return; const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = type; f.frequency.setValueAtTime(c1, t); f.frequency.exponentialRampToValueAtTime(c2, t + dur);
  env(g, t, 0.003, vol, dur); s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + dur + 0.05);
}
const sfx = {
  shot(w) {
    if (w === 'pistol') { burst(5200, 600, 0.11, 0.8); tone(260, 70, 0.09, 'sine', 0.45); burst(2500, 800, 0.05, 0.2, 0.02, 'bandpass'); }
    else { burst(3400, 260, 0.2, 0.95); tone(130, 40, 0.14, 'sine', 0.6); burst(900, 200, 0.25, 0.25, 0.03); }
  },
  empty() { tone(1100, 900, 0.03, 'square', 0.12); },
  hit() { tone(1500, 1400, 0.05, 'square', 0.12); },
  head() { tone(1900, 1800, 0.07, 'square', 0.16); tone(2600, 2500, 0.06, 'square', 0.08, 0.01); },
  hurt() { tone(170, 55, 0.28, 'sawtooth', 0.28); burst(900, 120, 0.22, 0.5); },
  reload(ms, empty) {
    const s = ms / 1000;
    tone(700, 600, 0.04, 'square', 0.12, s * 0.2); burst(2000, 800, 0.05, 0.25, s * 0.22, 'bandpass');
    tone(500, 420, 0.05, 'square', 0.14, s * 0.62); burst(2600, 900, 0.06, 0.3, s * 0.66, 'bandpass');
    if (empty) { tone(900, 800, 0.04, 'square', 0.14, s * 0.78); burst(3000, 1200, 0.07, 0.3, s * 0.84, 'bandpass'); }
  },
  swap() { burst(1800, 600, 0.08, 0.2, 0, 'bandpass'); burst(2400, 900, 0.06, 0.22, 0.28, 'bandpass'); },
  pick() { tone(660, 660, 0.08, 'triangle', 0.25); tone(990, 990, 0.12, 'triangle', 0.25, 0.09); },
  beep(hi) { tone(hi ? 1320 : 880, hi ? 1320 : 880, hi ? 0.35 : 0.12, 'triangle', 0.25); },
  kill() { tone(520, 520, 0.1, 'triangle', 0.3); tone(780, 780, 0.1, 'triangle', 0.3, 0.11); tone(1040, 1040, 0.22, 'triangle', 0.3, 0.22); }
};
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

/* ---------- device: camera, orientation, wake lock ---------- */
async function startCam() {
  if (cam.srcObject) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('nocam'), { name: 'NoCam' });
  const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  cam.srcObject = st;
  try { await cam.play(); } catch (e) {}
  if (cam.readyState < 2) await new Promise(r => cam.addEventListener('loadeddata', r, { once: true }));
}
function camErr(e) {
  if (!window.isSecureContext) return 'Камера работает только по https-ссылке. Открой игру через https.';
  if (e && e.name === 'NotAllowedError') return 'Нужен доступ к камере: разреши его в настройках браузера и обнови страницу.';
  if (e && e.name === 'NoCam') return 'Этот браузер не даёт доступ к камере. Открой в Chrome или Safari.';
  return 'Камера недоступна' + (e && e.name ? ' (' + e.name + ')' : '');
}
let ori = null, oriOK = false, oriBound = false;
function startOri() {
  const bind = () => { if (oriBound) return; oriBound = true; addEventListener('deviceorientation', e => { if (e.alpha == null) return; ori = e; oriOK = true; }); };
  try {
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      return DeviceOrientationEvent.requestPermission().then(p => { if (p === 'granted') bind(); }).catch(() => {});
    }
  } catch (e) {}
  bind(); return Promise.resolve();
}
function camDir() {
  if (!ori) return null; const d = Math.PI / 180;
  const a = ori.alpha * d, b = ori.beta * d, g = (ori.gamma || 0) * d;
  const cX = Math.cos(b), sX = Math.sin(b), cY = Math.cos(g), sY = Math.sin(g), cZ = Math.cos(a), sZ = Math.sin(a);
  const x = -(cY * sZ * sX + cZ * sY), y = -(sZ * sY - cZ * cY * sX), z = -cX * cY;
  return { yaw: Math.atan2(x, y) / d, pitch: Math.asin(Math.max(-1, Math.min(1, z))) / d };
}
let lock = null;
async function wake() { try { if (navigator.wakeLock && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.state !== 'menu') wake(); });

/* ---------- 3D gun ---------- */
async function initGun() {
  if (vmTried) return; vmTried = true;
  try {
    const { createViewmodel } = await import('./weapons.js?v=2');
    vm = await createViewmodel($('gunCanvas'), U.three);
    vm.setVisible(false);
  } catch (e) { console.warn('3D gun unavailable', e); vm = null; document.body.classList.add('svggun'); }
}

/* ---------- aiming maths ---------- */
const zoomNow = () => (S.aim ? WPN[S.w].zoom : 1);
function vScale() { const vw = cam.videoWidth || 1280, vh = cam.videoHeight || 720; return Math.max(innerWidth / vw, innerHeight / vh) * zoomNow(); }
function probe(ox, oy) {
  const vw = cam.videoWidth, vh = cam.videoHeight; if (!vw) return null;
  const s = vScale();
  return V.probe(vw / 2 + ox / s, vh / 2 + oy / s);
}

/* ---------- HUD ---------- */
function updHud() {
  const A = S.ammo ? S.ammo[S.w] : { mag: 30, res: 90 }, W = WPN[S.w];
  $('hpn').textContent = S.hp; $('hpf').style.height = (S.hp / MAXHP * 100) + '%';
  $('hpw').classList.toggle('crit', S.hp <= 150);
  $('low').style.opacity = S.state === 'play' && S.hp <= 150 && !S.dead ? (1 - S.hp / 150) * 0.7 + 0.3 : 0;
  $('amn').textContent = A.mag; $('ams').textContent = '/ ' + A.res; $('amf').style.height = (A.mag / W.mag * 100) + '%';
  $('wname').textContent = W.name; $('wpn').innerHTML = ICON[other(S.w)];
  $('lowam').classList.toggle('on', A.mag <= Math.ceil(W.mag / 4) && !S.reloading);
  $('ehpn').textContent = S.ehp; $('ehp').style.width = (S.ehp / MAXHP * 100) + '%';
  $('elab').textContent = S.mode === 'solo' ? 'Цель' : 'Соперник';
  $('sk').textContent = S.kills; $('sd').textContent = S.deaths;
}
let hintNow = '';
function setHint(t) { if (t === hintNow) return; hintNow = t; const h = $('hint'); if (t) h.textContent = t; h.classList.toggle('on', !!t); }
function dmgNum(d, head, ox, oy) {
  const x = innerWidth / 2 + ox + (Math.random() * 40 - 20), y = innerHeight / 2 + oy - 34;
  const el = document.createElement('div'); el.className = 'dn' + (head ? ' hd' : ''); el.textContent = d;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  fx.appendChild(el); el.addEventListener('animationend', () => el.remove());
  dmgList.push({ x, y, v: d, head, t0: performance.now() });
  if (dmgList.length > 20) dmgList.shift();
}
function applyAim() {
  document.documentElement.style.setProperty('--z', zoomNow());
  $('aimb').classList.toggle('on', S.aim); document.body.classList.toggle('aiming', S.aim);
  if (vm) vm.setAim(S.aim);
}

/* ---------- shooting, reloading, switching ---------- */
function fireOnce() {
  if (S.state !== 'play' || S.dead || S.reloading || S.switching) return;
  const W = WPN[S.w], A = S.ammo[S.w], now = performance.now();
  if (now - S.lastShot < W.rate - 8) return;
  if (A.mag <= 0) {
    sfx.empty();
    if (A.res > 0) reload();
    else {
      const o = other(S.w), B = S.ammo[o];
      toast(B.mag + B.res > 0 ? `Пусто. Переключись на ${o === 'pistol' ? 'пистолет' : 'автомат'}` : 'Нет патронов — ищи ящик на полу');
      stopFire();
    }
    return;
  }
  A.mag--; S.shots++; S.lastShot = now;
  sfx.shot(S.w); flashUntil = now + 55; kick = 1;
  if (vm) vm.fire(A.mag === 0);
  const sp = S.aim ? 0 : W.spread, ox = (Math.random() * 2 - 1) * sp, oy = (Math.random() * 2 - 1) * sp;
  const r = probe(ox, oy);
  if (r && !r.opp) {
    if (now - blockToast > 2500) { blockToast = now; toast('Это не соперник — урон не засчитан', 1500); }
  } else if (r) {
    const d = Math.max(1, Math.round(W.dmg[r.zone] * r.p.k));
    S.hits++; dmgNum(d, r.zone === 'head', ox, oy);
    const hm = $('hm'); hm.classList.toggle('hd', r.zone === 'head'); retrig(hm, 'show'); hmT = now; hmHead = r.zone === 'head';
    r.zone === 'head' ? sfx.head() : sfx.hit();
    lastHit = { z: r.zone, w: S.w };
    if (S.mode === 'solo') {
      S.ehp = Math.max(0, S.ehp - d);
      if (S.ehp <= 0) { S.kills++; banner(r.zone === 'head' ? 'ХЕДШОТ! ЦЕЛЬ УНИЧТОЖЕНА' : 'ЦЕЛЬ УНИЧТОЖЕНА'); sfx.kill(); S.ehp = MAXHP; }
    } else send({ t: 'hit', d, z: r.zone, w: S.w });
  }
  if (A.mag === 0 && A.res > 0) later(reload, 250);
  updHud();
}
function startFire() {
  fireHeld = true; $('fire').classList.add('hold');
  if (WPN[S.w].auto) { if (fireTimer) return; fireOnce(); fireTimer = setInterval(fireOnce, WPN.ak.rate); }
  else fireOnce();
}
function stopFire() { fireHeld = false; clearInterval(fireTimer); fireTimer = null; $('fire').classList.remove('hold'); }
function reload() {
  const W = WPN[S.w], A = S.ammo[S.w];
  if (S.reloading || S.switching || A.mag >= W.mag || S.dead || S.state !== 'play') return;
  if (A.res <= 0) { toast('Запасных патронов нет — ищи ящик на полу'); return; }
  const empty = A.mag === 0, w = S.w;
  S.reloading = true; S.aim = false; applyAim();
  sfx.reload(W.reload, empty); retrig($('reload'), 'go'); if (vm) vm.reload(W.reload, empty); updHud();
  later(() => { const B = S.ammo[w]; const n = Math.min(W.mag - B.mag, B.res); B.mag += n; B.res -= n; S.reloading = false; updHud(); }, W.reload);
}
function switchWeapon(to) {
  to = to || other(S.w);
  if (to === S.w || S.switching || S.reloading || S.dead || S.state !== 'play') return;
  stopFire(); S.switching = true; S.aim = false; applyAim();
  sfx.swap(); if (vm) vm.setWeapon(to);
  later(() => { S.w = to; applyAim(); updHud(); }, 260);
  later(() => { S.switching = false; }, 520);
}

/* ---------- ammo crates ---------- */
const CRATE = '<svg viewBox="0 0 80 62"><path d="M6 18 40 6l34 12v28L40 58 6 46z" fill="#59632a"/><path d="M6 18l34 12 34-12M40 30v28" fill="none" stroke="#2f3414" stroke-width="3"/><path d="M40 30 74 18v28L40 58z" fill="#000" opacity=".18"/><g fill="#ffcf3a"><rect x="13" y="29" width="5" height="13" rx="2"/><rect x="21" y="32" width="5" height="13" rx="2"/><rect x="29" y="35" width="5" height="13" rx="2"/></g></svg><b>+60 патронов</b>';
function spawnCrate() {
  const el = document.createElement('button'); el.className = 'crate'; el.innerHTML = CRATE; el.setAttribute('aria-label', 'Подобрать патроны');
  const c = { el }; const d = camDir();
  if (d && oriOK) { c.yaw = d.yaw + (Math.random() < 0.5 ? -1 : 1) * (35 + Math.random() * 70); c.pitch = -38 - Math.random() * 18; }
  else { c.fixed = true; c.x = 0.22 + Math.random() * 0.56; c.y = 0.42 + Math.random() * 0.1; }
  el.addEventListener('pointerdown', e => { e.stopPropagation(); pick(c); });
  fx.appendChild(el); crates.push(c);
  toast(c.fixed ? 'Появились патроны — нажми на ящик' : 'На полу появились патроны — найди ящик');
}
function pick(c) {
  if (S.state !== 'play' || S.dead) return;
  const i = crates.indexOf(c); if (i < 0) return; crates.splice(i, 1); c.el.remove();
  S.ammo.ak.res += WPN.ak.crate; S.ammo.pistol.res += WPN.pistol.crate;
  sfx.pick(); toast(`+${WPN.ak.crate} к автомату, +${WPN.pistol.crate} к пистолету`, 1500); nextCrate = performance.now() + 6000;
  if (S.ammo[S.w].mag === 0) reload(); updHud();
}
function clearCrates() { crates.forEach(c => c.el.remove()); crates.length = 0; $('arrow').style.display = 'none'; }
function placeCrates(W, H) {
  const d = camDir(), vf = 62 / zoomNow(), hf = vf * W / H; let off = null;
  for (const c of crates) {
    let x, y;
    if (c.fixed || !d) { x = (c.x ?? 0.5) * W; y = (c.y ?? 0.65) * H; }
    else { const dy = ((c.yaw - d.yaw + 540) % 360) - 180; x = W / 2 + dy / hf * W; y = H / 2 - (c.pitch - d.pitch) / vf * H; }
    const visible = x > -50 && x < W + 50 && y > -50 && y < H + 50;
    c.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; c.el.style.display = visible ? '' : 'none';
    c.sx = x; c.sy = y; c.vis = visible;
    if (!visible) off = { x, y };
  }
  const ar = $('arrow');
  if (off && S.state === 'play') {
    const ang = Math.atan2(off.y - H / 2, off.x - W / 2), rx = W / 2 - 60, ry = H / 2 - 150;
    ar.style.display = 'block';
    ar.style.transform = `translate(${W / 2 + Math.cos(ang) * rx}px,${H / 2 + Math.sin(ang) * ry}px) translate(-50%,-50%)`;
    ar.firstChild.style.transform = `rotate(${ang}rad)`;
  } else ar.style.display = 'none';
}

/* ---------- damage taken, death ---------- */
const ZN = { head: 'в голову', body: 'в корпус', limb: 'в руку или ногу' };
function takeHit(d, zone, w) {
  if (S.state !== 'play' || S.dead || performance.now() < S.shield) return false;
  S.hp = Math.max(0, S.hp - d); retrig($('vig'), 'show'); hurtT = performance.now(); sfx.hurt(); buzz(zone === 'head' ? [80, 40, 80] : 60); shakeUntil = performance.now() + 250;
  if (S.hp <= 0) die(zone, w);
  updHud(); return true;
}
function die(zone, w) {
  S.dead = true; S.deaths++; stopFire(); S.aim = false; applyAim();
  const how = (ZN[zone] || '') + (WPN[w] ? ' · ' + WPN[w].name : '');
  let n = 5;
  const msg = () => showOv(`<div class="big red">Тебя подстрелили</div><p class="lab">${esc(how)}</p><div class="cnt r">${n}</div><p class="lab">Возрождение</p>`, true, { dark: true, title: 'Тебя подстрелили', big: String(n) });
  msg(); const iv = every(() => { n--; if (n <= 0) { clearInterval(iv); respawn(); } else msg(); }, 1000);
}
function respawn() {
  if (S.state !== 'play') return;
  S.dead = false; S.hp = MAXHP; S.shield = performance.now() + 3000; hideOv(); updHud();
  send({ t: 'hp', hp: S.hp }); toast('Щит на 3 секунды');
}

/* ---------- tagging the opponent ---------- */
function enterTag() {
  clearTimers(); clearCrates(); hideOv(); showScreen(null);
  S.state = 'tag'; S.aim = false; applyAim(); myReady = false; oppReady = false;
  document.body.classList.add('playing', 'tagging');
  $('tag').classList.add('on'); $('tag-sw').innerHTML = ''; $('tag-st').textContent = '';
  $('tag-h').textContent = S.mode === 'solo' ? 'Запомни цель' : 'Запомни соперника';
  $('b-tag').disabled = false; $('b-skip').disabled = false;
  if (vm) vm.setVisible(false);
  wake();
}
function doTag() {
  if (S.state !== 'tag' || myReady) return;
  const res = V.capture(cam.videoWidth / 2, cam.videoHeight / 2);
  if (!res) { $('tag-st').textContent = 'Не вижу человека. Наведи прицел так, чтобы в кадре были плечи и корпус.'; return; }
  $('tag-sw').innerHTML = res.swatches.map(c => `<i style="background:${c}"></i>`).join('');
  $('tag-st').textContent = S.mode === 'solo' ? 'Запомнил цель' : 'Запомнил соперника';
  sfx.pick(); $('b-tag').disabled = $('b-skip').disabled = true;
  setTimeout(ready, 800);
}
function skipTag() { if (S.state !== 'tag' || myReady) return; V.clearTarget(); ready(); }
function ready() {
  if (S.state !== 'tag') return;
  myReady = true; $('b-tag').disabled = $('b-skip').disabled = true;
  if (S.mode === 'solo') { startMatch(); return; }
  $('tag-st').textContent = 'Ждём соперника…';
  send({ t: 'ready' }); maybeStart();
}
function maybeStart() { if (isHost && myReady && oppReady && S.state === 'tag') { send({ t: 'start' }); startMatch(); } }

/* ---------- match flow ---------- */
function startMatch() {
  clearTimers(); clearCrates();
  Object.assign(S, { state: 'count', hp: MAXHP, w: 'ak', ammo: { ak: { mag: WPN.ak.mag, res: WPN.ak.res }, pistol: { mag: WPN.pistol.mag, res: WPN.pistol.res } }, kills: 0, deaths: 0, ehp: MAXHP, aim: false, reloading: false, switching: false, dead: false, shots: 0, hits: 0, lastShot: 0, dur: S.mode === 'solo' ? 60 : 180 });
  $('tag').classList.remove('on'); document.body.classList.remove('tagging');
  applyAim(); showScreen(null); document.body.classList.add('playing'); wake(); updHud();
  if (vm) { vm.setWeapon('ak', true); vm.setVisible(true); }
  $('timer').textContent = mmss(S.dur);
  let n = 3;
  const show = () => showOv(`<div class="cnt r">${n}</div><p class="lab">${S.mode === 'solo' ? 'Тренировка 60 секунд' : 'Дуэль 3 минуты'}</p>`, false, { big: String(n) });
  show(); sfx.beep();
  every(() => {
    n--;
    if (n > 0) { show(); sfx.beep(); return; }
    clearTimers(); hideOv(); sfx.beep(true);
    S.state = 'play'; S.t0 = performance.now(); S.shield = S.t0 + 1000; nextCrate = 0;
    toast(S.mode === 'solo' ? 'Наведи прицел на цель и жми «Огонь»' : 'Бой! Найди соперника');
  }, 1000);
}
function endMatch() {
  if (S.state === 'end') return;
  S.state = 'end'; clearTimers(); clearCrates(); S.aim = false; applyAim(); updHud();
  if (R.active) R.stop();
  showResults();
}
function showResults() {
  const acc = S.shots ? Math.round(S.hits / S.shots * 100) : 0;
  let head, stats;
  if (S.mode === 'solo') {
    head = '<div class="big">Тренировка окончена</div>';
    stats = `<div class="res"><div><b class="gold">${S.kills}</b><span>целей</span></div><div><b>${S.hits}</b><span>попаданий</span></div><div><b>${acc}%</b><span>точность</span></div></div>`;
  } else {
    const w = S.kills > S.deaths ? 1 : S.kills < S.deaths ? -1 : 0;
    head = `<div class="big ${w > 0 ? 'gold' : w < 0 ? 'red' : ''}">${w > 0 ? 'ПОБЕДА' : w < 0 ? 'ПОРАЖЕНИЕ' : 'НИЧЬЯ'}</div>`;
    stats = `<div class="res"><div><b class="gold">${S.kills}</b><span>убийств</span></div><div><b>${S.deaths}</b><span>смертей</span></div><div><b>${acc}%</b><span>точность</span></div></div>`;
  }
  const video = R.url ? `<div id="recbox"><video src="${R.url}#t=0.1" controls playsinline muted preload="metadata"></video><div class="row"><button class="btn" id="b-share">Поделиться</button><button class="btn ghost" id="b-dl">Скачать</button></div></div>`
    : R.active ? '<div id="recbox"><p class="lab">Сохраняю видео…</p></div>' : '';
  showOv(head + stats + video + `<div class="col"><button class="btn" id="b-again">${S.mode === 'solo' ? 'Ещё раз' : 'Реванш'}</button><button class="btn ghost" id="b-menu">В меню</button></div>`, true);
  $('b-again').onclick = () => { if (S.mode !== 'solo') send({ t: 'again' }); startMatch(); };
  $('b-menu').onclick = toMenu;
  if ($('b-share')) { $('b-share').onclick = shareVideo; $('b-dl').onclick = downloadVideo; }
}
function toMenu() {
  clearTimers(); clearCrates(); if (R.active) R.stop();
  S.state = 'menu'; S.aim = false; applyAim();
  document.body.classList.remove('playing', 'tagging'); $('tag').classList.remove('on');
  hideOv(); showScreen('menu'); setHint(''); $('low').style.opacity = 0;
  if (vm) { vm.setVisible(false); vm.render(); }
  const c = conn, p = peer; conn = null; peer = null;
  try { c && c.close(); } catch (e) {} try { p && p.destroy(); } catch (e) {}
}

/* ---------- recording ---------- */
const fname = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `ar-duel-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${R.ext}`; };
function toggleRec() {
  if (!R.supported) { toast('Этот браузер не умеет записывать видео'); return; }
  if (R.active) { R.stop(); return; }
  if (S.state !== 'play' && S.state !== 'count') return;
  initAudio();
  const W = innerWidth, H = innerHeight, cw = 720, ch = Math.round(cw * H / W / 2) * 2;
  R.clear();
  if (R.start(cw, ch, recDest && recDest.stream)) { $('rec').classList.add('on'); toast('Запись пошла', 1200); }
  else toast('Не получилось начать запись');
}
R.onready = () => {
  $('rec').classList.remove('on'); $('rect').textContent = 'REC';
  if (S.state === 'end') showResults();
  else toast('Видео готово — оно будет в итогах матча', 2500);
};
async function shareVideo() {
  if (!R.blob) return;
  const f = new File([R.blob], fname(), { type: R.blob.type });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: 'AR Дуэль' }); } catch (e) {} }
  else downloadVideo();
}
function downloadVideo() { if (!R.url) return; const a = document.createElement('a'); a.href = R.url; a.download = fname(); document.body.appendChild(a); a.click(); a.remove(); }
function snapshot(t) {
  const A = S.ammo ? S.ammo[S.w] : { mag: 0, res: 0 }, play = S.state === 'play';
  return {
    W: innerWidth, H: innerHeight, video: cam, zoom: zoomNow(),
    shake: [parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sx')) || 0, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sy')) || 0],
    gl: vm ? $('gunCanvas') : null, gunOn: !!vm && (play || S.state === 'count') && !S.dead,
    lowHp: play && S.hp <= 150 && !S.dead ? (1 - S.hp / 150) * 0.7 + 0.3 : 0,
    crates: crates.filter(c => c.vis).map(c => ({ x: c.sx, y: c.sy })),
    hurt: Math.max(0, 1 - (t - hurtT) / 450),
    xh: play && !S.dead && !S.aim ? ($('xh').classList.contains('head') ? 'head' : $('xh').classList.contains('on') ? 'on' : $('xh').classList.contains('block') ? 'block' : 'idle') : null,
    hm: Math.max(0, 1 - (t - hmT) / 220), hmHead,
    dmg: dmgList.map(d => ({ x: d.x, y: d.y, v: d.v, head: d.head, age: t - d.t0 })),
    timer: $('timer').textContent, kills: S.kills, deaths: S.deaths, hint: hintNow,
    eLabel: S.mode === 'solo' ? 'Цель' : 'Соперник', ehp: S.ehp, hp: S.hp,
    mag: A.mag, res: A.res, magMax: WPN[S.w].mag, wName: WPN[S.w].name, lowAmmo: A.mag <= Math.ceil(WPN[S.w].mag / 4) && !S.reloading,
    banner: t - bannerT < 1600 ? { text: bannerText, age: t - bannerT } : null,
    aim: S.aim, firing: fireHeld, overlay: ovRec
  };
}

/* ---------- network (PeerJS, WebRTC) ---------- */
function peerOpts() { const h = Q.get('peerhost'); return h ? { host: h, port: +(Q.get('peerport') || 9000), path: '/', secure: false, debug: 1 } : { debug: 1 }; }
const send = m => { try { if (conn && conn.open) conn.send(m); } catch (e) {} };
function netErr(e) {
  const t = e && e.type;
  const m = t === 'peer-unavailable' ? 'Комната не найдена. Проверь код.' : (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') ? 'Нет связи с сервером комнат. Проверь интернет.' : 'Ошибка соединения: ' + (t || e);
  if (S.state === 'menu') { showScreen('menu'); setSt(m); try { peer && peer.destroy(); } catch (x) {} peer = null; conn = null; }
  else toast(m, 3000);
}
function bind(c) {
  conn = c;
  c.on('data', onMsg);
  c.on('close', () => {
    if (conn !== c) return; conn = null;
    if (S.state !== 'menu') {
      clearTimers(); if (R.active) R.stop(); S.state = 'end'; $('tag').classList.remove('on'); document.body.classList.remove('tagging');
      showOv('<div class="big">Соперник отключился</div><div class="col"><button class="btn" id="b-menu2">В меню</button></div>', true); $('b-menu2').onclick = toMenu;
    }
  });
  c.on('error', () => {});
}
function onMsg(m) {
  if (!m || !m.t) return;
  if (m.t === 'tag') { S.mode = 'duel'; enterTag(); }
  else if (m.t === 'ready') { oppReady = true; if (S.state === 'tag' && !myReady) $('tag-st').textContent = 'Соперник готов — твоя очередь'; maybeStart(); }
  else if (m.t === 'start' || m.t === 'again') { S.mode = 'duel'; startMatch(); }
  else if (m.t === 'hit') { const ok = takeHit(+m.d || 0, m.z, m.w); send({ t: 'hp', hp: S.hp, dead: ok && S.hp <= 0 }); }
  else if (m.t === 'hp') {
    S.ehp = Math.max(0, +m.hp || 0);
    if (m.dead) { S.kills++; banner(lastHit && lastHit.z === 'head' ? 'ХЕДШОТ! СОПЕРНИК ВЫБЫЛ' : 'СОПЕРНИК ВЫБЫЛ'); sfx.kill(); buzz(120); }
    updHud();
  }
}
async function hostRoom() {
  if (!(await prepare())) return;
  try { await peerLib; } catch (e) { setSt('Не загрузился сетевой модуль. Проверь интернет.'); return; }
  S.mode = 'duel'; S.state = 'menu'; isHost = true; showScreen('lobby'); $('code').textContent = '····'; $('lst').textContent = 'Создаю комнату';
  const open = () => {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const p = peer = new Peer(PFX + code, peerOpts());
    p.on('open', () => { $('code').textContent = code; $('lst').textContent = 'Ждём соперника'; });
    p.on('connection', c => {
      if (conn && conn.open) { c.close(); return; }
      bind(c); c.on('open', () => { send({ t: 'tag' }); enterTag(); });
    });
    p.on('error', e => { if (e.type === 'unavailable-id') { p.destroy(); open(); } else netErr(e); });
  };
  open();
}
async function joinRoom() {
  const code = $('code-in').value.replace(/\D/g, '');
  if (code.length !== 4) { setSt('Введи 4 цифры кода комнаты'); $('code-in').focus(); return; }
  if (!(await prepare())) return;
  try { await peerLib; } catch (e) { setSt('Не загрузился сетевой модуль. Проверь интернет.'); return; }
  S.mode = 'duel'; S.state = 'menu'; isHost = false; showScreen('lobby'); $('code').textContent = code; $('lst').textContent = 'Подключаюсь';
  const p = peer = new Peer(undefined, peerOpts());
  p.on('open', () => { const c = p.connect(PFX + code, { reliable: true }); bind(c); c.on('open', () => { $('lst').textContent = 'Подключено'; }); });
  p.on('error', netErr);
  setTimeout(() => { if (peer === p && !(conn && conn.open) && S.state === 'menu') netErr({ type: 'peer-unavailable' }); }, 15000);
}
async function solo() {
  if (!(await prepare())) return;
  S.mode = 'solo'; isHost = true; enterTag();
}

/* ---------- prepare: permissions, AI model, 3D gun (runs inside the tap) ---------- */
async function prepare() {
  if (busy) return false; busy = true;
  document.querySelectorAll('#menu .btn').forEach(b => b.disabled = true);
  initAudio();
  try { const r = document.documentElement.requestFullscreen; r && r.call(document.documentElement, { navigationUI: 'hide' }).catch(() => {}); } catch (e) {}
  const oriP = startOri();
  let ok = false;
  try {
    setSt('Включаю камеру…');
    await oriP; await startCam();
    if (!V.mode) setSt('Загружаю ИИ и оружие… в первый раз до 20 секунд');
    const gunP = initGun();
    try { if (!V.mode) await V.load(); await gunP; ok = true; setSt(''); }
    catch (e) { console.warn(e); setSt('Не загрузилась модель распознавания. Проверь интернет и обнови страницу.'); }
  } catch (e) { setSt(camErr(e)); }
  busy = false; document.querySelectorAll('#menu .btn').forEach(b => b.disabled = false);
  if (ok && !loops) { loops = true; requestAnimationFrame(frame); }
  return ok;
}

/* ---------- main loop ---------- */
const zc = $('zonesCanvas'), dctx = zc.getContext('2d');
function frame(t) {
  requestAnimationFrame(frame);
  if (S.state === 'menu') return;
  const W = innerWidth, H = innerHeight;
  V.detect(t);
  const play = S.state === 'play';
  if (play) {
    const left = S.dur - (t - S.t0) / 1000, sec = Math.ceil(left);
    if (sec !== lastLeft) { lastLeft = sec; $('timer').textContent = mmss(left); }
    if (left <= 0) { endMatch(); return; }
    const A = S.ammo[S.w];
    if (!crates.length && A.res <= WPN[S.w].mag && t > nextCrate) spawnCrate();
  }
  // crosshair state: gold on the head, red on the opponent, grey on someone else
  const r = (play || S.state === 'tag') && !S.dead ? probe(0, 0) : null;
  const xh = $('xh');
  const st = !r ? '' : !r.opp ? 'block' : r.zone === 'head' ? 'head' : 'on';
  xh.classList.toggle('on', st === 'on'); xh.classList.toggle('head', st === 'head'); xh.classList.toggle('block', st === 'block');
  const oppSeen = V.people.some(p => !V.target || p.isOpp);
  if (oppSeen) lastSeen = t;
  const A = S.ammo ? S.ammo[S.w] : null;
  setHint(!play || S.dead ? '' : st === 'block' ? 'ЭТО НЕ СОПЕРНИК' : A && A.mag + A.res === 0 ? (S.ammo[other(S.w)].mag + S.ammo[other(S.w)].res > 0 ? 'СМЕНИ ОРУЖИЕ' : 'ИЩИ ПАТРОНЫ НА ПОЛУ')
    : t - lastSeen > 1200 ? (S.mode === 'solo' ? 'НАЙДИ ЦЕЛЬ В КАДРЕ' : 'ДЕРЖИ СОПЕРНИКА В КАДРЕ') : S.reloading ? 'ПЕРЕЗАРЯДКА' : '');
  // shake
  const root = document.documentElement.style;
  if (t < shakeUntil) { root.setProperty('--sx', (Math.random() * 12 - 6) + 'px'); root.setProperty('--sy', (Math.random() * 12 - 6) + 'px'); }
  else { root.setProperty('--sx', '0px'); root.setProperty('--sy', '0px'); }
  // gun
  const d = camDir(); let look = null;
  if (d && prevDir) { let dy = d.yaw - prevDir.yaw; dy = ((dy + 540) % 360) - 180; look = { dyaw: dy, dpitch: d.pitch - prevDir.pitch }; }
  prevDir = d;
  if (vm) {
    vm.setVisible((play || S.state === 'count' || S.state === 'end') && !S.dead && S.state !== 'end');
    if (t - lightT > 300) { lightT = t; vm.setLight(V.avg); }
    vm.update(t, look); vm.render();
  } else svgGun(t, W, H, play);
  placeCrates(W, H);
  if (zones) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (zc.width !== Math.round(W * dpr)) { zc.width = Math.round(W * dpr); zc.height = Math.round(H * dpr); }
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0); dctx.clearRect(0, 0, W, H);
    const s = vScale(), vw = cam.videoWidth, vh = cam.videoHeight;
    V.drawDebug(dctx, (x, y) => ({ x: W / 2 + (x - vw / 2) * s, y: H / 2 + (y - vh / 2) * s }), s);
  }
  if (R.active) {
    const sec = Math.floor((t - R.t0) / 1000); $('rect').textContent = mmss(sec);
    R.frame((c, cw, ch) => drawScene(c, cw, ch, snapshot(t)));
  }
  while (dmgList.length && t - dmgList[0].t0 > 800) dmgList.shift();
}
function svgGun(t, W, H, play) {
  const gun = $('gun'), flash = $('flash');
  const gw = gun.offsetWidth || 220, gh = gw * 1.25;
  let target = S.aim ? H / 2 + 2 : H - gh * 0.8;
  if (S.reloading || S.switching) target += gh * 0.35;
  if (S.dead || (!play && S.state !== 'count')) target = H + 20;
  gunY = gunY == null ? target : gunY + (target - gunY) * 0.25;
  kick *= 0.72;
  const sc = S.aim ? Math.max(1.1, (H / 2 + 12) / gh) : 1, rot = (S.reloading ? 14 : 0) - kick * 3, gy = gunY + kick * 16;
  gun.style.transform = `translate(-50%,${gy}px) scale(${sc}) rotate(${rot}deg)`;
  flash.style.opacity = t < flashUntil ? 1 : 0;
  if (t < flashUntil) flash.style.transform = `translate(${W / 2}px,${gy - 6}px) rotate(${Math.random() * 90}deg) scale(${0.8 + Math.random() * 0.5})`;
}

/* ---------- controls ---------- */
const fireB = $('fire');
fireB.addEventListener('pointerdown', e => { e.preventDefault(); try { fireB.setPointerCapture(e.pointerId); } catch (x) {} startFire(); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => fireB.addEventListener(n, stopFire));
$('aimb').addEventListener('pointerdown', e => { e.preventDefault(); if (S.state !== 'play' || S.dead || S.reloading || S.switching) return; S.aim = !S.aim; applyAim(); });
$('reload').addEventListener('pointerdown', e => { e.preventDefault(); reload(); });
$('wpn').addEventListener('pointerdown', e => { e.preventDefault(); switchWeapon(); });
$('rec').addEventListener('click', toggleRec);
if (!R.supported) $('rec').style.display = 'none';
$('pause').addEventListener('click', () => { stopFire(); $('pmnote').style.display = S.mode === 'solo' ? 'none' : ''; showScreen('pm'); });
$('b-resume').addEventListener('click', () => showScreen(null));
$('b-zones').addEventListener('click', () => { zones = !zones; document.body.classList.toggle('zones', zones); $('b-zones').textContent = 'Зоны попадания: ' + (zones ? 'скрыть' : 'показать'); if (!zones) dctx.clearRect(0, 0, zc.width, zc.height); });
$('b-sound').addEventListener('click', () => { sound = !sound; $('b-sound').textContent = 'Звук: ' + (sound ? 'вкл' : 'выкл'); });
$('b-exit').addEventListener('click', toMenu);
$('b-host').addEventListener('click', hostRoom);
$('b-join').addEventListener('click', joinRoom);
$('b-solo').addEventListener('click', solo);
$('b-cancel').addEventListener('click', toMenu);
$('b-tag').addEventListener('click', doTag);
$('b-skip').addEventListener('click', skipTag);
$('code-in').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
$('code-in').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (S.state === 'tag' && e.code === 'Enter') doTag();
  if (S.state !== 'play') return;
  if (e.code === 'Space') { e.preventDefault(); startFire(); }
  if (e.code === 'KeyA') { S.aim = !S.aim; applyAim(); }
  if (e.code === 'KeyR') reload();
  if (e.code === 'KeyQ') switchWeapon();
  if (e.code === 'Digit1') switchWeapon('ak');
  if (e.code === 'Digit2') switchWeapon('pistol');
  if (e.code === 'KeyV') toggleRec();
});
addEventListener('keyup', e => { if (e.code === 'Space') stopFire(); });
document.addEventListener('contextmenu', e => e.preventDefault());
updHud();
window.ARDuel = { S, V, R, onMsg, takeHit, get vm() { return vm; }, switchWeapon, toggleRec, doTag };
