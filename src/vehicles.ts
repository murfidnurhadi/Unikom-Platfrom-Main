// @ts-nocheck
/**
 * vehicles.ts — Kendaraan: sepeda & motor kurir, lalu lintas (angkot, mobil, motor,
 * delman, becak), dan kereta uap berukuran nyata.
 *
 * Dipisahkan dari unikomTiles.ts (section 11 asli). Karena builder geometri, sistem
 * tinggi tanah, dan jaringan jalan masih didefinisikan di dalam closure
 * createParisWorld() pada unikomTiles.ts, modul ini dibungkus sebagai factory
 * `createVehicleSystem(ctx)` yang dipanggil DARI DALAM closure tersebut — ctx berisi
 * semua fungsi/variabel bersama yang dibutuhkan, supaya tidak perlu mengubah struktur
 * section 01-09 sekaligus.
 */
import * as THREE from 'three'

/** Semua hal yang dibutuhkan vehicles.ts dari unikomTiles.ts (section 01-09, 10, konfigurasi). */
export interface VehicleCtx {
  V3: typeof THREE.Vector3
  R: number
  deg: (d: number) => number
  ll: (lat: number, lon: number) => THREE.Vector3
  pick: <T>(arr: T[]) => T
  rr: (a: number, b: number) => number
  chance: (p: number) => boolean
  AX_Y: THREE.Vector3
  T: any
  B: any
  planet: THREE.Group
  groundH: (d: THREE.Vector3) => number
  expmap: (p: THREE.Vector3, t: THREE.Vector3, dist: number, out?: THREE.Vector3) => THREE.Vector3
  tangentFrame: (up: THREE.Vector3) => { east: THREE.Vector3; north: THREE.Vector3 }
  forwardAt: (dir: THREE.Vector3, yawDeg: number) => THREE.Vector3
  orient: (obj: THREE.Object3D, up: THREE.Vector3, forward: THREE.Vector3) => void
  nearestChunk: (d: THREE.Vector3) => any
  surfQuad: (ch: any, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, col: number) => void
  onGround: (dir: THREE.Vector3, lift: number) => THREE.Vector3
  inOtherCarriage: (d: THREE.Vector3, self: any, extra?: number) => any
  addColCircle: (dir: THREE.Vector3, r: number, opts?: any) => any
  glowSprite: () => THREE.Texture
  isMobile: boolean
  Q: { npcRange: number; [k: string]: any }
  RAIL_LAT: number
  STATION_LON: number
  KF: any
  ringLon: (F: any, e: number, n: number) => THREE.Vector3
  nRing: number
  m2deg: (m: number) => number
  segPoint: (s: any, t: number, out?: THREE.Vector3) => THREE.Vector3
  makeSeg: (A: THREE.Vector3, B: THREE.Vector3) => any
  projT: (v: THREE.Vector3, up: THREE.Vector3) => THREE.Vector3
  lerp: (a: number, b: number, t: number) => number
  mixHex: (a: number, b: number, t: number) => number
  animateHuman: (rig: any, s: any) => void
  makeHuman: (o?: any) => any
}

/**
 * Buat sistem kendaraan + lalu lintas + kereta. Dipanggil sekali di dalam
 * createParisWorld(), setelah semua fungsi di ctx tersedia (lihat catatan integrasi
 * di unikomTiles.ts).
 */
export function createVehicleSystem(ctx: VehicleCtx) {
  const {
    V3, R, deg, ll, pick, rr, chance, AX_Y, T, B, planet, groundH, expmap, tangentFrame,
    forwardAt, orient, nearestChunk, surfQuad, onGround, inOtherCarriage, addColCircle,
    glowSprite, isMobile, Q, RAIL_LAT, STATION_LON, KF, ringLon, nRing, m2deg, segPoint,
    makeSeg, projT, lerp, mixHex, animateHuman, makeHuman,
  } = ctx
  const beep = (..._args: any[]) => {}

const KIT_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
/** Perakit mesh kecil (warna per-vertex, satu draw call). */
class Kit {
  constructor(){ this.p = []; this.n = []; this.c = []; }
  add(t, m, color){
    const N = new THREE.Matrix3().getNormalMatrix(m), c = new THREE.Color(color), v = new V3(), nv = new V3();
    for (let i = 0; i < t.p.length; i += 3){
      v.set(t.p[i], t.p[i + 1], t.p[i + 2]).applyMatrix4(m); nv.set(t.n[i], t.n[i + 1], t.n[i + 2]).applyMatrix3(N).normalize();
      this.p.push(v.x, v.y, v.z); this.n.push(nv.x, nv.y, nv.z); this.c.push(c.r, c.g, c.b);
    }
    return this;
  }
  M(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0){ return new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz)); }
  box(w, h, d, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0){ return this.add(T.box(), this.M(x, y, z, w, h, d, rx, ry, rz), c); }
  cyl(rt, rb, h, seg, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0){ return this.add(T.cyl(rt, rb, seg), this.M(x, y, z, 1, h, 1, rx, ry, rz), c); }
  sph(r, c, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1){ return this.add(T.sph(12, 8), this.M(x, y, z, r * sx, r * sy, r * sz), c); }
  torus(r, tube, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0){ return this.add(T.torus(r, tube, Math.PI * 2), this.M(x, y, z, 1, 1, 1, rx, ry, rz), c); }
  /** Tabung lurus dari titik a ke b. */
  tube(a, b, r, c){ const A = new V3(...a), Bv = new V3(...b), mid = A.clone().add(Bv).multiplyScalar(0.5), L = A.distanceTo(Bv);
    const q = new THREE.Quaternion().setFromUnitVectors(AX_Y, Bv.clone().sub(A).normalize());
    return this.add(T.cyl(r, r, 7), new THREE.Matrix4().compose(mid, q, new V3(1, L, 1)), c); }
  /** Segitiga dengan normal bidang (low-poly bersegi). */
  tri(a, b, c, color){
    const e1 = new V3().subVectors(b, a), e2 = new V3().subVectors(c, a), n = e1.cross(e2).normalize(), col = new THREE.Color(color);
    for (const v of [a, b, c]){ this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); this.c.push(col.r, col.g, col.b); }
    return this;
  }
  /**
   * Loft low-poly: cincin elips di sepanjang lintasan titik (bidang simetri x = 0).
   * secs: [[x, y, z, rx, ry, warna?], ...]; sisi = jumlah segi cincin; caps menutup ujung.
   */
  loft(secs, color, sides = 7, caps = true){
    const rings = [];
    for (let i = 0; i < secs.length; i++){
      const [x, y, z, rx, ry] = secs[i], c = new V3(x, y, z);
      const a = new V3(...secs[Math.max(0, i - 1)].slice(0, 3)), b = new V3(...secs[Math.min(secs.length - 1, i + 1)].slice(0, 3));
      const t = b.sub(a).normalize(), X = new V3(1, 0, 0), Y = new V3().crossVectors(t, X).normalize();
      if (Y.y < 0 && Math.abs(t.y) < 0.95) Y.negate();
      const ring = [];
      for (let k = 0; k < sides; k++){ const ang = (k / sides) * Math.PI * 2 + Math.PI / sides; ring.push(c.clone().addScaledVector(X, Math.cos(ang) * rx).addScaledVector(Y, Math.sin(ang) * ry)); }
      rings.push({ ring, c, col: secs[i][5] ?? color });
    }
    for (let i = 0; i < rings.length - 1; i++){
      const A = rings[i].ring, Bn = rings[i + 1].ring, col = rings[i + 1].col;
      for (let k = 0; k < sides; k++){ const k2 = (k + 1) % sides; this.tri(A[k], Bn[k], Bn[k2], col); this.tri(A[k], Bn[k2], A[k2], col); }
    }
    if (caps){
      const f = rings[0], l = rings[rings.length - 1];
      for (let k = 0; k < sides; k++){ const k2 = (k + 1) % sides; this.tri(f.c, f.ring[k2], f.ring[k], f.col); this.tri(l.c, l.ring[k], l.ring[k2], l.col); }
    }
    return this;
  }
  mesh(mat = KIT_MAT, shadow = true){
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; return m;
  }
}
/** Roda: ban + pelek + jari-jari (berputar pada sumbu X lokal). */
function wheelMesh(r, tire = 0x1e1e22, rim = 0xc9ccd2, spokes = 10, width = 0.05){
  const k = new Kit(); k.torus(r - width * 0.8, width, tire, 0, 0, 0, 0, Math.PI / 2, 0);
  k.torus(r - width * 2, width * 0.35, rim, 0, 0, 0, 0, Math.PI / 2, 0);
  for (let i = 0; i < spokes; i++){ const a = i / spokes * Math.PI * 2; k.tube([0, 0, 0], [0, Math.cos(a) * (r - width * 2), Math.sin(a) * (r - width * 2)], 0.006, rim); }
  k.cyl(0.035, 0.035, 0.1, 8, rim, 0, 0, 0, 0, 0, Math.PI / 2);
  return k.mesh();
}

/* ---------- Sepeda kurir ---------- */
function makeBicycle(color = 0x2f8f83){
  const g = new THREE.Group(), k = new Kit();
  const rw = [0, 0.34, 0.52], fw = [0, 0.34, -0.55], bb = [0, 0.3, -0.02], seat = [0, 0.93, 0.18], head = [0, 0.86, -0.42];
  k.tube(rw, bb, 0.018, color); k.tube(bb, seat, 0.02, color); k.tube(seat, rw, 0.015, color); k.tube(bb, head, 0.024, color);
  k.tube([0, 0.84, 0.15], head, 0.02, color); k.tube(head, fw, 0.018, 0x9aa0a8);
  k.box(0.14, 0.05, 0.26, 0x2a2a2e, 0, 0.96, 0.2); k.tube([0, 0.86, 0.17], [0, 0.95, 0.19], 0.012, 0x9aa0a8);
  k.tube(head, [0, 1.02, -0.48], 0.016, 0x9aa0a8); k.box(0.58, 0.025, 0.025, 0x2a2a2e, 0, 1.03, -0.48);
  for (const s of [-1, 1]) k.box(0.1, 0.04, 0.04, 0x3a3a3e, s * 0.3, 1.03, -0.48);
  // keranjang depan (barang antaran)
  k.box(0.36, 0.22, 0.28, 0xb8925e, 0, 0.92, -0.72); k.box(0.38, 0.03, 0.3, 0x9c7a4c, 0, 1.03, -0.72);
  k.box(0.3, 0.04, 0.22, 0x4a3a32, 0, 0.62, 0.58); // rak belakang
  const frame = k.mesh(); g.add(frame);
  const wR = wheelMesh(0.34); wR.position.set(...rw); g.add(wR);
  const wF = wheelMesh(0.34); wF.position.set(...fw); g.add(wF);
  const crank = new THREE.Group(); crank.position.set(...bb); g.add(crank);
  const ck = new Kit(); ck.torus(0.09, 0.012, 0x9aa0a8, 0, 0, 0, 0, Math.PI / 2, 0);
  for (const s of [1, -1]){ ck.box(0.02, 0.17, 0.03, 0x9aa0a8, s * 0.07, -s * 0.085, 0); ck.box(0.1, 0.02, 0.06, 0x2a2a2e, s * 0.11, -s * 0.17, 0); }
  crank.add(ck.mesh());
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff2c8 })); lamp.position.set(0, 0.95, -0.56); g.add(lamp);
  return { group: g, wheels: [wR, wF], crank, lamp, seatDy: 0.02 };
}
/* ---------- Motor bebek klasik (underbone): tameng kaki putih, bodi hitam, jok panjang, velg jari-jari ---------- */
function makeMotorbike(color = 0x16181c, shield = 0xf1f0ea){
  const g = new THREE.Group(), k = new Kit(), kf = new Kit();
  const chrome = 0xc9ccd2, blk = 0x16181c, stripeA = pick([0xd23a2e, 0xe0b04a]), stripeB = pick([0x2fae7a, 0x3f8fd8]);

  // --- Bagian kemudi (kf → ikut berbelok bersama setang & roda depan) ---
  // garpu depan hitam & spakbor hitam membulat memeluk roda
  for (const sx of [-1, 1]) kf.tube([sx * 0.075, 0.3, -0.66], [sx * 0.065, 0.98, -0.49], 0.026, blk);
  const fen = []; for (const a of [12, 40, 68, 96, 124, 146]){ const r = a * Math.PI / 180; fen.push([0, 0.3 + 0.37 * Math.sin(r), -0.66 - 0.37 * Math.cos(r), 0.075, 0.035]); }
  kf.loft(fen, blk, 8);
  // kepala setang hitam melintang: lampu depan persegi di tengah, sein oranye terpadu di kiri-kanan
  kf.box(0.2, 0.11, 0.16, blk, 0, 1.06, -0.5); kf.box(0.16, 0.03, 0.12, blk, 0, 1.125, -0.48);
  // panel speedometer menghadap pengendara (+Z)
  kf.box(0.14, 0.055, 0.012, 0x26323c, 0, 1.11, -0.412, -0.35);
  kf.box(0.11, 0.032, 0.006, 0x67e8f9, 0, 1.112, -0.406, -0.35);
  for (const sx of [-1, 1]){
    kf.box(0.15, 0.07, 0.12, blk, sx * 0.17, 1.065, -0.49, 0, 0, sx * 0.1);
    kf.box(0.07, 0.04, 0.02, 0xd98a3a, sx * 0.135, 1.055, -0.555, 0, 0, sx * 0.1);                       // sein
    kf.box(0.03, 0.04, 0.02, 0xc8ccd2, sx * 0.09, 1.055, -0.556);                                       // bingkai sein
    kf.cyl(0.021, 0.021, 0.12, 8, 0x1a1a1e, sx * 0.31, 1.07, -0.49, 0, 0, Math.PI / 2);                // grip
    kf.box(0.13, 0.008, 0.02, 0xc9ccd2, sx * 0.29, 1.05, -0.53, 0, 0, sx * 0.08);                       // tuas rem
    kf.tube([sx * 0.2, 1.1, -0.48], [sx * 0.27, 1.34, -0.47], 0.008, 0x2a2a2e);                         // tangkai spion
    kf.box(0.14, 0.07, 0.02, 0x16181c, sx * 0.3, 1.37, -0.47);
    kf.box(0.12, 0.055, 0.004, 0x9fb0c0, sx * 0.3, 1.37, -0.459);                                       // kaca spion menghadap pengendara (+Z)
  }
  kf.box(0.11, 0.075, 0.02, 0xeaf0f2, 0, 1.055, -0.585);                                                // kaca lampu depan

  // --- Bodi tetap (k → tidak ikut berputar saat belok) ---
  // tulang tengah hitam + emblem polos
  k.box(0.1, 0.4, 0.09, blk, 0, 0.8, -0.47); k.box(0.064, 0.13, 0.01, 0xe6e8ea, 0, 0.9, -0.517); k.box(0.064, 0.012, 0.012, 0x444448, 0, 0.94, -0.518);
  // tameng kaki putih: dua panel tinggi membulat kiri-kanan + jembatan atas
  for (const sx of [-1, 1]) k.loft([[sx * 0.15, 1.0, -0.5, 0.1, 0.07], [sx * 0.155, 0.86, -0.48, 0.105, 0.1], [sx * 0.16, 0.62, -0.44, 0.105, 0.12], [sx * 0.155, 0.44, -0.37, 0.1, 0.11], [sx * 0.14, 0.34, -0.3, 0.085, 0.07]], shield, 8);
  k.box(0.26, 0.08, 0.12, shield, 0, 0.98, -0.45);
  k.loft([[0, 0.34, -0.2, 0.11, 0.04], [0, 0.4, 0.02, 0.1, 0.05], [0, 0.52, 0.06, 0.1, 0.05]], color, 6);   // lantai/rangka tengah hitam
  // rangka bawah (underbone), mesin, tutup magnet, karburator
  k.tube([0, 0.95, -0.44], [0, 0.42, -0.05], 0.03, blk);
  k.loft([[0, 0.3, -0.18, 0.12, 0.11], [0, 0.3, 0.0, 0.14, 0.13], [0, 0.32, 0.16, 0.12, 0.11]], 0xb8bcc2, 8);
  k.loft([[0, 0.38, -0.12, 0.07, 0.07], [0, 0.46, -0.24, 0.065, 0.065]], 0x9aa0a8, 7);   // silinder miring ke depan
  k.cyl(0.11, 0.11, 0.05, 14, 0xd2d5da, -0.15, 0.3, 0.0, 0, 0, Math.PI / 2);
  // pijakan kaki (tanpa standar)
  k.box(0.5, 0.03, 0.03, 0x3a3a3e, 0, 0.29, -0.04); for (const sx of [-1, 1]){ k.cyl(0.024, 0.024, 0.13, 8, 0x1a1a1e, sx * 0.235, 0.29, -0.04, 0, 0, Math.PI / 2); k.box(0.02, 0.06, 0.04, 0x9aa0a8, sx * 0.17, 0.27, -0.04); }   // pijakan kaki
  // bodi tengah hitam + garis dekoratif generik
  k.loft([[0, 0.6, -0.05, 0.1, 0.12], [0, 0.66, 0.15, 0.16, 0.14], [0, 0.7, 0.4, 0.16, 0.12], [0, 0.73, 0.6, 0.11, 0.07]], color, 8);
  for (const sx of [-1, 1]){ k.box(0.01, 0.025, 0.42, stripeA, sx * 0.163, 0.68, 0.3, 0.06); k.box(0.01, 0.018, 0.4, stripeB, sx * 0.163, 0.645, 0.3, 0.06); }
  // jok panjang
  k.loft([[0, 0.8, -0.04, 0.1, 0.035], [0, 0.84, 0.08, 0.15, 0.05], [0, 0.85, 0.35, 0.15, 0.05], [0, 0.84, 0.58, 0.12, 0.045], [0, 0.82, 0.64, 0.08, 0.03]], 0x1c1c20, 8);
  // behel, lampu belakang, spakbor & pelat belakang
  k.tube([-0.12, 0.8, 0.45], [-0.1, 0.8, 0.7], 0.012, chrome); k.tube([0.12, 0.8, 0.45], [0.1, 0.8, 0.7], 0.012, chrome); k.tube([-0.1, 0.8, 0.7], [0.1, 0.8, 0.7], 0.012, chrome);
  k.box(0.16, 0.06, 0.05, 0xd8443c, 0, 0.74, 0.7); for (const sx of [-1, 1]) k.box(0.04, 0.03, 0.04, 0xf2a23a, sx * 0.12, 0.72, 0.72);
  k.loft([[0, 0.66, 0.62, 0.08, 0.025], [0, 0.6, 0.78, 0.075, 0.025], [0, 0.48, 0.86, 0.07, 0.025]], color, 6);
  k.box(0.16, 0.1, 0.01, 0x222226, 0, 0.56, 0.84); k.box(0.14, 0.08, 0.012, 0xf4f1ea, 0, 0.56, 0.846);
  // lengan ayun, tutup rantai, sok belakang krom, knalpot
  k.tube([0.08, 0.3, 0.12], [0.08, 0.3, 0.52], 0.022, 0x9aa0a8); k.box(0.03, 0.08, 0.42, 0x2a2a2e, -0.09, 0.3, 0.32);
  for (const sx of [-1, 1]){ k.tube([sx * 0.1, 0.33, 0.48], [sx * 0.12, 0.72, 0.52], 0.022, chrome); k.cyl(0.032, 0.032, 0.14, 8, 0x2a2a2e, sx * 0.115, 0.6, 0.51); }
  k.tube([0.1, 0.24, -0.02], [0.16, 0.3, 0.3], 0.03, 0x3a3a3e); k.cyl(0.05, 0.045, 0.36, 10, chrome, 0.16, 0.32, 0.46, Math.PI / 2 - 0.12);
  g.add(k.mesh());

  const wR = wheelMesh(0.3, 0x1e1e22, chrome, 18, 0.055); wR.position.set(0, 0.3, 0.52); g.add(wR);
  const wF = wheelMesh(0.3, 0x1e1e22, chrome, 18, 0.055); wF.position.set(0, 0.3, -0.66);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.065, 0.01), new THREE.MeshBasicMaterial({ color: 0xfff2c8 })); lamp.position.set(0, 1.055, -0.597);

  // pivot tepat di sumbu leher kemudi (z = -0.49)
  const steer = new THREE.Group(); steer.position.set(0, 0, -0.49);
  const steerIn = new THREE.Group(); steerIn.position.set(0, 0, 0.49);
  steerIn.add(kf.mesh(), wF, lamp);
  steer.add(steerIn);
  g.add(steer);

  return { group: g, wheels: [wR, wF], lamp, steer, seatDy: 0.02, riderZ: 0.14 };
}
/* ---------- Kendaraan lalu lintas ---------- */
function makeAngkot(body, stripe){
  const k = new Kit();
  k.box(1.7, 1.55, 4.3, body, 0, 1.18, 0); k.box(1.72, 0.55, 2.9, 0x2f3a48, 0, 1.55, 0.45); k.box(1.5, 0.6, 0.06, 0x2f3a48, 0, 1.52, -2.16);
  k.box(1.74, 0.24, 4.32, stripe, 0, 0.88, 0); k.box(1.4, 0.1, 2.6, stripe, 0, 2.0, 0.3);
  k.box(0.06, 1.1, 0.9, 0x22252c, -0.86, 1.15, 0.95);
  k.box(1.7, 0.22, 0.16, 0x9aa0a8, 0, 0.55, -2.2); k.box(1.7, 0.22, 0.16, 0x9aa0a8, 0, 0.55, 2.2);
  for (const x of [-0.6, 0.6]) k.box(0.3, 0.16, 0.05, 0xfff2c8, x, 0.9, -2.17);
  for (const x of [-0.65, 0.65]) k.box(0.22, 0.14, 0.05, 0xd84a3c, x, 0.9, 2.17);
  for (const [x, z] of [[-0.8, -1.4], [0.8, -1.4], [-0.8, 1.4], [0.8, 1.4]]) k.cyl(0.36, 0.36, 0.26, 12, 0x1e1e22, x, 0.36, z, 0, 0, Math.PI / 2);
  return k.mesh();
}
function makeCar(c){
  const k = new Kit();
  k.box(1.8, 0.7, 4.4, c, 0, 0.68, 0); k.box(1.66, 0.6, 2.4, c, 0, 1.3, 0.2); k.box(1.68, 0.5, 2.2, 0x2c3440, 0, 1.3, 0.2);
  k.box(1.8, 0.16, 0.12, 0x9aa0a8, 0, 0.5, -2.2); k.box(1.8, 0.16, 0.12, 0x9aa0a8, 0, 0.5, 2.2);
  for (const x of [-0.6, 0.6]){ k.box(0.32, 0.14, 0.05, 0xfff2c8, x, 0.78, -2.21); k.box(0.3, 0.12, 0.05, 0xd84a3c, x, 0.8, 2.21); }
  for (const [x, z] of [[-0.82, -1.4], [0.82, -1.4], [-0.82, 1.4], [0.82, 1.4]]) k.cyl(0.34, 0.34, 0.24, 12, 0x1e1e22, x, 0.34, z, 0, 0, Math.PI / 2);
  return k.mesh();
}
/** Kuda: kaki dapat dianimasikan. */
/**
 * Kuda delman low-poly (bergaya model bersegi): badan berotot, leher melengkung, surai & ekor gelap,
 * kaus kaki putih, kuku gelap. Kaki berupa grup terpisah agar bisa melangkah.
 */
function makeHorse(color = 0x9a6a44){
  const g = new THREE.Group(), k = new Kit();
  const dk = mixHex(color, 0x2a1a10, 0.28), lt = mixHex(color, 0xffe2c0, 0.16), mane = 0x1c1816, nose = 0x3a3634;
  // badan: pantat → perut → dada (besar & berotot)
  k.loft([[0, 1.36, 0.76, 0.1, 0.11], [0, 1.33, 0.66, 0.24, 0.27], [0, 1.33, 0.46, 0.3, 0.34, lt], [0, 1.26, 0.18, 0.3, 0.36],
          [0, 1.24, -0.12, 0.3, 0.36, dk], [0, 1.28, -0.38, 0.27, 0.35], [0, 1.34, -0.56, 0.2, 0.3, lt], [0, 1.4, -0.66, 0.12, 0.18]], color, 8);
  // leher tebal melengkung
  k.loft([[0, 1.32, -0.44, 0.18, 0.32], [0, 1.54, -0.66, 0.15, 0.25, lt], [0, 1.74, -0.8, 0.12, 0.18], [0, 1.9, -0.9, 0.1, 0.14], [0, 1.97, -0.93, 0.085, 0.1]], color, 7, false);
  // kepala panjang menunduk ±45°: dahi → pipi → moncong (ujung gelap), lubang hidung & rahang
  k.loft([[0, 1.99, -0.9, 0.085, 0.1], [0, 1.93, -1.0, 0.105, 0.13, lt], [0, 1.83, -1.09, 0.1, 0.12], [0, 1.72, -1.17, 0.075, 0.09],
          [0, 1.62, -1.24, 0.068, 0.08], [0, 1.56, -1.28, 0.066, 0.075, nose], [0, 1.52, -1.31, 0.05, 0.055, nose]], color, 8);
  k.loft([[0, 1.84, -1.02, 0.07, 0.06, dk], [0, 1.7, -1.1, 0.06, 0.05, dk], [0, 1.6, -1.18, 0.045, 0.04, nose]], color, 6);   // rahang bawah
  for (const s2 of [-1, 1]) k.box(0.02, 0.025, 0.03, 0x161414, s2 * 0.035, 1.56, -1.32, 0.7);                             // lubang hidung
  for (const s2 of [-1, 1]){
    k.loft([[s2 * 0.055, 2.02, -0.88, 0.032, 0.024], [s2 * 0.062, 2.12, -0.88, 0.021, 0.016], [s2 * 0.066, 2.2, -0.88, 0.004, 0.004]], color, 4);
    k.box(0.014, 0.032, 0.042, 0x111111, s2 * 0.1, 1.9, -1.03, 0.6);
  }
  // surai di atas leher & poni
  k.loft([[0, 2.04, -0.87, 0.03, 0.04], [0, 1.92, -0.79, 0.035, 0.06], [0, 1.74, -0.67, 0.036, 0.075], [0, 1.58, -0.52, 0.032, 0.065], [0, 1.52, -0.38, 0.02, 0.03]], mane, 5);
  k.loft([[0, 2.0, -0.93, 0.05, 0.02], [0, 1.93, -0.99, 0.045, 0.02]], mane, 5);
  // ekor
  k.loft([[0, 1.4, 0.74, 0.05, 0.06], [0, 1.22, 0.84, 0.07, 0.07], [0, 0.96, 0.88, 0.08, 0.06], [0, 0.78, 0.86, 0.04, 0.03]], mane, 6);
  // tali kekang & pelana delman (sederhana)
  k.box(0.16, 0.025, 0.02, 0x3a2a20, 0, 1.63, -1.24, 0.75); k.box(0.2, 0.025, 0.02, 0x3a2a20, 0, 1.88, -1.06, 0.75);
  k.box(0.64, 0.05, 0.46, 0x8a2a2a, 0, 1.63, 0.02); k.box(0.66, 0.34, 0.04, 0xd9b25a, 0, 1.42, -0.32);
  g.add(k.mesh(HORSE_MAT));
  // kaki: depan lurus, belakang dengan sendi hock
  const legs = [];
  for (const [x, z, hind] of [[-0.15, -0.44, 0], [0.15, -0.44, 0], [-0.15, 0.5, 1], [0.15, 0.5, 1]]){
    const lg = new THREE.Group(); lg.position.set(x, 1.12, z); g.add(lg);
    const lk = new Kit(), sock = 0xeeeae4, hoof = 0x4a3a2e;
    if (!hind) lk.loft([[0, 0.12, 0, 0.13, 0.16], [0, -0.12, -0.02, 0.1, 0.12], [0, -0.22, -0.01, 0.07, 0.08], [0, -0.48, 0, 0.062, 0.07], [0, -0.56, 0, 0.05, 0.055],
                         [0, -0.74, 0.01, 0.045, 0.05], [0, -0.8, 0.015, 0.055, 0.06, sock], [0, -0.9, 0.02, 0.05, 0.055, sock], [0, -0.98, 0.025, 0.052, 0.058, sock]], color, 6, false);
    else lk.loft([[0, 0.16, -0.02, 0.14, 0.2], [0, -0.1, 0.04, 0.12, 0.17], [0, -0.32, 0.1, 0.08, 0.1], [0, -0.46, 0.13, 0.06, 0.075], [0, -0.56, 0.1, 0.05, 0.055],
                   [0, -0.74, 0.05, 0.045, 0.05], [0, -0.8, 0.045, 0.055, 0.06, sock], [0, -0.9, 0.035, 0.05, 0.055, sock], [0, -0.98, 0.03, 0.052, 0.058, sock]], color, 6, false);
    lk.loft([[0, -0.98, 0.025, 0.056, 0.062], [0, -1.07, 0.015, 0.07, 0.075]], hoof, 6);
    lg.add(lk.mesh(HORSE_MAT)); legs.push(lg);
  }
  g.userData.legs = legs; return g;
}
const HORSE_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
function makeDelman(canopy){
  const g = new THREE.Group(), horse = makeHorse(pick([0x9a6a44, 0xa47650, 0x6e4a32, 0xc9a77e])); horse.position.z = -2.3; g.add(horse);
  const k = new Kit();
  k.box(1.5, 0.2, 1.8, 0x6e4a3a, 0, 1.0, 0.6); k.box(1.5, 0.55, 0.14, 0x9c6b48, 0, 1.38, 1.45); k.box(1.4, 0.14, 0.55, 0x9c6b48, 0, 1.2, -0.15);
  for (const [x, z] of [[-0.72, -0.3], [0.72, -0.3], [-0.72, 1.45], [0.72, 1.45]]) k.box(0.06, 1.55, 0.06, 0x5a3e30, x, 1.95, z);
  k.box(1.65, 0.08, 2.0, canopy, 0, 2.72, 0.6); k.box(1.68, 0.22, 0.06, 0xf2c14e, 0, 2.6, -0.4);
  for (const s of [-1, 1]){ k.box(0.06, 0.06, 2.4, 0x9c6b48, s * 0.38, 1.05, -1.25); }
  k.box(0.9, 0.06, 0.4, 0x6e4a3a, 0, 0.82, -0.62); for (const s of [-1, 1]) k.box(0.05, 0.2, 0.05, 0x5a3e30, s * 0.4, 0.92, -0.45);   // papan pijakan kusir
  g.add(k.mesh());
  const wl = wheelMesh(0.68, 0x3a2a22, 0xd9b25a, 12, 0.05); wl.position.set(-0.85, 0.68, 0.75); g.add(wl);
  const wr = wheelMesh(0.68, 0x3a2a22, 0xd9b25a, 12, 0.05); wr.position.set(0.85, 0.68, 0.75); g.add(wr);
  const driver = makeHuman({ hat: 'peci', shirt: pick([0x3f6e8a, 0xe8e2d6, 0x5f8f86]), sleeves: 'long' });
  driver.group.position.set(0, 0, -0.12); g.add(driver.group);
  g.userData.kind = 'delman';
  return { group: g, wheels: [wl, wr], horse, riders: [{ rig: driver, mode: 'drive', seatDy: 0.32 }] };
}
function makeBecak(color){
  const g = new THREE.Group(), k = new Kit();
  k.box(1.1, 0.55, 0.8, color, 0, 0.82, -0.55); k.box(1.1, 0.7, 0.14, color, 0, 1.3, -0.15);
  k.add(T.cylOpen(0.62, 10, Math.PI), k.M(0, 1.35, -0.4, 1, 1.15, 1, 0, 0, Math.PI / 2), 0xd8443c);
  k.box(1.16, 0.1, 0.85, 0xf4f1ea, 0, 1.1, -0.55);
  k.tube([0, 0.55, -0.2], [0, 0.7, 0.85], 0.03, 0x3a3a3e); k.tube([0, 0.7, 0.85], [0, 1.05, 0.88], 0.025, 0x3a3a3e); k.box(0.24, 0.06, 0.32, 0x2a2a2e, 0, 1.08, 0.88);
  g.add(k.mesh());
  const w1 = wheelMesh(0.32); w1.position.set(-0.6, 0.32, -0.6); g.add(w1);
  const w2 = wheelMesh(0.32); w2.position.set(0.6, 0.32, -0.6); g.add(w2);
  const w3 = wheelMesh(0.32); w3.position.set(0, 0.32, 1.05); g.add(w3);
  const rider = makeHuman({ hat: 'caping', shirt: 0xf2f0e8 }); rider.group.position.set(0, 0, 0.86); g.add(rider.group);
  return { group: g, wheels: [w1, w2, w3], riders: [{ rig: rider, mode: 'pedal', seatDy: 0.12, opts: { riderZ: 0.86, bbY: 0.42, bbZ: 0.45, grip: [0.32, 1.12, -0.5] } }] };
}
function makeMotorTraffic(){
  const m = makeMotorbike(pick([0x16181c, 0x16181c, 0x2a3a6a, 0x6a1f22, 0x2c4a3a]), pick([0xf1f0ea, 0xf1f0ea, 0xd8d8d2, 0x16181c]));
  const r = makeHuman({ hat: null, hairStyle: chance(0.4) ? 'hijab' : 'short', female: chance(0.4), jacket: pick([0x2f3a4a, 0x3d4a6b, 0x6a5d50, 0x7a6aa8]), sleeves: 'long' });
  // helm
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), new THREE.MeshLambertMaterial({ color: pick([0xf4f1ea, 0x2a2a2e, 0xd8443c, 0x3f6e8a]) }));
  helm.position.set(0, 0.11, 0.01); r.b.head.add(helm);
  r.group.position.set(0, 0, 0.14); m.group.add(r.group);
  m.riders = [{ rig: r, mode: 'motor', seatDy: m.seatDy }];
  return m;
}

/* ---------- Lalu lintas ---------- */
const TRAFFIC = [];
/** Kendaraan di jalan lingkar khatulistiwa: berputar pada sumbu Y. lane: offset lateral (m, + = utara). */
function addRingVehicle(v, lane, startDeg, maxSpeed, len){
  const pivot = new THREE.Group(); planet.add(pivot);
  const eastbound = lane > 0, latL = m2deg(lane);
  const d = ll(latL, 0);
  orient(v.group, d, forwardAt(d, eastbound ? 90 : -90)); v.group.position.copy(d).multiplyScalar(R + 0.1); pivot.add(v.group);
  pivot.rotation.y = deg(startDeg);
  TRAFFIC.push({ kind: 'ring', v, pivot, dirSign: eastbound ? 1 : -1, lane, maxSpeed, speed: maxSpeed * 0.6, len, t: 0, honkT: 0, stopT: 0 });
}
/** Kendaraan di jalur polyline (loop kota). */
function addPathVehicle(v, pts, offset, maxSpeed, len, start = 0){
  planet.add(v.group);
  const segs = []; let total = 0;
  for (let i = 0; i < pts.length - 1; i++){ const s = makeSeg(pts[i], pts[i + 1]); segs.push({ s, l0: total }); total += s.len; }
  TRAFFIC.push({ kind: 'path', v, segs, total, offset, dist: start * total, maxSpeed, speed: maxSpeed * 0.5, len, t: 0, honkT: 0, stopT: 0 });
}
function setupTraffic(){
  const angkotCols = [[0x4fae8f, 0xf2d36b], [0x6fa8d8, 0xf4f1ea], [0xe8945a, 0xf6efe2], [0xd98aa8, 0xc9b6ef], [0xa8c86a, 0x4f8f6a], [0x8a7fc9, 0xf2d36b]];
  angkotCols.forEach(([b, s], i) => addRingVehicle({ group: makeAngkot(b, s), wheels: [] }, i % 2 ? -4.4 : 4.4, i * 60 + 7, rr(8, 11), 4.6));
  for (let i = 0; i < 5; i++) addRingVehicle({ group: makeCar(pick([0xe8e8ec, 0x2a2a2e, 0x9aa0a8, 0x7a2a2a, 0x2f4e8a, 0xd9cfc0])), wheels: [] }, i % 2 ? -4.4 : 4.4, i * 72 + 35, rr(9, 12), 4.6);
  for (let i = 0; i < (isMobile ? 6 : 10); i++) addRingVehicle(makeMotorTraffic(), i % 2 ? -1.6 : 1.6, i * 36 + 15, rr(9, 13), 2.0);
  addRingVehicle(makeDelman(0x4f8f6a), 1.6, 205, 3.2, 5.2);
  addRingVehicle(makeDelman(0xd8443c), -1.6, 95, 3.0, 5.2);
  addRingVehicle(makeBecak(0x6fa8d8), 1.6, 300, 2.4, 2.6);
  addRingVehicle(makeBecak(0xf2c14e), -1.6, 250, 2.2, 2.6);
  // loop Kota: Braga (searah ke selatan) → Asia Afrika → Banceuy → Perintis Kemerdekaan
  const loop = [KF.at(0, 70), ringLon(KF, 0, nRing), ringLon(KF, -72, nRing), KF.at(-72, 70), KF.at(0, 70)];
  addPathVehicle(makeMotorTraffic(), loop, 1.8, 7, 2, 0.05);
  addPathVehicle(makeMotorTraffic(), loop, 1.8, 6.5, 2, 0.4);
  addPathVehicle({ group: makeAngkot(0x4fae8f, 0xf2d36b), wheels: [] }, loop, 1.8, 7, 4.6, 0.7);
  addPathVehicle(makeBecak(0xd98aa8), loop, 1.6, 2.3, 2.6, 0.25);
  const loop2 = [KF.at(0, 12), KF.at(72, 12), ringLon(KF, 72, nRing), ringLon(KF, 0, nRing), KF.at(0, 12)];
  addPathVehicle(makeMotorTraffic(), loop2, -1.8, 7, 2, 0.3);
  addPathVehicle(makeDelman(0x3f6e8a), loop2, -1.8, 3, 5.2, 0.6);
  for (const tv of TRAFFIC) if (tv.v.riders) for (const r of tv.v.riders) r.rig.mesh.castShadow = !isMobile;
}
const _tv = new V3(), _tw = new V3(), _tq = new THREE.Quaternion();
const _tn = new V3();
function updateTraffic(dt, playerPos, playing, npcWorldPos = []){
  for (const a of TRAFFIC){
    a.v.group.getWorldPosition(_tv);
    const near = _tv.distanceToSquared(playerPos) < Q.npcRange * Q.npcRange;
    const fwd = _tw.set(0, 0, -1).applyQuaternion(a.v.group.getWorldQuaternion(_tq));
    const toP = playerPos.clone().sub(_tv);
    const blockedP = playing && toP.length() < a.len + 3.5 && toP.dot(fwd) > 0.5 && Math.abs(toP.clone().cross(fwd).length()) < 2.4;
    let blockedNpc = false;
    const stopDist = a.len * 0.5 + 3.2;
    for (let i = 0; i < npcWorldPos.length; i++){
      _tn.copy(npcWorldPos[i]).sub(_tv);
      const dSq = _tn.lengthSq(); if (dSq > stopDist * stopDist) continue;
      const ahead = _tn.dot(fwd);
      if (ahead > 0.2 && ahead < stopDist && Math.sqrt(Math.max(0, dSq - ahead * ahead)) < 1.95){ blockedNpc = true; break; }
    }
    let target = blockedP || blockedNpc ? 0 : a.maxSpeed;
    // antre di belakang kendaraan lain di jalur yang sama
    for (const b of TRAFFIC){
      if (b === a || b.kind !== a.kind) continue;
      let d;
      if (a.kind === 'ring'){ if (b.dirSign !== a.dirSign || Math.abs(b.lane - a.lane) > 1.5) continue; d = (((b.pivot.rotation.y - a.pivot.rotation.y) * a.dirSign) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) * R; }
      else { if (b.segs !== a.segs) continue; d = ((b.dist - a.dist) % a.total + a.total) % a.total; }
      const gap = (a.len + b.len) / 2 + 1.5;
      if (d < gap) target = 0; else if (d < gap + 6) target = Math.min(target, b.speed);
    }
    a.speed += (target - a.speed) * Math.min(1, dt * (target < a.speed ? 4 : 1.2));
    if (a.kind === 'ring') a.pivot.rotation.y += a.dirSign * a.speed / R * dt;
    else {
      a.dist = (a.dist + a.speed * dt) % a.total;
      let sg = a.segs[a.segs.length - 1]; for (const s of a.segs) if (a.dist >= s.l0 && a.dist < s.l0 + s.s.len){ sg = s; break; }
      const t = (a.dist - sg.l0) / sg.s.len, p = segPoint(sg.s, t), fw = new V3().crossVectors(sg.s.n, p).normalize();
      const left = new V3().crossVectors(p, fw).normalize(), q = expmap(p, left, a.offset);
      a.v.group.position.copy(q).multiplyScalar(R + groundHFast(q) + 0.1);
      const fq = projT(fw.clone(), q).normalize();
      orient(a.v.group, q, fq);
      a.pitch = lerp(a.pitch || 0, slopeAt(q, fq, a.len * 0.4), 1 - Math.exp(-6 * dt));
      a.v.group.rotateX(a.pitch);
    }
    if (a.kind === 'ring' && near){   // ikuti naik-turun jalan
      const up = planet.worldToLocal(_tv.clone()).normalize(), h = groundHFast(up);
      a.v.group.position.setLength(R + h + 0.1);
    }
    a.t += dt * Math.max(0.2, a.speed);
    if (!near) continue;
    for (const w of a.v.wheels || []) w.rotation.x -= a.speed * dt / 0.34;
    if (a.v.horse) a.v.horse.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(a.t * 3.2 + (i % 2 ? Math.PI : 0) + (i > 1 ? 1.2 : 0)) * 0.5 * Math.min(1, a.speed); });
    if (a.v.riders) for (const r of a.v.riders) animateHuman(r.rig, Object.assign({ dt, mode: r.mode, seatDy: r.seatDy, crank: a.t * 2.5, lean: 0, speed: a.speed }, r.opts || {}));
    if (blockedP && a.v.group.children.length){ a.stopT += dt; if (a.stopT > 1.2 && a.honkT <= 0){ a.honkT = 2; beep(392, 0.15, 'square', 0.03); beep(392, 0.15, 'square', 0.03, 0.22); } } else a.stopT = 0;
    a.honkT -= dt;
  }
}
/** Tinggi tanah cepat (dicache per sel 1 m) untuk benda bergerak. */
const _ghCache = new Map();
function groundHFast(d){
  // interpolasi trilinear dari sel 1 m yang dicache: halus (tanpa anak tangga) tapi tetap murah
  const px = d.x * R, py = d.y * R, pz = d.z * R;
  const x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz), fx = px - x0, fy = py - y0, fz = pz - z0;
  let h = 0;
  for (let i = 0; i < 8; i++){
    const xi = x0 + (i & 1), yi = y0 + ((i >> 1) & 1), zi = z0 + ((i >> 2) & 1);
    const w = ((i & 1) ? fx : 1 - fx) * (((i >> 1) & 1) ? fy : 1 - fy) * (((i >> 2) & 1) ? fz : 1 - fz);
    if (w < 1e-6) continue;
    const k = xi * 1e6 + yi * 1e3 + zi;
    let c = _ghCache.get(k);
    if (c === undefined){ _ghV.set(xi, yi, zi).normalize(); c = groundH(_ghV); if (_ghCache.size > 120000) _ghCache.clear(); _ghCache.set(k, c); }
    h += w * c;
  }
  return h;
}
const _ghV = new V3();
/** Kemiringan (rad) di arah fwd: + = menanjak. */
function slopeAt(up, fwd, half = 0.8){
  const a = expmap(up, fwd, half, _slA), b = expmap(up, fwd, -half, _slB);
  return Math.atan2(groundHFast(a) - groundHFast(b), half * 2);
}
const _slA = new V3(), _slB = new V3();

/* ---------- Kereta uap ---------- */
const TRAIN = { pivot: null, cars: [], speed: 0, max: 9, dwell: 0, leaveT: 0, whistleT: 0, puffs: [], puffT: 0 };
function makeLoco(){
  const k = new Kit(), body = 0x2f4f45, trim = 0xd9b25a, red = 0xb8483c;
  k.box(2.6, 0.6, 11.5, 0x222226, 0, 1.0, 0);
  const boiler = 0.95; k.cyl(boiler, boiler, 6.4, 18, body, 0, 2.35, -1.6, Math.PI / 2);
  for (const z of [-4.4, -2.6, -0.8, 1.0]) k.cyl(boiler + 0.04, boiler + 0.04, 0.12, 18, trim, 0, 2.35, z, Math.PI / 2);
  k.cyl(0.32, 0.42, 1.3, 12, 0x222226, 0, 3.75, -4.1); k.cyl(0.55, 0.36, 0.3, 12, 0x222226, 0, 4.5, -4.1);
  k.sph(0.42, trim, 0, 3.35, -1.8); k.sph(0.3, trim, 0, 3.3, 0.2);
  k.box(2.7, 2.7, 3.0, body, 0, 2.75, 3.3); k.box(3.0, 0.2, 3.4, 0x222226, 0, 4.2, 3.3);
  for (const s of [-1, 1]) k.box(0.06, 0.9, 1.2, 0xffe1b0, s * 1.36, 3.2, 3.2);
  k.box(2.6, 1.2, 2.2, 0x3a3a3e, 0, 1.9, 6.1); k.box(2.4, 0.5, 2.0, 0x1a1a1e, 0, 2.6, 6.1);
  k.box(2.6, 0.45, 0.25, red, 0, 1.2, -5.85);
  k.add(T.cyl(0, 1.1, 4), k.M(0, 0.75, -6.3, 1.4, 0.9, 0.6, -Math.PI / 2, Math.PI / 4), 0x2a2a2e);
  k.sph(0.35, 0xfff2c8, 0, 2.6, -4.95, 1, 1, 0.5);
  for (const z of [-3.2, -1.4, 0.4]) for (const s of [-1, 1]) k.cyl(0.85, 0.85, 0.18, 18, red, s * 1.15, 0.85, z, 0, 0, Math.PI / 2);
  for (const z of [4.6, 6.6]) for (const s of [-1, 1]) k.cyl(0.45, 0.45, 0.16, 14, 0x222226, s * 1.15, 0.5, z, 0, 0, Math.PI / 2);
  const m = k.mesh(); m.userData.chimney = new V3(0, 4.9, -4.1); return m;
}
function makeCarriage(c, band){
  const k = new Kit();
  k.box(2.6, 0.5, 15.6, 0x222226, 0, 0.95, 0);
  k.box(2.9, 2.7, 15.8, c, 0, 2.5, 0); k.box(2.94, 0.35, 15.84, band, 0, 1.55, 0);
  k.add(T.cyl(1.55, 1.55, 16), k.M(0, 3.55, 0, 1, 15.9, 0.4, Math.PI / 2, 0, 0), 0x7d828a);
  for (let z = -6.8; z <= 6.81; z += 1.35) for (const s of [-1, 1]) k.box(0.06, 0.9, 0.9, 0xffe1b0, s * 1.46, 2.75, z);
  for (const z of [-5.5, 5.5]) for (const zz of [-0.8, 0.8]) for (const s of [-1, 1]) k.cyl(0.45, 0.45, 0.16, 14, 0x222226, s * 1.1, 0.5, z + zz, 0, 0, Math.PI / 2);
  k.box(1.0, 2.2, 0.08, 0x5a4a3e, 0, 2.3, 7.92); k.box(1.0, 2.2, 0.08, 0x5a4a3e, 0, 2.3, -7.92);
  return k.mesh();
}
function setupTrain(){
  TRAIN.pivot = new THREE.Group(); planet.add(TRAIN.pivot);
  const latR = R * Math.cos(deg(RAIL_LAT)), unitDeg = (len) => len / latR * 180 / Math.PI;
  const loco = makeLoco(); let lonAt = 0;
  const place = (m, lon) => { const d = ll(RAIL_LAT, lon); orient(m, d, forwardAt(d, 90)); m.position.copy(d).multiplyScalar(R + groundH(d) + 0.35); TRAIN.pivot.add(m); TRAIN.cars.push({ m, lon, len: m === loco ? 12 : 16 }); };
  place(loco, 0); TRAIN.loco = loco;
  lonAt = -unitDeg(6 + 8.6);
  [[0xeee2c4, 0x3f6e5c], [0xd9e8de, 0x9e5440], [0xeee2c4, 0x3f6e8a]].forEach(([c, b]) => { place(makeCarriage(c, b), lonAt); lonAt -= unitDeg(16.6); });
  TRAIN.stopAng = deg(STATION_LON + unitDeg(14));
  TRAIN.pivot.rotation.y = TRAIN.stopAng - deg(80);
  const tex = glowSprite();
  for (let i = 0; i < 24; i++){ const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xe8e4de, transparent: true, opacity: 0, depthWrite: false })); s.visible = false; planet.add(s); TRAIN.puffs.push({ s, life: 0, up: new V3() }); }
}
function updateTrain(dt, playerPos, playing){
  const T_ = TRAIN, latR = R * Math.cos(deg(RAIL_LAT));
  const ang = ((T_.pivot.rotation.y % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const diff = ((T_.stopAng - ang) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2), dist = diff * latR;
  let target = T_.max; T_.leaveT -= dt;
  if (T_.dwell > 0){ T_.dwell -= dt; target = 0; if (T_.dwell <= 0){ T_.leaveT = 5; T_.pivot.rotation.y += 0.002; beep(523, 0.5, 'sine', 0.05); beep(659, 0.6, 'sine', 0.04, 0.05); } }
  else if (T_.leaveT <= 0){ target = Math.min(T_.max, Math.sqrt(2 * 0.8 * dist) + 0.2); if (dist < 0.15){ T_.dwell = 9; T_.speed = 0; } }
  T_.loco.getWorldPosition(_tv);
  const fwd = _tw.set(0, 0, -1).applyQuaternion(T_.loco.getWorldQuaternion(_tq)), toP = playerPos.clone().sub(_tv);
  if (playing && toP.length() < 14 && toP.dot(fwd) > 1 && toP.clone().cross(fwd).length() < 2.5){ target = 0; T_.whistleT -= dt; if (T_.whistleT <= 0){ T_.whistleT = 3; beep(880, 0.4, 'sine', 0.04); beep(740, 0.5, 'sine', 0.04, 0.35); } }
  T_.speed += (target - T_.speed) * Math.min(1, dt * (target < T_.speed ? 2.5 : 0.5));
  if (T_.dwell <= 0) T_.pivot.rotation.y += T_.speed / latR * dt;
  T_.puffT -= dt;
  if (T_.puffT <= 0){
    T_.puffT = T_.speed > 0.5 ? 0.14 : 0.5;
    const p = T_.puffs[(T_.pi = (T_.pi || 0) + 1) % T_.puffs.length];
    T_.loco.localToWorld(p.s.position.copy(T_.loco.userData.chimney)); planet.worldToLocal(p.s.position); p.up.copy(p.s.position).normalize(); p.life = 1; p.s.visible = true;
  }
  for (const p of T_.puffs){
    if (!p.s.visible) continue;
    p.life -= dt / 3.2; if (p.life <= 0){ p.s.visible = false; continue; }
    p.s.position.addScaledVector(p.up, dt * 1.6);
    const sz = 1.2 + (1 - p.life) * 4.5; p.s.scale.set(sz, sz, 1); p.s.material.opacity = p.life * 0.5;
  }
}
/** Rel kereta: balas, bantalan, dua rel, dan perlintasan sebidang di persilangan jalan. */
function buildRailway(){
  const latR = R * Math.cos(deg(RAIL_LAT)), step = 1.0, n = Math.ceil(2 * Math.PI * latR / step);
  for (let i = 0; i < n; i++){
    const lon0 = i / n * 360, lon1 = (i + 1) / n * 360, a = ll(RAIL_LAT, lon0), b = ll(RAIL_LAT, lon1), ch = nearestChunk(a);
    const nA = tangentFrame(a).north, nB = tangentFrame(b).north;
    const q = (o0, o1, lift, col) => surfQuad(ch, onGround(expmap(a, nA, o0), lift), onGround(expmap(a, nA, o1), lift), onGround(expmap(b, nB, o1), lift), onGround(expmap(b, nB, o0), lift), col);
    const roadHere = inOtherCarriage(a, null, 0.5);
    if (!roadHere) q(-1.9, 1.9, 0.08, (i % 3) ? 0xa59d94 : 0x9b938a);
    if (i % 1 === 0 && !roadHere){ B.begin(a, forwardAt(a, 0), groundH(a) + 0.1); B.box(2.3, 0.14, 0.26, 0x6e5444, 0, 0.07, 0); }
    for (const s of [-0.54, 0.54]) q(s - 0.04, s + 0.04, roadHere ? 0.17 : 0.3, 0x8a8a92);
  }
  // perlintasan sebidang
  for (const lon of [40, 120, 215, 330]){
    const d = ll(RAIL_LAT, lon);
    for (const sg of [-1, 1]){
      const p = expmap(d, tangentFrame(d).north, sg * 6), pp = expmap(p, tangentFrame(p).east, sg * 5);
      B.begin(pp, forwardAt(pp, 90), groundH(pp));
      B.box(0.3, 1.2, 0.3, 0xf4f1ea, 0, 0.6, 0);
      for (let i = 0; i < 6; i++) B.box(0.8, 0.12, 0.12, i % 2 ? 0xd8443c : 0xf4f1ea, 0, 1.1, -0.4 - i * 0.8);
      B.box(0.5, 0.5, 0.1, 0xd8443c, 0, 2.0, 0.2); B.glowOn(); B.sph(0.12, 0xff6a4a, -0.12, 2.0, 0.12); B.sph(0.12, 0xff6a4a, 0.12, 2.0, 0.12); B.glowOff();
      addColCircle(pp, 0.3, { h: 2 });
    }
  }
}

  return {
    Kit, wheelMesh, groundHFast,
    makeBicycle, makeMotorbike, makeAngkot, makeCar, makeHorse, makeDelman, makeBecak, makeMotorTraffic,
    setupTraffic, updateTraffic, setupTrain, updateTrain, buildRailway,
  }
}
