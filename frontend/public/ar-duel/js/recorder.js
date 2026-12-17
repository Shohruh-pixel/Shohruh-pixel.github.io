// Match recording and kill photos. Every frame the camera, the 3D gun, the 2D effects and a canvas copy
// of the HUD are drawn into one canvas, which MediaRecorder turns into a video together with the
// game's sounds. The HUD is redrawn here rather than captured, because a browser cannot record its
// own DOM.
import { PICK, img } from './art.js?v=3';

export function createRecorder() {
  const R = {
    supported: !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream),
    active: false, blob: null, url: null, mime: '', ext: 'mp4', t0: 0, onready: null
  };
  let canvas = null, ctx = null, mr = null, chunks = [];
  const pick = () => {
    const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (const m of list) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {} }
    return '';
  };
  R.start = (w, h, audioStream) => {
    if (!R.supported || R.active) return false;
    canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    const st = canvas.captureStream(30);
    if (audioStream) audioStream.getAudioTracks().forEach(t => st.addTrack(t));
    const mime = pick();
    try { mr = new MediaRecorder(st, mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : { videoBitsPerSecond: 6e6 }); }
    catch (e) { canvas.remove(); return false; }
    R.mime = mr.mimeType || mime || 'video/webm';
    R.ext = /mp4/.test(R.mime) ? 'mp4' : 'webm';
    chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      R.blob = new Blob(chunks, { type: R.mime.split(';')[0] });
      if (R.url) URL.revokeObjectURL(R.url);
      R.url = URL.createObjectURL(R.blob);
      canvas.remove(); canvas = null; ctx = null;
      R.onready && R.onready(R);
    };
    mr.start(1000);
    R.active = true; R.t0 = performance.now();
    return true;
  };
  R.stop = () => { if (!R.active) return; R.active = false; try { mr.stop(); } catch (e) {} };
  R.frame = (draw) => { if (R.active && ctx) draw(ctx, canvas.width, canvas.height); };
  R.clear = () => { if (R.url) URL.revokeObjectURL(R.url); R.url = null; R.blob = null; };
  return R;
}

const FONT = 'Rajdhani, Inter, sans-serif';
function pill(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function text(c, s, x, y, size, color, align = 'left', weight = 700) {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 4; c.fillStyle = color; c.fillText(s, x, y); c.shadowBlur = 0;
}
function camera(c, s) {
  const W = s.W, H = s.H, v = s.video;
  if (v && v.videoWidth) {
    const sc = Math.max(W / v.videoWidth, H / v.videoHeight) * s.zoom;
    const dw = v.videoWidth * sc, dh = v.videoHeight * sc;
    c.drawImage(v, (W - dw) / 2 + s.shake[0], (H - dh) / 2 + s.shake[1], dw, dh);
  } else { c.fillStyle = '#000'; c.fillRect(0, 0, W, H); }
}
function edge(c, W, H, rgb, a) {
  const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.68);
  g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},${a})`);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
}
function picks(c, s) {
  for (const p of s.picks) {
    const P = PICK[p.type], im = img(p.type);
    c.save(); c.shadowColor = P.glow; c.shadowBlur = 16; if (im.complete) c.drawImage(im, p.x - 48, p.y - 37, 96, 74); c.restore();
    text(c, P.label, p.x, p.y + 44, 15, P.color, 'center');
  }
}
function crosshair(c, cx, cy, kind) {
  c.fillStyle = kind === 'head' ? '#ffd23f' : kind === 'on' ? '#ff3b3b' : kind === 'block' ? '#9aa0a6' : '#fff';
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 3;
  c.fillRect(cx - 1, cy - 15, 2, 9); c.fillRect(cx - 1, cy + 6, 2, 9); c.fillRect(cx - 15, cy - 1, 9, 2); c.fillRect(cx + 6, cy - 1, 9, 2);
  c.beginPath(); c.arc(cx, cy, 2, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
}
function hitmarker(c, cx, cy, a, head) {
  c.save(); c.translate(cx, cy); c.rotate(Math.PI / 4); c.globalAlpha = a; c.fillStyle = head ? '#ff3b3b' : '#fff';
  const sz = 1 + 0.3 * a; c.scale(sz, sz);
  c.fillRect(-1, -22, 2, 12); c.fillRect(-1, 10, 2, 12); c.fillRect(-22, -1, 12, 2); c.fillRect(10, -1, 12, 2);
  c.restore();
}
function watermark(c, W, H, a = 0.85) {
  c.globalAlpha = a;
  text(c, 'AR ДУЭЛЬ', W / 2, H - 22, 15, '#fff', 'center');
  text(c, 'shohruh-pixel.github.io/ar-duel', W / 2, H - 8, 10, 'rgba(255,255,255,.7)', 'center', 600);
  c.globalAlpha = 1;
}

// s: snapshot of everything on screen, in CSS pixels of the phone (W x H)
export function drawScene(c, cw, ch, s) {
  const W = s.W, H = s.H, k = cw / W;
  c.setTransform(k, 0, 0, k, 0, 0);
  c.globalAlpha = 1;
  camera(c, s);
  if (s.lowHp > 0) edge(c, W, H, '200,0,0', 0.55 * s.lowHp);
  picks(c, s);
  if (s.gl && s.gunOn) c.drawImage(s.gl, 0, 0, W, H);
  if (s.fx) c.drawImage(s.fx, 0, 0, W, H);
  if (s.hurt > 0) edge(c, W, H, s.hurtRgb || '255,20,20', 0.85 * s.hurt);
  const cx = W / 2, cy = H / 2;
  if (s.xh) crosshair(c, cx, cy, s.xh);
  if (s.hm > 0) hitmarker(c, cx, cy, s.hm, s.hmHead);
  for (const d of s.dmg) {
    const p = d.age / 750; if (p >= 1) continue;
    const a = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
    const sc = p < 0.15 ? 0.6 + 0.55 * (p / 0.15) : 1.15 - 0.15 * Math.min(1, (p - 0.15) / 0.3);
    c.save(); c.globalAlpha = Math.max(0, a); c.translate(d.x, d.y - 60 * Math.max(0, p - 0.15)); c.scale(sc, sc);
    text(c, String(d.v), 0, 0, d.head ? 40 : 30, d.head ? '#ffd23f' : '#fff', 'center'); c.restore();
  }
  // top bar
  c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,255,255,.75)'; c.fillStyle = 'rgba(10,12,16,.35)';
  c.beginPath(); c.arc(34, 32, 18, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillStyle = '#fff'; c.fillRect(28, 25, 4, 14); c.fillRect(36, 25, 4, 14);
  text(c, s.timer, 62, 32, 17, '#fff');
  c.font = `700 17px ${FONT}`; const scoreW = c.measureText(`${s.kills} : ${s.deaths}`).width + 20;
  c.fillStyle = 'rgba(10,12,16,.35)'; pill(c, W - 16 - scoreW, 20, scoreW, 24, 12); c.fill();
  text(c, `${s.kills}`, W - 16 - scoreW + 10, 32, 17, '#ffd23f'); text(c, ` : ${s.deaths}`, W - 16 - scoreW + 10 + c.measureText(`${s.kills}`).width, 32, 17, '#fff');
  (s.board || []).forEach((b, i) => text(c, `${b.name}  ${b.k}`, W - 18, 58 + i * 16, 12, b.me ? '#ffd23f' : b.team === 1 ? '#7fb6ff' : b.team === 0 ? '#ff8080' : 'rgba(255,255,255,.85)', 'right'));
  (s.feed || []).forEach((f, i) => { const a = f.age < 5000 ? 1 : Math.max(0, 1 - (f.age - 5000) / 1000); if (a > 0) { c.globalAlpha = a; text(c, f.text, 18, 60 + i * 17, 13, f.mine ? '#ffd23f' : '#fff'); c.globalAlpha = 1; } });
  if (s.hint) { c.font = `700 13px ${FONT}`; const hw = c.measureText(s.hint).width + 26; c.fillStyle = 'rgba(0,0,0,.35)'; pill(c, cx - hw / 2, 66, hw, 22, 11); c.fill(); text(c, s.hint, cx, 77, 13, '#fff', 'center'); }
  // enemy bar
  const ew = Math.min(W * 0.58, 240);
  text(c, `${s.eLabel} ${s.ehp}`, cx, 104, 13, '#fff', 'center');
  c.fillStyle = 'rgba(255,255,255,.22)'; pill(c, cx - ew / 2, 114, ew, 6, 3); c.fill();
  c.fillStyle = '#ff3b3b'; pill(c, cx - ew / 2, 114, Math.max(0.01, ew * s.ehp / 500), 6, 3); c.fill();
  if (s.eArmor > 0) { c.fillStyle = '#4f95f0'; pill(c, cx - ew / 2, 122, Math.max(0.01, ew * s.eArmor / 150), 3, 1.5); c.fill(); }
  // side bars
  const bh = Math.min(H * 0.3, 240), top = 150;
  text(c, String(s.hp), 20, 138, 17, '#fff', 'center');
  c.fillStyle = 'rgba(255,255,255,.22)'; pill(c, 18, top, 5, bh, 2.5); c.fill();
  c.fillStyle = s.hp <= 150 ? '#ff3b3b' : '#fff'; const hh = bh * s.hp / 500; pill(c, 18, top + bh - hh, 5, Math.max(0.01, hh), 2.5); c.fill();
  if (s.armor > 0) { const ah = bh * s.armor / 150; c.fillStyle = '#4f95f0'; pill(c, 27, top + bh - ah, 4, Math.max(0.01, ah), 2); c.fill(); text(c, `+${s.armor}`, 22, top + bh + 14, 12, '#7fb6ff', 'center'); }
  text(c, String(s.mag), W - 22, 138, 17, '#fff', 'center');
  text(c, `/ ${s.res}`, W - 22, 156, 12, 'rgba(255,255,255,.6)', 'center');
  const segs = Math.round(bh / 8), lit = Math.round(segs * s.mag / s.magMax);
  for (let i = 0; i < segs; i++) { c.fillStyle = i < lit ? '#fff' : 'rgba(255,255,255,.25)'; c.fillRect(W - 27, top + 16 + bh - (i + 1) * 8, 9, 5); }
  text(c, s.wName, W - 22, top + bh + 34, 12, 'rgba(255,255,255,.8)', 'center');
  if (s.lowAmmo) text(c, 'МАЛО ПАТРОНОВ', W - 20, H - 140, 13, '#ffd23f', 'right');
  if (s.banner) {
    const p = s.banner.age / 1600;
    if (p < 1) { const a = p < 0.12 ? p / 0.12 : p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1; const sc = p < 0.12 ? 1.6 - 0.6 * (p / 0.12) : 1; c.save(); c.globalAlpha = a; c.translate(cx, H * 0.34); c.scale(sc, sc); text(c, s.banner.text, 0, 0, Math.min(34, W * 0.076), '#ff3b3b', 'center'); c.restore(); }
  }
  // buttons, as on screen
  c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.75)';
  c.fillStyle = s.aim ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.08)';
  c.beginPath(); c.arc(60, H - 68, 38, 0, Math.PI * 2); c.fill(); c.stroke();
  text(c, 'ПРИЦЕЛ', 60, H - 68, 12, s.aim ? '#111' : '#fff', 'center');
  c.fillStyle = s.firing ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.08)';
  c.beginPath(); c.arc(W - 66, H - 74, 44, 0, Math.PI * 2); c.fill(); c.stroke();
  text(c, 'ОГОНЬ', W - 66, H - 74, 12, '#fff', 'center');
  if (s.nades != null) {
    c.fillStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.arc(50, H - 160, 26, 0, Math.PI * 2); c.fill();
    const im = img('nade'); if (im.complete) c.drawImage(im, 32, H - 177, 36, 28);
    text(c, String(s.nades), 70, H - 140, 13, '#fff', 'center');
  }
  // overlays: countdown, death
  if (s.overlay) {
    c.fillStyle = s.overlay.dark ? 'rgba(6,7,9,.8)' : 'rgba(0,0,0,.25)'; c.fillRect(0, 0, W, H);
    if (s.overlay.title) text(c, s.overlay.title, cx, H * 0.42, 34, '#ff3b3b', 'center');
    if (s.overlay.big) text(c, s.overlay.big, cx, H * 0.52, 110, '#fff', 'center');
  }
  watermark(c, W, H);
}

// A still for sharing: the moment of the kill, framed like a sports photo card.
export function drawKillPhoto(c, cw, ch, s, info) {
  const W = s.W, H = s.H, k = cw / W;
  c.setTransform(k, 0, 0, k, 0, 0);
  camera(c, s);
  if (s.gl && s.gunOn) c.drawImage(s.gl, 0, 0, W, H);
  if (s.fx) c.drawImage(s.fx, 0, 0, W, H);
  edge(c, W, H, '0,0,0', 0.55);
  const cx = W / 2, cy = H / 2;
  if (info.zone !== 'nade') { crosshair(c, cx, cy, info.zone === 'head' ? 'head' : 'on'); hitmarker(c, cx, cy, 1, info.zone === 'head'); }
  text(c, String(info.d), cx + 34, cy - 38, info.zone === 'head' ? 44 : 34, info.zone === 'head' ? '#ffd23f' : '#fff', 'left');
  // top band
  const g = c.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, W, 150);
  text(c, info.zone === 'head' ? 'ХЕДШОТ' : info.zone === 'nade' ? 'ГРАНАТА' : 'УСТРАНЁН', cx, 46, Math.min(52, W * 0.13), '#ff3b3b', 'center');
  text(c, info.line, cx, 86, 17, '#fff', 'center', 600);
  // bottom band
  const g2 = c.createLinearGradient(0, H - 130, 0, H); g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,.8)');
  c.fillStyle = g2; c.fillRect(0, H - 130, W, 130);
  text(c, info.score, cx, H - 64, 26, '#ffd23f', 'center');
  text(c, info.when, cx, H - 42, 12, 'rgba(255,255,255,.7)', 'center', 600);
  watermark(c, W, H, 1);
}
