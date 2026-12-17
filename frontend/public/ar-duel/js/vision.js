// Seeing people: MediaPipe pose landmarks turned into hit zones (head circle, torso quad, neck and
// limb capsules), a colour signature of each person's clothes so the game can tell the tagged
// opponent from anyone else in the room, and the average colour of the frame for lighting the gun.
// Falls back to the old COCO-SSD person boxes if MediaPipe cannot start on this device.

const loadJS = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load ' + src)); document.head.appendChild(s); });
const vis = p => p && p.v > 0.5;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });

export function createVision(video, U) {
  const V = { mode: null, people: [], targets: {}, boxes: [], avg: [140, 140, 140], lastT: 0, busy: false, sampleT: 0, checker: 'none' };
  let pl = null, coco = null, od = null, odT = 0, odEvery = 200, blindSince = 0, mpMod = null, mpFiles = null;

  V.load = async () => {
    if (window.AR_FAKE_POSE) { pl = window.AR_FAKE_POSE; V.mode = 'pose'; if (window.AR_FAKE_OBJ) { od = window.AR_FAKE_OBJ; V.checker = 'fake'; } return; }
    try {
      const mod = await import(U.mp + '/vision_bundle.mjs');
      const files = await mod.FilesetResolver.forVisionTasks(U.mp + '/wasm');
      const o = d => ({ baseOptions: { modelAssetPath: U.poseModel, delegate: d }, runningMode: 'VIDEO', numPoses: 3, minPoseDetectionConfidence: 0.6, minPosePresenceConfidence: 0.6, minTrackingConfidence: 0.6 });
      try { pl = await mod.PoseLandmarker.createFromOptions(files, o('GPU')); }
      catch (e) { pl = await mod.PoseLandmarker.createFromOptions(files, o('CPU')); }
      V.mode = 'pose'; mpMod = mod; mpFiles = files;
      // A second, independent opinion: a plain person detector with no tracking. Pose tracking can
      // keep following a crumpled blanket it once took for a person; a hit only counts on someone
      // both models see.
      if (window.AR_FAKE_OBJ) { od = window.AR_FAKE_OBJ; V.checker = 'fake'; }
      else { try { od = await makeOD('GPU'); V.checker = 'GPU'; } catch (e) { try { od = await makeOD('CPU'); V.checker = 'CPU'; odEvery = 400; } catch (e2) { od = null; V.checker = 'none'; } } }
      return;
    } catch (e) { console.warn('pose unavailable, falling back to boxes', e); }
    await loadJS(U.tf); await loadJS(U.coco);
    try { await tf.setBackend('webgl'); } catch (e) {}
    await tf.ready();
    coco = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    V.mode = 'box';
  };

  V.detect = (t) => {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || video.readyState < 2 || t - V.lastT < 33) return;
    if (V.mode === 'pose') {
      V.lastT = t;
      let r; try { r = pl.detectForVideo(video, t); } catch (e) { V.err = String(e); return; }
      V.people = track((r.landmarks || []).map(lm => fromPose(lm, vw, vh)).filter(Boolean));
      if (od && t - odT >= odEvery) {
        odT = t;
        try {
          const o = od.detectForVideo(video, t);
          V.boxes = (o.detections || []).filter(d => d.categories && d.categories[0] && d.categories[0].categoryName === 'person' && d.categories[0].score >= 0.4)
            .map(d => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height }));
          for (const p of V.people) if (boxHas(p)) p.verT = t;
          // A detector that never sees anyone while the pose model sees a steady person for 5 s is
          // probably broken on this GPU: rebuild it on the CPU once.
          const steady = V.people.some(p => p.age > 30);
          if (V.checker === 'GPU' && steady && !V.boxes.length) { blindSince = blindSince || t; if (t - blindSince > 5000) switchCPU(); } else blindSince = 0;
        } catch (e) { V.err = String(e); }
      }
      for (const p of V.people) p.ok = od ? t - (p.verT || -1e9) < 900 : p.age >= 4 && p.plausible;
    } else if (V.mode === 'box' && !V.busy) {
      V.busy = true; V.lastT = t;
      coco.detect(video, 6, 0.5).then(p => { V.people = track(p.filter(o => o.class === 'person').map(o => fromBox(o.bbox, vw, vh))); })
        .catch(() => {}).finally(() => { V.busy = false; for (const p of V.people) p.ok = true; });
    }
    if (t - V.sampleT > 150) sample(t);
  };

  // carry colour scores across frames: MediaPipe does not keep person ids, so match by position
  function track(next) {
    for (const p of next) {
      let best = null, bd = Infinity;
      for (const q of V.people) { const d = Math.hypot(p.cx - q.cx, p.cy - q.cy); if (d < bd) { bd = d; best = q; } }
      if (best && bd < Math.max(p.S, 40) * 1.6) { p.sims = best.sims; p.sig = best.sig; p.who = best.who; p.verT = best.verT; p.age = (best.age || 0) + 1; p.ok = best.ok; }
      else p.age = 1;
    }
    return next;
  }

  async function makeOD(delegate) {
    return mpMod.ObjectDetector.createFromOptions(mpFiles, { baseOptions: { modelAssetPath: U.objModel, delegate }, runningMode: 'VIDEO', scoreThreshold: 0.35, maxResults: 6, categoryAllowlist: ['person'] });
  }
  async function switchCPU() {
    if (V.checker !== 'GPU') return; V.checker = 'switching';
    try { const n = await makeOD('CPU'); try { od.close(); } catch (e) {} od = n; V.checker = 'CPU'; odEvery = 400; }
    catch (e) { V.checker = 'GPU'; }
    blindSince = 0;
  }
  function boxHas(p) {
    const c = V.center(p);
    return V.boxes.some(b => { const mx = b.w * 0.12, my = b.h * 0.12; return c.x > b.x - mx && c.x < b.x + b.w + mx && c.y > b.y - my && c.y < b.y + b.h + my; });
  }

  /* ---------- people as hit zones ---------- */
  function fromPose(lm, vw, vh) {
    const P = lm.map(l => ({ x: l.x * vw, y: l.y * vh, v: l.visibility ?? 1 }));
    const face = [0, 2, 5, 7, 8].map(i => P[i]).filter(vis);
    const ls = P[11], rs = P[12], lh = P[23], rh = P[24];
    // a person needs a convincing head or shoulders, and a head that sits above the shoulders
    const strong = [0, 7, 8, 11, 12].filter(i => P[i].v > 0.65).length;
    if (strong < 2) return null;
    const shoulders = vis(ls) && vis(rs);
    const ears = vis(P[7]) && vis(P[8]) ? dist(P[7], P[8]) : 0;
    let sw = shoulders ? dist(ls, rs) : ears * 2.3;
    if (!sw && face.length >= 2) sw = Math.max(...face.map(a => Math.max(...face.map(b => dist(a, b))))) * 3;
    const S = Math.max(sw, 12);
    const person = { kind: 'pose', P, S, limbs: [], head: null, torso: null, neck: null };
    if (face.length) {
      const cx = face.reduce((s, p) => s + p.x, 0) / face.length, cy = face.reduce((s, p) => s + p.y, 0) / face.length;
      const r = Math.max(ears * 0.62, S * 0.3);
      person.head = { x: cx, y: cy - r * 0.12, r };
    }
    if (shoulders) {
      let LH = lh, RH = rh;
      if (!(vis(lh) && vis(rh))) { // hips hidden (behind the sofa): extend the torso down from the shoulders
        const dx = rs.x - ls.x, dy = rs.y - ls.y; const n = Math.hypot(dx, dy) || 1;
        let px = -dy / n, py = dx / n; if (py < 0) { px = -px; py = -py; }
        const L = sw * 1.35; LH = { x: ls.x + px * L, y: ls.y + py * L }; RH = { x: rs.x + px * L, y: rs.y + py * L };
      }
      const c = { x: (ls.x + rs.x + RH.x + LH.x) / 4, y: (ls.y + rs.y + RH.y + LH.y) / 4 };
      // sorted around the centre so a person seen side-on gives a proper quad, not a bow tie
      const q = [ls, rs, RH, LH].sort((m, n) => Math.atan2(m.y - c.y, m.x - c.x) - Math.atan2(n.y - c.y, n.x - c.x));
      person.torso = q.map(p => ({ x: c.x + (p.x - c.x) * 1.14, y: c.y + (p.y - c.y) * 1.08 }));
      person.torsoS = [ls, rs, RH, LH];
      if (person.head) person.neck = { a: mid(ls, rs), b: person.head, r: S * 0.14 };
    }
    for (const [a, b, k] of [[11, 13, 0.11], [13, 15, 0.09], [12, 14, 0.11], [14, 16, 0.09], [23, 25, 0.16], [25, 27, 0.12], [24, 26, 0.16], [26, 28, 0.12]]) {
      if (P[a].v > 0.55 && P[b].v > 0.55) person.limbs.push({ a: P[a], b: P[b], r: S * k });
    }
    const pts = P.filter(vis);
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - (person.head ? person.head.r : 0), y1 = Math.max(...ys);
    person.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    person.cx = (x0 + x1) / 2; person.cy = (y0 + y1) / 2;
    person.k = Math.max(0.34, Math.min(1, S / (0.16 * Math.min(vw, vh))));
    const sm = vis(ls) && vis(rs) ? mid(ls, rs) : null;
    person.plausible = !(sm && person.head && person.head.y > sm.y + S * 0.3) && S > Math.min(vw, vh) * 0.025;
    return person;
  }
  function fromBox([x, y, w, h], vw, vh) {
    return { ok: true, kind: 'box', box: { x, y, w, h }, cx: x + w / 2, cy: y + h / 2, S: w * 0.6, k: h < vh * 0.3 ? 0.34 : 1, limbs: [] };
  }

  const segDist = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y; const L = dx * dx + dy * dy || 1; let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const inQuad = (p, q) => { let inside = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { if ((q[i].y > p.y) !== (q[j].y > p.y) && p.x < (q[j].x - q[i].x) * (p.y - q[i].y) / (q[j].y - q[i].y) + q[i].x) inside = !inside; } return inside; };
  function zoneAt(p, x, y) {
    const pt = { x, y };
    if (p.kind === 'box') { const b = p.box; if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) return null; return y < b.y + b.h * 0.2 ? 'head' : y < b.y + b.h * 0.6 ? 'body' : 'limb'; }
    if (p.head && Math.hypot(x - p.head.x, y - p.head.y) <= p.head.r) return 'head';
    if (p.neck && segDist(pt, p.neck.a, p.neck.b) <= p.neck.r) return 'body';
    if (p.torso && inQuad(pt, p.torso)) return 'body';
    for (const l of p.limbs) if (segDist(pt, l.a, l.b) <= l.r) return 'limb';
    return null;
  }
  // The person in front (largest on screen) whose zone contains the point. Who that person is gets
  // decided by the caller from p.who: someone nobody tagged soaks the shot up.
  V.probe = (x, y) => {
    let best = null;
    for (const p of V.people) { if (!p.ok) continue; const z = zoneAt(p, x, y); if (z && (!best || p.S > best.p.S)) best = { zone: z, p }; }
    return best;
  };
  V.center = p => {
    if (p.torso) return { x: p.torso.reduce((s, q) => s + q.x, 0) / 4, y: p.torso.reduce((s, q) => s + q.y, 0) / 4 };
    return { x: p.cx, y: p.cy };
  };

  /* ---------- clothing colours ---------- */
  const sc = document.createElement('canvas');
  const sx = sc.getContext('2d', { willReadFrequently: true });
  let img = null, IW = 0, IH = 0, fx = 1;
  function grab() {
    const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return false;
    IW = 160; IH = Math.round(160 * vh / vw); fx = IW / vw;
    if (sc.width !== IW || sc.height !== IH) { sc.width = IW; sc.height = IH; }
    sx.drawImage(video, 0, 0, IW, IH);
    img = sx.getImageData(0, 0, IW, IH).data;
    return true;
  }
  const NB = 28;
  function bin(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
    if (s < 0.22 || v < 0.16) return v < 0.16 ? 0 : v < 0.45 ? 1 : v < 0.75 ? 2 : 3;
    let h; const d = mx - mn;
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    return 4 + Math.floor(h / 30) * 2 + (v < 0.55 ? 0 : 1);
  }
  function px(x, y, H) {
    const ix = Math.round(x * fx), iy = Math.round(y * fx);
    if (ix < 0 || iy < 0 || ix >= IW || iy >= IH) return 0;
    const i = (iy * IW + ix) * 4; H[bin(img[i], img[i + 1], img[i + 2])]++; return 1;
  }
  function signature(p) {
    const t = new Float32Array(NB), l = new Float32Array(NB); let tn = 0, ln = 0;
    if (p.kind === 'pose' && p.torso) {
      const [a, b, c, d] = p.torsoS; // ls, rs, rh, lh
      for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) {
        const u = 0.2 + i * 0.12, v = 0.14 + j * 0.12;
        const top = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, bot = { x: d.x + (c.x - d.x) * u, y: d.y + (c.y - d.y) * u };
        tn += px(top.x + (bot.x - top.x) * v, top.y + (bot.y - top.y) * v, t);
      }
      for (const [ai, bi] of [[23, 25], [24, 26]]) {
        const A = p.P[ai], B = p.P[bi]; if (!(A.v > 0.55 && B.v > 0.55)) continue;
        for (let k = 0; k < 6; k++) { const s = 0.15 + k * 0.14; ln += px(A.x + (B.x - A.x) * s, A.y + (B.y - A.y) * s, l); }
      }
    } else if (p.box) {
      const bx = p.box;
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) tn += px(bx.x + bx.w * (0.3 + i * 0.08), bx.y + bx.h * (0.25 + j * 0.05), t);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) ln += px(bx.x + bx.w * (0.32 + i * 0.12), bx.y + bx.h * (0.62 + j * 0.06), l);
    }
    return { t, tn, l, ln };
  }
  const inter = (x, xn, y, yn) => { let s = 0; for (let i = 0; i < NB; i++) s += Math.min(x[i] / xn, y[i] / yn); return s; };
  function similarity(a, b) {
    let s = 0, w = 0;
    if (a.tn >= 8 && b.tn >= 8) { s += 0.72 * inter(a.t, a.tn, b.t, b.tn); w += 0.72; }
    if (a.ln >= 4 && b.ln >= 4) { s += 0.28 * inter(a.l, a.ln, b.l, b.ln); w += 0.28; }
    return w ? s / w : null;
  }
  function sample(t) {
    V.sampleT = t;
    if (!grab()) return;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < img.length; i += 4 * 29) { r += img[i]; g += img[i + 1]; b += img[i + 2]; n++; }
    V.avg = [r / n, g / n, b / n];
    const ids = Object.keys(V.targets);
    for (const p of V.people) {
      p.sig = signature(p);
      if (!ids.length) continue;
      p.sims = p.sims || {};
      for (const id of ids) { const s = similarity(V.targets[id], p.sig); if (s != null) p.sims[id] = p.sims[id] == null ? s : p.sims[id] * 0.55 + s * 0.45; }
    }
    // each remembered player goes to at most one person in view, best matches first, convincing ones only
    for (const p of V.people) p.who = null;
    const pairs = [];
    for (const p of V.people) for (const id of ids) if (p.sims && p.sims[id] != null) pairs.push([p.sims[id], p, id]);
    pairs.sort((a, b) => b[0] - a[0]);
    const used = new Set();
    for (const [s, p, id] of pairs) { if (s < 0.45) break; if (p.who || used.has(id)) continue; p.who = id; used.add(id); }
  }

  // Remember whoever is under the crosshair (or the person nearest to it) as the opponent.
  V.capture = (x, y, id) => {
    if (!grab()) return null;
    const hit = V.probe(x, y);
    let p = hit ? hit.p : null;
    if (!p) { let bd = Infinity; for (const q of V.people) { if (!q.ok) continue; const d = Math.hypot(q.cx - x, q.cy - y); if (d < bd) { bd = d; p = q; } } }
    if (!p) return null;
    const sig = signature(p);
    if (sig.tn < 8) return null;
    V.targets[id] = sig;
    p.sims = Object.assign(p.sims || {}, { [id]: 1 }); p.who = id;
    return { swatches: swatches(sig) };
  };
  V.clearTargets = () => { V.targets = {}; for (const p of V.people) { p.sims = null; p.who = null; } };

  function swatches(sig) {
    const idx = [...sig.t.keys()].sort((a, b) => sig.t[b] - sig.t[a]).filter(i => sig.t[i] > 0).slice(0, 3);
    return idx.map(i => {
      if (i < 4) { const v = [25, 90, 165, 235][i]; return `rgb(${v},${v},${v})`; }
      const k = i - 4, h = Math.floor(k / 2) * 30 + 15, v = k % 2 ? 0.78 : 0.4;
      return `hsl(${h},60%,${Math.round(v * 55)}%)`;
    });
  }

  /* ---------- debug overlay ---------- */
  V.drawDebug = (ctx, map, scale, label) => {
    for (const p of V.people) {
      const L = p.ok ? label(p) : { enemy: false, text: 'НЕ ПОДТВЕРЖДЁН' };
      const col = !p.ok ? '#6b6f75' : L.enemy ? '#ff3b3b' : '#9aa0a6';
      ctx.setLineDash(p.ok ? [] : [6, 5]);
      ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.fillStyle = col + '33';
      if (p.kind === 'box') { const a = map(p.box.x, p.box.y); ctx.strokeRect(a.x, a.y, p.box.w * scale, p.box.h * scale); }
      if (p.torso) { ctx.beginPath(); p.torso.forEach((q, i) => { const a = map(q.x, q.y); i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); }); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      ctx.lineCap = 'round';
      for (const l of [...p.limbs, ...(p.neck ? [p.neck] : [])]) { const a = map(l.a.x, l.a.y), b = map(l.b.x, l.b.y); ctx.strokeStyle = col + '88'; ctx.lineWidth = l.r * 2 * scale; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      if (p.head) { const a = map(p.head.x, p.head.y); ctx.lineWidth = 2; ctx.strokeStyle = '#ffd23f'; ctx.fillStyle = '#ffd23f33'; ctx.beginPath(); ctx.arc(a.x, a.y, p.head.r * scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      const a = map(p.box.x, p.box.y);
      ctx.font = '700 13px Rajdhani, sans-serif'; ctx.fillStyle = col;
      ctx.fillText(L.text, a.x, a.y - 6);
    }
  };

  return V;
}
