// 3D first-person weapons (three.js): an AKM and a Glock-style pistol held in gloved hands.
// Realism comes from three things: proportions taken from the real guns, procedural PBR textures
// (wood grain, parkerized steel with wear, fabric) with normal maps, and lighting/reflections that are
// rebuilt from the live camera picture so the steel reflects the room the players are standing in.
// Units are metres: the bore runs along -Z, "f" is the distance forward from the back of the receiver
// (rifle) or slide (pistol), and the iron sights sit on the line that the aim pose puts on screen centre.

let THREE = null;

export async function createViewmodel(canvas, threeUrl) {
  THREE = await import(threeUrl);
  const T = THREE;
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(50, 1, 0.01, 20);
  const pmrem = new T.PMREMGenerator(renderer);
  const studioRT = pmrem.fromScene(studio(), 0.03);
  scene.environment = studioRT.texture;
  scene.environmentIntensity = 0.8;

  const hemi = new T.HemisphereLight(0xffffff, 0x3a3a3a, 0.6);
  const key = new T.DirectionalLight(0xffffff, 1.4);
  key.position.set(-0.5, 1.3, 0.35);
  const rim = new T.DirectionalLight(0xdfe8ff, 0.45);
  rim.position.set(0.9, 0.25, -1);
  scene.add(hemi, key, rim);

  const M = materials();
  const weapons = { ak: buildAK(M), pistol: buildPistol(M) };
  for (const w of Object.values(weapons)) { w.root.visible = false; scene.add(w.root); }

  // muzzle flash: a star sprite seen from behind plus two crossed flame planes seen from the side
  const flashTex = flashTexture(), flameTex = flameTexture();
  for (const w of Object.values(weapons)) {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: flashTex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffd9a0 }));
    sp.position.copy(w.muzzle); sp.scale.setScalar(w.flashSize); sp.visible = false;
    const side = new T.Group();
    const fm = new T.MeshBasicMaterial({ map: flameTex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, side: T.DoubleSide, color: 0xffc890 });
    for (let i = 0; i < 2; i++) { const p = new T.Mesh(new T.PlaneGeometry(w.flashSize * 0.55, w.flashSize * 1.5), fm); p.rotation.x = -Math.PI / 2; p.rotation.y = i * Math.PI / 2; p.position.z = -w.flashSize * 0.62; side.add(p); }
    side.position.copy(w.muzzle); side.visible = false;
    const light = new T.PointLight(0xffa04a, 0, 1.0, 2);
    light.position.copy(w.muzzle);
    w.gun.add(sp, side, light); w.flash = sp; w.flame = side; w.flashLight = light;
  }

  // ejected cases
  const shells = [];
  const shellGeo = { ak: caseGeo(0.0056, 0.0045, 0.039), pistol: caseGeo(0.0049, 0.0048, 0.019) };
  for (let i = 0; i < 16; i++) { const m = new T.Mesh(shellGeo.ak, M.brass); m.visible = false; scene.add(m); shells.push({ m, life: 0, v: new T.Vector3(), w: new T.Vector3() }); }

  // muzzle smoke: soft puffs left in the air where the barrel was, drifting up and spreading
  const smokeTex = smokeTexture();
  const puffs = [];
  for (let i = 0; i < 18; i++) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, color: 0xa9a49c, opacity: 0 }));
    s.visible = false; scene.add(s); puffs.push({ s, life: 0, max: 1, v: new T.Vector3(), size: 0.05, grow: 0.1, op: 0.3 });
  }

  const vm = {
    canvas, cur: 'ak', next: null, visible: true, aim: false, aimT: 0,
    sw: null, rl: null, rec: { z: 0, rx: 0, ry: 0 }, sway: { x: 0, y: 0, vx: 0, vy: 0 },
    flashUntil: 0, slide: 0, slideLock: false, lastT: 0, heat: 0
  };
  weapons.ak.root.visible = true;

  vm.resize = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.5 ? 58 : 50;
    camera.updateProjectionMatrix();
  };
  vm.resize();
  addEventListener('resize', vm.resize);

  vm.setWeapon = (id, instant) => {
    if (!weapons[id] || (id === vm.cur && !vm.sw)) return;
    if (instant) { for (const k in weapons) weapons[k].root.visible = k === id; vm.cur = id; vm.sw = null; return; }
    vm.sw = { to: id, t0: performance.now(), swapped: false };
    vm.rl = null;
  };
  vm.setAim = a => { vm.aim = !!a; };
  vm.setVisible = v => { vm.visible = v; };
  vm.fire = (empty) => {
    const w = weapons[vm.cur]; const now = performance.now();
    vm.rec.z += w.kick.z; vm.rec.rx += w.kick.rx * (0.8 + Math.random() * 0.4); vm.rec.ry += (Math.random() - 0.5) * w.kick.ry;
    vm.flashUntil = now + 50;
    w.flash.material.rotation = Math.random() * Math.PI * 2;
    w.flash.scale.setScalar(w.flashSize * (0.75 + Math.random() * 0.55));
    w.flame.scale.set(1, 1, 0.7 + Math.random() * 0.6); w.flame.rotation.z = Math.random() * Math.PI;
    vm.slide = 1; if (vm.cur === 'pistol') vm.slideLock = !!empty;
    vm.heat = Math.min(1, vm.heat + (vm.cur === 'ak' ? 0.12 : 0.18));
    ejectShell(w); puff(w);
  };
  vm.reload = (ms, wasEmpty) => { vm.rl = { t0: performance.now(), dur: ms, empty: !!wasEmpty }; };
  vm.setLight = (rgb) => {
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    const tint = new T.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255).lerp(new T.Color(1, 1, 1), 0.5);
    hemi.color.copy(tint); key.color.copy(tint).lerp(new T.Color(1, 1, 1), 0.5);
    hemi.intensity = 0.25 + lum * 0.9;
    key.intensity = 0.45 + lum * 1.5;
    renderer.toneMappingExposure = 0.78 + lum * 0.5;
  };

  // Reflections from the room: the camera picture is wrapped round the gun as an environment map
  // (front half = what the camera sees, back half = a darker mirror of it, a soft ceiling light on top).
  const envCan = document.createElement('canvas'); envCan.width = 256; envCan.height = 128;
  const envG = envCan.getContext('2d', { willReadFrequently: false });
  const envTex = new T.CanvasTexture(envCan);
  envTex.mapping = T.EquirectangularReflectionMapping; envTex.colorSpace = T.SRGBColorSpace;
  let envRT = null, envT = -1e9;
  vm.setEnvFromVideo = (video, t) => {
    if (!video || (video.readyState !== undefined && video.readyState < 2) || !(video.videoWidth || video.naturalWidth) || t - envT < 1400) return;
    envT = t;
    try {
      const W = 256, H = 128, g = envG;
      g.filter = 'blur(3px)';
      g.fillStyle = '#555'; g.fillRect(0, 0, W, H);
      // front hemisphere (u 0..0.5, centred on -Z at u = 0.25)
      g.drawImage(video, 0, 18, W / 2, H - 36);
      // behind: mirrored, darker
      g.save(); g.translate(W, 0); g.scale(-1, 1); g.globalAlpha = 0.75; g.drawImage(video, 0, 18, W / 2, H - 36); g.restore();
      g.globalAlpha = 1; g.filter = 'none';
      // ceiling and floor bands from the picture's top and bottom rows
      g.drawImage(envCan, 0, 18, W, 2, 0, 0, W, 18); g.drawImage(envCan, 0, H - 20, W, 2, 0, H - 18, W, 18);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, H - 18, W, 18);
      // overhead light: gives the long highlight down the top of the receiver / slide
      const rg = g.createRadialGradient(W * 0.25, 5, 0, W * 0.25, 5, 46);
      rg.addColorStop(0, 'rgba(255,255,250,.95)'); rg.addColorStop(0.35, 'rgba(255,255,245,.35)'); rg.addColorStop(1, 'rgba(255,255,240,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, 48);
      envTex.needsUpdate = true;
      envRT = pmrem.fromEquirectangular(envTex, envRT);
      scene.environment = envRT.texture; scene.environmentIntensity = 1.0;
    } catch (e) { /* tainted or unsupported: keep the studio map */ }
  };

  function ejectShell(w) {
    const s = shells.find(x => x.life <= 0) || shells[0];
    s.m.geometry = shellGeo[vm.cur];
    w.gun.updateWorldMatrix(true, false);
    s.m.position.copy(w.port).applyMatrix4(w.gun.matrixWorld);
    s.m.quaternion.setFromRotationMatrix(w.gun.matrixWorld);
    s.v.set(1.0 + Math.random() * 0.5, 0.75 + Math.random() * 0.4, 0.2 + Math.random() * 0.2).applyQuaternion(s.m.quaternion);
    s.w.set(Math.random() * 20, Math.random() * 30, 12 + Math.random() * 22);
    s.life = 0.8; s.m.visible = true;
  }
  function puff(w) {
    w.gun.updateWorldMatrix(true, false);
    const at = w.muzzle.clone().applyMatrix4(w.gun.matrixWorld);
    const fwd = new T.Vector3(0, 0, -1).transformDirection(w.gun.matrixWorld);
    const n = vm.cur === 'ak' ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const p = puffs.find(x => x.life <= 0) || puffs[0];
      p.s.position.copy(at).addScaledVector(fwd, 0.02 + i * 0.05);
      p.v.copy(fwd).multiplyScalar(0.25 + Math.random() * 0.2).add(new T.Vector3((Math.random() - 0.5) * 0.06, 0.06 + Math.random() * 0.05, 0));
      p.max = p.life = 0.9 + Math.random() * 0.6;
      p.size = (vm.cur === 'ak' ? 0.05 : 0.035) * (0.8 + Math.random() * 0.4); p.grow = 0.14 + Math.random() * 0.08;
      p.op = 0.3 + vm.heat * 0.3;
      p.s.material.rotation = Math.random() * Math.PI * 2;
      p.s.visible = true;
    }
  }

  const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
  const seg = (p, a, b) => ease((p - a) / (b - a));
  const hold = (p, a, b, c, d) => Math.min(seg(p, a, b), 1 - seg(p, c, d));

  vm.update = (t, look) => {
    const dt = Math.min(0.05, vm.lastT ? (t - vm.lastT) / 1000 : 0.016); vm.lastT = t;
    if (vm.sw) {
      const p = (t - vm.sw.t0) / 520;
      if (p >= 0.5 && !vm.sw.swapped) { vm.sw.swapped = true; for (const k in weapons) weapons[k].root.visible = k === vm.sw.to; vm.cur = vm.sw.to; vm.slideLock = false; }
      if (p >= 1) vm.sw = null;
    }
    const w = weapons[vm.cur];
    vm.aimT += ((vm.aim ? 1 : 0) - vm.aimT) * Math.min(1, dt * 14);
    const a = vm.aimT;
    vm.heat = Math.max(0, vm.heat - dt * 0.25);
    const kd = Math.exp(-dt * w.kick.ret);
    vm.rec.z *= kd; vm.rec.rx *= kd; vm.rec.ry *= kd;
    if (!vm.slideLock) vm.slide *= Math.exp(-dt * 38);
    if (look) { vm.sway.vx += -look.dyaw * 0.0011; vm.sway.vy += look.dpitch * 0.0011; }
    vm.sway.vx *= 0.82; vm.sway.vy *= 0.82;
    vm.sway.x = (vm.sway.x + vm.sway.vx) * 0.9; vm.sway.y = (vm.sway.y + vm.sway.vy) * 0.9;
    vm.sway.x = Math.max(-0.08, Math.min(0.08, vm.sway.x)); vm.sway.y = Math.max(-0.08, Math.min(0.08, vm.sway.y));

    const P = w.pose, r = w.root;
    r.position.set(P.hip[0] + (P.ads[0] - P.hip[0]) * a, P.hip[1] + (P.ads[1] - P.hip[1]) * a, P.hip[2] + (P.ads[2] - P.hip[2]) * a);
    r.rotation.set(P.hipRot[0] * (1 - a), P.hipRot[1] * (1 - a), P.hipRot[2] * (1 - a));
    const calm = 1 - 0.75 * a;
    r.position.y += Math.sin(t / 1000 * 1.6) * 0.0012 * calm;
    r.rotation.z += Math.sin(t / 1000 * 0.9) * 0.004 * calm;
    r.rotation.y += vm.sway.x * calm; r.rotation.x += vm.sway.y * calm;
    r.position.x += vm.sway.x * 0.05 * calm;
    r.position.z += vm.rec.z; r.rotation.x += vm.rec.rx; r.rotation.y += vm.rec.ry;
    if (vm.sw) { const p = (t - vm.sw.t0) / 520; const d = p < 0.5 ? ease(p / 0.5) : 1 - ease((p - 0.5) / 0.5); r.position.y -= 0.22 * d; r.rotation.x -= 0.7 * d; }
    if (w.adsHide) for (const m of w.adsHide) m.visible = a < 0.5;
    w.mag.position.set(0, 0, 0); w.mag.rotation.set(0, 0, 0);
    if (w.handle) w.handle.position.z = 0;
    if (w.supportHand) w.supportHand.position.set(0, 0, 0);
    if (vm.rl) {
      const p = (t - vm.rl.t0) / vm.rl.dur;
      if (p >= 1) { vm.rl = null; vm.slideLock = false; }
      else {
        const tilt = hold(p, 0, 0.14, 0.86, 1);
        r.rotation.z += w.rl.roll * tilt; r.rotation.x += w.rl.pitch * tilt; r.position.y -= 0.025 * tilt; r.position.x += w.rl.dx * tilt;
        const out = seg(p, 0.16, 0.34), back = seg(p, 0.5, 0.7);
        const drop = p < 0.5 ? out : 1 - back;
        w.mag.position.y = -0.32 * drop; w.mag.position.z = 0.04 * drop; w.mag.rotation.x = -0.5 * drop;
        // the support hand goes down with the old magazine and comes back with the new one
        if (w.supportHand) { const hd = hold(p, 0.12, 0.3, 0.6, 0.76); w.supportHand.position.set(0.01 * hd, -0.1 * hd, w.handTo * hd); }
        if (vm.rl.empty) {
          if (w.handle) { const pull = hold(p, 0.72, 0.8, 0.82, 0.86); w.handle.position.z = 0.085 * pull; }
          if (vm.cur === 'pistol' && p > 0.76) vm.slideLock = false;
        }
      }
    }
    if (w.slide) w.slide.position.z = 0.028 * vm.slide;
    else if (w.handle && !vm.rl) w.handle.position.z = 0.075 * vm.slide;
    const on = t < vm.flashUntil;
    w.flash.visible = on; w.flame.visible = on && a < 0.9; w.flashLight.intensity = on ? 1.4 : 0;
    for (const s of shells) {
      if (s.life <= 0) continue;
      s.life -= dt; s.v.y -= 9.8 * dt * 0.6;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
      if (s.life <= 0) s.m.visible = false;
    }
    for (const p of puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const k = 1 - p.life / p.max;
      p.v.multiplyScalar(Math.exp(-dt * 2.2)); p.v.y += dt * 0.05;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.size + p.grow * Math.sqrt(k));
      p.s.material.opacity = p.op * (k < 0.08 ? k / 0.08 : 1 - (k - 0.08) / 0.92);
      p.s.material.rotation += dt * 0.4;
      if (p.life <= 0) p.s.visible = false;
    }
  };

  vm.render = () => {
    scene.visible = vm.visible;
    renderer.render(scene, camera);
  };
  vm.weaponName = () => vm.cur;
  vm._dbg = { weapons, scene, camera, renderer };
  return vm;
}

/* ---------------- procedural textures ---------------- */

// smooth value noise, tileable, summed over octaves; returns Float32Array in about [0,1]
function fbm(w, h, cells, oct = 4, seed = 1) {
  let s = seed * 9973;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = new Float32Array(w * h);
  let amp = 1, tot = 0, cx = cells[0], cy = cells[1];
  for (let o = 0; o < oct; o++) {
    const g = new Float32Array(cx * cy); for (let i = 0; i < g.length; i++) g[i] = rnd();
    for (let y = 0; y < h; y++) {
      const fy = y / h * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cy) * cx, r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < w; x++) {
        const fx = x / w * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const a0 = x0 % cx, a1 = (x0 + 1) % cx;
        const v = (g[r0 + a0] * (1 - sx) + g[r0 + a1] * sx) * (1 - sy) + (g[r1 + a0] * (1 - sx) + g[r1 + a1] * sx) * sy;
        out[y * w + x] += v * amp;
      }
    }
    tot += amp; amp *= 0.5; cx *= 2; cy *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function texOf(c, color, rep) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.repeat.set(rep[0], rep[1]);
  return t;
}
function heightToNormal(hgt, w, h, strength) {
  const c = canvasOf(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = hgt[y * w + (x + 1) % w] - hgt[y * w + (x - 1 + w) % w];
    const dy = hgt[((y + 1) % h) * w + x] - hgt[((y - 1 + h) % h) * w + x];
    let nx = -dx * strength, ny = dy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4; d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function grayCanvas(vals, w, h, f) {
  const c = canvasOf(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, f(vals[i], i) * 255)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}

// Parkerized / blued steel: fine sandblast grain, faint machining streaks and scratches.
function metalMaps(seed, rep) {
  const n = 256, hgt = fbm(n, n, [24, 24], 3, seed), streak = fbm(n, n, [4, 48], 2, seed + 3);
  for (let i = 0; i < hgt.length; i++) hgt[i] = hgt[i] * 0.7 + streak[i] * 0.3;
  const rough = grayCanvas(hgt, n, n, v => 0.3 + v * 0.24);
  const rg = rough.getContext('2d');
  let s = seed * 131; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) { // bright, polished scratches
    rg.strokeStyle = `rgba(30,30,30,${0.3 + rnd() * 0.5})`; rg.lineWidth = 0.5 + rnd();
    const x = rnd() * n, y = rnd() * n; rg.beginPath(); rg.moveTo(x, y); rg.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 16); rg.stroke();
  }
  return { rough: texOf(rough, false, rep), normal: texOf(heightToNormal(hgt, n, n, 1.2), false, rep) };
}

// Laminated birch stock wood under a lacquer finish: warm red-brown, long grain, pores.
function woodMaps(seed) {
  const w = 1024, h = 256, warp = fbm(w, h, [5, 4], 3, seed), fine = fbm(w, h, [96, 24], 2, seed + 5), band = fbm(w, h, [3, 8], 2, seed + 9), streak = fbm(w, h, [2, 64], 2, seed + 13);
  const col = canvasOf(w, h), g = col.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  const hgt = new Float32Array(w * h);
  const light = [146, 60, 27], dark = [62, 22, 8], mid = [108, 41, 17];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const ring = Math.sin((y + warp[i] * 26 + fine[i] * 3) * 0.9);
    const late = Math.pow(Math.max(0, ring), 6) * (0.5 + streak[i] * 0.6); // thin, broken latewood lines
    const b = band[i] * 0.7 + streak[i] * 0.3;
    let r = mid[0] + (light[0] - mid[0]) * b, gg = mid[1] + (light[1] - mid[1]) * b, bb = mid[2] + (light[2] - mid[2]) * b;
    r += (dark[0] - r) * late * 0.38; gg += (dark[1] - gg) * late * 0.38; bb += (dark[2] - bb) * late * 0.38;
    const pore = fine[i] > 0.74 ? (fine[i] - 0.74) * 1.6 : 0;
    r *= 1 - pore * 0.5; gg *= 1 - pore * 0.5; bb *= 1 - pore * 0.5;
    d[i * 4] = r; d[i * 4 + 1] = gg; d[i * 4 + 2] = bb; d[i * 4 + 3] = 255;
    hgt[i] = -late * 0.25 - pore * 0.8 + fine[i] * 0.1;
  }
  g.putImageData(img, 0, 0);
  const rough = grayCanvas(hgt, w, h, v => 0.5 - v * 0.4);
  return { map: texOf(col, true, [3.4, 13]), normal: texOf(heightToNormal(hgt, w, h, 1.6), false, [3.4, 13]), rough: texOf(rough, false, [3.4, 13]) };
}

// Woven nylon (gloves, sleeves): a twill pattern plus soft folds.
function fabricMaps(seed, rep, folds) {
  const n = 256, nz = fbm(n, n, [8, 8], 3, seed), hgt = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const twill = Math.sin((x + y) * Math.PI / 4) * 0.5 + 0.5;
    const weave = Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2);
    hgt[y * n + x] = twill * 0.25 + weave * 0.2 + nz[y * n + x] * (folds || 0.5);
  }
  return { normal: texOf(heightToNormal(hgt, n, n, 1.4), false, rep), rough: texOf(grayCanvas(hgt, n, n, v => 0.78 + v * 0.15), false, rep) };
}

function materials() {
  const T = THREE;
  const mA = metalMaps(3, [6, 6]), mB = metalMaps(7, [10, 10]), wd = woodMaps(11);
  const fab = fabricMaps(5, [14, 14], 0.4), sleeveF = fabricMaps(9, [6, 6], 1.4);
  const ns = v => new T.Vector2(v, v);
  return {
    blued: new T.MeshStandardMaterial({ color: 0x25272b, metalness: 0.8, roughness: 1, roughnessMap: mA.rough, normalMap: mA.normal, normalScale: ns(0.22), envMapIntensity: 0.9 }),
    steel: new T.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.9, roughness: 0.85, roughnessMap: mB.rough, normalMap: mB.normal, normalScale: ns(0.2), envMapIntensity: 1 }),
    worn: new T.MeshStandardMaterial({ color: 0x8a8b8e, metalness: 1, roughness: 0.32, envMapIntensity: 1 }),
    dark: new T.MeshStandardMaterial({ color: 0x101113, metalness: 0.6, roughness: 0.6, normalMap: mA.normal, normalScale: ns(0.6) }),
    wood: new T.MeshPhysicalMaterial({ map: wd.map, normalMap: wd.normal, normalScale: ns(0.7), roughness: 1, roughnessMap: wd.rough, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.32 }),
    bakelite: new T.MeshPhysicalMaterial({ color: 0x5a2014, roughness: 0.5, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.25, normalMap: mB.normal, normalScale: ns(0.15) }),
    slide: new T.MeshStandardMaterial({ color: 0x232428, metalness: 0.72, roughness: 1, roughnessMap: mA.rough, normalMap: mA.normal, normalScale: ns(0.2), envMapIntensity: 0.95 }),
    polymer: new T.MeshStandardMaterial({ color: 0x1b1c1e, metalness: 0, roughness: 0.72, normalMap: mB.normal, normalScale: ns(0.8) }),
    stipple: new T.MeshStandardMaterial({ color: 0x18191b, metalness: 0, roughness: 0.92, normalMap: fab.normal, normalScale: ns(2.5) }),
    white: new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdddddd, emissiveIntensity: 0.5, roughness: 0.5 }),
    tritium: new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xc8ffb0, emissiveIntensity: 0.9, roughness: 0.4 }),
    glove: new T.MeshStandardMaterial({ color: 0x2e3033, metalness: 0, roughness: 1, roughnessMap: fab.rough, normalMap: fab.normal, normalScale: ns(0.9) }),
    palm: new T.MeshStandardMaterial({ color: 0x2c2824, metalness: 0, roughness: 0.75, normalMap: mB.normal, normalScale: ns(0.6) }),
    knuckle: new T.MeshStandardMaterial({ color: 0x17181a, metalness: 0.05, roughness: 0.55 }),
    sleeve: new T.MeshStandardMaterial({ color: 0x4a4d3c, metalness: 0, roughness: 1, roughnessMap: sleeveF.rough, normalMap: sleeveF.normal, normalScale: ns(1.2) }),
    cuff: new T.MeshStandardMaterial({ color: 0x232426, metalness: 0, roughness: 0.85, normalMap: fab.normal }),
    brass: new T.MeshStandardMaterial({ color: 0xc89a4a, metalness: 1, roughness: 0.3, normalMap: mB.normal, normalScale: ns(0.2) }),
    lacq: new T.MeshStandardMaterial({ color: 0x5b5a4a, metalness: 0.9, roughness: 0.4 }) // lacquered steel case of 7.62x39
  };
}

function studio() {
  const T = THREE;
  const s = new T.Scene();
  s.add(new T.Mesh(new T.BoxGeometry(10, 6, 10), new T.MeshBasicMaterial({ color: 0x6d6d6d, side: T.BackSide })));
  const panel = (w, h, x, y, z, rx, ry, k) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k) }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m);
  };
  panel(5, 1.4, 0, 2.95, -0.5, Math.PI / 2, 0, 4);
  panel(2.2, 2.6, -4.95, 1.0, -0.6, 0, Math.PI / 2, 3.2);
  panel(3, 1.6, 0.6, 1.4, -4.95, 0, 0, 2.2);
  panel(1.4, 2.2, 4.95, 0.8, 1.0, 0, -Math.PI / 2, 1.4);
  return s;
}

function flashTexture() {
  const c = canvasOf(128, 128), g = c.getContext('2d');
  g.translate(64, 64);
  const rg = g.createRadialGradient(0, 0, 0, 0, 0, 60);
  rg.addColorStop(0, 'rgba(255,255,240,1)'); rg.addColorStop(0.18, 'rgba(255,225,150,.95)'); rg.addColorStop(0.45, 'rgba(255,140,40,.45)'); rg.addColorStop(1, 'rgba(255,80,0,0)');
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7 + Math.random() * 0.3);
    g.fillStyle = rg; g.beginPath(); g.moveTo(0, -7); g.lineTo(58 + Math.random() * 6, 0); g.lineTo(0, 7); g.closePath(); g.fill();
  }
  g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function flameTexture() { // side view of the flash: a bright core at the muzzle end, ragged tongue forward
  const c = canvasOf(64, 192), g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const y = 192 - Math.pow(Math.random(), 0.7) * 180, w = (1 - (192 - y) / 200) * 26 * (0.4 + Math.random() * 0.6);
    const rg = g.createRadialGradient(32, y, 0, 32, y, w + 2);
    rg.addColorStop(0, 'rgba(255,240,200,.55)'); rg.addColorStop(0.5, 'rgba(255,150,50,.3)'); rg.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = rg; g.beginPath(); g.ellipse(32 + (Math.random() - 0.5) * 8, y, w + 2, w * 1.8 + 4, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function smokeTexture() {
  const n = 128, v = fbm(n, n, [6, 6], 4, 21), c = canvasOf(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2, y - n / 2) / (n / 2), i = y * n + x;
    const a = Math.max(0, 1 - r) ** 1.6 * (0.45 + v[i] * 0.9);
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 200 + v[i] * 55; d[i * 4 + 3] = Math.min(255, a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------------- geometry helpers ---------------- */

// Side profile in (forward, up) extruded across the width, centred on x = 0.
function prof(pts, w, bev, mat, holes) {
  const T = THREE;
  const toPath = (P, path) => {
    P.forEach((p, i) => {
      if (p[0] === 'q') path.quadraticCurveTo(p[1], p[2], p[3], p[4]);
      else if (i === 0) path.moveTo(p[0], p[1]);
      else path.lineTo(p[0], p[1]);
    });
    return path;
  };
  const sh = toPath(pts, new T.Shape());
  if (holes) for (const h of holes) sh.holes.push(toPath(h, new T.Path()));
  const d = Math.max(0.0004, w - 2 * bev);
  const g = new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 12 });
  g.translate(0, 0, -d / 2);
  g.rotateY(Math.PI / 2);
  return new T.Mesh(g, mat);
}
function cylZ(r, f0, f1, mat, y = 0, x = 0, seg = 28) {
  const g = new THREE.CylinderGeometry(r, r, f1 - f0, seg);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, -(f0 + f1) / 2); return m;
}
function box(w, h, l, f, y, x, mat, r) {
  const m = new THREE.Mesh(r ? roundBox(w, h, l, r) : new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, -f); return m;
}
// Box with rounded edges; normals are set analytically so the rounding shades smoothly.
function roundBox(w, h, d, r, seg = 3) {
  const T = THREE;
  r = Math.min(r, w / 2 - 1e-5, h / 2 - 1e-5, d / 2 - 1e-5);
  const g = new T.BoxGeometry(w, h, d, seg * 2, seg * 2, seg * 2);
  const p = g.attributes.position, nrm = g.attributes.normal, ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // spread the segment rows so most of them sit in the rounded band
    const cx = Math.max(-ix, Math.min(ix, x)), cy = Math.max(-iy, Math.min(iy, y)), cz = Math.max(-iz, Math.min(iz, z));
    let nx = x - cx, ny = y - cy, nz = z - cz; const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    p.setXYZ(i, cx + nx * r, cy + ny * r, cz + nz * r); nrm.setXYZ(i, nx, ny, nz);
  }
  return g;
}
function caseGeo(rBase, rNeck, len) { // bottle-necked cartridge case, lying along X
  const T = THREE, pts = [];
  pts.push(new T.Vector2(0, 0), new T.Vector2(rBase * 1.02, 0), new T.Vector2(rBase * 1.02, len * 0.04), new T.Vector2(rBase * 0.82, len * 0.07), new T.Vector2(rBase * 0.9, len * 0.1),
    new T.Vector2(rBase * 0.86, len * 0.72), new T.Vector2(rNeck, len * 0.8), new T.Vector2(rNeck, len), new T.Vector2(rNeck * 0.85, len));
  const g = new T.LatheGeometry(pts, 14); g.translate(0, -len / 2, 0); g.rotateZ(Math.PI / 2); return g;
}
function cyl(r0, r1, len, mat, seg = 18) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg), mat); }

// Place an object so its local +Y points along dir and its local +Z towards up (both given in gun space,
// z negative = forward), centred at pos [x, y, f].
function orient(obj, pos, dir, up) {
  const T = THREE;
  const Y = new T.Vector3(...dir).normalize();
  const Z = new T.Vector3(...up); Z.addScaledVector(Y, -Z.dot(Y)).normalize();
  const X = new T.Vector3().crossVectors(Y, Z).normalize();
  obj.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Z));
  obj.position.set(pos[0], pos[1], -pos[2]);
  return obj;
}

/* ---------------- gloved hands ---------------- */

// A tactical glove: palm along local +Y (towards the fingers), palm faces local +Z, back of the hand -Z.
// For a right hand the thumb is on +X, for a left hand on -X. curl = [index, middle, ring, little] as
// [base, middle, tip] joint angles; thumb = { yaw, pitch, curl:[a,b] }. Fingers bend towards the palm (+Z).
function makeHand(M, right, curl, thumb, opts = {}) {
  const T = THREE, sx = right ? 1 : -1, hand = new T.Group();
  const palm = new T.Mesh(roundBox(0.08, 0.088, 0.03, 0.013), M.glove); hand.add(palm);
  const pad = new T.Mesh(roundBox(0.062, 0.05, 0.012, 0.005), M.palm); pad.position.set(0, -0.006, 0.012); hand.add(pad);
  const back = new T.Mesh(roundBox(0.066, 0.024, 0.014, 0.006), M.knuckle); back.position.set(0, 0.03, -0.012); back.rotation.x = 0.1; hand.add(back);
  const F = [[0.027, 0.04, 0.023, 0.019, 0.0093], [0.009, 0.044, 0.026, 0.02, 0.0097], [-0.009, 0.041, 0.025, 0.019, 0.0093], [-0.0265, 0.033, 0.02, 0.017, 0.0083]];
  const tips = [];
  F.forEach((f, k) => {
    let parent = new T.Group(); parent.position.set(f[0] * sx, 0.04, 0.002); hand.add(parent);
    const c = curl[k] || [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const joint = new T.Group(); joint.rotation.x = c[j]; parent.add(joint);
      const len = f[1 + j], r = f[4] * (1 - j * 0.07);
      const seg = new T.Mesh(new T.CapsuleGeometry(r, len, 4, 12), M.glove); seg.position.y = len / 2; seg.scale.z = 0.92; joint.add(seg);
      if (j === 0) { const kn = new T.Mesh(roundBox(r * 1.9, len * 0.5, r * 0.9, r * 0.4), M.knuckle); kn.position.set(0, len * 0.35, -r * 0.75); joint.add(kn); }
      const next = new T.Group(); next.position.y = len; joint.add(next); parent = next;
    }
    tips.push(parent);
  });
  // thumb from the heel of the palm
  // pitch lifts the thumb out of the palm plane towards the palm side first, then yaw swings it round the palm normal
  const tb = new T.Group(); tb.position.set(0.033 * sx, -0.026, 0.01); tb.rotation.order = 'ZXY'; tb.rotation.set(thumb.pitch || 0, 0, -sx * (thumb.yaw ?? 0.7)); hand.add(tb);
  let tp = tb; const tl = [0.034, 0.026, 0.021];
  for (let j = 0; j < 3; j++) {
    const joint = new T.Group(); joint.rotation.x = j === 0 ? 0 : (thumb.curl || [0, 0])[j - 1]; if (j === 0) joint.rotation.z = sx * 0.15; tp.add(joint);
    const r = [0.0125, 0.0105, 0.0098][j];
    const seg = new T.Mesh(new T.CapsuleGeometry(r, tl[j], 4, 12), M.glove); seg.position.y = tl[j] / 2; joint.add(seg);
    const next = new T.Group(); next.position.y = tl[j]; joint.add(next); tp = next;
  }
  const cuff = new T.Mesh(new T.CylinderGeometry(0.034, 0.033, 0.04, 20), M.cuff); cuff.position.y = -0.06; cuff.scale.z = 0.7; hand.add(cuff);
  return { hand, tips };
}

// Forearm sleeve from the wrist of a placed hand to an elbow point [x, y, f] in gun space.
function addArm(parent, hand, elbow, M) {
  const T = THREE;
  hand.updateMatrix();
  const w = new T.Vector3(0, -0.07, 0).applyMatrix4(hand.matrix);
  const e = new T.Vector3(elbow[0], elbow[1], -elbow[2]);
  const len = w.distanceTo(e);
  const g = new T.CylinderGeometry(0.034, 0.042, len, 22, 1, true); g.translate(0, -len / 2, 0);
  const arm = new T.Mesh(g, M.sleeve);
  arm.position.copy(w);
  arm.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), e.clone().sub(w).normalize());
  arm.scale.z = 0.88;
  parent.add(arm);
  return arm;
}

/* ---------------- AKM ---------------- */

function buildAK(M) {
  const T = THREE;
  const root = new T.Group(), gun = new T.Group(), mag = new T.Group();
  root.add(gun);
  const add = (...m) => { for (const x of m) gun.add(x); };
  const wornLine = (len, f, y, x, r = 0.0007) => add(cylZ(r, f, f + len, M.worn, y, x, 6));

  // receiver (stamped steel) with dust cover and its ribs
  add(prof([[0, -0.016], [0.014, -0.03], [0.245, -0.03], [0.245, 0.011], [0, 0.011]], 0.034, 0.0022, M.blued));
  const dc = cylZ(0.0166, 0.004, 0.238, M.blued, 0.011, 0, 36); dc.scale.y = 0.72; add(dc);
  for (const f of [0.05, 0.1, 0.15, 0.2]) { const rb = cylZ(0.0171, f, f + 0.0035, M.blued, 0.011, 0, 36); rb.scale.y = 0.73; add(rb); }
  add(box(0.008, 0.006, 0.008, 0.002, 0.018, 0, M.steel, 0.0015)); // dust cover button
  // rivets of the trunnions and trigger group pins
  for (const [f, y] of [[0.03, -0.021], [0.072, -0.021], [0.232, -0.022], [0.232, -0.006], [0.218, -0.014], [0.12, -0.024], [0.1, -0.012], [0.08, -0.012]]) {
    for (const x of [-0.0172, 0.0172]) { const r = new T.Mesh(new T.SphereGeometry(0.0019, 10, 8), M.steel); r.scale.x = 0.5; r.position.set(x, y, -f); add(r); }
  }
  // magazine-well guide dimples
  for (const x of [-0.0168, 0.0168]) { const d = new T.Mesh(roundBox(0.002, 0.01, 0.03, 0.0009), M.blued); d.position.set(x, -0.017, -0.18); add(d); }
  // wear: edges rubbed back to bare steel
  for (const x of [-0.0168, 0.0168]) { wornLine(0.23, 0.014, -0.0298, x); wornLine(0.232, 0.006, 0.0105, x * 0.99, 0.0006); }
  // rear sight block, leaf, slider and notch
  add(prof([[0.245, 0.008], [0.302, 0.008], [0.302, 0.03], [0.257, 0.03]], 0.03, 0.0014, M.blued));
  add(box(0.024, 0.004, 0.046, 0.278, 0.033, 0, M.blued, 0.001));
  add(box(0.029, 0.007, 0.011, 0.266, 0.037, 0, M.steel, 0.0012));
  for (const x of [-0.0068, 0.0068]) add(box(0.0092, 0.011, 0.003, 0.299, 0.0415, x, M.blued, 0.0006));
  // gas tube with upper handguard, lower handguard, retainer
  add(cylZ(0.0105, 0.3, 0.53, M.blued, 0.025));
  const ug = cylZ(0.0158, 0.305, 0.47, M.wood, 0.025, 0, 32); ug.scale.x = 1.05; add(ug);
  add(cylZ(0.016, 0.47, 0.478, M.blued, 0.025));
  add(prof([[0.3, 0.011], [0.47, 0.011], [0.47, -0.026], ['q', 0.43, -0.037, 0.39, -0.036], ['q', 0.34, -0.034, 0.3, -0.028]], 0.047, 0.007, M.wood));
  add(box(0.05, 0.05, 0.013, 0.478, -0.006, 0, M.blued, 0.003));
  add(box(0.042, 0.044, 0.01, 0.297, -0.008, 0, M.blued, 0.003));
  // barrel, gas block, cleaning rod, front sight with protective ears, slant brake, bayonet lug
  add(cylZ(0.0086, 0.245, 0.625, M.steel, 0));
  add(prof([[0.52, -0.012], [0.556, -0.012], [0.556, 0.036], [0.532, 0.036], [0.52, 0.022]], 0.025, 0.002, M.blued));
  add(cylZ(0.0029, 0.485, 0.632, M.steel, -0.014, 0, 10));
  add(cylZ(0.0126, 0.585, 0.617, M.blued, 0));
  add(prof([[0.585, -0.012], [0.617, -0.012], [0.617, 0.027], [0.595, 0.027], [0.585, 0.013]], 0.018, 0.0014, M.blued));
  add(box(0.012, 0.01, 0.02, 0.575, -0.016, 0, M.blued, 0.002));
  const post = new T.Mesh(new T.CylinderGeometry(0.0013, 0.0015, 0.022, 10), M.blued); post.position.set(0, 0.036, -0.606); add(post);
  for (const x of [-0.0098, 0.0098]) { const ear = prof([[0.592, 0.02], [0.614, 0.02], [0.614, 0.044], ['q', 0.603, 0.053, 0.592, 0.044]], 0.0028, 0.0006, M.blued); ear.position.x = x; add(ear); }
  const brake = new T.Group(); // AKM slant brake: cylinder with the muzzle end cut at an angle
  brake.add(cylZ(0.0116, 0.625, 0.66, M.dark, 0));
  const cut = new T.Mesh(new T.CylinderGeometry(0.0117, 0.0117, 0.012, 28, 1, false, Math.PI * 0.15, Math.PI * 1.7), M.dark); cut.rotation.x = Math.PI / 2; cut.position.set(0, 0, -0.666); brake.add(cut);
  add(brake);
  // trigger guard, trigger, pistol grip, stock with butt plate
  const tgOuter = [[0.068, -0.029], [0.128, -0.029], [0.128, -0.034], ['q', 0.128, -0.062, 0.1, -0.063], [0.08, -0.063], ['q', 0.068, -0.062, 0.068, -0.045]];
  const tgHole = [[0.0715, -0.03], [0.1245, -0.03], [0.1245, -0.034], ['q', 0.1245, -0.0595, 0.1, -0.0595], [0.08, -0.0595], ['q', 0.0715, -0.0595, 0.0715, -0.045]];
  add(prof(tgOuter, 0.011, 0.001, M.blued, [tgHole]));
  add(prof([[0.093, -0.029], [0.1, -0.029], ['q', 0.104, -0.045, 0.097, -0.055], [0.094, -0.053], ['q', 0.098, -0.042, 0.093, -0.029]], 0.006, 0.0008, M.blued));
  add(prof([[0.034, -0.029], [0.077, -0.029], ['q', 0.07, -0.07, 0.052, -0.128], [0.012, -0.124], ['q', 0.022, -0.07, 0.034, -0.029]], 0.029, 0.006, M.bakelite));
  const stock = prof([[0, 0.004], [0, -0.03], ['q', -0.06, -0.064, -0.1, -0.088], [-0.272, -0.17], [-0.276, -0.048], ['q', -0.14, -0.026, 0, 0.004]], 0.038, 0.006, M.wood);
  const butt = box(0.04, 0.124, 0.005, -0.277, -0.109, 0, M.blued, 0.0015);
  add(stock, butt);
  // selector lever (right side) and charging handle on the bolt carrier
  const sel = prof([[0.105, -0.002], [0.215, 0.006], [0.215, 0.012], [0.11, 0.004]], 0.0016, 0, M.blued); sel.position.x = 0.0178; add(sel);
  add(box(0.004, 0.012, 0.01, 0.108, -0.006, 0.0185, M.blued, 0.001));
  const handle = new T.Group();
  const hs = new T.Mesh(new T.CylinderGeometry(0.0035, 0.0035, 0.016, 10), M.steel); hs.rotation.z = Math.PI / 2; hs.position.set(0.026, 0.004, -0.205);
  const hk = new T.Mesh(new T.SphereGeometry(0.0055, 14, 10), M.worn); hk.position.set(0.034, 0.004, -0.205);
  const carrier = box(0.003, 0.012, 0.11, 0.16, 0.004, 0.0172, M.steel, 0.001); // visible through the right side slot
  handle.add(hs, hk, carrier); add(handle);
  // magazine: ribbed steel body, worn edges, base plate
  const magPts = [[0.128, -0.028], [0.215, -0.028], ['q', 0.262, -0.12, 0.292, -0.226], [0.217, -0.252], ['q', 0.17, -0.13, 0.128, -0.028]];
  mag.add(prof(magPts, 0.026, 0.002, M.blued));
  mag.add(prof([[0.215, -0.248], [0.294, -0.222], [0.297, -0.232], [0.217, -0.26]], 0.028, 0.0015, M.steel));
  for (const x of [-0.0135, 0.0135]) { const rib = prof([[0.155, -0.06], [0.205, -0.06], ['q', 0.236, -0.13, 0.26, -0.205], [0.25, -0.208], ['q', 0.224, -0.13, 0.155, -0.066]], 0.0016, 0, M.steel); rib.position.x = x; mag.add(rib); }
  for (const x of [-0.0128, 0.0128]) { const e = prof([[0.214, -0.03], [0.217, -0.03], ['q', 0.264, -0.12, 0.294, -0.226], [0.291, -0.227], ['q', 0.261, -0.12, 0.214, -0.03]], 0.0012, 0, M.worn); e.position.x = x; mag.add(e); }
  gun.add(mag);

  // hands. Support (left) hand: palm under the handguard, fingers forward-right and curled up its right side,
  // thumb along the left side.
  const sup = new T.Group();
  const L = makeHand(M, false, [[1.95, 0.35, 0.2], [2.0, 0.33, 0.18], [2.0, 0.33, 0.18], [1.95, 0.38, 0.22]], { yaw: 1.4, pitch: 0.55, curl: [0.12, 0.08] });
  orient(L.hand, [0.0035, -0.06, 0.39], [0.84, -0.39, -0.36], [0.42, 0.91, 0]); // palm tilted to cup the bottom-left corner
  sup.add(L.hand); addArm(sup, L.hand, [-0.17, -0.35, 0.06], M); gun.add(sup);
  // Firing (right) hand: palm on the right of the grip, fingers round the front, index finger on the trigger.
  const R = makeHand(M, true, [[0.35, 0.95, 0.5], [1.35, 1.45, 0.9], [1.35, 1.45, 0.9], [1.3, 1.4, 0.9]], { yaw: 0.95, pitch: 0.35, curl: [0.4, 0.3] });
  orient(R.hand, [0.03, -0.078, 0.03], [0, 0.2, -1], [-1, 0, 0]);
  gun.add(R.hand); addArm(gun, R.hand, [0.16, -0.27, -0.12], M);

  return {
    root, gun, mag, handle, supportHand: sup, handTo: -0.12, adsHide: [stock, butt],
    muzzle: new T.Vector3(0, 0, -0.672), port: new T.Vector3(0.02, 0.012, -0.17), flashSize: 0.14,
    kick: { z: 0.022, rx: 0.032, ry: 0.012, ret: 11 },
    rl: { roll: 0.42, pitch: 0.06, dx: 0.012 },
    pose: { ads: [0, -0.047, -0.03], hip: [0.072, -0.112, -0.17], hipRot: [0.035, 0.078, -0.035] }
  };
}

/* ---------------- pistol (Glock 17 pattern) ---------------- */

function buildPistol(M) {
  const T = THREE;
  const root = new T.Group(), gun = new T.Group(), mag = new T.Group(), slide = new T.Group();
  root.add(gun); gun.add(slide);
  // slide: boxy with a bevelled top, front and rear serrations, ejection port, U-notch rear and dot front sight
  slide.add(prof([[0, -0.006], [0.186, -0.006], [0.186, 0.015], ['q', 0.186, 0.022, 0.179, 0.023], [0.007, 0.023], ['q', 0, 0.023, 0, 0.016]], 0.0255, 0.0022, M.slide));
  for (let i = 0; i < 8; i++) for (const x of [-0.0128, 0.0128]) {
    slide.add(box(0.0012, 0.019, 0.0017, 0.01 + i * 0.0042, 0.008, x, M.dark));
    if (i < 6) slide.add(box(0.0012, 0.017, 0.0017, 0.152 + i * 0.0042, 0.009, x, M.dark));
  }
  slide.add(box(0.0115, 0.0016, 0.038, 0.088, 0.0236, 0.0035, M.dark));
  slide.add(box(0.0102, 0.0014, 0.034, 0.088, 0.0231, 0.0035, M.steel));
  slide.add(box(0.009, 0.006, 0.034, 0.088, 0.019, 0.0085, M.brass)); // chambered case visible in the port
  slide.add(box(0.017, 0.005, 0.008, 0.015, 0.0258, 0, M.slide, 0.0012));
  for (const x of [-0.0058, 0.0058]) slide.add(box(0.0062, 0.0034, 0.008, 0.015, 0.0296, x, M.slide, 0.0008));
  for (const x of [-0.0031, 0.0031]) slide.add(box(0.0008, 0.0034, 0.0004, 0.0108, 0.0295, x, M.white));
  slide.add(box(0.0062, 0.0007, 0.0004, 0.0108, 0.028, 0, M.white));
  slide.add(box(0.0036, 0.0066, 0.006, 0.175, 0.0265, 0, M.slide, 0.0008));
  const dot = new T.Mesh(new T.CircleGeometry(0.0011, 12), M.tritium); dot.position.set(0, 0.028, -0.1718); slide.add(dot);
  slide.add(cylZ(0.0047, 0.185, 0.188, M.dark, 0.006)); // muzzle crown
  for (const x of [-0.0118, 0.0118]) { const e = cylZ(0.0006, 0.01, 0.18, M.worn, 0.0225, x, 6); slide.add(e); }
  // frame: dust cover with rail slot, grip with finger grooves and stippling, beavertail, trigger guard, trigger with safety blade
  gun.add(prof([[0.02, -0.0058], [0.176, -0.0058], [0.176, -0.016], [0.105, -0.019], [0.06, -0.019], [0.02, -0.012]], 0.024, 0.0018, M.polymer));
  gun.add(box(0.025, 0.003, 0.008, 0.15, -0.0165, 0, M.dark));
  gun.add(prof([[-0.008, -0.004], [0.03, -0.006], [0.058, -0.018], ['q', 0.056, -0.035, 0.051, -0.042], ['q', 0.055, -0.052, 0.049, -0.062], ['q', 0.053, -0.073, 0.046, -0.084], ['q', 0.048, -0.1, 0.04, -0.122], [0.003, -0.122], ['q', -0.008, -0.07, -0.004, -0.012], [-0.008, -0.004]], 0.029, 0.005, M.polymer));
  for (const x of [-0.0148, 0.0148]) { const tx = prof([[0.008, -0.03], [0.043, -0.03], ['q', 0.04, -0.07, 0.034, -0.11], [0.007, -0.11], ['q', 0.0, -0.07, 0.008, -0.03]], 0.0012, 0, M.stipple); tx.position.x = x; gun.add(tx); }
  const tg = [[0.056, -0.017], [0.108, -0.017], [0.108, -0.022], ['q', 0.106, -0.046, 0.09, -0.046], [0.062, -0.046], ['q', 0.056, -0.046, 0.056, -0.04]];
  const tgh = [[0.06, -0.019], [0.104, -0.019], [0.104, -0.022], ['q', 0.102, -0.0425, 0.09, -0.0425], [0.063, -0.0425], ['q', 0.06, -0.0425, 0.06, -0.04]];
  gun.add(prof(tg, 0.01, 0.001, M.polymer, [tgh]));
  gun.add(prof([[0.071, -0.019], [0.077, -0.019], ['q', 0.08, -0.03, 0.074, -0.04], [0.071, -0.039], ['q', 0.074, -0.03, 0.071, -0.019]], 0.006, 0.0007, M.dark));
  gun.add(prof([[0.0745, -0.022], [0.0765, -0.022], ['q', 0.078, -0.03, 0.0752, -0.036], [0.0738, -0.035], ['q', 0.076, -0.03, 0.0745, -0.022]], 0.0018, 0, M.knuckle)); // safety blade
  gun.add(box(0.0016, 0.004, 0.014, 0.075, -0.004, -0.0128, M.slide));
  gun.add(box(0.0018, 0.006, 0.01, 0.047, -0.006, -0.0135, M.dark)); // takedown lever
  mag.add(box(0.03, 0.007, 0.042, 0.02, -0.125, 0, M.polymer, 0.0025));
  gun.add(mag);
  // two-handed grip: right hand round the grip, left hand wrapped over its fingers, both thumbs forward on the left
  const R = makeHand(M, true, [[0.3, 0.9, 0.45], [1.4, 1.45, 0.9], [1.4, 1.45, 0.9], [1.35, 1.4, 0.9]], { yaw: 0.05, pitch: 0.5, curl: [0.05, 0.05] });
  orient(R.hand, [0.028, -0.072, 0.012], [0.05, 0.25, -1], [-1, 0, 0.05]);
  gun.add(R.hand); addArm(gun, R.hand, [0.12, -0.25, -0.2], M);
  const sup = new T.Group();
  const L = makeHand(M, false, [[1.3, 1.1, 0.6], [1.35, 1.1, 0.6], [1.35, 1.1, 0.6], [1.3, 1.1, 0.6]], { yaw: 1.0, pitch: 0.3, curl: [0.05, 0.05] });
  orient(L.hand, [-0.05, -0.078, 0.035], [0, -0.64, -0.77], [1, 0, 0]);
  sup.add(L.hand); addArm(sup, L.hand, [-0.16, -0.27, -0.2], M); gun.add(sup);
  return {
    root, gun, mag, slide, handle: null, supportHand: sup, handTo: 0.05,
    muzzle: new T.Vector3(0, 0.006, -0.194), port: new T.Vector3(0.008, 0.024, -0.09), flashSize: 0.08,
    kick: { z: 0.016, rx: 0.1, ry: 0.02, ret: 15 },
    rl: { roll: -0.28, pitch: 0.16, dx: -0.01 },
    pose: { ads: [0, -0.0298, -0.33], hip: [0.05, -0.088, -0.35], hipRot: [0.05, 0.085, -0.04] }
  };
}
