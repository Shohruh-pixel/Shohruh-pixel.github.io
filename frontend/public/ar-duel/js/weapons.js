// 3D first-person weapons (three.js): an AKM-style rifle and a polymer pistol, both built from
// primitives and extruded side profiles, lit by a small studio environment so the steel picks up
// reflections. Everything is in metres: the bore runs along -Z, "f" is the distance forward from
// the back of the receiver (rifle) or slide (pistol), and the iron sights sit on a line that the
// aim-down-sights pose puts exactly on the screen centre, which is where shots land.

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
  scene.environment = pmrem.fromScene(studio(), 0.03).texture;

  const hemi = new T.HemisphereLight(0xffffff, 0x3a3a3a, 0.9);
  const key = new T.DirectionalLight(0xffffff, 1.5);
  key.position.set(-0.6, 1.2, 0.4);
  const rim = new T.DirectionalLight(0xbfd4ff, 0.5);
  rim.position.set(0.8, 0.3, -1);
  scene.add(hemi, key, rim);

  const M = materials();
  const weapons = { ak: buildAK(M), pistol: buildPistol(M) };
  for (const w of Object.values(weapons)) { w.root.visible = false; scene.add(w.root); }

  // shells and muzzle flash
  const flashTex = flashTexture();
  for (const w of Object.values(weapons)) {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: flashTex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffd9a0 }));
    sp.position.copy(w.muzzle); sp.scale.setScalar(w.flashSize); sp.visible = false;
    const light = new T.PointLight(0xffa04a, 0, 1.4, 2);
    light.position.copy(w.muzzle);
    w.gun.add(sp, light); w.flash = sp; w.flashLight = light;
  }
  const shells = [];
  const shellGeo = { ak: new T.CylinderGeometry(0.0046, 0.0052, 0.039, 10), pistol: new T.CylinderGeometry(0.0048, 0.0048, 0.019, 10) };
  shellGeo.ak.rotateZ(Math.PI / 2); shellGeo.pistol.rotateZ(Math.PI / 2);
  for (let i = 0; i < 14; i++) { const m = new T.Mesh(shellGeo.ak, M.brass); m.visible = false; scene.add(m); shells.push({ m, life: 0, v: new T.Vector3(), w: new T.Vector3() }); }

  const vm = {
    canvas, cur: 'ak', next: null, visible: true, aim: false, aimT: 0,
    sw: null, rl: null, rec: { z: 0, rx: 0, ry: 0 }, sway: { x: 0, y: 0, vx: 0, vy: 0 },
    flashUntil: 0, slide: 0, slideLock: false, lastT: 0
  };
  weapons.ak.root.visible = true;

  vm.resize = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the gun the same apparent size on tall and short phones: a narrow screen gets a wider
    // vertical field so the rifle is not cropped at the sides.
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
    vm.flashUntil = now + 55;
    w.flash.material.rotation = Math.random() * Math.PI * 2;
    w.flash.scale.setScalar(w.flashSize * (0.8 + Math.random() * 0.5));
    if (vm.cur === 'pistol') { vm.slide = 1; vm.slideLock = !!empty; }
    else { vm.slide = 1; }
    ejectShell(w);
  };
  vm.reload = (ms, wasEmpty) => { vm.rl = { t0: performance.now(), dur: ms, empty: !!wasEmpty }; };
  vm.setLight = (rgb) => {
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    const tint = new T.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255).lerp(new T.Color(1, 1, 1), 0.55);
    hemi.color.copy(tint);
    hemi.intensity = 0.35 + lum * 1.3;
    key.intensity = 0.5 + lum * 1.7;
    renderer.toneMappingExposure = 0.75 + lum * 0.55;
  };

  function ejectShell(w) {
    const s = shells.find(x => x.life <= 0) || shells[0];
    s.m.geometry = shellGeo[vm.cur];
    w.gun.updateWorldMatrix(true, false);
    s.m.position.copy(w.port).applyMatrix4(w.gun.matrixWorld);
    s.m.quaternion.setFromRotationMatrix(w.gun.matrixWorld);
    s.v.set(0.9 + Math.random() * 0.5, 0.7 + Math.random() * 0.4, 0.15 + Math.random() * 0.2).applyQuaternion(s.m.quaternion);
    s.w.set(Math.random() * 20, Math.random() * 30, 10 + Math.random() * 20);
    s.life = 0.75; s.m.visible = true;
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
    // springs
    const kd = Math.exp(-dt * w.kick.ret);
    vm.rec.z *= kd; vm.rec.rx *= kd; vm.rec.ry *= kd;
    if (!vm.slideLock) vm.slide *= Math.exp(-dt * 38);
    if (look) { vm.sway.vx += -look.dyaw * 0.0011; vm.sway.vy += look.dpitch * 0.0011; }
    vm.sway.vx *= 0.82; vm.sway.vy *= 0.82;
    vm.sway.x = (vm.sway.x + vm.sway.vx) * 0.9; vm.sway.y = (vm.sway.y + vm.sway.vy) * 0.9;
    vm.sway.x = Math.max(-0.08, Math.min(0.08, vm.sway.x)); vm.sway.y = Math.max(-0.08, Math.min(0.08, vm.sway.y));

    const P = w.pose;
    const r = w.root;
    r.position.set(P.hip[0] + (P.ads[0] - P.hip[0]) * a, P.hip[1] + (P.ads[1] - P.hip[1]) * a, P.hip[2] + (P.ads[2] - P.hip[2]) * a);
    r.rotation.set(P.hipRot[0] * (1 - a), P.hipRot[1] * (1 - a), P.hipRot[2] * (1 - a));
    const calm = 1 - 0.75 * a;
    r.position.y += Math.sin(t / 1000 * 1.6) * 0.0012 * calm;
    r.rotation.z += Math.sin(t / 1000 * 0.9) * 0.004 * calm;
    r.rotation.y += vm.sway.x * calm; r.rotation.x += vm.sway.y * calm;
    r.position.x += vm.sway.x * 0.05 * calm;
    // recoil
    r.position.z += vm.rec.z; r.rotation.x += vm.rec.rx; r.rotation.y += vm.rec.ry;
    // weapon switch: lower, swap at the bottom, raise
    if (vm.sw) { const p = (t - vm.sw.t0) / 520; const d = p < 0.5 ? ease(p / 0.5) : 1 - ease((p - 0.5) / 0.5); r.position.y -= 0.22 * d; r.rotation.x -= 0.7 * d; }
    // reload
    w.mag.position.set(0, 0, 0); w.mag.rotation.set(0, 0, 0);
    if (w.handle) w.handle.position.z = 0;
    if (vm.rl) {
      const p = (t - vm.rl.t0) / vm.rl.dur;
      if (p >= 1) { vm.rl = null; vm.slideLock = false; }
      else {
        const tilt = hold(p, 0, 0.14, 0.86, 1);
        r.rotation.z += w.rl.roll * tilt; r.rotation.x += w.rl.pitch * tilt; r.position.y -= 0.025 * tilt; r.position.x += w.rl.dx * tilt;
        const out = seg(p, 0.16, 0.34), back = seg(p, 0.5, 0.7);
        const drop = p < 0.5 ? out : 1 - back;
        w.mag.position.y = -0.32 * drop; w.mag.position.z = 0.04 * drop; w.mag.rotation.x = -0.5 * drop;
        if (vm.rl.empty) {
          if (w.handle) { const pull = hold(p, 0.72, 0.8, 0.82, 0.86); w.handle.position.z = 0.085 * pull; }
          if (vm.cur === 'pistol' && p > 0.76) vm.slideLock = false;
        }
      }
    }
    if (w.slide) w.slide.position.z = 0.028 * vm.slide;
    else if (w.handle && !vm.rl) w.handle.position.z = 0.05 * vm.slide; // bolt carrier cycles on each shot
    // flash
    const on = t < vm.flashUntil;
    w.flash.visible = on; w.flashLight.intensity = on ? 3 : 0;
    // shells
    for (const s of shells) {
      if (s.life <= 0) continue;
      s.life -= dt; s.v.y -= 9.8 * dt * 0.6;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
      if (s.life <= 0) s.m.visible = false;
    }
  };

  vm.render = () => {
    scene.visible = vm.visible;
    renderer.render(scene, camera);
  };
  vm.weaponName = () => vm.cur;
  return vm;
}

/* ---------------- materials and textures ---------------- */

function materials() {
  const T = THREE;
  const rough = noiseTexture(256, 0.42, 0.18);
  const wood = woodTexture();
  return {
    blued: new T.MeshStandardMaterial({ color: 0x1d1f23, metalness: 0.7, roughness: 0.56, roughnessMap: rough, envMapIntensity: 0.45 }),
    steel: new T.MeshStandardMaterial({ color: 0x34373c, metalness: 0.85, roughness: 0.4, roughnessMap: rough, envMapIntensity: 0.8 }),
    dark: new T.MeshStandardMaterial({ color: 0x121315, metalness: 0.6, roughness: 0.55 }),
    wood: new T.MeshStandardMaterial({ map: wood, color: 0xffffff, metalness: 0.0, roughness: 0.48 }),
    bakelite: new T.MeshStandardMaterial({ color: 0x4a1d12, metalness: 0.05, roughness: 0.42 }),
    slide: new T.MeshStandardMaterial({ color: 0x1e1f22, metalness: 0.65, roughness: 0.48, roughnessMap: rough, envMapIntensity: 0.7 }),
    polymer: new T.MeshStandardMaterial({ color: 0x1d1e20, metalness: 0.0, roughness: 0.78 }),
    white: new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdddddd, emissiveIntensity: 0.5, roughness: 0.5 }),
    tritium: new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4c0, emissiveIntensity: 0.6, roughness: 0.4 }),
    glove: new T.MeshStandardMaterial({ color: 0x3b3e44, metalness: 0.0, roughness: 0.92 }),
    knuckle: new T.MeshStandardMaterial({ color: 0x24262a, metalness: 0.0, roughness: 0.7 }),
    sleeve: new T.MeshStandardMaterial({ color: 0x3e4232, metalness: 0.0, roughness: 1.0 }),
    brass: new T.MeshStandardMaterial({ color: 0xd2a650, metalness: 1.0, roughness: 0.28 })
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

function noiseTexture(n, base, amp) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'); const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = Math.max(0, Math.min(255, (base + (Math.random() - 0.5) * amp) * 255));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // a few scratches
  g.strokeStyle = 'rgba(40,40,40,.5)';
  for (let i = 0; i < 40; i++) { g.lineWidth = Math.random() * 1.2; g.beginPath(); const x = Math.random() * n, y = Math.random() * n; g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 12); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 8); return t;
}

function woodTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#6e3416'); grd.addColorStop(0.5, '#7d3f1b'); grd.addColorStop(1, '#5f2c12');
  g.fillStyle = grd; g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 220; i++) {
    const y0 = Math.random() * 256, a = Math.random() * 0.22, dark = Math.random() < 0.6;
    g.strokeStyle = dark ? `rgba(35,14,4,${a})` : `rgba(170,95,45,${a})`;
    g.lineWidth = 0.6 + Math.random() * 2.4;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 16) {
      const y = y0 + Math.sin(x * 0.005 + i) * 5 + Math.sin(x * 0.023 + i * 2.7) * 1.4;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < 14; i++) { // knots / pores
    g.fillStyle = `rgba(30,10,3,${0.15 + Math.random() * 0.2})`;
    g.beginPath(); g.ellipse(Math.random() * 1024, Math.random() * 256, 10 + Math.random() * 20, 2 + Math.random() * 3, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3.4, 13); t.anisotropy = 4;
  return t;
}

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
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
  const g = new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -d / 2);
  g.rotateY(Math.PI / 2);
  return new T.Mesh(g, mat);
}
function cylZ(r, f0, f1, mat, y = 0, x = 0, seg = 24) {
  const g = new THREE.CylinderGeometry(r, r, f1 - f0, seg);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, -(f0 + f1) / 2); return m;
}
function box(w, h, l, f, y, x, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, -f); return m;
}
function blob(sx, sy, sz, x, y, f, mat) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat); m.scale.set(sx, sy, sz); m.position.set(x, y, -f); return m;
}
function capsule(r, len, a, b, mat) { // from point a to point b ([x,y,f])
  const T = THREE;
  const A = new T.Vector3(a[0], a[1], -a[2]), B = new T.Vector3(b[0], b[1], -b[2]);
  const m = new T.Mesh(new T.CapsuleGeometry(r, len ?? A.distanceTo(B), 6, 14), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return m;
}

/* ---------------- AKM ---------------- */

function buildAK(M) {
  const T = THREE;
  const root = new T.Group(), gun = new T.Group(), mag = new T.Group();
  root.add(gun);
  const add = (...m) => { for (const x of m) gun.add(x); };

  // receiver (stamped steel) with dust cover and its ribs
  add(prof([[0, -0.016], [0.014, -0.03], [0.245, -0.03], [0.245, 0.011], [0, 0.011]], 0.034, 0.0022, M.blued));
  const dc = cylZ(0.0166, 0.004, 0.238, M.blued, 0.011); dc.scale.y = 0.72; add(dc);
  for (const f of [0.05, 0.1, 0.15, 0.2]) { const rb = cylZ(0.0171, f, f + 0.0035, M.blued, 0.011); rb.scale.y = 0.73; add(rb); }
  add(box(0.008, 0.006, 0.008, 0.002, 0.018, 0, M.steel)); // dust cover button
  for (const [f, y] of [[0.03, -0.021], [0.072, -0.021], [0.232, -0.022], [0.232, -0.006], [0.12, -0.024]]) {
    for (const x of [-0.0172, 0.0172]) { const r = new T.Mesh(new T.SphereGeometry(0.0019, 8, 6), M.steel); r.position.set(x, y, -f); add(r); }
  }
  // rear sight block, leaf, slider and notch
  add(prof([[0.245, 0.008], [0.302, 0.008], [0.302, 0.03], [0.257, 0.03]], 0.03, 0.0014, M.blued));
  add(box(0.024, 0.004, 0.046, 0.278, 0.033, 0, M.blued));
  add(box(0.029, 0.007, 0.011, 0.266, 0.037, 0, M.steel));
  for (const x of [-0.0068, 0.0068]) add(box(0.0092, 0.011, 0.003, 0.299, 0.0415, x, M.blued));
  // gas tube with upper handguard, lower handguard, retainer
  add(cylZ(0.0105, 0.3, 0.53, M.blued, 0.025));
  const ug = cylZ(0.0158, 0.305, 0.47, M.wood, 0.025, 0, 28); ug.scale.x = 1.05; add(ug);
  add(cylZ(0.016, 0.47, 0.478, M.blued, 0.025));
  add(prof([[0.3, 0.011], [0.47, 0.011], [0.47, -0.026], ['q', 0.43, -0.037, 0.39, -0.036], ['q', 0.34, -0.034, 0.3, -0.028]], 0.047, 0.007, M.wood));
  add(box(0.05, 0.05, 0.013, 0.478, -0.006, 0, M.blued));
  add(box(0.042, 0.044, 0.01, 0.297, -0.008, 0, M.blued));
  // barrel, gas block, cleaning rod, front sight with protective ears, slant brake
  add(cylZ(0.0086, 0.245, 0.625, M.steel, 0));
  add(prof([[0.52, -0.012], [0.556, -0.012], [0.556, 0.036], [0.532, 0.036], [0.52, 0.022]], 0.025, 0.002, M.blued));
  add(cylZ(0.0029, 0.485, 0.632, M.steel, -0.014, 0, 10));
  add(cylZ(0.0126, 0.585, 0.617, M.blued, 0));
  add(prof([[0.585, -0.012], [0.617, -0.012], [0.617, 0.027], [0.595, 0.027], [0.585, 0.013]], 0.018, 0.0014, M.blued));
  const post = new T.Mesh(new T.CylinderGeometry(0.0013, 0.0015, 0.022, 10), M.blued); post.position.set(0, 0.036, -0.606); add(post);
  for (const x of [-0.0098, 0.0098]) { const ear = prof([[0.592, 0.02], [0.614, 0.02], [0.614, 0.044], ['q', 0.603, 0.053, 0.592, 0.044]], 0.0028, 0.0006, M.blued); ear.position.x = x; add(ear); }
  add(cylZ(0.0116, 0.625, 0.664, M.dark, 0));
  // trigger guard, trigger, pistol grip, stock with butt plate
  const tgOuter = [[0.068, -0.029], [0.128, -0.029], [0.128, -0.034], ['q', 0.128, -0.062, 0.1, -0.063], [0.08, -0.063], ['q', 0.068, -0.062, 0.068, -0.045]];
  const tgHole = [[0.0715, -0.03], [0.1245, -0.03], [0.1245, -0.034], ['q', 0.1245, -0.0595, 0.1, -0.0595], [0.08, -0.0595], ['q', 0.0715, -0.0595, 0.0715, -0.045]];
  add(prof(tgOuter, 0.011, 0.001, M.blued, [tgHole]));
  add(prof([[0.093, -0.029], [0.1, -0.029], ['q', 0.104, -0.045, 0.097, -0.055], [0.094, -0.053], ['q', 0.098, -0.042, 0.093, -0.029]], 0.006, 0.0008, M.blued));
  add(prof([[0.034, -0.029], [0.077, -0.029], ['q', 0.07, -0.07, 0.052, -0.128], [0.012, -0.124], ['q', 0.022, -0.07, 0.034, -0.029]], 0.029, 0.006, M.bakelite));
  add(prof([[0, 0.009], [0, -0.03], ['q', -0.06, -0.062, -0.1, -0.085], [-0.272, -0.156], [-0.276, -0.03], ['q', -0.14, -0.014, 0, 0.009]], 0.038, 0.006, M.wood));
  add(box(0.04, 0.13, 0.005, -0.277, -0.093, 0, M.blued));
  // selector lever (right side) and charging handle on the bolt carrier
  const sel = prof([[0.105, -0.002], [0.215, 0.006], [0.215, 0.012], [0.11, 0.004]], 0.0016, 0, M.blued); sel.position.x = 0.0178; add(sel);
  add(box(0.004, 0.012, 0.01, 0.108, -0.006, 0.0185, M.blued));
  const handle = new T.Group();
  const hs = new T.Mesh(new T.CylinderGeometry(0.0035, 0.0035, 0.016, 10), M.steel); hs.rotation.z = Math.PI / 2; hs.position.set(0.026, 0.004, -0.205);
  const hk = new T.Mesh(new T.SphereGeometry(0.0055, 12, 10), M.steel); hk.position.set(0.034, 0.004, -0.205);
  handle.add(hs, hk); add(handle);
  // steel magazine (curved) with base plate and stiffening ribs
  const magPts = [[0.128, -0.028], [0.215, -0.028], ['q', 0.246, -0.13, 0.273, -0.232], [0.198, -0.249], ['q', 0.158, -0.13, 0.128, -0.028]];
  mag.add(prof(magPts, 0.026, 0.002, M.blued));
  const mb = prof([[0.196, -0.244], [0.276, -0.228], [0.278, -0.238], [0.198, -0.256]], 0.028, 0.0015, M.steel); mag.add(mb);
  for (const x of [-0.0135, 0.0135]) { const rib = prof([[0.15, -0.06], [0.2, -0.06], ['q', 0.222, -0.13, 0.243, -0.21], [0.233, -0.212], ['q', 0.212, -0.13, 0.15, -0.066]], 0.0016, 0, M.steel); rib.position.x = x; mag.add(rib); }
  gun.add(mag);

  // gloved hands: support hand under the handguard, firing hand on the grip
  const H = new T.Group();
  H.add(blob(0.03, 0.021, 0.052, -0.004, -0.052, 0.375, M.glove));
  [0.347, 0.366, 0.385, 0.404].forEach((f, i) => {
    H.add(capsule(0.0086, 0.026, [-0.028, -0.05, f], [-0.03, -0.02 + i * 0.001, f + 0.004], M.glove));
    H.add(blob(0.007, 0.006, 0.008, -0.026, -0.012, f + 0.004, M.knuckle));
  });
  H.add(capsule(0.0095, 0.03, [0.024, -0.046, 0.35], [0.03, -0.022, 0.392], M.glove));
  H.add(capsule(0.036, 0.26, [-0.012, -0.07, 0.36], [-0.1, -0.24, 0.2], M.sleeve));
  H.add(blob(0.028, 0.044, 0.03, 0.004, -0.072, 0.035, M.glove));
  [0, 1, 2].forEach(i => H.add(capsule(0.0085, 0.024, [-0.016, -0.05 - i * 0.02, 0.072], [0.018, -0.052 - i * 0.02, 0.074], M.glove)));
  H.add(capsule(0.009, 0.04, [-0.02, -0.026, 0.05], [-0.021, -0.016, 0.1], M.glove));
  H.add(capsule(0.038, 0.26, [0.01, -0.1, 0.02], [0.11, -0.26, -0.12], M.sleeve));
  gun.add(H);

  return {
    root, gun, mag, handle,
    muzzle: new T.Vector3(0, 0, -0.69), port: new T.Vector3(0.02, 0.012, -0.17), flashSize: 0.13,
    kick: { z: 0.022, rx: 0.032, ry: 0.012, ret: 11 },
    rl: { roll: 0.42, pitch: 0.06, dx: 0.012 },
    pose: { ads: [0, -0.047, -0.13], hip: [0.072, -0.112, -0.17], hipRot: [0.035, 0.078, -0.035] }
  };
}

/* ---------------- pistol ---------------- */

function buildPistol(M) {
  const T = THREE;
  const root = new T.Group(), gun = new T.Group(), mag = new T.Group(), slide = new T.Group();
  root.add(gun); gun.add(slide);
  // slide with rear serrations, ejection port, sights (white U at the rear, dot up front)
  slide.add(prof([[0, -0.006], [0.186, -0.006], [0.186, 0.017], ['q', 0.186, 0.024, 0.178, 0.024], [0.006, 0.024], ['q', 0, 0.024, 0, 0.018]], 0.0255, 0.0015, M.slide));
  for (let i = 0; i < 7; i++) for (const x of [-0.0129, 0.0129]) slide.add(box(0.0008, 0.021, 0.0016, 0.012 + i * 0.0045, 0.008, x, M.dark));
  slide.add(box(0.0115, 0.0016, 0.038, 0.088, 0.0241, 0.0035, M.dark));
  slide.add(box(0.0102, 0.0014, 0.034, 0.088, 0.0236, 0.0035, M.steel));
  slide.add(box(0.017, 0.005, 0.008, 0.015, 0.0265, 0, M.slide));
  for (const x of [-0.0058, 0.0058]) slide.add(box(0.0062, 0.0034, 0.008, 0.015, 0.0303, x, M.slide));
  for (const x of [-0.0031, 0.0031]) slide.add(box(0.0008, 0.0034, 0.0004, 0.0108, 0.0302, x, M.white));
  slide.add(box(0.0062, 0.0007, 0.0004, 0.0108, 0.0287, 0, M.white));
  slide.add(box(0.0036, 0.0066, 0.006, 0.175, 0.0272, 0, M.slide));
  const dot = new T.Mesh(new T.CircleGeometry(0.0011, 12), M.tritium); dot.position.set(0, 0.0287, -0.1718); slide.add(dot);
  // frame: rail/dust cover, grip with texture panel, trigger guard and trigger, slide stop
  gun.add(prof([[0.02, -0.0058], [0.176, -0.0058], [0.176, -0.016], [0.105, -0.019], [0.06, -0.019], [0.02, -0.012]], 0.024, 0.0018, M.polymer));
  gun.add(prof([[-0.004, -0.004], [0.03, -0.006], [0.058, -0.018], ['q', 0.05, -0.064, 0.037, -0.122], [0.001, -0.122], ['q', -0.01, -0.07, -0.004, -0.004]], 0.029, 0.005, M.polymer));
  for (const x of [-0.0148, 0.0148]) { const tx = prof([[0.008, -0.03], [0.045, -0.03], ['q', 0.04, -0.07, 0.032, -0.11], [0.006, -0.11], ['q', 0.0, -0.07, 0.008, -0.03]], 0.0008, 0, M.knuckle); tx.position.x = x; gun.add(tx); }
  const tg = [[0.056, -0.017], [0.108, -0.017], [0.108, -0.022], ['q', 0.106, -0.046, 0.09, -0.046], [0.062, -0.046], ['q', 0.056, -0.046, 0.056, -0.04]];
  const tgh = [[0.06, -0.019], [0.104, -0.019], [0.104, -0.022], ['q', 0.102, -0.0425, 0.09, -0.0425], [0.063, -0.0425], ['q', 0.06, -0.0425, 0.06, -0.04]];
  gun.add(prof(tg, 0.01, 0.001, M.polymer, [tgh]));
  gun.add(prof([[0.071, -0.019], [0.077, -0.019], ['q', 0.08, -0.03, 0.074, -0.04], [0.071, -0.039], ['q', 0.074, -0.03, 0.071, -0.019]], 0.006, 0.0007, M.dark));
  gun.add(box(0.0016, 0.004, 0.014, 0.075, -0.004, -0.0128, M.slide));
  mag.add(box(0.03, 0.007, 0.042, 0.017, -0.125, 0, M.polymer));
  gun.add(mag);
  // two-handed grip, thumbs forward, forearms converging down to the chest
  const H = new T.Group();
  H.add(blob(0.03, 0.05, 0.032, 0.004, -0.072, 0.018, M.glove));
  H.add(blob(0.022, 0.046, 0.03, -0.016, -0.078, 0.05, M.glove));
  [0, 1, 2].forEach(i => H.add(capsule(0.0082, 0.026, [-0.02, -0.052 - i * 0.019, 0.066], [0.019, -0.054 - i * 0.019, 0.066], M.glove)));
  H.add(capsule(0.0088, 0.05, [-0.018, -0.022, 0.03], [-0.0185, -0.012, 0.09], M.glove));
  H.add(capsule(0.0085, 0.044, [-0.017, -0.004, 0.024], [-0.0175, 0.0, 0.072], M.glove));
  H.add(capsule(0.035, 0.28, [0.02, -0.11, 0.0], [0.12, -0.3, -0.2], M.sleeve));
  H.add(capsule(0.034, 0.28, [-0.03, -0.11, 0.04], [-0.13, -0.3, -0.17], M.sleeve));
  gun.add(H);
  return {
    root, gun, mag, slide, handle: null,
    muzzle: new T.Vector3(0, 0.006, -0.2), port: new T.Vector3(0.008, 0.024, -0.09), flashSize: 0.075,
    kick: { z: 0.016, rx: 0.1, ry: 0.02, ret: 15 },
    rl: { roll: -0.28, pitch: 0.16, dx: -0.01 },
    pose: { ads: [0, -0.0305, -0.3], hip: [0.05, -0.088, -0.33], hipRot: [0.05, 0.085, -0.04] }
  };
}
