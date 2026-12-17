// Match recording: every frame the camera, the 3D gun and a canvas copy of the HUD are drawn into one
// canvas, which MediaRecorder turns into a video together with the game's sounds. The HUD is redrawn
// here rather than captured, because a browser cannot record its own DOM.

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
const crateImg = new Image();
crateImg.src = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 62"><path d="M6 18 40 6l34 12v28L40 58 6 46z" fill="#59632a"/><path d="M6 18l34 12 34-12M40 30v28" fill="none" stroke="#2f3414" stroke-width="3"/><path d="M40 30 74 18v28L40 58z" fill="#000" opacity=".18"/><g fill="#ffcf3a"><rect x="13" y="29" width="5" height="13" rx="2"/><rect x="21" y="32" width="5" height="13" rx="2"/><rect x="29" y="35" width="5" height="13" rx="2"/></g></svg>');

function pill(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function text(c, s, x, y, size, color, align = 'left', weight = 700) {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 4; c.fillStyle = color; c.fillText(s, x, y); c.shadowBlur = 0;
}

// s: snapshot of everything on screen, in CSS pixels of the phone (W x H)
export function drawScene(c, cw, ch, s) {
  const W = s.W, H = s.H, k = cw / W;
  c.setTransform(k, 0, 0, k, 0, 0);
  c.globalAlpha = 1;
  // camera, cover-fitted, with aim zoom and hit shake
  const v = s.video;
  if (v && v.videoWidth) {
    const sc = Math.max(W / v.videoWidth, H / v.videoHeight) * s.zoom;
    const dw = v.videoWidth * sc, dh = v.videoHeight * sc;
    c.drawImage(v, (W - dw) / 2 + s.shake[0], (H - dh) / 2 + s.shake[1], dw, dh);
  } else { c.fillStyle = '#000'; c.fillRect(0, 0, W, H); }
  if (s.lowHp > 0) {
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, 'rgba(200,0,0,0)'); g.addColorStop(1, `rgba(200,0,0,${0.55 * s.lowHp})`);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  // crates and the gun
  for (const cr of s.crates) { c.drawImage(crateImg, cr.x - 48, cr.y - 37, 96, 74); text(c, '+60 патронов', cr.x, cr.y + 44, 15, '#ffd23f', 'center'); }
  if (s.gl && s.gunOn) c.drawImage(s.gl, 0, 0, W, H);
  // damage taken
  if (s.hurt > 0) {
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.65);
    g.addColorStop(0, 'rgba(255,20,20,0)'); g.addColorStop(1, `rgba(255,20,20,${0.85 * s.hurt})`);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  // crosshair, hit marker, damage numbers
  const cx = W / 2, cy = H / 2;
  if (s.xh) {
    c.fillStyle = s.xh === 'head' ? '#ffd23f' : s.xh === 'on' ? '#ff3b3b' : s.xh === 'block' ? '#9aa0a6' : '#fff';
    c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 3;
    c.fillRect(cx - 1, cy - 15, 2, 9); c.fillRect(cx - 1, cy + 6, 2, 9); c.fillRect(cx - 15, cy - 1, 9, 2); c.fillRect(cx + 6, cy - 1, 9, 2);
    c.beginPath(); c.arc(cx, cy, 2, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
  }
  if (s.hm > 0) {
    c.save(); c.translate(cx, cy); c.rotate(Math.PI / 4); c.globalAlpha = s.hm; c.fillStyle = s.hmHead ? '#ff3b3b' : '#fff';
    const sz = 1 + 0.3 * s.hm; c.scale(sz, sz);
    c.fillRect(-1, -22, 2, 12); c.fillRect(-1, 10, 2, 12); c.fillRect(-22, -1, 12, 2); c.fillRect(10, -1, 12, 2);
    c.restore();
  }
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
  if (s.hint) { c.font = `700 13px ${FONT}`; const hw = c.measureText(s.hint).width + 26; c.fillStyle = 'rgba(0,0,0,.35)'; pill(c, cx - hw / 2, 66, hw, 22, 11); c.fill(); text(c, s.hint, cx, 77, 13, '#fff', 'center'); }
  // enemy bar
  const ew = Math.min(W * 0.58, 240);
  text(c, `${s.eLabel} ${s.ehp}`, cx, 104, 13, '#fff', 'center');
  c.fillStyle = 'rgba(255,255,255,.22)'; pill(c, cx - ew / 2, 114, ew, 6, 3); c.fill();
  c.fillStyle = '#ff3b3b'; pill(c, cx - ew / 2, 114, Math.max(0.01, ew * s.ehp / 500), 6, 3); c.fill();
  // side bars
  const bh = Math.min(H * 0.3, 240), top = 150;
  text(c, String(s.hp), 20, 138, 17, '#fff', 'center');
  c.fillStyle = 'rgba(255,255,255,.22)'; pill(c, 18, top, 5, bh, 2.5); c.fill();
  c.fillStyle = s.hp <= 150 ? '#ff3b3b' : '#fff'; const hh = bh * s.hp / 500; pill(c, 18, top + bh - hh, 5, Math.max(0.01, hh), 2.5); c.fill();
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
  // overlays: countdown, death
  if (s.overlay) {
    c.fillStyle = s.overlay.dark ? 'rgba(6,7,9,.8)' : 'rgba(0,0,0,.25)'; c.fillRect(0, 0, W, H);
    if (s.overlay.title) text(c, s.overlay.title, cx, H * 0.42, 40, '#ff3b3b', 'center');
    if (s.overlay.big) text(c, s.overlay.big, cx, H * 0.52, 110, '#fff', 'center');
  }
  // watermark
  c.globalAlpha = 0.85;
  text(c, 'AR ДУЭЛЬ', cx, H - 22, 15, '#fff', 'center');
  text(c, 'shohruh-pixel.github.io/ar-duel', cx, H - 8, 10, 'rgba(255,255,255,.7)', 'center', 600);
  c.globalAlpha = 1;
}
