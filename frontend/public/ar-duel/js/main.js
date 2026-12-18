import { createVision } from './vision.js?v=4';
import { createRecorder, drawScene, drawKillPhoto } from './recorder.js?v=4';
import { PICK, img } from './art.js?v=4';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const U = Object.assign({
  mp: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21',
  poseModel: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  objModel: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  tf: 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js',
  coco: 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js',
  peer: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js',
  three: 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js'
}, window.AR_LIBS || {});
const MAXHP = 500, MAXAR = 150, MAXNADE = 3, PFX = 'arduel-x7-', MAXP = 4;
const WPN = {
  ak: { name: 'АК-47', dmg: { head: 108, body: 36, limb: 24 }, rate: 100, auto: true, mag: 30, res: 90, reload: 2400, spread: 26, zoom: 1.6 },
  pistol: { name: 'Пистолет', dmg: { head: 84, body: 28, limb: 18 }, rate: 140, auto: false, mag: 15, res: 45, reload: 1500, spread: 16, zoom: 1.3 }
};
const ICON = {
  ak: '<svg viewBox="0 0 64 24"><path d="M2 9h10l2-2h22l1-2h3l1 2h12v2h9v3H50l-2 2h-4l-6 8-4-1 3-6h-6l-3 7h-5l2-8H14l-4 4H3l3-6H2z" fill="#fff"/></svg>',
  pistol: '<svg viewBox="0 0 40 28"><path d="M3 4h33v7H24l-1 3h-5l-3 11H7l3-14H3z" fill="#fff"/></svg>'
};
const ZN = { head: 'в голову', body: 'в корпус', limb: 'в руку или ногу', nade: 'гранатой' };
const FLIGHT = 850, FUSE = 900, BLAST = 1100;

const cam = $('cam'), fx = $('fx'), fxc = $('fxCanvas'), fctx = fxc.getContext('2d');
const S = { mode: null, state: 'menu', hp: MAXHP, armor: 0, nades: 1, w: 'ak', ammo: null, aim: false, reloading: false, switching: false, dead: false, shield: 0, t0: 0, dur: 180, shots: 0, hits: 0, lastShot: 0 };
const me = { id: 'me', name: '' };
let players = [];
const hpOf = {}, arOf = {}, score = {};
const NET = { peer: null, host: false, conns: new Map(), hostConn: null, code: null, hostId: null, ready: new Set() };
let tagQueue = [], myReady = false, focusId = null, lastTarget = null;
let sound = true, busy = false, loops = false, zones = false;
let timers = [], fireTimer = null, fireHeld = false, kick = 0, flashUntil = 0, shakeUntil = 0, nextPick = 0, nextAmmo = 0, gunY = null, lastLeft = -1, lastSeen = 0, blockToast = 0;
let hurtT = -1e9, hurtRgb = '255,20,20', hmT = -1e9, hmHead = false, bannerT = -1e9, bannerText = '', ovRec = null, lightT = 0, prevDir = null;
const dmgList = [], picks = [], grenades = [], feed = [];
let photos = [], pending = {}, photoReq = null;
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
function vignette(kind) { const v = $('vig'); v.classList.remove('blue', 'green', 'white'); if (kind) v.classList.add(kind); retrig(v, 'show'); }
function banner(t) { const b = $('ban'); b.textContent = t; retrig(b, 'show'); bannerT = performance.now(); bannerText = t; }
function clearTimers() { timers.forEach(clearInterval); timers = []; stopFire(); }
const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
const every = (fn, ms) => { const id = setInterval(fn, ms); timers.push(id); return id; };
const mmss = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const other = w => (w === 'ak' ? 'pistol' : 'ak');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = (a, b) => a + Math.random() * (b - a);

/* ---------- players ---------- */
const P = id => players.find(p => p.id === id);
const nameOf = id => id === 'dummy' ? 'Цель' : (P(id) ? P(id).name : 'Игрок');
const myTeam = () => (P(me.id) ? P(me.id).team : 0);
const isEnemy = id => S.mode === 'solo' ? id === 'dummy' : !!id && id !== me.id && !!P(id) && (S.mode !== 'teams' || P(id).team !== myTeam());
const enemies = () => S.mode === 'solo' ? [{ id: 'dummy', name: 'цель' }] : players.filter(p => isEnemy(p.id));
const sc = id => (score[id] = score[id] || { k: 0, d: 0 });
function loadName() { let n = ''; try { n = localStorage.getItem('arduel-name') || ''; } catch (e) {} $('name-in').value = n; }
function myName() {
  let n = $('name-in').value.trim().slice(0, 14);
  if (!n) { n = 'Игрок ' + Math.floor(10 + Math.random() * 90); $('name-in').value = n; }
  try { localStorage.setItem('arduel-name', n); } catch (e) {}
  return n;
}
// Who a person in view is: the remembered player they match, or, if exactly one opponent was not
// remembered, anyone who does not look like a remembered player. Only people both detectors agree on.
function resolveWho(p) {
  if (!p || !p.ok) return null;
  if (p.who) return isEnemy(p.who) ? p.who : null;
  const untagged = enemies().map(e => e.id).filter(id => !V.targets[id]);
  if (untagged.length === 1) {
    const best = p.sims ? Math.max(0, ...Object.values(p.sims)) : 0;
    if (!Object.keys(V.targets).length || best < 0.45) return untagged[0];
  }
  return null;
}

/* ---------- sound: real recordings for the guns, synthesized UI blips; all fed to the recorder ---------- */
let ac = null, noise = null, out = null, recDest = null, room = null;
// Recorded samples (see "Звуки" in the menu for credits). Each name is a group of takes; a random take is
// played each time so automatic fire does not sound like one looped file.
const SFX_FILES = { ak: 4, pistol: 3, click: 3, mag: 2, shell: 3, lock: 1, boom: 1 };
const sampBytes = {}, samp = {};
for (const [k, n] of Object.entries(SFX_FILES)) for (let i = 1; i <= n; i++) {
  const name = n > 1 ? k + i : k;
  sampBytes[name] = fetch(`sfx/${name}.mp3?v=4`).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
}
function decodeAll() {
  for (const [name, p] of Object.entries(sampBytes)) p.then(buf => {
    if (!buf || samp[name]) return;
    const done = b => { samp[name] = b; };
    try { const r = ac.decodeAudioData(buf.slice(0), done, () => {}); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  });
}
// Small-room impulse response, so shots get the short slap of the walls around the players.
function roomIR(sec, decay) {
  const n = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay) * (i < ac.sampleRate * 0.004 ? 0.3 : 1); }
  return b;
}
function initAudio() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      noise = ac.createBuffer(1, ac.sampleRate * 1.2, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // master: limiter so overlapping full-auto shots do not clip the phone speaker
      const lim = ac.createDynamicsCompressor();
      lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
      out = ac.createGain(); out.gain.value = 0.9; out.connect(lim); lim.connect(ac.destination);
      try { recDest = ac.createMediaStreamDestination(); lim.connect(recDest); } catch (e) { recDest = null; }
      try { room = ac.createConvolver(); room.buffer = roomIR(0.9, 3.2); const wet = ac.createGain(); wet.gain.value = 0.32; room.connect(wet).connect(out); } catch (e) { room = null; }
      decodeAll();
    }
    ac.resume();
  } catch (e) {}
}
// Play one take of a sample group. Returns false if it is not loaded yet (caller falls back to synthesis).
function play(group, o = {}) {
  if (!ac || !sound) return true;
  const n = SFX_FILES[group] || 0;
  const name = n > 1 ? group + (1 + Math.floor(Math.random() * n)) : group;
  const b = samp[name]; if (!b) return false;
  const t = ac.currentTime + (o.delay || 0), s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = b; s.playbackRate.value = (o.rate || 1) * (1 + ((o.jitter ?? 0.04) * (Math.random() * 2 - 1)));
  g.gain.value = (o.vol ?? 1) * (0.92 + Math.random() * 0.16);
  let node = s;
  if (o.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; node.connect(f); node = f; }
  node.connect(g); g.connect(out);
  if (room && o.wet) { const w = ac.createGain(); w.gain.value = o.wet; g.connect(w).connect(room); }
  s.start(t);
  return true;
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
    if (w === 'pistol') {
      if (!play('pistol', { vol: 1, wet: 0.5, jitter: 0.03 })) { burst(5200, 600, 0.11, 0.8); tone(260, 70, 0.09, 'sine', 0.45); burst(2500, 800, 0.05, 0.2, 0.02, 'bandpass'); }
      else tone(120, 45, 0.1, 'sine', 0.35); // body thump the phone speaker can still carry
      play('shell', { vol: 0.32, delay: 0.42 + Math.random() * 0.25, rate: 1.25, jitter: 0.12 });
    } else {
      if (!play('ak', { vol: 1, wet: 0.55, jitter: 0.035 })) { burst(3400, 260, 0.2, 0.95); tone(130, 40, 0.14, 'sine', 0.6); burst(900, 200, 0.25, 0.25, 0.03); }
      else tone(95, 38, 0.12, 'sine', 0.4);
      if (Math.random() < 0.55) play('shell', { vol: 0.26, delay: 0.38 + Math.random() * 0.35, jitter: 0.15 });
    }
  },
  empty() { if (!play('click', { vol: 0.9, rate: 1.15 })) tone(1100, 900, 0.03, 'square', 0.12); },
  hit() { tone(1500, 1400, 0.05, 'square', 0.12); },
  head() { tone(1900, 1800, 0.07, 'square', 0.16); tone(2600, 2500, 0.06, 'square', 0.08, 0.01); },
  hurt() { tone(170, 55, 0.28, 'sawtooth', 0.28); burst(900, 120, 0.22, 0.5); },
  clank() { if (!play('shell', { vol: 0.7, rate: 0.7 })) { tone(900, 700, 0.06, 'triangle', 0.25); burst(4000, 1500, 0.08, 0.3, 0, 'highpass'); } },
  reload(ms, empty) {
    const s = ms / 1000, pistol = S.w === 'pistol';
    // mag release + old mag out, new mag seated, then (if it was empty) the bolt / slide is racked
    const ok = play('click', { vol: 0.9, delay: s * 0.16, rate: pistol ? 1.2 : 1 }) &&
      play('mag', { vol: 0.95, delay: s * 0.22, rate: pistol ? 1.25 : 0.95 }) &&
      play('mag', { vol: 1, delay: s * 0.62, rate: pistol ? 1.3 : 1.05 }) &&
      play('click', { vol: 1, delay: s * 0.68, rate: pistol ? 1.1 : 0.9 });
    if (ok && empty) { play('lock', { vol: 0.55, delay: s * 0.8, rate: pistol ? 1.2 : 0.95, lp: 5000 }); play('click', { vol: 0.9, delay: s * 0.86, rate: pistol ? 1.25 : 0.85 }); }
    if (!ok) {
      tone(700, 600, 0.04, 'square', 0.12, s * 0.2); burst(2000, 800, 0.05, 0.25, s * 0.22, 'bandpass');
      tone(500, 420, 0.05, 'square', 0.14, s * 0.62); burst(2600, 900, 0.06, 0.3, s * 0.66, 'bandpass');
      if (empty) { tone(900, 800, 0.04, 'square', 0.14, s * 0.78); burst(3000, 1200, 0.07, 0.3, s * 0.84, 'bandpass'); }
    }
  },
  swap() { if (!(play('mag', { vol: 0.5, rate: 1.4 }) && play('click', { vol: 0.8, delay: 0.3 }))) { burst(1800, 600, 0.08, 0.2, 0, 'bandpass'); burst(2400, 900, 0.06, 0.22, 0.28, 'bandpass'); } },
  pick() { tone(660, 660, 0.08, 'triangle', 0.25); tone(990, 990, 0.12, 'triangle', 0.25, 0.09); },
  heal() { tone(520, 780, 0.25, 'sine', 0.25); tone(780, 1170, 0.3, 'sine', 0.18, 0.12); },
  armor() { if (!play('mag', { vol: 0.7, rate: 0.8 })) burst(3000, 900, 0.12, 0.3, 0, 'bandpass'); tone(330, 330, 0.18, 'triangle', 0.18, 0.05); },
  pin() { if (!(play('click', { vol: 0.8, rate: 1.6 }) && play('shell', { vol: 0.45, delay: 0.05, rate: 1.5 }))) { tone(2200, 1800, 0.04, 'square', 0.12); burst(5000, 2000, 0.06, 0.2, 0.05, 'highpass'); } },
  whoosh() { burst(600, 2400, 0.5, 0.25, 0, 'bandpass'); },
  boom() { if (!play('boom', { vol: 1, wet: 0.4, jitter: 0.05 })) burst(6000, 70, 1.2, 1.0); tone(70, 28, 0.9, 'sine', 0.8); },
  beep(hi) { tone(hi ? 1320 : 880, hi ? 1320 : 880, hi ? 0.35 : 0.12, 'triangle', 0.25); },
  kill() { tone(520, 520, 0.1, 'triangle', 0.3); tone(780, 780, 0.1, 'triangle', 0.3, 0.11); tone(1040, 1040, 0.22, 'triangle', 0.3, 0.22); },
  shutter() { burst(7000, 3000, 0.05, 0.25, 0, 'highpass'); burst(7000, 3000, 0.05, 0.2, 0.08, 'highpass'); }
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
// screen position of a direction remembered with the gyroscope (or a fixed screen point without one)
function anchored(o, W, H) {
  const d = camDir();
  if (o.fixed || !d) return { x: (o.x ?? 0.5) * W, y: (o.y ?? 0.5) * H };
  const vf = 62 / zoomNow(), hf = vf * W / H, dy = ((o.yaw - d.yaw + 540) % 360) - 180;
  return { x: W / 2 + dy / hf * W, y: H / 2 - (o.pitch - d.pitch) / vf * H };
}
let lock = null;
async function wake() { try { if (navigator.wakeLock && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.state !== 'menu') wake(); });

/* ---------- 3D gun ---------- */
async function initGun() {
  if (vmTried) return; vmTried = true;
  try {
    const { createViewmodel } = await import('./weapons.js?v=4');
    vm = await createViewmodel($('gunCanvas'), U.three);
    vm.setVisible(false);
  } catch (e) { console.warn('3D gun unavailable', e); vm = null; document.body.classList.add('svggun'); }
}

/* ---------- aiming maths ---------- */
const zoomNow = () => (S.aim ? WPN[S.w].zoom : 1);
function vScale() { const vw = cam.videoWidth || 1280, vh = cam.videoHeight || 720; return Math.max(innerWidth / vw, innerHeight / vh) * zoomNow(); }
const toScreen = (x, y) => { const s = vScale(); return { x: innerWidth / 2 + (x - (cam.videoWidth || 1280) / 2) * s, y: innerHeight / 2 + (y - (cam.videoHeight || 720) / 2) * s }; };
function probe(ox, oy) {
  const vw = cam.videoWidth, vh = cam.videoHeight; if (!vw) return null;
  const s = vScale();
  return V.probe(vw / 2 + ox / s, vh / 2 + oy / s);
}

/* ---------- HUD ---------- */
const myScore = () => sc(me.id);
function updHud() {
  const A = S.ammo ? S.ammo[S.w] : { mag: 30, res: 90 }, W = WPN[S.w];
  $('hpn').textContent = S.hp; $('hpf').style.height = (S.hp / MAXHP * 100) + '%';
  $('arf').style.height = (S.armor / MAXAR * 100) + '%'; $('arn').textContent = S.armor ? '+' + S.armor : '';
  $('hpw').classList.toggle('crit', S.hp <= 150);
  $('low').style.opacity = S.state === 'play' && S.hp <= 150 && !S.dead ? (1 - S.hp / 150) * 0.7 + 0.3 : 0;
  $('amn').textContent = A.mag; $('ams').textContent = '/ ' + A.res; $('amf').style.height = (A.mag / W.mag * 100) + '%';
  $('wname').textContent = W.name; $('wpn').innerHTML = ICON[other(S.w)];
  $('lowam').classList.toggle('on', A.mag <= Math.ceil(W.mag / 4) && !S.reloading);
  $('naden').textContent = S.nades; $('nade').classList.toggle('empty', !S.nades);
  const f = focusId || lastTarget || (enemies()[0] && enemies()[0].id);
  $('elab').textContent = f ? nameOf(f) : 'Соперник';
  const eh = f && hpOf[f] != null ? hpOf[f] : MAXHP;
  $('ehpn').textContent = eh + (f && arOf[f] ? ` +${arOf[f]}` : ''); $('ehp').style.width = (eh / MAXHP * 100) + '%';
  $('sk').textContent = myScore().k; $('sd').textContent = myScore().d;
}
function renderBoard() {
  const show = S.mode !== 'solo' && players.length > 2;
  $('board').innerHTML = show ? boardRows().map(b => `<div class="${b.me ? 'me' : S.mode === 'teams' ? 't' + b.team : ''}">${esc(b.name)} ${b.k}</div>`).join('') : '';
}
const boardRows = () => players.map(p => ({ name: p.name, k: sc(p.id).k, d: sc(p.id).d, me: p.id === me.id, team: S.mode === 'teams' ? p.team : -1 })).sort((a, b) => b.k - a.k || a.d - b.d);
function feedPush(text, mine) { feed.unshift({ text, mine, t0: performance.now() }); feed.length = Math.min(feed.length, 3); renderFeed(); }
function renderFeed() { const t = performance.now(); $('feed').innerHTML = feed.filter(f => t - f.t0 < 6000).map(f => `<div class="${f.mine ? 'mine' : ''}">${esc(f.text)}</div>`).join(''); }
let hintNow = '';
function setHint(t) { if (t === hintNow) return; hintNow = t; const h = $('hint'); if (t) h.textContent = t; h.classList.toggle('on', !!t); }
function dmgNum(d, head, x, y) {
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

/* ---------- landing a hit on someone ---------- */
function hitPlayer(who, d, zone, w) {
  lastTarget = who;
  if (S.mode === 'solo') {
    hpOf.dummy = Math.max(0, (hpOf.dummy ?? MAXHP) - d);
    if (hpOf.dummy <= 0) {
      queuePhoto(who, zone, w, d, true);
      sc(me.id).k++; sc('dummy').d++;
      banner(zone === 'head' ? 'ХЕДШОТ! ЦЕЛЬ УНИЧТОЖЕНА' : 'ЦЕЛЬ УНИЧТОЖЕНА'); sfx.kill();
      feedPush(`${me.name} → цель${zone === 'head' ? ' · голова' : zone === 'nade' ? ' · граната' : ''}`, true);
      hpOf.dummy = MAXHP;
    }
  } else {
    const hp = hpOf[who] ?? MAXHP;
    if (hp > 0 && hp + (arOf[who] ?? 0) - d <= 0 && !(pending[who] && performance.now() - pending[who].t < 4000)) queuePhoto(who, zone, w, d, false);
    netSend({ t: 'hit', to: who, d, z: zone, w });
  }
  updHud(); renderBoard();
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
  const who = r ? resolveWho(r.p) : null;
  if (r && !who) {
    if (now - blockToast > 2500) { blockToast = now; toast('Это не соперник — урон не засчитан', 1500); }
  } else if (r) {
    const d = Math.max(1, Math.round(W.dmg[r.zone] * r.p.k));
    S.hits++; dmgNum(d, r.zone === 'head', innerWidth / 2 + ox + rnd(-20, 20), innerHeight / 2 + oy - 34);
    const hm = $('hm'); hm.classList.toggle('hd', r.zone === 'head'); retrig(hm, 'show'); hmT = now; hmHead = r.zone === 'head';
    r.zone === 'head' ? sfx.head() : sfx.hit();
    hitPlayer(who, d, r.zone, S.w);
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

/* ---------- grenades ---------- */
function throwNade() {
  if (S.state !== 'play' || S.dead || S.nades <= 0) { if (S.state === 'play' && !S.nades) toast('Гранат нет — ищи их на полу'); return; }
  S.nades--; S.shots++; updHud();
  const d = camDir();
  const g = { t0: performance.now(), hit: new Set() };
  if (d && oriOK) { g.yaw = d.yaw; g.pitch = d.pitch; } else { g.fixed = true; g.x = 0.5; g.y = 0.5; }
  grenades.push(g); sfx.pin(); setTimeout(() => sfx.whoosh(), 80);
}
function explode(g, x, y) {
  sfx.boom(); buzz([200, 60, 120]); shakeUntil = performance.now() + 550; vignette('white');
  const s = vScale();
  for (const p of V.people) {
    if (!p.ok) continue;
    const c = toScreen(V.center(p).x, V.center(p).y);
    const dN = Math.hypot(c.x - x, c.y - y) / Math.max(20, p.S * s);
    if (dN >= 3) continue;
    const who = resolveWho(p); if (!who || g.hit.has(who)) continue;
    g.hit.add(who);
    const d = Math.round(Math.max(50, dN < 1 ? 160 : 160 - (dN - 1) / 2 * 110));
    dmgNum(d, false, c.x, c.y - 30); S.hits++;
    hitPlayer(who, d, 'nade', 'nade');
  }
}
function drawFx(t, W, H) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (fxc.width !== Math.round(W * dpr) || fxc.height !== Math.round(H * dpr)) { fxc.width = Math.round(W * dpr); fxc.height = Math.round(H * dpr); }
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0); fctx.clearRect(0, 0, W, H);
  const nadeImg = img('nade');
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i], e = t - g.t0, tp = anchored(g, W, H);
    if (e < FLIGHT) {
      const p = e / FLIGHT, sx = W * 0.8, sy = H * 0.9;
      const x = sx + (tp.x - sx) * p, y = sy + (tp.y - sy) * p - Math.sin(Math.PI * p) * H * 0.22, s = 1 - 0.65 * p;
      fctx.save(); fctx.translate(x, y); fctx.rotate(p * 7); if (nadeImg.complete) fctx.drawImage(nadeImg, -24 * s, -19 * s, 48 * s, 37 * s); fctx.restore();
    } else if (e < FLIGHT + FUSE) {
      fctx.save(); fctx.translate(tp.x, tp.y); if (nadeImg.complete) fctx.drawImage(nadeImg, -9, -7, 18, 14); fctx.restore();
      if (Math.floor(e / 120) % 2) { fctx.fillStyle = '#ff3030'; fctx.beginPath(); fctx.arc(tp.x + 4, tp.y - 6, 3, 0, Math.PI * 2); fctx.fill(); }
    } else if (e < FLIGHT + FUSE + BLAST) {
      if (!g.boom) { g.boom = true; explode(g, tp.x, tp.y); }
      const b = (e - FLIGHT - FUSE) / BLAST, eo = 1 - Math.pow(1 - b, 3), R0 = 40 + 170 * eo;
      // dark smoke first, so the fire reads against a white wall
      fctx.fillStyle = `rgba(40,36,32,${0.55 * (1 - b)})`; fctx.beginPath(); fctx.arc(tp.x, tp.y - b * 40, R0 * 1.05, 0, Math.PI * 2); fctx.fill();
      if (b < 0.18) { fctx.fillStyle = `rgba(255,252,235,${1 - b / 0.18})`; fctx.beginPath(); fctx.arc(tp.x, tp.y, R0 * 0.9, 0, Math.PI * 2); fctx.fill(); }
      const fb = fctx.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, R0);
      const a = Math.pow(1 - b, 0.7);
      fb.addColorStop(0, `rgba(255,240,200,${a})`); fb.addColorStop(0.35, `rgba(255,150,40,${a * 0.9})`); fb.addColorStop(0.7, `rgba(140,50,15,${a * 0.6})`); fb.addColorStop(1, 'rgba(60,30,20,0)');
      fctx.fillStyle = fb; fctx.beginPath(); fctx.arc(tp.x, tp.y, R0, 0, Math.PI * 2); fctx.fill();
      fctx.strokeStyle = `rgba(90,90,90,${0.55 * (1 - b)})`; fctx.lineWidth = 20 * (1 - b) + 2; fctx.beginPath(); fctx.arc(tp.x, tp.y, R0 * 1.25, 0, Math.PI * 2); fctx.stroke();
      fctx.strokeStyle = `rgba(255,210,120,${1 - b})`; fctx.lineWidth = 2;
      for (let k = 0; k < 16; k++) { const ang = k / 16 * Math.PI * 2 + (g.t0 % 7); const r1 = R0 * 0.35, r2 = R0 * (0.7 + 0.6 * b); fctx.beginPath(); fctx.moveTo(tp.x + Math.cos(ang) * r1, tp.y + Math.sin(ang) * r1); fctx.lineTo(tp.x + Math.cos(ang) * r2, tp.y + Math.sin(ang) * r2); fctx.stroke(); }
      for (let k = 0; k < 6; k++) { const ang = k / 6 * Math.PI * 2 + 0.4; fctx.fillStyle = `rgba(70,70,70,${0.35 * (1 - b)})`; fctx.beginPath(); fctx.arc(tp.x + Math.cos(ang) * R0 * 0.8, tp.y + Math.sin(ang) * R0 * 0.6 - b * 60, 26 + 30 * b, 0, Math.PI * 2); fctx.fill(); }
    } else grenades.splice(i, 1);
  }
}

/* ---------- pickups on the floor ---------- */
function choosePick() {
  const A = S.ammo[S.w];
  const w = { ammo: A.res < WPN[S.w].mag * 2 ? 2 : 0.6, med: S.hp < 300 ? 3 : S.hp < MAXHP ? 1 : 0.2, armor: S.armor < 50 ? 1.6 : 0.4, nade: S.nades < 2 ? 1.6 : 0.3 };
  for (const p of picks) w[p.type] *= 0.3;
  let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'ammo';
}
function spawnPick(type) {
  const P0 = PICK[type];
  const el = document.createElement('button'); el.className = 'crate';
  el.style.setProperty('--glow', P0.glow); el.style.setProperty('--pc', P0.color);
  el.innerHTML = P0.svg + `<b>${P0.label}</b>`; el.setAttribute('aria-label', 'Подобрать: ' + P0.label);
  const c = { el, type, t0: performance.now() }; const d = camDir();
  if (d && oriOK) { c.yaw = d.yaw + (Math.random() < 0.5 ? -1 : 1) * rnd(30, 110); c.pitch = rnd(-58, -36); }
  else { c.fixed = true; c.x = rnd(0.22, 0.78); c.y = rnd(0.4, 0.52); }
  el.addEventListener('pointerdown', e => { e.stopPropagation(); take(c); });
  fx.appendChild(el); picks.push(c);
  toast(`На полу: ${P0.label.toLowerCase()}${c.fixed ? ' — нажми на предмет' : ' — найди и нажми'}`);
}
function take(c) {
  if (S.state !== 'play' || S.dead) return;
  const i = picks.indexOf(c); if (i < 0) return; picks.splice(i, 1); c.el.remove();
  if (c.type === 'ammo') { S.ammo.ak.res += 60; S.ammo.pistol.res += 30; sfx.pick(); toast('+60 к автомату, +30 к пистолету', 1500); if (S.ammo[S.w].mag === 0) reload(); }
  else if (c.type === 'med') { S.hp = Math.min(MAXHP, S.hp + 150); sfx.heal(); vignette('green'); toast('+150 HP', 1200); sendHp(); }
  else if (c.type === 'armor') { S.armor = Math.min(MAXAR, S.armor + 100); sfx.armor(); vignette('blue'); toast('Броня +100', 1200); sendHp(); }
  else if (c.type === 'nade') { S.nades = Math.min(MAXNADE, S.nades + 1); sfx.pick(); toast('+1 граната', 1200); }
  updHud();
}
function clearPicks() { picks.forEach(c => c.el.remove()); picks.length = 0; $('arrow').style.display = 'none'; }
function placePicks(W, H, t) {
  let off = null;
  for (let i = picks.length - 1; i >= 0; i--) {
    const c = picks[i];
    if (t - c.t0 > 35000) { c.el.remove(); picks.splice(i, 1); continue; }
    const { x, y } = anchored(c, W, H);
    const visible = x > -50 && x < W + 50 && y > -50 && y < H + 50;
    c.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; c.el.style.display = visible ? '' : 'none';
    c.sx = x; c.sy = y; c.vis = visible;
    if (!visible) off = { x, y, type: c.type };
  }
  const ar = $('arrow');
  if (off && S.state === 'play') {
    const ang = Math.atan2(off.y - H / 2, off.x - W / 2), rx = W / 2 - 60, ry = H / 2 - 150;
    ar.style.display = 'block';
    ar.style.transform = `translate(${W / 2 + Math.cos(ang) * rx}px,${H / 2 + Math.sin(ang) * ry}px) translate(-50%,-50%)`;
    ar.firstChild.style.transform = `rotate(${ang}rad)`; $('arrowt').textContent = { ammo: 'патроны', med: 'аптечка', armor: 'броня', nade: 'граната' }[off.type];
  } else ar.style.display = 'none';
}

/* ---------- damage taken, death ---------- */
function takeHit(d, zone, w, from) {
  if (S.state !== 'play' || S.dead || performance.now() < S.shield) return false;
  const a = Math.min(S.armor, d); S.armor -= a; S.hp = Math.max(0, S.hp - (d - a));
  const allArmor = a > 0 && d - a === 0;
  hurtT = performance.now(); hurtRgb = allArmor ? '60,140,255' : '255,20,20';
  vignette(allArmor ? 'blue' : null); allArmor ? sfx.clank() : sfx.hurt();
  buzz(zone === 'head' || zone === 'nade' ? [80, 40, 80] : 60); shakeUntil = performance.now() + (zone === 'nade' ? 500 : 250);
  if (S.hp <= 0) die(zone, w, from);
  updHud(); return true;
}
function sendHp(extra) { const m = Object.assign({ t: 'hp', id: me.id, hp: S.hp, ar: S.armor }, extra || {}); applyHp(m); if (S.mode !== 'solo') netSend(m); }
function applyHp(m) {
  hpOf[m.id] = m.hp; arOf[m.id] = m.ar || 0;
  if (m.dead) {
    sc(m.by).k++; sc(m.id).d++;
    feedPush(`${nameOf(m.by)} → ${nameOf(m.id)}${m.z === 'head' ? ' · голова' : m.z === 'nade' ? ' · граната' : ''}`, m.by === me.id || m.id === me.id);
    if (m.by === me.id) {
      const n = nameOf(m.id).toUpperCase();
      banner(m.z === 'head' ? `ХЕДШОТ! ${n} ВЫБЫЛ` : `${n} ВЫБЫЛ`); sfx.kill(); buzz(120);
      confirmPhoto(m.id, m.z, m.w);
    }
  }
  updHud(); renderBoard();
}
function die(zone, w, from) {
  S.dead = true; stopFire(); S.aim = false; applyAim();
  const how = (ZN[zone] || '') + (WPN[w] ? ' · ' + WPN[w].name : '');
  const title = from && P(from) ? (zone === 'nade' ? `Тебя взорвал ${nameOf(from)}` : `Тебя подстрелил ${nameOf(from)}`) : 'Тебя подстрелили';
  let n = 5;
  const msg = () => showOv(`<div class="big red">${esc(title)}</div><p class="lab">${esc(how)}</p><div class="cnt r">${n}</div><p class="lab">Возрождение</p>`, true, { dark: true, title, big: String(n) });
  msg(); const iv = every(() => { n--; if (n <= 0) { clearInterval(iv); respawn(); } else msg(); }, 1000);
}
function respawn() {
  if (S.state !== 'play') return;
  S.dead = false; S.hp = MAXHP; S.armor = 0; S.shield = performance.now() + 3000; hideOv();
  sendHp(); toast('Щит на 3 секунды');
}

/* ---------- kill photos ---------- */
function queuePhoto(who, zone, w, d, solo) { photoReq = { who, zone, w, d, solo, t: performance.now() }; }
function makePhoto(t) {
  const q = photoReq; photoReq = null;
  const W = innerWidth, H = innerHeight, cw = 1080, ch = Math.round(cw * H / W);
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const now = new Date(), p2 = x => String(x).padStart(2, '0');
  // the solo kill is already counted when the photo is taken, a network kill is not yet
  const k = myScore().k + (q.solo || q.late ? 0 : 1), dd = myScore().d;
  drawKillPhoto(cv.getContext('2d'), cw, ch, snapshot(t), {
    zone: q.zone, d: q.d,
    line: `${nameOf(q.who)} · ${q.w === 'nade' ? 'Граната' : (WPN[q.w] || WPN.ak).name}${q.d ? ` · ${q.d} урона` : ''}`,
    score: `${me.name}  ${k} : ${dd}`,
    when: `${p2(now.getDate())}.${p2(now.getMonth() + 1)}.${now.getFullYear()} ${p2(now.getHours())}:${p2(now.getMinutes())}`
  });
  const entry = { who: q.who, zone: q.zone, t: q.t, ok: q.solo || !!q.late, blob: null, url: null };
  pending[q.who] = entry;
  cv.toBlob(b => { entry.blob = b; entry.url = URL.createObjectURL(b); settle(entry); }, 'image/jpeg', 0.9);
}
function confirmPhoto(who, zone, w) {
  const e = pending[who];
  if (e && performance.now() - e.t < 4000) { e.ok = true; settle(e); return; }
  // the confirmation beat the photo to the next frame: it is taken as an already-confirmed kill
  if (photoReq && photoReq.who === who) { photoReq.late = true; return; }
  // the lethal shot was not predicted (our copy of their HP lagged behind the network): take the photo now
  if (!photoReq) { queuePhoto(who, zone || 'body', w || S.w, 0, false); photoReq.late = true; }
}
function settle(e) {
  if (!e.ok || !e.blob || e.done) return;
  e.done = true; photos.push(e); if (pending[e.who] === e) delete pending[e.who];
  sfx.shutter(); toast('Фото убийства сохранено — оно будет в итогах', 1600);
}

/* ---------- tagging the opponents ---------- */
function enterTag() {
  clearTimers(); clearPicks(); hideOv(); showScreen(null);
  S.state = 'tag'; S.aim = false; applyAim(); myReady = false; NET.ready = new Set();
  V.clearTargets();
  tagQueue = enemies().map(e => e.id);
  document.body.classList.add('playing', 'tagging');
  $('tag').classList.add('on'); $('tag-sw').innerHTML = ''; $('tag-st').textContent = '';
  $('b-tag').disabled = false; $('b-skip').disabled = false;
  if (vm) vm.setVisible(false);
  renderTag(); wake();
}
function renderTag() {
  const cur = tagQueue[0], many = enemies().length > 1;
  $('tag-h').textContent = !cur ? 'Готово' : S.mode === 'solo' ? 'Запомни цель' : `Наведи на: ${nameOf(cur)}`;
  $('tag-p').textContent = many
    ? 'Наведи прицел на этого игрока так, чтобы были видны плечи и корпус, и нажми «Запомнить». Так игра поймёт, в кого ты попал. Своих по команде запоминать не нужно.'
    : 'Наведи прицел на соперника так, чтобы были видны плечи и корпус, и нажми «Запомнить». Игра запомнит цвета его одежды и не будет засчитывать попадания по другим людям.';
  $('tag-q').innerHTML = many ? enemies().map(e => `<span class="${V.targets[e.id] ? 'done' : e.id === cur ? 'cur' : ''}">${esc(e.name)}</span>`).join('') : '';
  $('b-skip').textContent = !cur ? 'Пропустить' : many ? `Пропустить ${nameOf(cur)}` : 'Пропустить — цель любой человек';
}
function doTag() {
  if (S.state !== 'tag' || myReady || !tagQueue.length) return;
  const id = tagQueue[0];
  const res = V.capture(cam.videoWidth / 2, cam.videoHeight / 2, id);
  if (!res) { $('tag-st').textContent = 'Не вижу человека. Наведи прицел так, чтобы в кадре были плечи и корпус.'; return; }
  $('tag-sw').innerHTML = res.swatches.map(c => `<i style="background:${c}"></i>`).join('');
  $('tag-st').textContent = `Запомнил: ${nameOf(id)}`;
  sfx.pick(); tagQueue.shift(); renderTag();
  if (!tagQueue.length) { $('b-tag').disabled = $('b-skip').disabled = true; setTimeout(ready, 800); }
}
function skipTag() { if (S.state !== 'tag' || myReady) return; tagQueue.shift(); renderTag(); if (!tagQueue.length) ready(); }
function ready() {
  if (S.state !== 'tag' || myReady) return;
  myReady = true; $('b-tag').disabled = $('b-skip').disabled = true;
  if (S.mode === 'solo') { startMatch(); return; }
  netSend({ t: 'ready' });
  if (NET.host) { NET.ready.add(me.id); checkAllReady(); }
  readyNote();
}
function readyNote() { if (S.state === 'tag' && myReady) $('tag-st').textContent = NET.host ? `Ждём остальных… готовы ${NET.ready.size} из ${players.length}` : 'Ждём остальных…'; }
function checkAllReady() { if (NET.host && S.state === 'tag' && players.every(p => NET.ready.has(p.id))) { netSend({ t: 'start' }); startMatch(); } else readyNote(); }

/* ---------- match flow ---------- */
function startMatch() {
  clearTimers(); clearPicks();
  Object.assign(S, { state: 'count', hp: MAXHP, armor: 0, nades: 1, w: 'ak', ammo: { ak: { mag: WPN.ak.mag, res: WPN.ak.res }, pistol: { mag: WPN.pistol.mag, res: WPN.pistol.res } }, aim: false, reloading: false, switching: false, dead: false, shots: 0, hits: 0, lastShot: 0, dur: S.mode === 'solo' ? 60 : 180 });
  for (const k in score) delete score[k];
  for (const p of players) { hpOf[p.id] = MAXHP; arOf[p.id] = 0; sc(p.id); }
  if (S.mode === 'solo') { hpOf.dummy = MAXHP; sc('dummy'); }
  feed.length = 0; renderFeed(); grenades.length = 0; lastTarget = null; focusId = null;
  photos.forEach(p => p.url && URL.revokeObjectURL(p.url)); photos = []; pending = {}; photoReq = null;
  $('tag').classList.remove('on'); document.body.classList.remove('tagging');
  applyAim(); showScreen(null); document.body.classList.add('playing'); wake(); updHud(); renderBoard();
  if (vm) { vm.setWeapon('ak', true); vm.setVisible(true); }
  $('timer').textContent = mmss(S.dur);
  let n = 3;
  const label = S.mode === 'solo' ? 'Тренировка 60 секунд' : S.mode === 'teams' ? 'Команды · 3 минуты' : players.length > 2 ? `Каждый сам за себя · ${players.length} игрока` : 'Дуэль 3 минуты';
  const show = () => showOv(`<div class="cnt r">${n}</div><p class="lab">${esc(label)}</p>`, false, { big: String(n) });
  show(); sfx.beep();
  every(() => {
    n--;
    if (n > 0) { show(); sfx.beep(); return; }
    clearTimers(); hideOv(); sfx.beep(true);
    S.state = 'play'; S.t0 = performance.now(); S.shield = S.t0 + 1000; nextPick = S.t0 + 12000; nextAmmo = 0;
    toast(S.mode === 'solo' ? 'Наведи прицел на цель и жми «Огонь»' : 'Бой!');
  }, 1000);
}
function endMatch(reason) {
  if (S.state === 'end') return;
  S.state = 'end'; clearTimers(); clearPicks(); grenades.length = 0; S.aim = false; applyAim(); updHud();
  if (R.active) R.stop();
  showResults(reason);
}
function showResults(reason) {
  $('toast').classList.remove('on');
  const acc = S.shots ? Math.round(S.hits / S.shots * 100) : 0, my = myScore();
  let head, body = '';
  if (S.mode === 'solo') {
    head = '<div class="big">Тренировка окончена</div>';
    body = `<div class="res"><div><b class="gold">${my.k}</b><span>целей</span></div><div><b>${S.hits}</b><span>попаданий</span></div><div><b>${acc}%</b><span>точность</span></div></div>`;
  } else {
    const rows = boardRows();
    let title, cls;
    if (S.mode === 'teams') {
      const tk = [0, 0]; for (const p of players) tk[p.team] += sc(p.id).k;
      const t = myTeam(), w = tk[t] > tk[1 - t] ? 1 : tk[t] < tk[1 - t] ? -1 : 0;
      title = w > 0 ? 'ПОБЕДА' : w < 0 ? 'ПОРАЖЕНИЕ' : 'НИЧЬЯ'; cls = w > 0 ? 'gold' : w < 0 ? 'red' : '';
      body = `<p class="lab">Красные <b class="r" style="color:#ff8080;font-size:22px">${tk[0]}</b> : <b class="r" style="color:#7fb6ff;font-size:22px">${tk[1]}</b> Синие</p>`;
    } else {
      const place = rows.findIndex(r => r.me), top = rows[0], tie = rows.length > 1 && rows[1].k === top.k && rows[1].d === top.d;
      title = place === 0 ? (tie ? 'НИЧЬЯ' : 'ПОБЕДА') : rows.length > 2 ? `${place + 1} МЕСТО` : 'ПОРАЖЕНИЕ';
      cls = place === 0 && !tie ? 'gold' : place > 0 ? 'red' : '';
    }
    head = `<div class="big ${cls}">${title}</div>` + (reason ? `<p class="lab">${esc(reason)}</p>` : '');
    body += `<table class="rt"><tr><td></td><td class="lab">Игрок</td><td class="lab">Убийств</td><td class="lab">Смертей</td></tr>${rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td class="${r.team >= 0 ? 't' + r.team : ''}">${esc(r.name)}</td><td>${r.k}</td><td>${r.d}</td></tr>`).join('')}</table><p class="lab">Точность ${acc}%</p>`;
  }
  const gallery = photos.length ? `<div class="gbox"><p class="lab">Фото убийств · ${photos.length}</p><div class="gal">${photos.map(p => `<img src="${p.url}" alt="Фото убийства">`).join('')}</div><div class="row"><button class="btn" id="b-pshare">Поделиться фото</button><button class="btn ghost" id="b-pdl">Скачать</button></div></div>` : '';
  const video = R.url ? `<div id="recbox"><p class="lab">Видео боя</p><video src="${R.url}#t=0.1" controls playsinline muted preload="metadata"></video><div class="row"><button class="btn" id="b-share">Поделиться</button><button class="btn ghost" id="b-dl">Скачать</button></div></div>`
    : R.active ? '<div id="recbox"><p class="lab">Сохраняю видео…</p></div>' : '';
  const canAgain = S.mode === 'solo' || players.length >= 2;
  showOv(head + body + gallery + video + `<div class="col">${canAgain ? `<button class="btn" id="b-again">${S.mode === 'solo' ? 'Ещё раз' : 'Реванш'}</button>` : ''}<button class="btn ghost" id="b-menu">В меню</button></div>`, true);
  if ($('b-again')) $('b-again').onclick = () => { if (S.mode !== 'solo') netSend({ t: 'again' }); startMatch(); };
  $('b-menu').onclick = toMenu;
  if ($('b-share')) { $('b-share').onclick = shareVideo; $('b-dl').onclick = downloadVideo; }
  if ($('b-pshare')) { $('b-pshare').onclick = sharePhotos; $('b-pdl').onclick = downloadPhotos; }
}
function toMenu() {
  clearTimers(); clearPicks(); grenades.length = 0; if (R.active) R.stop();
  S.state = 'menu'; S.aim = false; applyAim();
  document.body.classList.remove('playing', 'tagging'); $('tag').classList.remove('on');
  hideOv(); showScreen('menu'); setHint(''); $('low').style.opacity = 0;
  if (vm) { vm.setVisible(false); vm.render(); }
  fctx.clearRect(0, 0, fxc.width, fxc.height);
  netClose();
}

/* ---------- sharing ---------- */
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
function save(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
async function shareFiles(files, fallback) {
  if (navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files, title: 'AR Дуэль' }); } catch (e) {} }
  else fallback();
}
function shareVideo() { if (R.blob) shareFiles([new File([R.blob], `ar-duel-${stamp()}.${R.ext}`, { type: R.blob.type })], downloadVideo); }
function downloadVideo() { if (R.blob) save(R.blob, `ar-duel-${stamp()}.${R.ext}`); }
const photoFiles = () => photos.map((p, i) => new File([p.blob], `ar-duel-kill-${stamp()}-${i + 1}.jpg`, { type: 'image/jpeg' }));
function sharePhotos() { shareFiles(photoFiles(), downloadPhotos); }
function downloadPhotos() { photos.forEach((p, i) => setTimeout(() => save(p.blob, `ar-duel-kill-${stamp()}-${i + 1}.jpg`), i * 400)); }

/* ---------- recording ---------- */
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
function snapshot(t) {
  const A = S.ammo ? S.ammo[S.w] : { mag: 0, res: 0 }, play = S.state === 'play';
  const f = focusId || lastTarget || (enemies()[0] && enemies()[0].id);
  const xhc = $('xh').classList;
  return {
    W: innerWidth, H: innerHeight, video: cam, zoom: zoomNow(), shake: shakeNow,
    gl: vm ? $('gunCanvas') : null, gunOn: !!vm && (play || S.state === 'count') && !S.dead, fx: fxc,
    lowHp: play && S.hp <= 150 && !S.dead ? (1 - S.hp / 150) * 0.7 + 0.3 : 0,
    picks: picks.filter(c => c.vis).map(c => ({ x: c.sx, y: c.sy, type: c.type })),
    hurt: Math.max(0, 1 - (t - hurtT) / 450), hurtRgb,
    xh: play && !S.dead && !S.aim ? (xhc.contains('head') ? 'head' : xhc.contains('on') ? 'on' : xhc.contains('block') ? 'block' : 'idle') : null,
    hm: Math.max(0, 1 - (t - hmT) / 220), hmHead,
    dmg: dmgList.map(d => ({ x: d.x, y: d.y, v: d.v, head: d.head, age: t - d.t0 })),
    timer: $('timer').textContent, kills: myScore().k, deaths: myScore().d, hint: hintNow,
    eLabel: f ? nameOf(f) : 'Соперник', ehp: f && hpOf[f] != null ? hpOf[f] : MAXHP, eArmor: f ? arOf[f] || 0 : 0,
    hp: S.hp, armor: S.armor, nades: play || S.state === 'count' ? S.nades : null,
    mag: A.mag, res: A.res, magMax: WPN[S.w].mag, wName: WPN[S.w].name, lowAmmo: A.mag <= Math.ceil(WPN[S.w].mag / 4) && !S.reloading,
    banner: t - bannerT < 1600 ? { text: bannerText, age: t - bannerT } : null,
    feed: feed.filter(x => t - x.t0 < 6000).map(x => ({ text: x.text, mine: x.mine, age: t - x.t0 })),
    board: S.mode !== 'solo' && players.length > 2 ? boardRows() : null,
    aim: S.aim, firing: fireHeld, overlay: ovRec
  };
}

/* ---------- network: host relays everything (PeerJS, WebRTC) ---------- */
function peerOpts() { const h = Q.get('peerhost'); return h ? { host: h, port: +(Q.get('peerport') || 9000), path: '/', secure: false, debug: 1 } : { debug: 1 }; }
function netSend(m) {
  m.from = m.from || me.id;
  if (NET.host) route(m, me.id);
  else if (NET.hostConn && NET.hostConn.open) { try { NET.hostConn.send(m); } catch (e) {} }
}
function route(m, from) {
  if (m.to) {
    if (m.to === me.id) onMsg(m);
    else { const c = NET.conns.get(m.to); if (c && c.open) try { c.send(m); } catch (e) {} }
    return;
  }
  for (const [id, c] of NET.conns) if (id !== from && c.open) try { c.send(m); } catch (e) {}
  if (from !== me.id) onMsg(m);
}
function netErr(e) {
  const t = e && e.type;
  const m = t === 'peer-unavailable' ? 'Комната не найдена. Проверь код.' : t === 'full' ? 'Комната полная или бой уже идёт.' : (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') ? 'Нет связи с сервером комнат. Проверь интернет.' : 'Ошибка соединения: ' + (t || e);
  if (S.state === 'menu' || S.state === 'lobby') { netClose(); S.state = 'menu'; showScreen('menu'); setSt(m); }
  else toast(m, 3000);
}
function netClose() {
  const conns = [...NET.conns.values()], hc = NET.hostConn, p = NET.peer;
  NET.conns.clear(); NET.hostConn = null; NET.peer = null; NET.host = false;
  for (const c of conns) try { c.close(); } catch (e) {}
  try { hc && hc.close(); } catch (e) {} try { p && p.destroy(); } catch (e) {}
}
function broadcastLobby() { netSend({ t: 'lobby', players, mode: S.mode }); renderLobby(); }
function removePlayer(id) {
  if (!P(id)) return;
  const n = nameOf(id);
  players = players.filter(p => p.id !== id);
  if (S.state === 'lobby') { renderLobby(); return; }
  toast(`${n} вышел из игры`, 2500); renderBoard();
  if (['tag', 'count', 'play'].includes(S.state) && players.length < 2) endMatch(`${n} вышел из игры`);
  else if (S.state === 'tag') { tagQueue = tagQueue.filter(x => x !== id); renderTag(); if (NET.host) checkAllReady(); }
}
function onMsg(m) {
  if (!m || !m.t) return;
  switch (m.t) {
    case 'lobby': players = m.players || []; S.mode = m.mode; if (S.state === 'lobby') renderLobby(); break;
    case 'tag': players = m.players || players; S.mode = m.mode; enterTag(); break;
    case 'ready': if (NET.host) { NET.ready.add(m.from); checkAllReady(); } break;
    case 'start': case 'again': startMatch(); break;
    case 'hit': if (m.to === me.id) { const ok = takeHit(+m.d || 0, m.z, m.w, m.from); sendHp({ dead: ok && S.hp <= 0, by: m.from, z: m.z, w: m.w }); } break;
    case 'hp': applyHp(m); break;
    case 'left': removePlayer(m.id); break;
    case 'full': netErr({ type: 'full' }); break;
  }
}
async function hostRoom() {
  if (!(await prepare())) return;
  try { await peerLib; } catch (e) { setSt('Не загрузился сетевой модуль. Проверь интернет.'); return; }
  netClose();
  me.name = myName(); S.mode = 'ffa'; S.state = 'lobby'; NET.host = true; players = [];
  showScreen('lobby'); renderLobby(); $('lst').textContent = 'Создаю комнату';
  const open = () => {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const p = NET.peer = new Peer(PFX + code, peerOpts());
    p.on('open', id => {
      NET.code = code; NET.hostId = id; me.id = id;
      players = [{ id, name: me.name, team: 0 }];
      renderLobby();
    });
    p.on('connection', c => {
      c.on('open', () => {
        if (S.state !== 'lobby' || players.length >= MAXP) { try { c.send({ t: 'full' }); } catch (e) {} setTimeout(() => c.close(), 400); return; }
        NET.conns.set(c.peer, c);
      });
      c.on('data', m => {
        if (!m || !m.t) return;
        m.from = c.peer;
        if (m.t === 'hello') {
          if (!NET.conns.has(c.peer) || P(c.peer)) return;
          const t1 = players.filter(x => x.team === 1).length, t0 = players.length - t1;
          players.push({ id: c.peer, name: String(m.name || 'Игрок').slice(0, 14), team: t1 < t0 ? 1 : 0 });
          broadcastLobby(); sfx.beep(); return;
        }
        route(m, c.peer);
      });
      c.on('close', () => { if (!NET.conns.has(c.peer)) return; NET.conns.delete(c.peer); if (P(c.peer)) { netSend({ t: 'left', id: c.peer }); removePlayer(c.peer); } });
      c.on('error', () => {});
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
  netClose();
  me.name = myName(); S.mode = 'ffa'; S.state = 'lobby'; NET.host = false; NET.code = code; NET.hostId = PFX + code;
  players = [];
  showScreen('lobby'); renderLobby(); $('lst').textContent = 'Подключаюсь';
  const p = NET.peer = new Peer(undefined, peerOpts());
  p.on('open', id => {
    me.id = id;
    const c = p.connect(NET.hostId, { reliable: true });
    NET.hostConn = c;
    c.on('open', () => { c.send({ t: 'hello', name: me.name }); $('lst').textContent = 'Подключено'; });
    c.on('data', onMsg);
    c.on('close', () => {
      if (NET.hostConn !== c) return; NET.hostConn = null;
      if (S.state === 'lobby') { netErr({ type: 'full' }); return; }
      if (S.state !== 'menu' && S.state !== 'end') endMatch('Хост вышел из игры');
    });
    c.on('error', () => {});
  });
  p.on('error', netErr);
  setTimeout(() => { if (NET.peer === p && !(NET.hostConn && NET.hostConn.open) && S.state === 'lobby') netErr({ type: 'peer-unavailable' }); }, 15000);
}
function renderLobby() {
  $('code').textContent = NET.code || '····';
  $('plist').innerHTML = players.map(p => `<button data-id="${esc(p.id)}" class="${S.mode === 'teams' ? 't' + p.team : ''}"><i></i>${esc(p.name)}${p.id === me.id ? ' (ты)' : ''}<small>${p.id === NET.hostId ? 'хост' : ''}${S.mode === 'teams' ? (p.id === NET.hostId ? ' · ' : '') + (p.team ? 'синие' : 'красные') : ''}</small></button>`).join('');
  for (const b of document.querySelectorAll('#modes button')) b.classList.toggle('on', b.dataset.m === S.mode);
  $('modes').classList.toggle('ro', !NET.host);
  $('b-start').style.display = NET.host ? '' : 'none';
  $('b-start').disabled = players.length < 2;
  $('lsub').textContent = NET.host ? `Друзья вводят этот код у себя — до ${MAXP} игроков` : 'Ты в комнате';
  $('lst').textContent = NET.host ? (players.length < 2 ? 'Ждём игроков' : `Игроков: ${players.length} из ${MAXP}. Можно начинать${S.mode === 'teams' ? ' — нажми на игрока, чтобы сменить команду' : ''}`) : players.length ? 'Ждём, пока хост начнёт бой' : 'Подключаюсь';
}
function startFromLobby() {
  if (!NET.host || players.length < 2) return;
  netSend({ t: 'tag', players, mode: S.mode }); enterTag();
}
async function solo() {
  if (!(await prepare())) return;
  netClose();
  me.id = 'me'; me.name = myName(); S.mode = 'solo'; players = [{ id: me.id, name: me.name, team: 0 }];
  enterTag();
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
let shakeNow = [0, 0];
function frame(t) {
  requestAnimationFrame(frame);
  if (S.state === 'menu' || S.state === 'lobby') return;
  const W = innerWidth, H = innerHeight;
  V.detect(t);
  const play = S.state === 'play';
  if (play) {
    const left = S.dur - (t - S.t0) / 1000, sec = Math.ceil(left);
    if (sec !== lastLeft) { lastLeft = sec; $('timer').textContent = mmss(left); renderFeed(); }
    if (left <= 0) { endMatch(); return; }
    const A = S.ammo[S.w];
    if (A.res <= WPN[S.w].mag && !picks.some(p => p.type === 'ammo') && t > nextAmmo) { spawnPick('ammo'); nextAmmo = t + 8000; }
    else if (t > nextPick && picks.length < 2) { spawnPick(choosePick()); nextPick = t + rnd(18000, 28000); }
  }
  // crosshair: gold on a head, red on an opponent, grey on anyone else
  const r = (play || S.state === 'tag') && !S.dead ? probe(0, 0) : null;
  const who = r ? resolveWho(r.p) : null;
  focusId = who || null;
  const st = !r ? '' : S.state === 'tag' ? 'on' : !who ? 'block' : r.zone === 'head' ? 'head' : 'on';
  const xh = $('xh');
  xh.classList.toggle('on', st === 'on'); xh.classList.toggle('head', st === 'head'); xh.classList.toggle('block', st === 'block');
  if (V.people.some(p => resolveWho(p))) lastSeen = t;
  const A = S.ammo ? S.ammo[S.w] : null;
  setHint(!play || S.dead ? '' : st === 'block' ? 'ЭТО НЕ СОПЕРНИК' : A && A.mag + A.res === 0 ? (S.ammo[other(S.w)].mag + S.ammo[other(S.w)].res > 0 ? 'СМЕНИ ОРУЖИЕ' : 'ИЩИ ПАТРОНЫ НА ПОЛУ')
    : t - lastSeen > 1500 ? (S.mode === 'solo' ? 'НАЙДИ ЦЕЛЬ В КАДРЕ' : 'НАЙДИ СОПЕРНИКА') : S.reloading ? 'ПЕРЕЗАРЯДКА' : '');
  // shake
  const root = document.documentElement.style;
  shakeNow = t < shakeUntil ? [Math.random() * 14 - 7, Math.random() * 14 - 7] : [0, 0];
  root.setProperty('--sx', shakeNow[0] + 'px'); root.setProperty('--sy', shakeNow[1] + 'px');
  // gun
  const d = camDir(); let look = null;
  if (d && prevDir) { let dy = d.yaw - prevDir.yaw; dy = ((dy + 540) % 360) - 180; look = { dyaw: dy, dpitch: d.pitch - prevDir.pitch }; }
  prevDir = d;
  if (vm) {
    vm.setVisible((play || S.state === 'count') && !S.dead);
    if (t - lightT > 300) { lightT = t; vm.setLight(V.avg); }
    if (vm.setEnvFromVideo) vm.setEnvFromVideo(cam, t);
    vm.update(t, look); vm.render();
  } else svgGun(t, W, H, play);
  drawFx(t, W, H);
  placePicks(W, H, t);
  if (zones) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (zc.width !== Math.round(W * dpr)) { zc.width = Math.round(W * dpr); zc.height = Math.round(H * dpr); }
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0); dctx.clearRect(0, 0, W, H);
    V.drawDebug(dctx, (x, y) => toScreen(x, y), vScale(), p => {
      const w = resolveWho(p);
      const s = w && p.sims && p.sims[w] != null ? ' ' + Math.round(p.sims[w] * 100) + '%' : '';
      return { enemy: !!w, text: w ? nameOf(w).toUpperCase() + s : Object.keys(V.targets).length ? 'НЕ ЦЕЛЬ' : 'ЧЕЛОВЕК' };
    });
    for (const b of V.boxes) { const a = toScreen(b.x, b.y), s = vScale(); dctx.setLineDash([]); dctx.strokeStyle = 'rgba(120,200,255,.8)'; dctx.lineWidth = 1.5; dctx.strokeRect(a.x, a.y, b.w * s, b.h * s); }
  }
  if (photoReq) makePhoto(t);
  if (R.active) {
    $('rect').textContent = mmss(Math.floor((t - R.t0) / 1000));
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
  const s = S.aim ? Math.max(1.1, (H / 2 + 12) / gh) : 1, rot = (S.reloading ? 14 : 0) - kick * 3, gy = gunY + kick * 16;
  gun.style.transform = `translate(-50%,${gy}px) scale(${s}) rotate(${rot}deg)`;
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
$('nade').addEventListener('pointerdown', e => { e.preventDefault(); throwNade(); });
$('nadeIcon').innerHTML = PICK.nade.svg;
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
$('b-start').addEventListener('click', startFromLobby);
$('modes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !NET.host || S.state !== 'lobby') return;
  S.mode = b.dataset.m;
  if (S.mode === 'teams') players.forEach((p, i) => { p.team = i % 2; });
  broadcastLobby();
});
$('plist').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !NET.host || S.mode !== 'teams' || S.state !== 'lobby') return;
  const p = P(b.dataset.id); if (!p) return; p.team = 1 - p.team; broadcastLobby();
});
$('b-tag').addEventListener('click', doTag);
$('b-skip').addEventListener('click', skipTag);
$('code-in').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
$('code-in').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
addEventListener('keydown', e => {
  if (e.repeat || e.target.tagName === 'INPUT') return;
  if (S.state === 'tag' && e.code === 'Enter') doTag();
  if (S.state !== 'play') return;
  if (e.code === 'Space') { e.preventDefault(); startFire(); }
  if (e.code === 'KeyA') { S.aim = !S.aim; applyAim(); }
  if (e.code === 'KeyR') reload();
  if (e.code === 'KeyQ') switchWeapon();
  if (e.code === 'KeyG') throwNade();
  if (e.code === 'Digit1') switchWeapon('ak');
  if (e.code === 'Digit2') switchWeapon('pistol');
  if (e.code === 'KeyV') toggleRec();
});
addEventListener('keyup', e => { if (e.code === 'Space') stopFire(); });
document.addEventListener('contextmenu', e => e.preventDefault());
loadName(); updHud();
window.ARDuel = { sfxLoaded: () => Object.keys(samp), drawFx, grenades, S, V, R, NET, me, get players() { return players; }, score, hpOf, onMsg, takeHit, get vm() { return vm; }, switchWeapon, toggleRec, doTag, throwNade, spawnPick, take: () => picks[0] && take(picks[0]), get photos() { return photos; }, endMatch };
