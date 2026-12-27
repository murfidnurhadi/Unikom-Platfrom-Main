// @ts-nocheck
/**
 * characters.ts — Karakter realistis (SkinnedMesh prosedural, 1 draw call per tokoh).
 * Kerangka: root → hips → spine → chest → neck → head;
 *           chest → lengan atas → lengan bawah → tangan; hips → paha → betis → kaki.
 * Tinggi ±1,72 m. Animasi prosedural: diam, jalan, lari, lompat, salto, duduk, mengetik,
 * mengayuh, naik motor.
 *
 * Dipisahkan dari unikomTiles.ts (section 10 asli). Dipakai oleh vehicles.ts (pengendara
 * delman/becak/motor) dan npcQuest.ts (NPC & pejalan kaki) lewat antarmuka publik WORLD.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface CharacterCtx {
  V3: typeof THREE.Vector3
  /** Pemilihan acak dari array, memakai generator seed bersama (ctx.pick dari createParisWorld). */
  pick: <T>(arr: T[]) => T
}

/**
 * Buat sistem karakter. Dipanggil sekali di dalam createParisWorld(), setelah V3/pick
 * tersedia (lihat catatan integrasi di unikomTiles.ts).
 */
export function createCharacterSystem(ctx: CharacterCtx) {
  const { V3, pick } = ctx
  const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp
  function mixHex(a, b, t){ return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex() }

/* =====================================================================
   10. KARAKTER REALISTIS (SkinnedMesh prosedural, 1 draw call per tokoh)
   Kerangka: root → hips → spine → chest → neck → head;
             chest → lengan atas → lengan bawah → tangan; hips → paha → betis → kaki.
   Tinggi ±1,72 m. Animasi prosedural: diam, jalan, lari, lompat, salto, duduk, mengetik, mengayuh, naik motor.
   ===================================================================== */
const CHAR_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const SKIN = [0xe8c4a0, 0xdcae86, 0xd09d74, 0xc58f66, 0xb57e58, 0xeac9a8];
const HAIR = [0x1f1a18, 0x2b211c, 0x3a2a20, 0x161414];
const SHIRTS = [0x3f6e8a, 0xc8704f, 0x5f8f86, 0xe8e2d6, 0x7a6aa8, 0xd9b25a, 0xb35d6b, 0x4f7d5c, 0x2f3a4a, 0xf2a3b6, 0x9cc9e8, 0xe98c6b];
const PANTS = [0x2f3a4a, 0x3d4a6b, 0x4b4f63, 0x5c5a48, 0x1f2430, 0x6a5d50, 0x7a7f88];
const HIJABS = [0xf2a3b6, 0x9cc9e8, 0xe8e2d6, 0xb9a3dc, 0xf6d36b, 0x7fbfae, 0xd98c8c, 0x2f3a4a];
const BONE_DEF = [
  // nama, induk, posisi relatif
  ['root', null, [0, 0, 0]], ['hips', 'root', [0, 0.93, 0]], ['spine', 'hips', [0, 0.1, 0]], ['chest', 'spine', [0, 0.19, 0]],
  ['neck', 'chest', [0, 0.2, 0]], ['head', 'neck', [0, 0.08, 0]],
  ['uaL', 'chest', [0.185, 0.155, 0]], ['faL', 'uaL', [0, -0.28, 0]], ['handL', 'faL', [0, -0.25, 0]],
  ['uaR', 'chest', [-0.185, 0.155, 0]], ['faR', 'uaR', [0, -0.28, 0]], ['handR', 'faR', [0, -0.25, 0]],
  ['thL', 'hips', [0.092, -0.03, 0]], ['shL', 'thL', [0, -0.43, 0]], ['ftL', 'shL', [0, -0.42, 0]],
  ['thR', 'hips', [-0.092, -0.03, 0]], ['shR', 'thR', [0, -0.43, 0]], ['ftR', 'shR', [0, -0.42, 0]],
];
const _geoCache = new Map();
function cg(key, make){ let g = _geoCache.get(key); if (!g){ g = make(); if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); _geoCache.set(key, g); } return g; }
/**
 * Buat tokoh. o: skin, hair (warna), hairStyle ('short'|'long'|'bun'|'hijab'|'bald'), hat ('cap'|'peci'|'caping'|'helmet'|null),
 * shirt, pants, shoes, sleeves ('short'|'long'), skirt (warna), bag, apron, jacket (warna rompi/jaket), glasses, female.
 */
function makeHuman(o = {}){
  const bones = {}, list = [];
  for (const [name, parent, p] of BONE_DEF){
    const b = new THREE.Bone(); b.name = name; b.position.set(...p);
    if (parent) bones[parent].add(b);
    bones[name] = b; list.push(b);
  }
  bones.root.updateMatrixWorld(true);
  const parts = [];
  const add = (bone, geo, color, m) => {
    const g = geo.clone(); if (m) g.applyMatrix4(m);
    g.applyMatrix4(bones[bone].matrixWorld);
    const n = g.attributes.position.count, bi = list.indexOf(bones[bone]);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3), c = new THREE.Color(color);
    for (let i = 0; i < n; i++){ si[i * 4] = bi; sw[i * 4] = 1; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(g);
  };
  const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
  const sph = cg('sph', () => new THREE.SphereGeometry(1, 14, 10)), sphLo = cg('sphLo', () => new THREE.SphereGeometry(1, 9, 7));
  const cyl = (rt, rb, h) => cg(`cy${rt}_${rb}_${h}`, () => new THREE.CylinderGeometry(rt, rb, h, 12, 1, true));
  const skin = o.skin ?? pick(SKIN), shirt = o.shirt ?? pick(SHIRTS), pants = o.pants ?? pick(PANTS), shoes = o.shoes ?? 0x2a2a2e, hair = o.hair ?? pick(HAIR);
  const sleeveC = o.sleeves === 'long' ? (o.jacket ?? shirt) : skin, torsoC = o.jacket ?? shirt;
  // panggul & perut
  add('hips', sph, pants, M(0, 0.0, 0, 0.15, 0.11, 0.105));
  add('spine', cyl(0.125, 0.14, 0.2), shirt, M(0, 0.05, 0, 1, 1, 0.74));
  add('spine', sph, shirt, M(0, -0.02, 0, 0.14, 0.08, 0.1));
  // dada: profil putar (lathe) agar membulat seperti tubuh sungguhan
  const torso = cg('torso' + (o.female ? 'f' : 'm'), () => new THREE.LatheGeometry([[0.12, -0.12], [0.145, -0.04], o.female ? [0.158, 0.04] : [0.162, 0.05], [0.16, 0.12], [0.13, 0.19], [0.05, 0.22], [0.001, 0.221]].map(([x, y]) => new THREE.Vector2(x, y)), 14));
  add('chest', torso, torsoC, M(0, 0, 0, 1.12, 1, 0.68));
  add('chest', sph, torsoC, M(0.17, 0.15, 0, 0.065, 0.06, 0.065)); add('chest', sph, torsoC, M(-0.17, 0.15, 0, 0.065, 0.06, 0.065));
  if (o.jacket && o.jacket !== shirt) add('chest', cyl(0.03, 0.03, 0.3), shirt, M(0, 0.05, -0.105, 1, 1, 0.3));
  // leher & kepala
  add('neck', cyl(0.045, 0.05, 0.12), skin, M(0, 0.03, 0));
  const hd = 'head';
  add(hd, sph, skin, M(0, 0.1, 0, 0.098, 0.118, 0.108));
  add(hd, sph, skin, M(0, 0.045, -0.035, 0.07, 0.06, 0.075));                        // rahang
  add(hd, sphLo, mixHex(skin, 0x9c6a50, 0.15), M(0, 0.085, -0.108, 0.018, 0.026, 0.02));   // hidung
  for (const s of [-1, 1]){
    add(hd, sphLo, skin, M(s * 0.098, 0.095, 0.005, 0.018, 0.03, 0.022));             // telinga
    add(hd, sphLo, 0xf6f3ee, M(s * 0.036, 0.118, -0.094, 0.017, 0.011, 0.01));         // putih mata
    add(hd, sphLo, 0x231c19, M(s * 0.036, 0.118, -0.101, 0.009, 0.009, 0.006));         // pupil
    add(hd, sphLo, hair, M(s * 0.038, 0.145, -0.098, 0.022, 0.006, 0.008, 0, 0, s * 0.12)); // alis
  }
  add(hd, sphLo, mixHex(skin, 0xa05050, 0.35), M(0, 0.05, -0.104, 0.024, 0.007, 0.008));    // bibir
  // rambut / penutup kepala
  const hs = o.hairStyle ?? 'short';
  if (hs === 'hijab'){
    const hc = o.hijab ?? pick(HIJABS);
    add(hd, sph, hc, M(0, 0.11, 0.012, 0.112, 0.13, 0.118));
    add(hd, cg('hijabDrape', () => new THREE.CylinderGeometry(0.075, 0.2, 0.22, 14, 1, true)), hc, M(0, -0.04, 0.01, 1, 1, 0.85));
    add('chest', cg('hijabCape', () => new THREE.CylinderGeometry(0.16, 0.21, 0.16, 14, 1, true)), hc, M(0, 0.16, 0.005, 1, 1, 0.72));
  } else if (hs !== 'bald'){
    add(hd, sph, hair, M(0, 0.125, 0.012, 0.104, 0.108, 0.114));
    add(hd, sph, hair, M(0, 0.165, -0.03, 0.096, 0.05, 0.085));
    if (hs === 'long'){ add(hd, sph, hair, M(0, 0.03, 0.06, 0.1, 0.17, 0.07)); }
    if (hs === 'bun') add(hd, sph, hair, M(0, 0.19, 0.08, 0.05, 0.05, 0.05));
  }
  if (o.hat === 'cap'){ const c = o.hatColor ?? 0xf2c14e; add(hd, sph, c, M(0, 0.16, 0.01, 0.11, 0.075, 0.118)); add(hd, cyl(0.075, 0.075, 0.012), c, M(0, 0.152, -0.105, 1, 1, 0.95)); add(hd, sph, c, M(0, 0.152, -0.12, 0.085, 0.008, 0.06)); }
  if (o.hat === 'peci') add(hd, cg('peci', () => new THREE.CylinderGeometry(0.098, 0.106, 0.085, 14)), o.hatColor ?? 0x22222a, M(0, 0.195, 0.008));
  if (o.hat === 'caping') add(hd, cg('caping', () => new THREE.ConeGeometry(0.33, 0.16, 16)), 0xd9c27a, M(0, 0.25, 0));
  if (o.hat === 'fedora'){ add(hd, cg('fedB', () => new THREE.CylinderGeometry(0.17, 0.17, 0.01, 16)), o.hatColor ?? 0x4a3f36, M(0, 0.18, 0)); add(hd, cg('fedT', () => new THREE.CylinderGeometry(0.085, 0.1, 0.1, 14)), o.hatColor ?? 0x4a3f36, M(0, 0.23, 0)); }
  if (o.glasses){ for (const s of [-1, 1]) add(hd, cg('lens', () => new THREE.TorusGeometry(0.022, 0.004, 4, 10)), 0x222222, M(s * 0.036, 0.118, -0.107)); }
  // lengan
  for (const s of ['L', 'R']){
    add('ua' + s, sph, torsoC, M(0, 0, 0, 0.055, 0.055, 0.055));
    add('ua' + s, cyl(0.047, 0.04, 0.28), o.sleeves === 'long' ? torsoC : shirt, M(0, -0.14, 0));
    if (o.sleeves !== 'long') add('ua' + s, cyl(0.039, 0.036, 0.12), skin, M(0, -0.22, 0));
    add('fa' + s, sph, sleeveC, M(0, 0, 0, 0.04, 0.04, 0.04));
    add('fa' + s, cyl(0.038, 0.03, 0.25), sleeveC, M(0, -0.125, 0));
    add('hand' + s, sph, skin, M(0, -0.06, -0.005, 0.034, 0.068, 0.022));
    add('hand' + s, sph, skin, M(s === 'L' ? -0.025 : 0.025, -0.03, -0.015, 0.012, 0.03, 0.012, 0, 0, s === 'L' ? 0.4 : -0.4));
    // kaki
    add('th' + s, sph, pants, M(0, 0, 0, 0.075, 0.075, 0.075));
    add('th' + s, cyl(0.072, 0.056, 0.43), pants, M(0, -0.215, 0));
    add('sh' + s, sph, pants, M(0, 0, 0, 0.056, 0.056, 0.056));
    add('sh' + s, cyl(0.055, 0.04, 0.42), pants, M(0, -0.21, 0));
    add('ft' + s, sph, shoes, M(0, -0.025, -0.045, 0.05, 0.042, 0.115));
    add('ft' + s, sph, mixHex(shoes, 0xffffff, 0.55), M(0, -0.06, -0.045, 0.052, 0.012, 0.118));
  }
  if (o.skirt){ add('hips', cg('skirt', () => new THREE.CylinderGeometry(0.15, 0.27, 0.62, 16, 1, true)), o.skirt, M(0, -0.27, 0)); }
  if (o.apron) add('chest', sph, o.apron, M(0, -0.12, -0.08, 0.13, 0.22, 0.03));
  if (o.bag){   // tas selempang kurir
    add('chest', cg('strap', () => new THREE.TorusGeometry(0.2, 0.012, 4, 20)), o.bag, M(0, 0.0, 0, 0.9, 1.25, 0.62, 0, 0, 0.55));
    add('hips', cg('bagBox', () => new THREE.BoxGeometry(0.3, 0.24, 0.1)), o.bag, M(0.16, 0.02, 0.12));
    add('hips', cg('bagFlap', () => new THREE.BoxGeometry(0.31, 0.1, 0.11)), mixHex(o.bag, 0xf2c14e, 0.5), M(0.16, 0.1, 0.12));
  }
  if (o.backpack){ add('chest', cg('bp', () => new THREE.BoxGeometry(0.28, 0.34, 0.13)), o.backpack, M(0, 0.03, 0.175)); }
  if (o.courierPack){   // tas punggung kurir: badan tas, tutup, kantong depan, tali bahu & tali dada — semua di luar badan
    const c = o.courierPack, dk = mixHex(c, 0x2a2420, 0.45), lt = mixHex(c, 0xffffff, 0.25);
    const rbox = cg('rbox', () => new THREE.BoxGeometry(1, 1, 1));
    add('chest', rbox, c, M(0, 0.05, 0.19, 0.32, 0.4, 0.15));             // badan tas
    add('chest', rbox, dk, M(0, 0.24, 0.19, 0.33, 0.05, 0.16));           // tutup atas
    add('chest', rbox, lt, M(0, -0.03, 0.275, 0.24, 0.16, 0.035));        // kantong depan
    add('chest', rbox, 0xf4efe4, M(0, 0.0, 0.295, 0.1, 0.05, 0.006));     // label kurir
    for (const sx of [-1, 1]){
      add('chest', rbox, dk, M(sx * 0.17, 0.02, 0.19, 0.02, 0.3, 0.1));    // kantong samping
      add('chest', rbox, dk, M(sx * 0.085, 0.215, 0.02, 0.045, 0.02, 0.27)); // tali di atas bahu
      add('chest', rbox, dk, M(sx * 0.085, 0.06, -0.122, 0.045, 0.3, 0.018, 0.08)); // tali di dada
    }
    add('chest', rbox, dk, M(0, 0.06, -0.128, 0.17, 0.025, 0.012));       // tali dada melintang
  }
  const geo = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  geo.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(geo, CHAR_MAT);
  mesh.add(bones.root); mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true; mesh.frustumCulled = false;
  const pivot = new THREE.Group(); pivot.position.y = 0.93; mesh.position.y = -0.93; pivot.add(mesh);
  const group = new THREE.Group(); group.add(pivot);
  const rig = { group, pivot, mesh, b: bones, phase: Math.random() * 6, speed: 0, mode: 'idle', t: Math.random() * 10, air: 0, vy: 0, flip: 0, land: 0, lean: 0, look: 0 };
  group.userData.rig = rig;
  return rig;
}

/* ---------- IK 2 tulang di bidang sagital (untuk pedal & pijakan) ---------- */
const L_TH = 0.43, L_SH = 0.42;
/** target (y, z) relatif sendi panggul, dalam kerangka lokal tokoh. Mengembalikan [paha, lutut]. */
function legIK(ty, tz){
  const d = clamp(Math.hypot(ty, tz), 0.25, L_TH + L_SH - 0.005);
  const cosK = (L_TH * L_TH + L_SH * L_SH - d * d) / (2 * L_TH * L_SH);
  const knee = Math.PI - Math.acos(clamp(cosK, -1, 1));
  const alpha = Math.acos(clamp((L_TH * L_TH + d * d - L_SH * L_SH) / (2 * L_TH * d), -1, 1));
  const beta = Math.atan2(-tz, -ty);
  return [beta + alpha, knee];
}

/* ---------- IK lengan (bahu → siku → tangan) menuju titik di kerangka root tokoh ---------- */
const L_UA = 0.28, L_FA = 0.31;
const _ikM = new THREE.Matrix4(), _ikT = new V3(), _ikS = new V3();
function armIK(rig, side, tx, ty, tz){
  const b = rig.b, ua = b['ua' + side], fa = b['fa' + side];
  // titik target (kerangka root) → kerangka dada (induk lengan atas)
  b.root.updateMatrixWorld(true);
  _ikT.set(tx, ty, tz).applyMatrix4(b.root.matrixWorld);
  _ikM.copy(b.chest.matrixWorld).invert(); _ikT.applyMatrix4(_ikM).sub(ua.position);
  const d = clamp(_ikT.length(), 0.18, L_UA + L_FA - 0.01);
  const elbow = Math.PI - Math.acos(clamp((L_UA * L_UA + L_FA * L_FA - d * d) / (2 * L_UA * L_FA), -1, 1));
  const alpha = Math.acos(clamp((L_UA * L_UA + d * d - L_FA * L_FA) / (2 * L_UA * d), -1, 1));
  const yz = Math.hypot(_ikT.y, _ikT.z);
  ua.rotation.set(Math.atan2(-_ikT.z, -_ikT.y) - alpha, 0, Math.atan2(_ikT.x, yz) + (side === 'L' ? 0.12 : -0.12));
  fa.rotation.set(elbow, side === 'L' ? -0.25 : 0.25, 0);
}

/**
 * Animasikan rig. s = { speed (m/s), mode, dt, vy, crank, slope (rad, + menanjak), steer, pose, talk, wave, lookAt, kite }
 * Konvensi rotasi.x: tungkai/lengan + = ke depan; badan/kepala − = membungkuk ke depan, + = menengadah.
 */
function animateHuman(rig, s){
  const b = rig.b, dt = s.dt;
  rig.t += dt;
  const sp = s.speed ?? 0, slope = s.slope ?? 0;
  const runK = clamp((sp - 2.4) / 2.4, 0, 1), sprintK = clamp((sp - 6.0) / 1.8, 0, 1), moveK = clamp(sp / 1.1, 0, 1);
  for (const k of ['hips', 'spine', 'chest', 'neck', 'head', 'uaL', 'uaR', 'faL', 'faR', 'thL', 'thR', 'shL', 'shR', 'ftL', 'ftR', 'handL', 'handR']) b[k].rotation.set(0, 0, 0);
  b.hips.position.set(0, 0.93, 0);
  rig.pivot.rotation.set(0, 0, 0);
  const breathe = Math.sin(rig.t * 1.7) * 0.015;
  const mode = s.mode || 'ground';
  rig.stepEvent = false;
  if (mode === 'ground'){
    // panjang langkah per siklus (2 langkah) naik dengan kecepatan → kadens terasa alami
    const stride = lerp(1.32, 2.55, runK) + sprintK * 0.75;
    const prev = rig.phase;
    rig.phase += (sp / stride) * Math.PI * 2 * dt;
    if (moveK > 0.2 && Math.floor(prev / Math.PI) !== Math.floor(rig.phase / Math.PI)) rig.stepEvent = true;   // kaki menapak
    const ph = rig.phase;
    // condong badan: makin cepat makin condong ke depan; menanjak lebih condong, menurun lebih tegak
    const lean = -(0.04 * moveK + 0.13 * runK + 0.13 * sprintK) - clamp(slope, -0.4, 0.4) * 0.45;
    const thA = (lerp(0.4, 0.7, runK) + 0.14 * sprintK) * moveK;
    for (const [side, off, sg] of [['L', Math.PI, 1], ['R', 0, -1]]){
      const p = ph + off;
      const swing = Math.max(0, Math.cos(p + 0.55));                       // fase ayun
      const th = thA * Math.sin(p) + (0.1 * runK + 0.1 * sprintK) * moveK - lean * 0.5;
      const knee = 0.07 + (lerp(0.85, 1.9, runK) + 0.35 * sprintK) * moveK * Math.pow(swing, 1.6)
                 + lerp(0.12, 0.32, runK) * moveK * Math.max(0, Math.sin(p - 1.75));   // redam saat menapak
      b['th' + side].rotation.x = th; b['th' + side].rotation.z = sg * (0.025 + 0.02 * runK);
      b['sh' + side].rotation.x = -knee;
      b['ft' + side].rotation.x = -(th - knee) * 0.7 - 0.3 * Math.max(0, -Math.sin(p)) * moveK + 0.12 * runK * swing;
      // lengan memompa berlawanan dengan kaki; siku makin menekuk saat berlari
      const A = (lerp(0.3, 0.72, runK) + 0.3 * sprintK) * moveK;
      b['ua' + side].rotation.x = -A * Math.sin(p) + 0.12 * runK - lean * 0.4;
      b['ua' + side].rotation.z = sg * (0.07 + 0.03 * runK);
      b['ua' + side].rotation.y = -sg * 0.12 * runK;
      b['fa' + side].rotation.x = lerp(0.2, 1.5, runK) * Math.max(moveK, 0.35) + 0.3 * runK * Math.max(0, -Math.sin(p)) + 0.15 * sprintK;
      b['fa' + side].rotation.y = sg * 0.2 * runK;
    }
    // naik-turun pinggul: jalan = terendah saat dua kaki menapak; lari = melayang di tengah langkah
    const walkBob = 0.024 * -Math.cos(2 * ph), runBob = 0.06 * Math.abs(Math.sin(ph)) - 0.055 - 0.02 * sprintK;
    b.hips.position.y = 0.93 + moveK * lerp(walkBob, runBob, runK);
    b.hips.position.x = 0.022 * Math.sin(ph) * moveK * (1 - runK);
    b.hips.rotation.y = (lerp(0.09, 0.15, runK) + 0.04 * sprintK) * Math.sin(ph) * moveK;
    b.hips.rotation.z = 0.04 * Math.cos(ph) * moveK * (1 - 0.5 * runK);
    b.hips.rotation.x = lean * 0.35;
    b.spine.rotation.y = -(lerp(0.11, 0.2, runK) + 0.06 * sprintK) * Math.sin(ph) * moveK;
    b.spine.rotation.x = lean * 0.45;
    b.chest.rotation.x = breathe + lean * 0.2;
    b.chest.rotation.z = -0.03 * Math.cos(ph) * moveK;
    b.head.rotation.x = -lean * 0.75 + 0.02 * runK * Math.sin(2 * ph);
    b.head.rotation.y = (1 - moveK) * Math.sin(rig.t * 0.37) * 0.25 - b.spine.rotation.y * 0.6;
    if (moveK < 0.05){   // gaya diam: tumpuan bergeser, lengan santai
      const w = Math.sin(rig.t * 0.6) * 0.012;
      b.hips.position.x = w; b.hips.rotation.z = w * 1.5;
      b.uaL.rotation.set(0.02, 0, 0.08); b.uaR.rotation.set(0.02, 0, -0.08); b.faL.rotation.x = 0.15; b.faR.rotation.x = 0.15;
    }
    if (rig.land > 0){ rig.land -= dt; const k = Math.sin(clamp(rig.land / 0.22, 0, 1) * Math.PI); b.hips.position.y -= 0.12 * k; b.thL.rotation.x += 0.35 * k; b.thR.rotation.x += 0.35 * k; b.shL.rotation.x -= 0.7 * k; b.shR.rotation.x -= 0.7 * k; b.spine.rotation.x -= 0.2 * k; b.uaL.rotation.z += 0.3 * k; b.uaR.rotation.z -= 0.3 * k; }
  } else if (mode === 'air'){
    const up = clamp((s.vy ?? 0) / 7, -1, 1), tuck = rig.flip > 0 ? 1 : clamp(up, 0, 1);
    const ext = clamp(-up, 0, 1);
    for (const [side, sg, f] of [['L', 1, 1], ['R', -1, 0.6]]){
      b['th' + side].rotation.x = lerp(0.25, 1.35, tuck) * f + 0.15 * ext;
      b['sh' + side].rotation.x = -lerp(0.35, 1.9, tuck) * (0.6 + 0.4 * f) + 0.2 * ext;
      b['ft' + side].rotation.x = 0.3 * tuck;
      b['ua' + side].rotation.x = rig.flip > 0 ? 0.6 : lerp(-0.3, 2.4, clamp(up * 0.5 + 0.5, 0, 1)) * 0.8;
      b['ua' + side].rotation.z = sg * lerp(0.25, 0.85, ext);
      b['fa' + side].rotation.x = 0.4 + 0.6 * tuck;
    }
    b.spine.rotation.x = -(0.08 + 0.45 * (rig.flip > 0 ? 1 : 0));
    b.head.rotation.x = 0.12 * up;
    if (rig.flip > 0){ rig.flip = Math.max(0, rig.flip - dt / 0.62); rig.pivot.rotation.x = -(1 - rig.flip) * Math.PI * 2; }
  } else if (mode === 'sit'){   // duduk bersila (lesehan)
    b.hips.position.y = 0.2;
    for (const [side, sg] of [['L', 1], ['R', -1]]){
      b['th' + side].rotation.set(1.45, sg * 0.55, sg * 0.35);
      b['sh' + side].rotation.x = -2.3; b['sh' + side].rotation.y = -sg * 0.6;
      b['ft' + side].rotation.x = 0.4;
    }
    b.spine.rotation.x = -0.06; b.chest.rotation.x = breathe - 0.04;
    if (s.typing){
      for (const [side, sg] of [['L', 1], ['R', -1]]){
        b['ua' + side].rotation.x = 0.55; b['ua' + side].rotation.z = sg * 0.12;
        b['fa' + side].rotation.x = 1.25 + Math.sin(rig.t * 17 + (sg > 0 ? 0 : 1.7)) * 0.07;
        b['fa' + side].rotation.y = -sg * 0.35;
      }
      b.head.rotation.x = -0.32 + Math.sin(rig.t * 0.5) * 0.04;
    }
  } else if (mode === 'bike' || mode === 'pedal' || mode === 'motor'){
    const motor = mode === 'motor', seatDy = s.seatDy ?? (motor ? -0.08 : 0.02);
    b.hips.position.y = 0.93 + seatDy;
    // condong ke depan memegang setang; menanjak (sepeda) makin membungkuk
    const lam = motor ? 0.2 : 0.44 + clamp(slope, 0, 0.3) * 0.6 + clamp(sp / 11, 0, 1) * 0.08;
    b.hips.rotation.x = -lam * 0.45; b.spine.rotation.x = -lam * 0.4; b.chest.rotation.x = -lam * 0.15 + breathe * 0.5;
    b.head.rotation.x = lam * 0.85 - 0.05;
    b.head.rotation.y = clamp((s.steer ?? 0) * 0.25, -0.35, 0.35);
    const hx = b.hips.rotation.x, hipY = 0.93 + seatDy - 0.03;
    if (motor){
      for (const [side, sg] of [['L', 1], ['R', -1]]){
        // telapak di pijakan kaki (x ±0,23, y 0,29, z −0,04 kendaraan)
        const [th, kn] = legIK(0.36 - hipY, -0.04 - (s.riderZ ?? 0.14));
        b['th' + side].rotation.x = th - hx; b['th' + side].rotation.z = sg * 0.24; b['sh' + side].rotation.x = -kn; b['ft' + side].rotation.x = -(th - hx - kn) + 0.05;
      }
      b.spine.rotation.z = Math.sin(rig.t * 23) * 0.003 * (1 + sp * 0.05);   // getar mesin
    } else {
      const cr = s.crank ?? 0, bbY = s.bbY ?? 0.3, bbZ = (s.bbZ ?? -0.02) - (s.riderZ ?? 0.18);
      for (const [side, off, sg] of [['L', 0, 1], ['R', Math.PI, -1]]){
        const a = cr + off, py = bbY - hipY + Math.sin(a) * -0.17, pz = bbZ + Math.cos(a) * 0.17;
        const [th, kn] = legIK(py, pz);
        b['th' + side].rotation.x = th - hx; b['sh' + side].rotation.x = -kn; b['ft' + side].rotation.x = -(th - kn) * 0.55 + 0.15 * Math.sin(a);
        b['th' + side].rotation.z = sg * 0.05;
      }
      b.hips.rotation.z = Math.sin(cr) * 0.035; b.hips.position.y += Math.abs(Math.cos(cr)) * 0.008;   // pinggul ikut ayunan kayuhan
    }
    const g = s.grip || (motor ? [0.28, 1.075, -0.5 - (s.riderZ ?? 0.14)] : [0.3, 1.03, -0.48 - (s.riderZ ?? 0.18)]);
    armIK(rig, 'L', g[0], g[1], g[2]); armIK(rig, 'R', -g[0], g[1], g[2]);
    rig.pivot.rotation.z = s.lean ?? 0;
  } else if (mode === 'drive'){   // kusir delman / pengemudi duduk
    b.hips.position.y = 0.93 + (s.seatDy ?? -0.4);
    for (const [side, sg] of [['L', 1], ['R', -1]]){ b['th' + side].rotation.x = 1.45; b['sh' + side].rotation.x = -1.45; b['ua' + side].rotation.x = 0.7; b['ua' + side].rotation.z = sg * 0.1; b['fa' + side].rotation.x = 0.9; }
    b.spine.rotation.x = -0.08 + Math.sin(rig.t * 3) * 0.02;
  }
  if (s.wave){ b.uaR.rotation.set(0, 0, -2.5); b.faR.rotation.set(0, 0, -0.4 + Math.sin(rig.t * 9) * 0.35); }
  if (s.talk){   // gestur bicara: tangan bergerak, kepala mengangguk
    const g = Math.sin(rig.t * 2.3), g2 = Math.sin(rig.t * 3.7 + 1);
    b.uaL.rotation.x += 0.35 + 0.15 * g; b.faL.rotation.x += 0.9 + 0.3 * Math.max(0, g2); b.faL.rotation.y -= 0.4;
    if (s.talk === 2){ b.uaR.rotation.x += 0.3 + 0.12 * g2; b.faR.rotation.x += 0.8 + 0.25 * Math.max(0, g); b.faR.rotation.y += 0.4; }
    b.head.rotation.x += Math.sin(rig.t * 5) * 0.035; b.head.rotation.z = Math.sin(rig.t * 1.3) * 0.05;
  }
  if (s.cheer){ const k = Math.abs(Math.sin(rig.t * 7)); b.uaL.rotation.set(-0.2, 0, 2.6 - 0.2 * k); b.uaR.rotation.set(-0.2, 0, -2.6 + 0.2 * k); b.faL.rotation.set(0.3, 0, 0); b.faR.rotation.set(0.3, 0, 0); b.hips.position.y += 0.06 * k; b.head.rotation.x = 0.2; }
  if (s.pose) applyPose(rig, s.pose);
  if (s.lookAt != null) b.head.rotation.y = clamp(s.lookAt, -0.9, 0.9);
  if (s.kite){ b.uaR.rotation.set(2.6, 0, -0.2); b.faR.rotation.x = 0.3; }
}
/** Pose foto (dipakai mode foto & selfie). */
function applyPose(rig, pose){
  const b = rig.b, t = rig.t;
  switch (pose){
    case 'peace':   // tangan kanan dekat wajah, dua jari (siluet), kepala miring
      b.uaR.rotation.set(0.5, 0, -1.25); b.faR.rotation.set(1.9, 0.4, 0); b.handR.rotation.set(0, 0, -0.3);
      b.uaL.rotation.set(0.05, 0, 0.18); b.faL.rotation.set(0.25, 0, 0);
      b.head.rotation.z = 0.12; b.head.rotation.x = 0.06; b.hips.rotation.z = 0.04; break;
    case 'keren':   // tangan bersedekap, sedikit menengadah
      b.uaL.rotation.set(0.55, 0, 0.12); b.faL.rotation.set(1.55, -0.95, 0); b.uaR.rotation.set(0.6, 0, -0.12); b.faR.rotation.set(1.55, 0.95, 0);
      b.head.rotation.x = 0.12; b.head.rotation.y = 0.25; b.hips.rotation.y = -0.2; break;
    case 'lambai':  // melambai ceria
      b.uaR.rotation.set(0, 0, -2.55); b.faR.rotation.set(0, 0, -0.3 + Math.sin(t * 9) * 0.35); b.head.rotation.z = -0.08; break;
    case 'hore':    // dua tangan ke atas
      b.uaL.rotation.set(-0.15, 0, 2.7); b.uaR.rotation.set(-0.15, 0, -2.7); b.faL.rotation.set(0.25, 0, 0); b.faR.rotation.set(0.25, 0, 0); b.head.rotation.x = 0.22; break;
    case 'hormat':  // hormat ala anak sekolah
      b.uaR.rotation.set(0.2, 0, -1.4); b.faR.rotation.set(2.2, 0.6, 0); b.head.rotation.x = 0.05; break;
    case 'selfie':  // tangan kanan terjulur ke depan-atas memegang HP, tangan kiri peace
      b.uaR.rotation.set(1.75, 0.2, -0.35); b.faR.rotation.set(0.35, 0, 0); b.handR.rotation.set(-1.1, 0, 0);
      b.uaL.rotation.set(0.75, 0, 0.5); b.faL.rotation.set(2.25, -0.35, 0); b.handL.rotation.set(0, 0, 0.3);
      b.head.rotation.z = -0.1; b.head.rotation.x = 0.1; b.head.rotation.y = -0.12; break;
  }
}

  return { makeHuman, animateHuman, applyPose }
}
