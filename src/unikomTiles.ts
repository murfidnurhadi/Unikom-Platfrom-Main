// @ts-nocheck
/**
 * unikomTiles.ts — Planet "Paris van Java" (portasi dari index.html Antaran) untuk Unikom-Platform-Main.
 * API lama tetap: groundH(x, z) dan createUnikomTiles(camera, renderer) -> { group, tiles, update }.
 * Butuh file di public/unikom/: dipatiukur.bin.gz, dipatiukur.meta.json, unikom-logo.png
 * Dunia dibangun async (±beberapa detik, ada overlay "Memuat dunia"). Pemain tetap berjalan di bidang datar
 * (x,z kamera); planet berputar di bawah kaki, jadi main.ts tidak perlu diubah.
 */
import * as THREE from 'three'
import type { Camera } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const ASSET_URL = ((import.meta as any).env?.BASE_URL ?? '/') + 'unikom/'
let ASSET_META = null

const R = 200
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window
const isMobile = isTouch && Math.min(innerWidth, innerHeight) < 820
const Q = {
  pixelRatio: Math.min(devicePixelRatio, isMobile ? 1.3 : 1.75),
  shadowMap: isMobile ? 1024 : 2048,
  shadowRange: isMobile ? 34 : 46,
  cullAngle: isMobile ? 0.95 : 1.15,
  npcRange: isMobile ? 55 : 80,
  terrainDetail: isMobile ? 56 : 72,
}
const beep = () => {}

function createParisWorld(camera, renderer, group){
const planet = new THREE.Group()
const FOG = new THREE.Fog(0xb8cad8, 60, 300)
const V3 = THREE.Vector3;
const deg = (d) => d * Math.PI / 180;
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, smooth = THREE.MathUtils.smoothstep;
const AX_X = new V3(1, 0, 0), AX_Y = new V3(0, 1, 0), AX_Z = new V3(0, 0, 1);
/* ---------- Matematika bola ---------- */
/** Lintang/bujur (derajat) → vektor arah satuan. Bujur 0 = +Z, lintang 90 = +Y. */
function ll(lat, lon){ const p = deg(lat), l = deg(lon); return new V3(Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)); }
const lonOf = (d) => Math.atan2(d.x, d.z) * 180 / Math.PI;
const latOf = (d) => Math.asin(clamp(d.y / d.length(), -1, 1)) * 180 / Math.PI;
/** Kerangka singgung (timur & utara) di titik `up`. */
function tangentFrame(up){
  const ref = Math.abs(up.y) > 0.995 ? AX_X : AX_Y;
  const east = new V3().crossVectors(ref, up).normalize();
  const north = new V3().crossVectors(up, east).normalize();
  return { east, north };
}
const projT = (v, up) => v.addScaledVector(up, -v.dot(up));
const _qa = new THREE.Quaternion();
/** Bergerak dari titik `p` (satuan) ke arah singgung `t` sejauh `dist` meter (peta eksponensial). */
function expmap(p, t, dist, out = new V3()){
  const a = dist / R;
  return out.copy(p).multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a)).normalize();
}
/** Jarak permukaan (m) antara dua arah satuan. */
const arcDist = (a, b) => Math.acos(clamp(a.dot(b), -1, 1)) * R;

/**
 * Kerangka lokal (distrik) dengan proyeksi azimut berjarak-sama:
 * F.at(e, n) → arah satuan e meter ke timur & n meter ke utara dari jangkar.
 * F.fwd(e, n, yaw) → arah hadap (yaw 0 = "utara" kerangka, 90 = timur).
 */
function makeFrame(lat, lon, rotDeg = 0){
  const o = ll(lat, lon), tf = tangentFrame(o);
  const r = deg(rotDeg);
  const east = tf.east.clone().multiplyScalar(Math.cos(r)).addScaledVector(tf.north, -Math.sin(r));
  const north = tf.north.clone().multiplyScalar(Math.cos(r)).addScaledVector(tf.east, Math.sin(r));
  const F = { o, east, north,
    at(e, n){
      const d = Math.hypot(e, n);
      if (d < 1e-6) return o.clone();
      const t = east.clone().multiplyScalar(e / d).addScaledVector(north, n / d);
      return expmap(o, t, d);
    },
    fwd(e, n, yaw = 0){
      const y = deg(yaw), p = F.at(e, n), q = F.at(e + Math.sin(y) * 0.05, n + Math.cos(y) * 0.05);
      return projT(q.sub(p), p).normalize();
    },
    /** Kebalikan: arah → (e, n) */
    inv(d){
      const c = clamp(d.dot(o), -1, 1), a = Math.acos(c);
      if (a < 1e-7) return [0, 0];
      const t = projT(d.clone(), o).normalize();
      return [t.dot(east) * a * R, t.dot(north) * a * R];
    },
  };
  return F;
}
/** Arah hadap di titik `dir` dengan yaw terhadap utara geografis. */
function forwardAt(dir, yawDeg){
  const { east, north } = tangentFrame(dir), y = deg(yawDeg);
  return north.multiplyScalar(Math.cos(y)).addScaledVector(east, Math.sin(y));
}
/** Orientasikan objek: Y lokal = up, −Z lokal = forward. */
const _m4 = new THREE.Matrix4(), _x = new V3(), _z = new V3();
function orient(obj, up, forward){
  _x.crossVectors(forward, up).normalize(); _z.crossVectors(_x, up);
  _m4.makeBasis(_x, up, _z); obj.quaternion.setFromRotationMatrix(_m4);
}

/* ---------- Random ber-seed ---------- */
function mulberry32(a){ return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rand = mulberry32(20261219);
const rr = (a, b) => a + (b - a) * rand();
const ri = (a, b) => Math.floor(rr(a, b + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;

/* ---------- Hash spasial di permukaan bola (sel lintang/bujur) ---------- */
class SphereHash {
  constructor(cellDeg = 2){ this.cd = cellDeg; this.map = new Map(); this.nLon = Math.round(360 / cellDeg); this.q = 0; this.qk = '_q' + (SphereHash.n = (SphereHash.n || 0) + 1); }
  _cells(dir, radius, fn){
    const lat = latOf(dir), lon = lonOf(dir), ar = radius / R * 180 / Math.PI + this.cd * 0.5;
    const la0 = Math.max(0, Math.floor((lat - ar + 90) / this.cd)), la1 = Math.min(Math.floor(180 / this.cd) - 1, Math.floor((lat + ar + 90) / this.cd));
    for (let i = la0; i <= la1; i++){
      const edge = Math.min(89.9, Math.max(Math.abs(-90 + i * this.cd), Math.abs(-90 + (i + 1) * this.cd)));
      const cosl = Math.cos(deg(edge));
      const lr = cosl < 0.03 ? 999 : ar / cosl + this.cd;
      if (lr >= 179){ for (let jj = 0; jj < this.nLon; jj++) fn(i * 100000 + jj); continue; }
      const lo0 = Math.floor((lon - lr + 180) / this.cd), lo1 = Math.floor((lon + lr + 180) / this.cd);
      for (let j = lo0; j <= lo1; j++) fn(i * 100000 + (((j % this.nLon) + this.nLon) % this.nLon));
    }
  }
  insert(item, dir, radius){ this._cells(dir, radius, (k) => { let a = this.map.get(k); if (!a){ a = []; this.map.set(k, a); } a.push(item); }); }
  /** Panggil fn(item) untuk item di sel-sel sekitar (tiap item sekali). fn boleh mengembalikan true untuk berhenti. */
  query(dir, radius, fn){
    const stamp = ++this.q, qk = this.qk; let stop = false;
    this._cells(dir, radius, (k) => { if (stop) return; const a = this.map.get(k); if (!a) return;
      for (const it of a){ if (it[qk] === stamp) continue; it[qk] = stamp; if (fn(it) === true){ stop = true; return; } } });
  }
}

/* =====================================================================
   02. TERRAIN: bukit naik-turun + "pad" rata di bawah zona, jalan, bangunan
   Ketinggian dihitung berlapis:
     H0 = relief alami (gelombang + bukit besar)
     H1 = H0 diratakan oleh pad ZONA (kota, kampus, lapangan)
     H2 = H1 diratakan oleh pad JALAN (tinggi jalan = H1 di garis tengahnya → jalan naik-turun mengikuti bukit)
     H3 = H2 diratakan oleh pad BANGUNAN (tinggi tetap, dicatat saat bangunan dibuat → tidak pernah melayang)
   ===================================================================== */
const HILLS = [];                       // { dir, amp, k }
function addHill(dir, amp, widthM){ const w = widthM / R; HILLS.push({ dir: dir.clone().normalize(), amp, k: 1 / (w * w) }); }
function H0(d){
  let h = 2.4 * Math.sin(d.x * 3.1 + d.y * 1.7 + 0.5) + 1.8 * Math.sin(d.y * 4.3 - d.z * 2.9 + 1.3)
        + 1.2 * Math.sin(d.z * 6.2 + d.x * 5.1 + 2.1) + 0.55 * Math.sin((d.x + d.y) * 11 + d.z * 9.0)
        + 0.3 * Math.sin(d.x * 17 - d.z * 13 + d.y * 7);
  for (const b of HILLS){ const x = (1 - d.dot(b.dir)) * b.k; if (x < 9) h += b.amp * Math.exp(-x); }
  return h;
}

/* ---------- Pad perata ---------- */
const padHash = { zone: new SphereHash(3), road: new SphereHash(2), bld: new SphereHash(2) };
/**
 * Pad kotak (OBB) di bidang singgung. dir = pusat, fwd = arah "depan" (sumbu d), hw/hd = setengah lebar/dalam,
 * margin = lebar transisi ke tanah alami, h = tinggi pad.
 */
function makeOBB(dir, fwd, hw, hd){
  const up = dir.clone().normalize(), f = projT(fwd.clone(), up).normalize(), r = new V3().crossVectors(f, up).normalize();
  return { up, f, r, hw, hd };
}
const _pv = new V3();
/** Koordinat lokal (x ke kanan, y ke depan) titik d terhadap OBB, dalam meter. */
function obbLocal(o, d){
  _pv.copy(d).sub(o.up).multiplyScalar(R);
  return [_pv.dot(o.r), _pv.dot(o.f)];
}
/** Jarak titik ke tepi OBB (0 jika di dalam). */
function obbOutDist(o, d){
  const [x, y] = obbLocal(o, d);
  const dx = Math.max(0, Math.abs(x) - o.hw), dy = Math.max(0, Math.abs(y) - o.hd);
  return Math.hypot(dx, dy);
}
function addZonePad(obb, h, margin){ const pad = { ...obb, h, margin }; padHash.zone.insert(pad, obb.up, Math.hypot(obb.hw, obb.hd) + margin); return pad; }
function addBldPad(obb, h, margin = 2.5){ const pad = { ...obb, h, margin }; padHash.bld.insert(pad, obb.up, Math.hypot(obb.hw, obb.hd) + margin); return pad; }

function blendPads(hash, d, base, hFn){
  let wsum = 0, hsum = 0, wmax = 0;
  hash.query(d, 2, (p) => {
    const dist = p.A ? segDist(p, d).lat - p.hw : obbOutDist(p, d);
    if (dist > p.margin) return;
    const w = dist <= 0 ? 1 : 1 - smooth(dist, 0, p.margin);
    const h = hFn ? hFn(p, d) : p.h;
    wsum += w; hsum += w * h; if (w > wmax) wmax = w;
  });
  return wmax > 0 ? lerp(base, hsum / wsum, wmax) : base;
}
function H1(d){ return blendPads(padHash.zone, d, H0(d)); }

/* ---------- Segmen jalan (busur lingkaran besar) ---------- */
/** Jarak lateral (m) & parameter t (0..1) titik d terhadap busur A→B. */
const _sp = new V3(), _sq = new V3();
function segDist(s, d){
  const side = d.dot(s.n);
  _sp.copy(d).addScaledVector(s.n, -side);
  const len = _sp.length();
  let t;
  if (len < 1e-9) t = 0.5;
  else { _sp.multiplyScalar(1 / len); t = Math.atan2(_sq.crossVectors(s.A, _sp).dot(s.n), s.A.dot(_sp)) / s.ang; }
  if (t < 0 || t > 1){
    const e = t < 0 ? s.A : s.B;
    return { lat: arcDist(e, d), t: clamp(t, 0, 1), side };
  }
  return { lat: Math.abs(Math.asin(clamp(side, -1, 1))) * R, t, side };
}
/** Titik pada busur di parameter t. */
function segPoint(s, t, out = new V3()){ return out.copy(s.A).applyQuaternion(_qa.setFromAxisAngle(s.n, s.ang * t)); }
function makeSeg(A, B){
  const a = A.clone().normalize(), b = B.clone().normalize();
  const n = new V3().crossVectors(a, b); if (n.lengthSq() < 1e-12) n.copy(tangentFrame(a).east); n.normalize();
  return { A: a, B: b, n, ang: Math.acos(clamp(a.dot(b), -1, 1)), len: arcDist(a, b) };
}
const _rp = new V3();
function roadPadH(p, d){ const sd = segDist(p, d); return H1(segPoint(p, sd.t, _rp)); }
function H2(d){ return blendPads(padHash.road, d, H1(d), roadPadH); }
/** Tinggi tanah akhir di arah d (m di atas R). */
function groundH(d){ return blendPads(padHash.bld, d, H2(d)); }

/* ---------- Warna tanah ---------- */
const _tc = new THREE.Color(), _tc2 = new THREE.Color();
const BIOMES = [];  // { dir, r, color } area berwarna khusus (kebun teh, sawah, lapangan)
function terrainColor(d, h, out){
  const n1 = Math.sin(d.x * 23 + d.y * 17) * Math.sin(d.z * 19 - d.y * 13);
  out.setHex(0x93b97a).lerp(_tc2.setHex(0x7fae73), 0.5 + 0.5 * n1);
  if (h > 6) out.lerp(_tc2.setHex(0x6d9e6c), smooth(h, 6, 16));          // dataran tinggi lebih hijau tua
  if (h < -0.1) out.lerp(_tc2.setHex(0x9aa07e), 0.4);
  for (const b of BIOMES){ const a = arcDist(b.dir, d); if (a < b.r) out.lerp(_tc2.setHex(b.color), 1 - smooth(a, b.r * 0.7, b.r)); }
  return out;
}

/* =====================================================================
   03. BUILDER GEOMETRI PER-CHUNK
   Semua benda statis ditulis langsung ke buffer bertipe (posisi, normal, warna vertex)
   per "chunk" permukaan planet → sedikit draw call, chunk di balik cakrawala disembunyikan.
   Bangunan "ditekuk" mengikuti kelengkungan planet: dasar menempel ke tanah,
   bagian di atas 18 m tetap tegak (tidak melebar).
   ===================================================================== */
const CHUNK_N = 110;
const CHUNKS = [];
{
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < CHUNK_N; i++){
    const y = 1 - (i + 0.5) / CHUNK_N * 2, r = Math.sqrt(1 - y * y), t = ga * i;
    CHUNKS.push({ i, c: new V3(Math.cos(t) * r, y, Math.sin(t) * r), meshes: [] });
  }
}
function nearestChunk(d){ let best = CHUNKS[0], bd = -2; for (const c of CHUNKS){ const k = c.c.dot(d); if (k > bd){ bd = k; best = c; } } return best; }

/** Buffer vertex yang bisa tumbuh. */
class VBuf {
  constructor(uv = false){ this.cap = 0; this.v = 0; this.uv = uv; this._grow(3000); }
  _grow(n){
    const cap = Math.max(n, this.cap * 2);
    const p = new Float32Array(cap * 3), nn = new Int8Array(cap * 3), c = new Uint8Array(cap * 3);
    if (this.p){ p.set(this.p); nn.set(this.n); c.set(this.c); }
    this.p = p; this.n = nn; this.c = c;
    if (this.uv){ const u = new Float32Array(cap * 2); if (this.u) u.set(this.u); this.u = u; }
    this.cap = cap;
  }
  push(x, y, z, nx, ny, nz, r, g, b, u, v){
    if (this.v >= this.cap) this._grow(this.cap * 2);
    const i = this.v * 3;
    this.p[i] = x; this.p[i + 1] = y; this.p[i + 2] = z;
    this.n[i] = nx * 127; this.n[i + 1] = ny * 127; this.n[i + 2] = nz * 127;
    this.c[i] = r; this.c[i + 1] = g; this.c[i + 2] = b;
    if (this.uv){ this.u[this.v * 2] = u; this.u[this.v * 2 + 1] = v; }
    this.v++;
  }
  geometry(){
    const g = new THREE.BufferGeometry(), n = this.v;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, n * 3), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, n * 3), 3, true));
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, n * 2), 2));
    g.computeBoundingSphere();
    return g;
  }
}
for (const c of CHUNKS){ c.solid = new VBuf(); c.surf = new VBuf(); c.glow = new VBuf(); c.sign = new VBuf(true); c.light = []; }

/* ---------- Material bersama ---------- */
const MAT = {
  solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
  terrain: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  surf: new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x40506a, fog: true }),
  sign: null,
};

/* ---------- Konversi warna hex → byte linear (cache) ---------- */
const _colCache = new Map();
function rgb(hex){
  let c = _colCache.get(hex);
  if (!c){ const t = new THREE.Color(hex); c = [Math.round(t.r * 255), Math.round(t.g * 255), Math.round(t.b * 255)]; _colCache.set(hex, c); }
  return c;
}
function shade(hex, k){ const t = new THREE.Color(hex); t.multiplyScalar(k); return t.getHex(); }
function mixHex(a, b, t){ return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex(); }

/* ---------- Template primitif (non-indexed, dicache) ---------- */
const _tpl = new Map();
function tpl(key, make){
  let t = _tpl.get(key);
  if (!t){
    let g = make(); if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    t = { p: g.attributes.position.array, n: g.attributes.normal.array }; _tpl.set(key, t);
  }
  return t;
}
const T = {
  box: () => tpl('box', () => new THREE.BoxGeometry(1, 1, 1)),
  cyl: (rt, rb, seg) => tpl(`c${rt.toFixed(3)}_${rb.toFixed(3)}_${seg}`, () => new THREE.CylinderGeometry(rt, rb, 1, seg)),
  cylOpen: (r, seg, arc) => tpl(`co${r}_${seg}_${arc}`, () => new THREE.CylinderGeometry(r, r, 1, seg, 1, true, 0, arc)),
  sph: (ws, hs) => tpl(`s${ws}_${hs}`, () => new THREE.SphereGeometry(1, ws, hs)),
  hemi: (ws) => tpl(`h${ws}`, () => new THREE.SphereGeometry(1, ws, Math.max(3, ws >> 1), 0, Math.PI * 2, 0, Math.PI / 2)),
  ico: (det, flat) => tpl(`i${det}${flat ? 'f' : ''}`, () => { const g = new THREE.IcosahedronGeometry(1, det); if (!flat){ const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++){ const v = new V3().fromBufferAttribute(p, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } } return g; }),
  oct: () => tpl('oct', () => new THREE.OctahedronGeometry(1)),
  torus: (r, tube, arc) => tpl(`t${r}_${tube}_${arc}`, () => new THREE.TorusGeometry(r, tube, 5, 12, arc)),
};
function hipTpl(w, d, h, inset){
  const hw = w / 2, hd = d / 2, b = [[-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]];
  let t;
  if (inset != null){ const iw = Math.max(0.02, hw - inset), id = Math.max(0.02, hd - inset); t = [[-iw, h, -id], [iw, h, -id], [iw, h, id], [-iw, h, id]]; }
  else if (w >= d){ const r = hw - hd; t = [[-r, h, 0], [r, h, 0], [r, h, 0], [-r, h, 0]]; }
  else { const r = hd - hw; t = [[0, h, -r], [0, h, -r], [0, h, r], [0, h, r]]; }
  const p = [], n = [], A = new V3(), Bv = new V3(), C = new V3(), nn = new V3(), e = new V3();
  const tri = (a, bb, c) => {
    A.fromArray(a); Bv.fromArray(bb); C.fromArray(c); nn.subVectors(Bv, A).cross(e.subVectors(C, A));
    if (nn.lengthSq() < 1e-10) return;
    const cen = A.clone().add(Bv).add(C).divideScalar(3); cen.y += 0.5;
    if (nn.dot(cen) < 0){ p.push(...a, ...c, ...bb); nn.negate(); } else p.push(...a, ...bb, ...c);
    nn.normalize(); for (let k = 0; k < 3; k++) n.push(nn.x, nn.y, nn.z);
  };
  for (let i = 0; i < 4; i++){ const j = (i + 1) % 4; tri(b[i], b[j], t[j]); tri(b[i], t[j], t[i]); }
  if (inset == null) {}
  return { p, n };
}
function prismTpl(len, h, depth){   // atap pelana sepanjang X
  const s = new THREE.Shape(); s.moveTo(-depth / 2, 0); s.lineTo(depth / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2); g.rotateY(Math.PI / 2);
  const ng = g.toNonIndexed ? (g.index ? g.toNonIndexed() : g) : g; ng.computeVertexNormals();
  return { p: ng.attributes.position.array, n: ng.attributes.normal.array };
}

/* ---------- Builder ---------- */
const BEND_H = 18;
const B = {
  ch: null, up: new V3(), right: new V3(), back: new V3(), h0: 0, target: 'solid',
  M: new THREE.Matrix4(), stack: [], grad: null,
  /** Mulai objek di arah `dir`, menghadap `fwd` (singgung), dasar setinggi h0 (default: tinggi tanah). */
  begin(dir, fwd, h0){
    this.up.copy(dir).normalize();
    const f = projT(fwd.clone(), this.up).normalize();
    this.right.crossVectors(f, this.up).normalize(); this.back.copy(f).negate();
    this.h0 = h0 ?? groundH(this.up);
    this.ch = nearestChunk(this.up); this.M.identity(); this.stack.length = 0; this.target = 'solid'; this.grad = null; this.tag = 'misc';
    return this;
  },
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1){
    this.stack.push(this.M.clone());
    const m = new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(s, s, s));
    this.M.multiply(m); return this;
  },
  pop(){ this.M.copy(this.stack.pop()); return this; },
  /** Titik lokal → dunia (dengan tekukan). */
  world(lx, ly, lz, out){
    const dx = this.right.x * lx + this.back.x * lz, dy = this.right.y * lx + this.back.y * lz, dz = this.right.z * lx + this.back.z * lz;
    const dist = Math.hypot(lx, lz);
    let ux, uy, uz;
    if (dist < 1e-6){ ux = this.up.x; uy = this.up.y; uz = this.up.z; }
    else {
      const a = dist / R, ca = Math.cos(a), sa = Math.sin(a) / dist;
      ux = this.up.x * ca + dx * sa; uy = this.up.y * ca + dy * sa; uz = this.up.z * ca + dz * sa;
      const L = Math.hypot(ux, uy, uz); ux /= L; uy /= L; uz /= L;
    }
    const base = R + this.h0, low = Math.min(ly, BEND_H), high = Math.max(0, ly - BEND_H);
    out.x = ux * (base + low) + this.up.x * high; out.y = uy * (base + low) + this.up.y * high; out.z = uz * (base + low) + this.up.z * high;
    return out;
  },
  /** Tulis template dengan matriks lokal tambahan. color: hex atau [r,g,b]. */
  emit(t, m, color){
    const buf = this.ch[this.target], M = _bm.multiplyMatrices(this.M, m), N = _bn.getNormalMatrix(M);
    const col = typeof color === 'number' ? rgb(color) : color;
    const p = t.p, n = t.n, v = _bv, w = _bw, nv = _bnv;
    for (let i = 0; i < p.length; i += 3){
      v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(M);
      this.world(v.x, v.y, v.z, w);
      nv.set(n[i], n[i + 1], n[i + 2]).applyMatrix3(N).normalize();
      const nx = this.right.x * nv.x + this.up.x * nv.y + this.back.x * nv.z,
            ny = this.right.y * nv.x + this.up.y * nv.y + this.back.y * nv.z,
            nz = this.right.z * nv.x + this.up.z * nv.y + this.back.z * nv.z;
      let c = col;
      if (this.grad){ c = this.grad(v, col); }
      buf.push(w.x, w.y, w.z, nx, ny, nz, c[0], c[1], c[2]);
    }
    PROF[this.tag] = (PROF[this.tag] || 0) + p.length / 9;
    return this;
  },
  _m(x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0){ return _bt.compose(_bp.set(x, y, z), _bq.setFromEuler(_be.set(rx, ry, rz, 'YXZ')), _bs.set(sx, sy, sz)); },
  box(w, h, d, c, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0){ return this.emit(T.box(), this._m(x, y, z, w, h, d, rx, ry, rz), c); },
  cyl(rt, rb, h, seg, c, x = 0, y = 0, z = 0, rx = 0, rz = 0, ry = 0){ return this.emit(T.cyl(rt, rb, seg), this._m(x, y, z, 1, h, 1, rx, ry, rz), c); },
  cone(r, h, seg, c, x = 0, y = 0, z = 0, ry = 0){ return this.emit(T.cyl(0, r, seg), this._m(x, y, z, 1, h, 1, 0, ry, 0), c); },
  sph(r, c, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ws = 10, hs = 7){ return this.emit(T.sph(ws, hs), this._m(x, y, z, r * sx, r * sy, r * sz), c); },
  hemi(r, c, x = 0, y = 0, z = 0, sy = 1, ws = 12){ return this.emit(T.hemi(ws), this._m(x, y, z, r, r * sy, r), c); },
  ico(r, c, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, det = 1, flat = false, rot = 0){ return this.emit(T.ico(det, flat), this._m(x, y, z, r * sx, r * sy, r * sz, rot, rot * 1.7, 0), c); },
  oct(r, c, x, y, z){ return this.emit(T.oct(), this._m(x, y, z, r, r * 1.4, r), c); },
  torus(r, tube, arc, c, x, y, z, rx = 0, ry = 0, rz = 0){ return this.emit(T.torus(r, tube, arc), this._m(x, y, z, 1, 1, 1, rx, ry, rz), c); },
  hip(w, d, h, c, x = 0, y = 0, z = 0, inset, ry = 0){ return this.emit(hipTpl(w, d, h, inset), this._m(x, y, z, 1, 1, 1, 0, ry, 0), c); },
  prism(len, h, depth, c, x = 0, y = 0, z = 0, ry = 0){ return this.emit(prismTpl(len, h, depth), this._m(x, y, z, 1, 1, 1, 0, ry, 0), c); },
  /** Segi empat datar (untuk tegel, mural) di bidang lokal: titik-titik [x,y,z]. */
  quad(a, b, c, d, color){
    const nrm = new V3().subVectors(new V3(...b), new V3(...a)).cross(new V3().subVectors(new V3(...c), new V3(...a))).normalize();
    const t = { p: [...a, ...b, ...c, ...a, ...c, ...d], n: [nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z] };
    return this.emit(t, _bI, color);
  },
  glowOn(){ this.target = 'glow'; return this; },
  glowOff(){ this.target = 'solid'; return this; },
  /** Papan teks (atlas bersama). Menghadap −Z lokal. */
  sign(text, w, h, style, x = 0, y = 0, z = 0, ry = 0, twoSided = false){
    const cell = atlasCell(text, style);
    const m = _bm.multiplyMatrices(this.M, this._m(x, y, z, 1, 1, 1, 0, ry, 0));
    const corners = [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]];
    const uvs = [[cell.u1, cell.v0], [cell.u0, cell.v0], [cell.u0, cell.v1], [cell.u1, cell.v1]];
    const pts = corners.map((c) => this.world(...new V3(...c).applyMatrix4(m).toArray(), new V3()));
    const n = new V3().subVectors(pts[1], pts[0]).cross(new V3().subVectors(pts[2], pts[0])).normalize();
    const buf = this.ch.sign;
    const put = (i) => buf.push(pts[i].x, pts[i].y, pts[i].z, n.x, n.y, n.z, 255, 255, 255, uvs[i][0], uvs[i][1]);
    // sisi depan menghadap −Z lokal: urutan 0,2,1 / 0,3,2 setelah dicek dengan normal
    [0, 2, 1, 0, 3, 2].forEach(put);
    if (twoSided){
      const uvb = [[cell.u0, cell.v0], [cell.u1, cell.v0], [cell.u1, cell.v1], [cell.u0, cell.v1]];
      [0, 1, 2, 0, 2, 3].forEach((i) => buf.push(pts[i].x, pts[i].y, pts[i].z, -n.x, -n.y, -n.z, 255, 255, 255, uvb[i][0], uvb[i][1]));
    }
    return this;
  },
  /** Titik lampu: dipakai untuk halo cahaya & lampu titik malam hari. */
  lightAt(x, y, z, kind = 'warm'){ const w = this.world(...new V3(x, y, z).applyMatrix4(this.M).toArray(), new V3()); this.ch.light.push({ p: w, kind }); LIGHTS.push({ p: w, kind }); return this; },
};
const _bm = new THREE.Matrix4(), _bn = new THREE.Matrix3(), _bv = new V3(), _bw = new V3(), _bnv = new V3();
const _bt = new THREE.Matrix4(), _bp = new V3(), _bq = new THREE.Quaternion(), _be = new THREE.Euler(), _bs = new V3(), _bI = new THREE.Matrix4();
const LIGHTS = [];
const PROF = {}; window.__prof = PROF;

/* ---------- Atlas teks bersama untuk semua papan nama ---------- */
const ATLAS = { size: 2048, x: 0, y: 0, rowH: 0, cells: new Map() };
ATLAS.canvas = document.createElement('canvas'); ATLAS.canvas.width = ATLAS.canvas.height = ATLAS.size;
ATLAS.ctx = ATLAS.canvas.getContext('2d');
const SIGN_STYLES = {
  shop:   { bg: '#f3ead8', fg: '#5d5248', font: 'bold', size: 44, pad: 18, border: null, spacing: 6 },
  street: { bg: '#2c6e55', fg: '#ffffff', font: 'bold', size: 48, pad: 22, border: '#e9f3ea', spacing: 1 },
  gang:   { bg: '#f6efe2', fg: '#7a3b2e', font: 'bold', size: 46, pad: 20, border: '#7a3b2e', spacing: 2 },
  red:    { bg: null, fg: '#cf4a3d', font: 'bold', size: 96, pad: 8, border: null, spacing: 4 },
  white:  { bg: null, fg: '#ffffff', font: 'bold', size: 80, pad: 8, border: null, spacing: 4 },
  cafe:   { bg: '#2f3a36', fg: '#f6e7c8', font: 'italic bold', size: 46, pad: 20, border: null, spacing: 2 },
  hotel:  { bg: null, fg: '#55788f', font: 'bold', size: 70, pad: 8, border: null, spacing: 8 },
  station:{ bg: '#fbf6ea', fg: '#3f6152', font: 'bold', size: 60, pad: 20, border: null, spacing: 8 },
  warung: { bg: '#fff4dc', fg: '#a2402c', font: 'bold', size: 46, pad: 16, border: '#a2402c', spacing: 1 },
  km:     { bg: '#2c6e55', fg: '#ffffff', font: 'bold', size: 60, pad: 14, border: null, spacing: 2 },
};
function atlasCell(text, styleName){
  const key = styleName + '|' + text;
  let c = ATLAS.cells.get(key); if (c) return c;
  const st = SIGN_STYLES[styleName] || SIGN_STYLES.shop, g = ATLAS.ctx;
  g.font = `${st.font} ${st.size}px "Trebuchet MS", sans-serif`;
  if ('letterSpacing' in g) g.letterSpacing = st.spacing + 'px';
  const lines = text.split('\n');
  const tw = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + st.pad * 2;
  const th = Math.ceil(st.size * 1.25 * lines.length) + st.pad;
  if (ATLAS.x + tw > ATLAS.size){ ATLAS.x = 0; ATLAS.y += ATLAS.rowH + 4; ATLAS.rowH = 0; }
  const x = ATLAS.x, y = ATLAS.y;
  if (st.bg){ g.fillStyle = st.bg; g.fillRect(x, y, tw, th); }
  if (st.border){ g.strokeStyle = st.border; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, tw - 6, th - 6); }
  g.fillStyle = st.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, x + tw / 2, y + st.pad / 2 + st.size * 1.25 * (i + 0.5) + 2));
  ATLAS.x += tw + 4; ATLAS.rowH = Math.max(ATLAS.rowH, th);
  const S = ATLAS.size;
  c = { u0: x / S, u1: (x + tw) / S, v0: 1 - (y + th) / S, v1: 1 - y / S, aspect: tw / th };
  ATLAS.cells.set(key, c);
  return c;
}
/** Lebar papan otomatis dari tinggi & rasio teks. */
const signW = (text, style, h) => atlasCell(text, style).aspect * h;

/* ---------- Permukaan (jalan, trotoar, gang): tulis langsung titik dunia ---------- */
/** Strip permukaan: pts = [[kiri, kanan], ...] (arah satuan), angkat lift di atas tanah, warna per segmen. */
function surfQuad(ch, a, b, c, d, col){
  // winding tetap menghadap ke luar; normal = arah 'atas' bola agar ubin rata tidak belang karena cahaya
  const fn = new V3().subVectors(b, a).cross(new V3().subVectors(c, a));
  if (fn.dot(a) < 0){ [b, d] = [d, b]; }
  const n = new V3().addVectors(a, c).normalize();
  const cc = typeof col === 'number' ? rgb(col) : col, buf = ch.surf;
  for (const p of [a, b, c, a, c, d]) buf.push(p.x, p.y, p.z, n.x, n.y, n.z, cc[0], cc[1], cc[2]);
}
const onGround = (dir, lift) => dir.clone().normalize().multiplyScalar(R + groundH(dir) + lift);

/* ---------- Tabrakan & okupansi ---------- */
const colHash = new SphereHash(2);
const occHash = new SphereHash(2);
const COLLIDERS = [];
/** Collider kotak: dir pusat, fwd arah depan, hw/hd setengah ukuran (m). tall = menghalangi kamera. */
function addColOBB(dir, fwd, hw, hd, opts = {}){
  const o = makeOBB(dir, fwd, hw, hd); o.kind = 'obb'; o.tall = !!opts.tall; o.h = opts.h ?? 3;
  colHash.insert(o, o.up, Math.hypot(hw, hd) + 1); COLLIDERS.push(o); return o;
}
function addColCircle(dir, r, opts = {}){
  const o = { kind: 'circle', up: dir.clone().normalize(), r, tall: !!opts.tall, h: opts.h ?? 2 };
  colHash.insert(o, o.up, r + 1); COLLIDERS.push(o); return o;
}
/** Okupansi (untuk generator kampung): kotak atau lingkaran. */
function occOBB(dir, fwd, hw, hd, tag){ const o = makeOBB(dir, fwd, hw, hd); o.kind = 'obb'; o.tag = tag; occHash.insert(o, o.up, Math.hypot(hw, hd) + 1); return o; }
function occCircle(dir, r, tag){ const o = { kind: 'circle', up: dir.clone().normalize(), r, tag }; occHash.insert(o, o.up, r + 1); return o; }
/** Apakah kotak (dir, fwd, hw, hd) bebas dari semua okupansi? */
function occFree(dir, fwd, hw, hd, pad = 0.3){
  const me = makeOBB(dir, fwd, hw + pad, hd + pad);
  let free = true;
  occHash.query(me.up, Math.hypot(hw, hd) + pad + 2, (o) => {
    if (o.kind === 'circle'){
      const [x, y] = obbLocal(me, o.up);
      const dx = Math.max(0, Math.abs(x) - me.hw), dy = Math.max(0, Math.abs(y) - me.hd);
      if (Math.hypot(dx, dy) < o.r){ free = false; return true; }
    } else if (obbOverlap(me, o)){ free = false; return true; }
  });
  return free;
}
/** Uji tumpang-tindih dua OBB (SAT 2D di bidang singgung OBB pertama). */
function obbOverlap(a, b){
  const [cx, cy] = obbLocal(a, b.up);
  const bx = [b.r.dot(a.r), b.r.dot(a.f)], by = [b.f.dot(a.r), b.f.dot(a.f)];
  const axes = [[1, 0], [0, 1], bx, by];
  for (const [ax, ay] of axes){
    const L = Math.hypot(ax, ay); if (L < 1e-6) continue;
    const ux = ax / L, uy = ay / L;
    const ra = a.hw * Math.abs(ux) + a.hd * Math.abs(uy);
    const rb = b.hw * Math.abs(bx[0] * ux + bx[1] * uy) + b.hd * Math.abs(by[0] * ux + by[1] * uy);
    if (Math.abs(cx * ux + cy * uy) > ra + rb) return false;
  }
  return true;
}
/** Dorong lingkaran (pusat d, jari-jari r) keluar dari collider. Mengembalikan arah baru (atau d). */
const _cp = new V3();
function resolveCollision(d, r, skipFn){
  let p = d;
  for (let iter = 0; iter < 2; iter++){
    colHash.query(p, r + 3, (o) => {
      if (skipFn && skipFn(o)) return;
      if (o.kind === 'circle'){
        _cp.copy(p).sub(o.up).multiplyScalar(R); projT(_cp, p);
        const L = _cp.length(), m = o.r + r;
        if (L < m && L > 1e-6) p = expmap(p, _cp.multiplyScalar(1 / L), m - L);
      } else {
        const [x, y] = obbLocal(o, p);
        const qx = clamp(x, -o.hw, o.hw), qy = clamp(y, -o.hd, o.hd);
        let dx = x - qx, dy = y - qy, L = Math.hypot(dx, dy);
        if (L < r){
          if (L < 1e-5){   // di dalam kotak: keluar lewat sisi terdekat
            const px = o.hw - Math.abs(x), py = o.hd - Math.abs(y);
            if (px < py){ dx = Math.sign(x) || 1; dy = 0; L = -px; } else { dx = 0; dy = Math.sign(y) || 1; L = -py; }
            const t = o.r.clone().multiplyScalar(dx).addScaledVector(o.f, dy); projT(t, p).normalize();
            p = expmap(p, t, r - L);
          } else {
            const t = o.r.clone().multiplyScalar(dx / L).addScaledVector(o.f, dy / L); projT(t, p).normalize();
            p = expmap(p, t, r - L);
          }
        }
      }
    });
  }
  return p;
}

/* =====================================================================
   04. PREFAB: pohon, perabot jalan, bangunan (skala meter nyata)
   Koordinat lokal: x kanan, y atas, z belakang (fasad depan di z = −d/2).
   ===================================================================== */
const PAL = {
  white: 0xf3f1ea, cream: 0xeee2c4, ivory: 0xf5efe0, stone: 0xcfc6b8, plinth: 0xb9b2a8, darkStone: 0x8f8a86,
  terracotta: 0xc8704f, roofDark: 0x9e5440, roofBrown: 0x6a4a40, zinc: 0x8d9298, roofGrey: 0x6f7480,
  winFrame: 0xf1ece0, winDark: 0x3c4655, glassBlue: 0x6f8fae, door: 0x6e4a3a, iron: 0x2f2d33, gold: 0xd9b25a,
  green: 0x2f6e55, sage: 0x8fae95, trunk: 0x7d5b43, trunkDark: 0x5f4636,
  leafA: 0x5f9a5c, leafB: 0x76ad63, leafC: 0x4d8a5a, leafD: 0x8bbd6a, pine: 0x4b7d62, pine2: 0x3f6f58,
  flame: 0xe0663f, flame2: 0xf08a4b, bougain: 0xd35b8e, frangi: 0xf4ead8,
  asphalt: 0x5b5d66, asphaltDark: 0x4c4e57, marking: 0xe9e6dc, kerb: 0xb5afa8,
};
const WALLS = [0xe8f0e6, 0xf2e4d2, 0xdfe9ee, 0xf3dfe0, 0xf6edc9, 0xe3ecd8, 0xeee6f2, 0xf7e2cc, 0xd9e6e1, 0xf0f0ea, 0xe9d7c3, 0xcfe0e6];
const ACCENTS = [0x5f8f86, 0xc8704f, 0x6d7fa8, 0xb35d6b, 0x4f7d5c, 0xc49a4a, 0x7a6aa8, 0x3f6e8a];
const ROOFS = [0xc8704f, 0xb75e45, 0x9e5440, 0x8d9298, 0x6f7480, 0xa8644c, 0x7d5a4e];

/* ---------- Gradasi warna tajuk pohon: bawah lebih gelap, atas lebih terang ---------- */
function canopyGrad(y0, y1){
  return (v, col) => { const t = clamp((v.y - y0) / (y1 - y0), 0, 1), k = 0.62 + 0.5 * t; return [Math.min(255, col[0] * k), Math.min(255, col[1] * k), Math.min(255, col[2] * k)]; };
}

/* ---------- Pohon ---------- */
/** Trembesi / pohon payung: tajuk lebar berlapis, sangat teduh. */
function treeRain(s = 1, c = PAL.leafA){
  B.cyl(0.22 * s, 0.38 * s, 3.2 * s, 7, PAL.trunk, 0, 1.6 * s, 0);
  B.cyl(0.12 * s, 0.18 * s, 1.8 * s, 6, PAL.trunk, 0.6 * s, 3.4 * s, 0.2 * s, 0, -0.6);
  B.cyl(0.12 * s, 0.18 * s, 1.8 * s, 6, PAL.trunk, -0.5 * s, 3.3 * s, -0.3 * s, 0.3, 0.6);
  B.grad = canopyGrad(3.4 * s, 6.4 * s);
  const parts = [[0, 5.0, 0, 2.7], [1.9, 4.5, 0.6, 1.9], [-1.8, 4.6, -0.5, 2.0], [0.1, 4.5, 1.8, 1.9]];
  for (const [x, y, z, r] of parts) B.ico(r * s, mixHex(c, PAL.leafB, rand() * 0.4), x * s, y * s, z * s, 1.15, 0.62, 1.15, 1, false, rand() * 3);
  B.grad = null;
}
/** Pohon bulat pinggir jalan (angsana/kenari). */
function treeRound(s = 1, c = PAL.leafB){
  B.cyl(0.14 * s, 0.24 * s, 3.0 * s, 6, PAL.trunk, 0, 1.5 * s, 0);
  B.grad = canopyGrad(2.6 * s, 6.2 * s);
  B.ico(1.9 * s, c, 0, 4.2 * s, 0, 1, 0.9, 1, 1, false, rand() * 3);
  B.ico(1.2 * s, mixHex(c, PAL.leafD, 0.3), 0.9 * s, 3.6 * s, 0.5 * s, 1, 0.9, 1, 1, false, rand() * 3);
  B.ico(1.1 * s, mixHex(c, PAL.leafA, 0.3), -0.8 * s, 3.8 * s, -0.4 * s, 1, 0.9, 1, 1, false, rand() * 3);
  B.grad = null;
}
/** Flamboyan: tajuk jingga-merah, cantik untuk pemandangan. */
function treeFlame(s = 1){
  B.cyl(0.15 * s, 0.26 * s, 2.6 * s, 6, PAL.trunk, 0, 1.3 * s, 0);
  B.grad = canopyGrad(2.4 * s, 4.6 * s);
  for (const [x, y, z, r] of [[0, 3.4, 0, 2.1], [1.5, 3.1, 0.4, 1.4], [-1.4, 3.2, -0.3, 1.5], [0.2, 3.9, 0.2, 1.4]])
    B.ico(r * s, pick([PAL.flame, PAL.flame2, 0xd9573a]), x * s, y * s, z * s, 1.2, 0.55, 1.2, 1, false, rand() * 3);
  B.grad = null;
}
function treePine(s = 1){
  B.cyl(0.12 * s, 0.2 * s, 2.0 * s, 6, PAL.trunkDark, 0, 1.0 * s, 0);
  const c = pick([PAL.pine, PAL.pine2]);
  B.grad = canopyGrad(1.2 * s, 7.5 * s);
  B.cone(1.9 * s, 2.8 * s, 8, c, 0, 2.8 * s, 0); B.cone(1.5 * s, 2.4 * s, 8, c, 0, 4.4 * s, 0);
  B.cone(1.05 * s, 2.0 * s, 8, c, 0, 5.8 * s, 0); B.cone(0.6 * s, 1.5 * s, 8, c, 0, 7.0 * s, 0);
  B.grad = null;
}
function treePalm(s = 1){
  let x = 0, y = 0; const lean = rr(-0.12, 0.12);
  for (let i = 0; i < 7; i++){ B.cyl(0.17 * s - i * 0.008 * s, 0.2 * s - i * 0.008 * s, 1.05 * s, 7, 0x9c8466, x, y + 0.52 * s, 0); y += 1.0 * s; x += lean * (i + 1) * 0.12 * s; }
  B.grad = canopyGrad(y - 1.6 * s, y + 0.5 * s);
  for (let k = 0; k < 10; k++){
    const a = k / 10 * Math.PI * 2 + rand() * 0.3;
    B.push(x, y, 0, a); B.push(0, 0, 0, 0, 0.5 + rand() * 0.35);
    B.box(0.55 * s, 0.05 * s, 2.6 * s, k % 2 ? 0x5f9f58 : 0x4f8d52, 0, -0.2 * s, 1.2 * s);
    B.pop(); B.pop();
  }
  B.grad = null;
  for (let k = 0; k < 4; k++) B.sph(0.16 * s, 0x7a5a32, x + Math.cos(k * 1.6) * 0.22 * s, y - 0.2 * s, Math.sin(k * 1.6) * 0.22 * s, 1, 1, 1, 6, 4);
}
function treeFrangi(s = 1){
  B.cyl(0.1 * s, 0.16 * s, 1.6 * s, 6, PAL.trunk, 0, 0.8 * s, 0);
  for (const [dx, dz] of [[0.6, 0.2], [-0.5, 0.4], [0.1, -0.6]]){ B.cyl(0.06 * s, 0.09 * s, 1.2 * s, 5, PAL.trunk, dx * 0.5 * s, 1.9 * s, dz * 0.5 * s, dz * 0.6, -dx * 0.6); }
  B.grad = canopyGrad(1.8 * s, 3.4 * s);
  for (const [x, z] of [[0.6, 0.2], [-0.5, 0.4], [0.1, -0.6], [0, 0]]) B.ico(0.9 * s, PAL.leafC, x * s, 2.7 * s, z * s, 1.1, 0.6, 1.1, 1, false, rand() * 3);
  B.grad = null;
  for (let i = 0; i < 14; i++) B.ico(0.09 * s, pick([PAL.frangi, 0xf3c7d0, 0xfff2c4]), rr(-1, 1) * s, rr(2.9, 3.2) * s, rr(-1, 1) * s, 1, 0.6, 1, 0, true);
}
function bambooClump(s = 1){
  for (let i = 0; i < 9; i++){
    const a = rand() * Math.PI * 2, r = rr(0, 0.6) * s, h = rr(5, 8) * s;
    B.cyl(0.06 * s, 0.07 * s, h, 5, 0x8aa35a, Math.cos(a) * r, h / 2, Math.sin(a) * r, rr(-0.12, 0.12), rr(-0.12, 0.12));
  }
  B.grad = canopyGrad(3 * s, 8 * s);
  for (let i = 0; i < 6; i++) B.ico(1.0 * s, pick([0x8db864, 0x7aa95a]), rr(-0.8, 0.8) * s, rr(4.5, 7.5) * s, rr(-0.8, 0.8) * s, 0.7, 1.4, 0.7, 1, false, rand() * 3);
  B.grad = null;
}
function bush(s = 1, c = PAL.leafC, flowers){
  B.grad = canopyGrad(0, 1.0 * s);
  B.ico(0.7 * s, c, 0, 0.45 * s, 0, 1.2, 0.75, 1.1, 1, false, rand() * 3);
  B.ico(0.5 * s, mixHex(c, PAL.leafD, 0.4), 0.5 * s, 0.4 * s, 0.2 * s, 1, 0.8, 1, 1, false, rand() * 3);
  B.grad = null;
  if (flowers) for (let i = 0; i < 5; i++) B.ico(0.08 * s, flowers, rr(-0.7, 0.7) * s, rr(0.55, 0.9) * s, rr(-0.6, 0.6) * s, 1, 1, 1, 0, true);
}
const TREE_TYPES = { rain: treeRain, round: treeRound, flame: treeFlame, pine: treePine, palm: treePalm, frangi: treeFrangi, bamboo: bambooClump };
/** Tanam pohon di arah d. Mengembalikan false jika tempat terisi. */
function plantTree(d, type, s = 1, opts = {}){
  const r = { rain: 0.4, round: 0.3, flame: 0.3, pine: 0.25, palm: 0.25, frangi: 0.2, bamboo: 0.6 }[type] * s;
  if (opts.check && !occFree(d, forwardAt(d, 0), r + 0.6, r + 0.6, 0)) return false;
  B.begin(d, forwardAt(d, rr(0, 360)), groundH(d) - 0.05); B.tag = 'tree';
  TREE_TYPES[type](s);
  addColCircle(d, r + 0.1, { h: 3 });
  if (opts.occ !== false) occCircle(d, r + 0.8, 'tree');
  return true;
}

/* ---------- Perabot jalan ---------- */
/** Lampu antik Braga: tiang besi berhias, dua bola lampu putih. */
function lampBraga(){
  B.tag = 'lamp';
  B.cyl(0.24, 0.3, 0.5, 8, PAL.iron, 0, 0.25, 0); B.cyl(0.08, 0.12, 4.2, 8, PAL.iron, 0, 2.4, 0);
  for (const y of [1.0, 2.6]) B.cyl(0.13, 0.13, 0.12, 8, PAL.gold, 0, y, 0);
  B.torus(0.42, 0.035, Math.PI, PAL.iron, 0.42, 4.3, 0);
  B.torus(0.42, 0.035, Math.PI, PAL.iron, -0.42, 4.3, 0);
  B.glowOn(); B.sph(0.26, 0xfff1d0, 0.84, 4.0, 0, 1, 1, 1, 8, 6); B.sph(0.26, 0xfff1d0, -0.84, 4.0, 0, 1, 1, 1, 8, 6); B.sph(0.3, 0xfff1d0, 0, 4.85, 0, 1, 1, 1, 8, 6); B.glowOff();
  B.cone(0.06, 0.35, 5, PAL.iron, 0, 5.3, 0);
  for (const x of [0.84, -0.84]) B.cyl(0.03, 0.03, 0.25, 4, PAL.iron, x, 4.35, 0);
  // pot bunga gantung
  B.cyl(0.22, 0.16, 0.25, 7, 0x7d5a4e, 0.35, 3.1, 0, 0, 0); B.ico(0.28, 0xd35b8e, 0.35, 3.3, 0, 1, 0.6, 1, 0, true);
  B.lightAt(0, 4.6, 0, 'warm');
}
/** Lampu jalan modern untuk jalan lingkar & jalan kampung. */
function lampStreet(arm = 1.6){
  B.tag = 'lamp2';
  B.cyl(0.07, 0.11, 7.5, 7, 0x6b6f78, 0, 3.75, 0);
  B.box(0.08, 0.08, arm, 0x6b6f78, 0, 7.4, -arm / 2);
  B.box(0.32, 0.12, 0.7, 0x55595f, 0, 7.35, -arm);
  B.glowOn(); B.box(0.24, 0.04, 0.6, 0xfff0d2, 0, 7.28, -arm); B.glowOff();
  B.lightAt(0, 7.2, -arm, 'warm');
}
function bench(){
  B.box(1.8, 0.08, 0.5, 0x9c6b48, 0, 0.46, 0); B.box(1.8, 0.4, 0.06, 0x9c6b48, 0, 0.78, 0.24, 0, -0.12);
  for (const x of [-0.75, 0.75]){ B.box(0.08, 0.46, 0.5, PAL.iron, x, 0.23, 0); B.box(0.06, 0.4, 0.06, PAL.iron, x, 0.7, 0.24); }
}
function bollardBall(){ B.cyl(0.18, 0.22, 0.12, 8, 0x3e3b42, 0, 0.06, 0); B.sph(0.26, 0x3e3b42, 0, 0.38, 0, 1, 1, 1, 10, 7); }
function planter(c = PAL.leafC){ B.box(1.2, 0.55, 1.2, 0x9a958d, 0, 0.27, 0); bush(0.9, c, pick([0xf2a3c4, 0xfff2c4, 0xe86f6f, null])); }
function flowerPot(){ B.cyl(0.25, 0.18, 0.4, 7, pick([0xb5654c, 0x8f6f5a, 0x6f8a9a]), 0, 0.2, 0); B.ico(0.36, pick([PAL.leafC, PAL.leafB]), 0, 0.55, 0, 1.1, 0.8, 1.1, 0, true, rand() * 3); B.ico(0.1, pick([0xe86f6f, 0xf6c344, 0xd35b8e, 0xffffff]), 0.1, 0.8, 0, 1, 1, 1, 0, true); }
/** Tiang + bendera merah putih kecil. */
function flagPole(h = 6){
  B.cyl(0.05, 0.06, h, 6, 0xe5e2da, 0, h / 2, 0); B.sph(0.08, PAL.gold, 0, h + 0.05, 0);
  B.box(1.2, 0.4, 0.03, 0xd8443c, 0.62, h - 0.25, 0); B.box(1.2, 0.4, 0.03, 0xf4f1ea, 0.62, h - 0.65, 0);
}
/** Umbul-umbul: bambu tinggi melengkung dengan kain warna-warni. */
function umbul(c1, c2){
  for (let i = 0; i < 5; i++){ const y = i * 1.6; B.cyl(0.05, 0.06, 1.65, 5, 0xc9b27a, i * 0.05, y + 0.8, 0, 0, -i * 0.03); }
  B.box(0.45, 5.0, 0.02, c1, 0.3, 4.8, 0); B.box(0.45, 2.0, 0.02, c2, 0.3, 1.9 + 0.0, 0.0);
  B.cone(0.22, 0.6, 3, c1, 0.3, 7.6, 0);
}
/** Untaian bendera/lampu antara dua titik lokal (a, b) yang sudah ditopang tiang/bangunan. */
function stringBetween(a, b, sag, kind, colors){
  const n = Math.max(4, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.8));
  let prev = null;
  for (let i = 0; i <= n; i++){
    const t = i / n, x = lerp(a[0], b[0], t), z = lerp(a[2], b[2], t), y = lerp(a[1], b[1], t) - sag * 4 * t * (1 - t);
    if (prev){
      const dx = x - prev[0], dy = y - prev[1], dz = z - prev[2], L = Math.hypot(dx, dy, dz);
      B.push((x + prev[0]) / 2, (y + prev[1]) / 2, (z + prev[2]) / 2, Math.atan2(-dx, -dz), Math.asin(dy / L));
      B.box(0.02, 0.02, L, 0x3b3640); B.pop();
    }
    if (i > 0 && i < n){
      if (kind === 'flags'){ B.push(x, y - 0.18, z, Math.atan2(b[0] - a[0], b[2] - a[2])); B.emit(T.cyl(0, 0.2, 3), B._m(0, 0, 0, 1, -0.34, 0.25), colors[i % colors.length]); B.pop(); }
      else { B.glowOn(); B.sph(0.07, colors[i % colors.length], x, y - 0.06, z, 1, 1, 1, 6, 4); B.glowOff(); }
    }
    prev = [x, y, z];
  }
}
function carParked(c){
  B.box(1.75, 0.7, 4.2, c, 0, 0.6, 0); B.box(1.6, 0.6, 2.2, c, 0, 1.2, 0.2);
  B.box(1.62, 0.45, 2.0, 0x2c3440, 0, 1.22, 0.2);
  for (const [x, z] of [[-0.8, -1.3], [0.8, -1.3], [-0.8, 1.3], [0.8, 1.3]]) B.cyl(0.34, 0.34, 0.24, 10, 0x1e1e22, x, 0.34, z, 0, Math.PI / 2);
}
function motorParked(c){
  B.cyl(0.3, 0.3, 0.1, 7, 0x1e1e22, 0, 0.3, -0.62, 0, Math.PI / 2); B.cyl(0.3, 0.3, 0.1, 7, 0x1e1e22, 0, 0.3, 0.6, 0, Math.PI / 2);
  B.box(0.3, 0.45, 1.1, c, 0, 0.62, 0.05); B.box(0.28, 0.12, 0.6, 0x222226, 0, 0.92, 0.2); B.box(0.6, 0.05, 0.05, 0x333338, 0, 1.05, -0.55);
}
/** Gerobak dagang kaki lima. */
function cart(body, umbrellaC, label){
  B.box(1.6, 0.8, 0.8, body, 0, 0.85, 0); B.box(1.2, 0.5, 0.62, 0xb8dbe8, 0.1, 1.5, 0);
  B.box(1.66, 0.06, 0.86, 0xffffff, 0, 1.26, 0);
  for (const s of [-1, 1]) B.cyl(0.34, 0.34, 0.08, 10, 0x2a2a2e, -0.3, 0.34, s * 0.45, Math.PI / 2);
  B.box(0.08, 0.08, 1.0, 0x6e4a3a, 0.9, 0.95, 0); B.cyl(0.03, 0.03, 1.9, 4, 0x333338, -0.55, 2.0, 0);
  B.cone(1.2, 0.5, 10, umbrellaC, -0.55, 3.0, 0);
  if (label) B.sign(label, signW(label, 'warung', 0.34), 0.34, 'warung', 0, 0.86, -0.42);
}

/* ---------- Komponen bangunan ---------- */
/** Jendela dengan bingkai; kaca masuk buffer "glow" (menyala malam hari, acak sebagian). */
function windowAt(x, y, z, w, h, frame = PAL.winFrame, opts = {}){
  B.box(w + 0.16, h + 0.16, 0.08, frame, x, y, z - 0.02);
  B.glowOn(); B.box(w, h, 0.06, chance(opts.lit ?? 0.55) ? 0xffd9a0 : 0x6c7890, x, y, z - 0.07); B.glowOff();
  if (opts.mullion !== false){ B.box(0.05, h, 0.1, frame, x, y, z - 0.09); B.box(w, 0.05, 0.1, frame, x, y + h * 0.18, z - 0.09); }
  if (opts.shutters) for (const s of [-1, 1]) B.box(w * 0.48, h, 0.05, opts.shutters, x + s * (w * 0.75 + 0.06), y, z - 0.08);
  if (opts.arch){ B.push(x, y + h / 2, z - 0.05, 0, Math.PI / 2); B.emit(T.cyl(w / 2 + 0.08, w / 2 + 0.08, 12), B._m(0, 0, 0, 1, 0.08, 1), frame); B.pop();
    B.glowOn(); B.push(x, y + h / 2, z - 0.07, 0, Math.PI / 2); B.emit(T.cyl(w / 2, w / 2, 12), B._m(0, 0, 0, 1, 0.06, 1), 0xffd9a0); B.pop(); B.glowOff(); }
  if (opts.sill !== false) B.box(w + 0.3, 0.08, 0.2, frame, x, y - h / 2 - 0.08, z - 0.1);
}
/** Pagar teralis/railing besi sepanjang x di depan. */
function railing(x0, x1, y, z, h = 0.9, c = PAL.iron, step = 0.42){
  B.box(x1 - x0, 0.05, 0.05, c, (x0 + x1) / 2, y + h, z); B.box(x1 - x0, 0.04, 0.04, c, (x0 + x1) / 2, y + 0.12, z);
  for (let x = x0; x <= x1 + 1e-6; x += step) B.box(step > 1 ? 0.07 : 0.03, h, step > 1 ? 0.07 : 0.03, c, x, y + h / 2, z);
}

/* ---------- Menempatkan bangunan: pad tanah, collider, okupansi ---------- */
/** Siapkan lahan bangunan pada pose P (dir, fwd) berukuran w×d. Mengembalikan h0 (tinggi lantai). */
function site(P, w, d, opts = {}){
  const h0 = opts.h0 ?? H2(P.dir);
  addBldPad(makeOBB(P.dir, P.fwd, w / 2 + (opts.padExtra ?? 0.6), d / 2 + (opts.padExtra ?? 0.6)), h0, opts.margin ?? 3.5);
  if (opts.collide !== false) addColOBB(P.dir, P.fwd, w / 2, d / 2, { tall: (opts.height ?? 8) > 3.5, h: opts.height ?? 8 });
  if (opts.occ !== false) occOBB(P.dir, P.fwd, w / 2 + (opts.occPad ?? 0.4), d / 2 + (opts.occPad ?? 0.4), opts.tag || 'bld');
  B.begin(P.dir, P.fwd, h0);
  return h0;
}

/* ---------- Bangunan kolonial (Braga, Asia Afrika) ---------- */
/**
 * Bangunan Hindia Belanda 2 lantai: dinding putih, genteng oranye, jendela tinggi, pita nama toko,
 * serambi beratap (opsional), menara sudut beratap limas (opsional). w = lebar muka.
 */
function bldIndies(P, o = {}){
  const w = o.w ?? 14, d = o.d ?? 12, fh = 4.3, floors = o.floors ?? 2, H = fh * floors + 0.6;
  const wall = o.wall ?? PAL.white, trim = o.trim ?? PAL.cream, rc = o.roof ?? PAL.terracotta;
  site(P, w, d, { height: H + 4 }); B.tag = 'indies';
  B.box(w + 0.3, 1.6, d + 0.3, PAL.plinth, 0, -0.55, 0);
  B.box(w, H, d, wall, 0, H / 2 + 0.2, 0);
  for (let f = 1; f <= floors; f++) B.box(w + 0.25, 0.28, d + 0.25, trim, 0, f * fh + 0.2, 0);   // cornice per lantai
  B.box(w + 0.4, 0.5, d + 0.4, trim, 0, H + 0.2, 0);
  // pilaster
  const nb = Math.max(3, Math.round(w / 3.2)), bw = w / nb;
  for (let i = 0; i <= nb; i++) B.box(0.38, H - 0.4, 0.25, trim, -w / 2 + i * bw, H / 2 + 0.2, -d / 2 - 0.1);
  for (let i = 0; i < nb; i++){
    const x = -w / 2 + bw * (i + 0.5);
    if (o.turret && Math.sign(x) === o.turret && Math.abs(x) > w / 2 - 4.2) continue;
    const isDoor = i === Math.floor(nb / 2);
    if (isDoor){ B.box(1.7, 3.0, 0.1, PAL.door, x, 1.7, -d / 2 - 0.04); B.glowOn(); B.box(1.5, 0.5, 0.08, 0xffd9a0, x, 2.95, -d / 2 - 0.1); B.glowOff(); }
    else windowAt(x, 1.85, -d / 2, bw * 0.55, 2.4, PAL.winFrame, { arch: o.arches, lit: 0.8 });
    for (let f = 1; f < floors; f++) windowAt(x, f * fh + 2.2, -d / 2, bw * 0.42, 2.2, PAL.winFrame, { shutters: o.shutters, lit: 0.45 });
  }
  // pita nama toko
  if (o.frieze){ B.box(w * 0.7, 0.75, 0.12, trim, 0, fh - 0.15, -d / 2 - 0.12); B.sign(o.frieze, Math.min(w * 0.66, signW(o.frieze, 'shop', 0.62)), 0.62, 'shop', 0, fh - 0.15, -d / 2 - 0.2); }
  // pagar besi hias di lantai atas (balkon semu) + tonggak runcing di bawah
  if (floors > 1) railing(-w / 2 + 0.6, w / 2 - 0.6, fh + 0.3, -d / 2 - 0.35, 0.8);
  for (let i = 0; i < nb; i++){ const x = -w / 2 + bw * (i + 1); if (i < nb - 1){ B.cyl(0.03, 0.03, 1.3, 4, PAL.iron, x, 0.85, -d / 2 - 0.45); B.oct(0.09, PAL.iron, x, 1.6, -d / 2 - 0.45); } }
  // atap
  B.hip(w + 0.8, d + 0.8, o.roofH ?? Math.min(w, d) * 0.38, rc, 0, H + 0.45, 0);
  if (o.arcade){   // serambi beratap untuk pejalan kaki
    B.box(w, 0.25, 2.6, wall, 0, 3.7, -d / 2 - 1.3);
    B.box(w + 0.1, 0.45, 0.2, trim, 0, 3.55, -d / 2 - 2.55);
    for (let i = 0; i <= nb; i++) B.cyl(0.18, 0.2, 3.6, 10, wall, -w / 2 + 0.25 + i * (w - 0.5) / nb, 1.8, -d / 2 - 2.45);
  } else if (o.awning !== false){
    B.push(0, 3.35, -d / 2 - 0.7, 0, -0.25); B.box(w * 0.92, 0.07, 1.5, rc); B.pop();
  }
  if (o.turret){
    const tx = o.turret * (w / 2 - 2.1), tz = -d / 2 + 2.1, th = H + 4.6;
    B.box(4.2, th, 4.2, wall, tx, th / 2 + 0.2, tz);
    B.box(4.6, 0.35, 4.6, trim, tx, th + 0.25, tz);
    for (const yy of [1.85, fh + 2.2, th - 1.6]) windowAt(tx, yy, tz - 2.1, 1.3, yy > th - 2 ? 1.4 : 2.3, PAL.winFrame, { arch: yy > th - 2, lit: 0.5 });
    B.hip(5.0, 5.0, 3.2, rc, tx, th + 0.4, tz);
    B.cyl(0.05, 0.05, 2.0, 5, 0xdedede, tx, th + 4.5, tz);
  }
  return { w, d, H };
}
/** Art deco Braga: fasad bertingkat, sirip vertikal, kanopi. */
function bldDeco(P, o = {}){
  const w = o.w ?? 13, d = o.d ?? 12, H = o.h ?? 10.5, c = o.color ?? 0xe6efe9, a = o.accent ?? 0x5f8f86;
  site(P, w, d, { height: H + 3 }); B.tag = 'deco';
  B.box(w + 0.3, 1.6, d + 0.3, PAL.plinth, 0, -0.55, 0);
  B.box(w, H, d, c, 0, H / 2 + 0.2, 0);
  B.box(w + 0.3, 0.4, d + 0.3, a, 0, H + 0.2, 0);
  B.box(w * 0.5, 1.8, d * 0.8, c, 0, H + 1.1, 0); B.box(w * 0.26, 1.4, d * 0.5, a, 0, H + 2.4, 0);
  for (const k of [-1, 1]) B.box(0.5, H + 1.2, 0.45, a, k * w * 0.18, H / 2 + 0.6, -d / 2 - 0.2);
  for (const i of [-1, 0, 1]) for (const y of [5.6, 8.3]) windowAt(i * w * 0.33, y, -d / 2, w * 0.18, 2.0, 0xe9efe9, { lit: 0.5 });
  B.box(w * 0.82, 0.24, 0.3, a, 0, 4.2, -d / 2 - 0.15);
  B.glowOn(); B.box(w * 0.78, 2.6, 0.08, 0xeeb070, 0, 1.6, -d / 2 - 0.05); B.glowOff();
  for (let x = -w * 0.39; x <= w * 0.39 + 1e-6; x += w * 0.78 / 4) B.box(0.1, 2.6, 0.12, 0x3b3f46, x, 1.6, -d / 2 - 0.1);
  B.push(0, 3.5, -d / 2 - 0.9, 0, -0.18); B.box(w * 0.9, 0.08, 1.8, a); B.pop();
  if (o.sign) B.sign(o.sign, Math.min(w * 0.6, signW(o.sign, o.signStyle || 'cafe', 0.7)), 0.7, o.signStyle || 'cafe', 0, 4.75, -d / 2 - 0.3);
  if (o.round){ const cx = w / 2 - 1.5; B.cyl(2.3, 2.3, H + 1.6, 18, c, cx, (H + 1.6) / 2 + 0.2, -d / 2 + 2.3); B.cyl(2.45, 2.45, 0.35, 18, a, cx, H + 1.9, -d / 2 + 2.3); }
  return { w, d, H };
}
/** Gedung pertemuan bersudut bundar (terinspirasi Gedung Merdeka). */
function bldMerdeka(P){
  const w = 34, d = 22, H = 11;
  site(P, w, d, { height: H + 6 }); B.tag = 'merdeka';
  B.box(w + 0.6, 1.8, d + 0.6, PAL.plinth, 0, -0.6, 0);
  B.box(w, H, d, PAL.white, 0, H / 2 + 0.3, 0);
  B.box(w + 0.4, 0.45, d + 0.4, PAL.cream, 0, 5.2, 0); B.box(w + 0.6, 0.8, d + 0.6, PAL.cream, 0, H + 0.4, 0);
  for (let x = -w / 2 + 2.5; x < w / 2 - 8; x += 2.6) windowAt(x, 4.6, -d / 2, 1.3, 6.8, 0xeae4d6, { mullion: true, lit: 0.6 });
  const cx = w / 2 - 6, cz = -d / 2 + 6;
  B.cyl(6.5, 6.5, H + 3, 24, PAL.white, cx, (H + 3) / 2 + 0.3, cz);
  B.cyl(6.8, 6.8, 0.6, 24, PAL.cream, cx, H + 3.4, cz);
  B.cyl(4.2, 4.2, 2.6, 20, PAL.white, cx, H + 5, cz);
  B.hemi(3.9, 0xd8cdb2, cx, H + 6.3, cz, 0.7, 16);
  for (let a = -2.6; a <= -0.4; a += 0.36) windowAt(cx + Math.cos(a) * 6.55, 6.2, cz + Math.sin(a) * 6.55 + 0.06, 1.1, 6.0, 0xeae4d6, { lit: 0.6, sill: false, mullion: false });
  B.box(14, 0.4, 4.5, PAL.cream, -8, 5.4, -d / 2 - 2.2);
  for (let x = -14.5; x <= -1.5; x += 2.6) B.cyl(0.32, 0.36, 5.2, 12, PAL.white, x, 2.8, -d / 2 - 4.0);
  B.box(3, 3.6, 0.1, PAL.door, -8, 2.1, -d / 2 - 0.05);
  B.box(w - 12, 1.6, 0.5, PAL.white, -6, H + 1.4, -d / 2 + 0.2);
  for (let x = -w / 2 + 1; x < w / 2 - 12; x += 1.2) B.box(0.18, 0.9, 0.18, PAL.cream, x, H + 1.0, -d / 2 - 0.1);
  return { w, d };
}
/** Hotel streamline art deco (terinspirasi hotel-hotel tua di Asia Afrika). */
function bldStreamline(P, label = 'HOTEL'){
  const w = 30, d = 16, fh = 3.6, floors = 4, H = fh * floors;
  site(P, w + 16, d, { height: H + 8 }); B.tag = 'streamline';
  B.box(w + 1, 1.8, d + 1, PAL.plinth, 0, -0.6, 0);
  B.box(w, H, d, PAL.white, 0, H / 2 + 0.3, 0);
  for (const s of [-1, 1]) B.cyl(d / 2, d / 2, H, 24, PAL.white, s * w / 2, H / 2 + 0.3, 0);
  for (let f = 0; f < floors; f++){
    const y = 0.3 + f * fh;
    B.glowOn(); B.box(w * 0.86, 1.5, 0.08, f === 0 ? 0xffe1b0 : (chance(0.6) ? 0xffd9a0 : 0x6c7890), 0, y + 1.9, -d / 2 - 0.05); B.glowOff();
    B.box(w + 0.4, 0.22, d + 0.4, 0xd5e1e8, 0, y + fh, 0);
    for (const s of [-1, 1]) B.cyl(d / 2 + 0.2, d / 2 + 0.2, 0.22, 24, 0xd5e1e8, s * w / 2, y + fh, 0);
  }
  const th = H + 7;
  B.box(6, th, 4.2, PAL.white, 0, th / 2 + 0.3, -d / 2 + 1.6);
  for (const x of [-1.6, 0, 1.6]) B.box(0.35, th - 2.5, 0.45, 0xd5e1e8, x, th / 2, -d / 2 - 0.6);
  B.box(4.4, 1.6, 3.6, PAL.white, 0, th + 1.1, -d / 2 + 1.6); B.box(2.6, 1.4, 2.6, 0xd5e1e8, 0, th + 2.5, -d / 2 + 1.6);
  B.sign(label, signW(label, 'hotel', 1.2), 1.2, 'hotel', 0, th - 1.6, -d / 2 - 0.9);
  B.box(10, 0.3, 3.4, PAL.cream, 0, 3.9, -d / 2 - 1.7);
  for (const x of [-4.6, 4.6]) B.cyl(0.12, 0.12, 3.8, 8, 0xb9b2a8, x, 2.0, -d / 2 - 3.2);
  return { w, d };
}

/** Gedung Sate (disederhanakan dari foto, skala ±60 m): dua lantai, jendela lengkung, atap cokelat berlapis, menara meru, tusuk sate. */
/**
 * Gedung Sate skala 1:1 (perkiraan dari data resmi: luas lantai I ±4.062 m², menara 11×11 m = 121 m²,
 * puncak menara ±35 m). Denah simetris: blok muka ±104 m, paviliun ujung, sayap belakang, blok tengah
 * 3 lantai dengan serambi lengkung, menara beratap tumpang (meru) dan tusuk sate berisi 6 "jambu air".
 * Warna: dinding plester putih gading, kaki batu andesit, atap sirap coklat tua, ornamen perunggu gelap.
 * Sumbu lokal: x sepanjang fasad, -z = muka (menghadap Gasibu). Titik jangkar = tengah blok muka.
 */
function bldGedungSate(P){
  const W = 0xeeeae0, TRIM = 0xdcd5c6, ST = 0x6e6a66, ST2 = 0x5a5652, RF = 0x4d423c, RF2 = 0x3f3632, BRZ = 0x6a5636, GL = 0x3b4047;
  const L = 104, D = 17, F1 = 1.4, F2 = 6.6, F3 = 11.4, F4 = 16.2;          // ketinggian lantai (m)
  const right = new V3().crossVectors(P.fwd, P.dir).normalize();
  const at = (x, z) => expmap(expmap(P.dir, right, x), P.fwd, -z);
  // lahan, okupansi & landasan (pusat denah sedikit ke belakang)
  const h0 = site({ dir: at(0, 2.5), fwd: P.fwd }, L + 2, 36, { collide: false, height: 35, margin: 8 });
  B.begin(P.dir, P.fwd, h0); B.tag = 'sate';
  const col = (x, z, w, d, h) => addColOBB(at(x, z), P.fwd, w / 2, d / 2, { tall: true, h });
  col(0, 0, L, D, 16); col(0, -1, 26, 26, 30);
  for (const s of [-1, 1]){ col(s * 44, -1, 16, 19, 17); col(s * 44, 13.5, 16, 10, 16); }
  // kaki bangunan batu andesit bergaya candi (dua undakan)
  const base = (x, z, w, d) => { B.box(w + 1.2, 0.8, d + 1.2, ST2, x, -0.2, z); B.box(w + 0.5, F1 - 0.2, d + 0.5, ST, x, F1 / 2 + 0.1, z); B.box(w + 0.7, 0.18, d + 0.7, TRIM, x, F1, z); };
  base(0, 0, L - 32, D); base(0, 0.5, 26, 23);
  for (const s of [-1, 1]){ base(s * 44, -1, 16, 19); base(s * 44, 13.5, 16, 10); }
  // massa dinding
  const mass = (x, z, w, d, top) => { B.box(w, top - F1, d, W, x, (top + F1) / 2, z); B.box(w + 0.5, 0.6, d + 0.5, TRIM, x, top + 0.3, z); };
  mass(0, 0, L - 32, D, F3); mass(0, 0.5, 26, 23, F4);
  for (const s of [-1, 1]){ mass(s * 44, -1, 16, 19, F3); mass(s * 44, 13.5, 16, 10, F3); }
  // pita lantai di antara lantai 1 & 2
  B.box(L - 31.6, 0.35, D + 0.3, TRIM, 0, F2, 0);
  for (const s of [-1, 1]) B.box(16.3, 0.35, 19.3, TRIM, s * 44, F2, -1);
  // atap sirap
  B.hip(L - 30, D + 2.2, 4.6, RF, 0, F3 + 0.6, 0);
  for (const s of [-1, 1]){ B.hip(18, 21.5, 5.6, RF, s * 44, F3 + 0.6, -1); B.hip(17.5, 11.5, 4.4, RF, s * 44, F3 + 0.6, 13.5); }
  B.hip(28.5, 25.5, 2.4, RF, 0, F4 + 0.6, 0.5, 5);
  // jendela: lantai 1 lengkung (gaya Moor), lantai 2 berpasangan
  const winRow = (x0, x1, zf, step, ry = 0) => {
    for (let x = x0; x <= x1 + 1e-6; x += step){
      B.push(0, 0, 0, ry);
      windowAt(x, F1 + 2.2, zf, 1.5, 2.8, W, { arch: true, lit: 0.45, mullion: false });
      for (const dx of [-0.48, 0.48]) windowAt(x + dx, F2 + 2.2, zf, 0.7, 2.3, W, { lit: 0.4, mullion: false });
      B.pop();
    }
  };
  for (const s of [-1, 1]){
    winRow(s > 0 ? 15.4 : -32.6, s > 0 ? 32.6 : -15.4, -D / 2, 3.44);          // sayap muka
    winRow(s * 44 - 4.6, s * 44 + 4.6, -10.5, 4.6);                           // paviliun ujung
    // sisi samping paviliun & sayap belakang
    B.push(s * 52, 0, 0, -s * Math.PI / 2); winRow(-12, 16, 0, 4); B.pop();
    // muka belakang sayap belakang
    B.push(s * 44, 0, 18.5, Math.PI); winRow(-4.6, 4.6, 0, 4.6); B.pop();
  }
  B.push(0, 0, 8.5, Math.PI); winRow(-32, -15, 0, 3.4); winRow(15, 32, 0, 3.4); B.pop();
  // pilaster putih penegas irama fasad + lis atas jendela
  for (const s of [-1, 1]){
    for (let k = 0; k <= 6; k++){ const x = s * (13.7 + k * 3.44); B.box(0.45, F3 - F1, 0.3, TRIM, x, (F1 + F3) / 2, -D / 2 - 0.12); }
    for (const dx of [-8, 8]) B.box(0.9, F3 - F1, 0.4, TRIM, s * 44 + dx, (F1 + F3) / 2, -10.6);
    B.box(16.4, 0.5, 0.5, TRIM, s * 44, F3 - 0.2, -10.6);
  }
  // blok tengah: lantai 2 & 3 di atas serambi
  for (const x of [-9.6, -4.8, 0, 4.8, 9.6]){
    windowAt(x, F2 + 2.2, -11, 1.4, 2.6, W, { arch: true, lit: 0.45, mullion: false });
    windowAt(x, F3 + 2.2, -11, 1.2, 2.4, W, { arch: true, lit: 0.45, mullion: false });
  }
  // serambi lengkung (arcade) + teras atas berbalustrade + tangga utama
  B.box(19, 0.5, 4, ST, 0, F1 - 0.25, -13);
  // dinding muka serambi dengan 5 bukaan lengkung (relung gelap = ruang teduh di dalam serambi)
  B.box(18.6, F2 - F1, 0.9, W, 0, (F1 + F2) / 2, -14.4);
  for (let i = 0; i < 5; i++){
    const x = -6.72 + i * 3.36, ow = 2.3, oh = 2.9;
    B.box(ow, oh, 0.3, 0x3a3532, x, F1 + 0.1 + oh / 2, -14.9);
    B.push(x, F1 + 0.1 + oh, -14.9, 0, Math.PI / 2); B.emit(T.cyl(ow / 2, ow / 2, 14), B._m(0, 0, 0, 1, 0.3, 1), 0x3a3532); B.pop();
    B.push(x, F1 + 0.1 + oh, -14.88, 0, Math.PI / 2); B.emit(T.cyl(ow / 2 + 0.22, ow / 2 + 0.22, 14), B._m(0, 0, 0, 1, 0.26, 1), TRIM); B.pop();
  }
  for (let i = 0; i <= 5; i++) B.box(0.7, F2 - F1, 0.3, TRIM, -8.4 + i * 3.36, (F1 + F2) / 2, -15.0);   // pilaster serambi
  B.box(18.6, 0.5, 4, TRIM, 0, F2 + 0.25, -13);
  railing(-9, 9, F2 + 0.5, -14.9, 1.0, W, 0.5);
  for (let i = 0; i < 4; i++) B.box(10 - i * 0.6, 0.35, 1.2, ST, 0, 0.18 + i * 0.35, -15.6 - (3 - i) * 0.6);
  B.box(3.4, 4.2, 0.15, 0x4e3a30, 0, F1 + 2.1, -11.1);                       // pintu kayu utama
  // menara 11×11 m: lantai menara berjendela lengkung
  const TZ = -2, T0 = F4 + 0.6, T1 = T0 + 5.2;
  B.box(11, T1 - T0, 11, W, 0, (T0 + T1) / 2, TZ); B.box(11.6, 0.5, 11.6, TRIM, 0, T1 + 0.25, TZ);
  for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]){ B.push(0, 0, TZ, ry); for (const x of [-3.2, 0, 3.2]) windowAt(x, T0 + 2.6, -5.5, 1.3, 2.6, W, { arch: true, lit: 0.5, mullion: false }); B.pop(); }
  // atap tumpang (meru) tiga susun + mahkota
  let y = T1 + 0.5;
  for (const [sz, h, band, bh] of [[16, 2.2, 8.4, 1.5], [13, 1.9, 6.4, 1.3], [10, 1.6, 4.6, 1.1]]){
    B.hip(sz, sz, h, RF2, 0, y, TZ, (sz - band) / 2 + 0.2); y += h;
    B.box(band, bh, band, W, 0, y + bh / 2, TZ);
    for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]){ B.push(0, 0, TZ, ry); windowAt(0, y + bh / 2, -band / 2, 0.5, bh * 0.6, W, { lit: 0.55, mullion: false, sill: false }); B.pop(); }
    y += bh;
  }
  B.hip(7.2, 7.2, 2.8, RF2, 0, y, TZ); y += 2.6;
  // tusuk sate: tiang perunggu dengan 6 "jambu air"
  B.cyl(0.42, 0.55, 0.6, 10, BRZ, 0, y + 0.3, TZ);
  B.cyl(0.11, 0.14, 6.4, 8, BRZ, 0, y + 3.4, TZ);
  for (let i = 0; i < 6; i++){ const yy = y + 1.1 + i * 0.86; B.sph(0.36, BRZ, 0, yy, TZ, 1, 1.25, 1, 10, 7); B.cyl(0.06, 0.2, 0.25, 8, BRZ, 0, yy - 0.5, TZ); }
  B.cone(0.16, 0.7, 8, BRZ, 0, y + 6.95, TZ);
  return { w: L, d: 36, top: y + 7.3 };
}

/** Stasiun kolonial besar: sayap beratap genteng, aula art deco, menara jam, kanopi peron hijau. */
function bldStation(P){
  const W = 44, D = 14;
  site(P, W, D, { height: 18, margin: 5 }); B.tag = 'station';
  B.box(W + 1, 1.8, D + 1, PAL.plinth, 0, -0.6, 0);
  B.box(W, 7, D, PAL.white, 0, 3.7, 0); B.hip(W + 1.2, D + 1.2, 3.4, PAL.terracotta, 0, 7.2, 0);
  for (let x = -20; x <= 20.01; x += 2.6){ if (Math.abs(x) < 8.5) continue; windowAt(x, 3.4, -D / 2, 1.2, 3.2, PAL.winFrame, { lit: 0.6, arch: true }); }
  B.box(15, 12.5, 16, PAL.cream, 0, 6.5, -0.8);
  B.box(15.6, 0.8, 16.6, PAL.white, 0, 12.9, -0.8);
  B.glowOn(); B.box(7, 5.2, 0.1, 0xffe1b0, 0, 5.8, -8.85); B.glowOff();
  B.push(0, 8.4, -8.86, 0, Math.PI / 2); B.emit(T.cyl(3.5, 3.5, 16), B._m(0, 0, 0, 1, 0.12, 1), 0xd8c9a8); B.pop();
  for (const x of [-4.8, 4.8]) B.box(0.8, 12, 0.7, PAL.white, x, 6.2, -9.0);
  B.box(4.4, 3.4, 0.14, PAL.door, 0, 1.9, -8.86);
  B.sign('STASIUN BANDUNG', signW('STASIUN BANDUNG', 'station', 1.3), 1.3, 'station', 0, 11.4, -9.1);
  B.box(4.4, 5.2, 4.4, PAL.white, 0, 15.9, -0.8); B.hip(5.6, 5.6, 2.8, PAL.terracotta, 0, 18.5, -0.8);
  B.cyl(1.45, 1.45, 0.16, 20, 0xffffff, 0, 16.4, -3.05, Math.PI / 2);
  B.box(0.12, 1.1, 0.06, PAL.iron, 0, 16.7, -3.14); B.box(0.8, 0.12, 0.06, PAL.iron, 0.3, 16.4, -3.14);
  for (let x = -20; x <= 20.01; x += 5){ B.cyl(0.18, 0.18, 6.4, 8, 0x5f8f7e, x, 3.2, D / 2 + 6.5); }
  B.push(0, 6.5, D / 2 + 4, 0, -0.06); B.box(W, 0.3, 9, 0x6f9a86); B.pop();
  B.box(W, 0.9, 6.5, 0xc0b8ac, 0, 0.45, D / 2 + 4.2);
  return { w: W, d: D };
}

/* ---------- Bangunan Dago, kampus, umum ---------- */
function bldKos(P, o = {}){
  const w = o.w ?? 10, d = o.d ?? 11, floors = o.floors ?? 3, fh = 3.2, H = floors * fh, c = o.color ?? pick(WALLS), a = o.accent ?? pick(ACCENTS);
  site(P, w, d, { height: H + 2 }); B.tag = 'kos';
  B.box(w + 0.4, 2.0, d + 0.4, PAL.stone, 0, -0.75, 0);
  for (let f = 0; f < floors; f++){
    const y0 = 0.2 + f * fh;
    B.box(w, fh, d, c, 0, y0 + fh / 2, 0);
    const nwin = Math.max(2, Math.floor(w / 2.6));
    for (let i = 0; i < nwin; i++){
      const x = -w / 2 + (i + 0.5) * w / nwin;
      if (f === 0 && i === Math.floor(nwin / 2)) { B.box(1.0, 2.2, 0.1, PAL.door, x, y0 + 1.1, -d / 2 - 0.04); continue; }
      windowAt(x, y0 + 1.7, -d / 2, 1.2, 1.3, 0xf0f0ea, { lit: 0.6 });
    }
    if (f > 0){
      B.box(w, 0.18, 1.3, a, 0, y0, -d / 2 - 0.65); railing(-w / 2, w / 2, y0, -d / 2 - 1.25, 0.95, 0x3b4148);
      // jemuran warna-warni
      B.box(w * 0.8, 0.02, 0.02, 0x333338, 0, y0 + 2.2, -d / 2 - 0.9);
      for (let i = 0; i < 6; i++) B.box(0.45, 0.6, 0.03, pick([0xf2a3b6, 0x9cc9e8, 0xf6d36b, 0xa8e0c4, 0xffffff, 0xe98c6b]), -w * 0.35 + i * w * 0.14, y0 + 1.85, -d / 2 - 0.9);
    }
  }
  const top = 0.2 + H;
  B.box(w + 0.3, 0.3, d + 0.3, a, 0, top, 0);
  B.cyl(0.6, 0.6, 1.2, 10, 0xd8673f, w / 2 - 1.3, top + 0.95, d / 2 - 1.5); B.box(1.5, 0.35, 1.5, 0x8d9298, w / 2 - 1.3, top + 0.25, d / 2 - 1.5);
  if (o.label) B.sign(o.label, signW(o.label, 'shop', 0.55), 0.55, 'shop', -w / 4, 2.9, -d / 2 - 0.08);
  return { w, d };
}
function bldCafe(P, o = {}){
  const w = o.w ?? 11, d = o.d ?? 10, c = o.color ?? 0xe9e1cf, a = o.accent ?? 0x3f6e5c, b = o.stripe ?? 0xf6efe2;
  site(P, w, d, { height: 6 }); B.tag = 'cafe';
  B.box(w + 0.4, 1.8, d + 0.4, PAL.stone, 0, -0.7, 0);
  B.box(w, 5.2, d, c, 0, 2.8, 0); B.box(w + 0.3, 0.5, d + 0.3, a, 0, 5.6, 0);
  B.glowOn(); B.box(w * 0.7, 2.6, 0.08, 0xffd59a, -0.8, 1.7, -d / 2 - 0.04); B.glowOff();
  B.box(1.2, 2.4, 0.1, PAL.door, w / 2 - 1.6, 1.4, -d / 2 - 0.05);
  for (let i = 0; i < 8; i++){ B.push(-w / 2 + (i + 0.5) * w / 8, 3.4, -d / 2 - 0.9, 0, -0.3); B.box(w / 8, 0.06, 1.9, i % 2 ? a : b); B.pop(); }
  if (o.label) B.sign(o.label, signW(o.label, 'cafe', 0.75), 0.75, 'cafe', 0, 4.6, -d / 2 - 0.1);
  for (const x of [-w / 3, w / 3]){ B.cyl(0.4, 0.4, 0.06, 10, 0xf4f1ea, x, 0.8, -d / 2 - 2.6); B.cyl(0.05, 0.05, 0.8, 5, 0x333338, x, 0.4, -d / 2 - 2.6);
    B.cyl(0.04, 0.04, 2.3, 4, 0x333338, x, 1.4, -d / 2 - 2.6); B.cone(1.4, 0.5, 10, x < 0 ? a : b, x, 2.75, -d / 2 - 2.6);
    for (const s of [-1, 1]){ B.box(0.4, 0.06, 0.4, 0x9c6b48, x + s * 0.75, 0.48, -d / 2 - 2.6); } }
  return { w, d };
}
/** Vila Indische di Dago/Lembang. */
function bldVilla(P, o = {}){
  const w = 12, d = 10, wall = o.wall ?? pick([0xf3f1ea, 0xeee2c4, 0xeef0e8]), rc = o.roof ?? pick([PAL.terracotta, PAL.roofDark]);
  site(P, w, d + 4, { height: 8 }); B.tag = 'villa';
  B.box(w + 0.6, 1.8, d + 0.6, PAL.plinth, 0, -0.6, 2);
  B.box(w, 4.2, d, wall, 0, 2.3, 2);
  B.hip(w + 1.4, d + 1.4, 4.4, rc, 0, 4.4, 2);
  B.box(7, 0.4, 3.6, PAL.plinth, 0, 0.3, -4.7);
  for (const x of [-3.1, -1.05, 1.05, 3.1]) B.cyl(0.18, 0.2, 3.6, 10, 0xf6f3ec, x, 2.3, -6.2);
  B.hip(8, 4.4, 1.6, rc, 0, 4.1, -4.8);
  B.box(1.3, 2.6, 0.1, PAL.door, 0, 1.6, -3.05);
  for (const x of [-4, 4]) windowAt(x, 2.4, -3, 1.2, 1.7, 0xf4f1ea, { shutters: 0x5f8f7a, lit: 0.5 });
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += 0.45){ if (Math.abs(x) < 1.2) continue; B.box(0.1, 1.0, 0.1, 0xf4f1ea, x, 0.5, -8.2); }
  for (const s of [-1, 1]) B.box(w / 2 - 1.2, 0.08, 0.06, 0xf4f1ea, s * (w / 4 + 0.6), 0.85, -8.2);
  for (const [x, z] of [[-4.6, -6.8], [4.8, -6.6]]){ B.push(x, 0, z); bush(1.2, PAL.leafC, pick([0xd35b8e, 0xf6c344])); B.pop(); }
  return { w, d: d + 4 };
}
/** Rumah kampung: variasi lantai, atap, teras, tandon, parabola, jemuran, pot, motor. */
function houseKampung(P, o = {}){
  const w = o.w ?? rr(5.5, 8), d = o.d ?? rr(7, 9.5), floors = o.floors ?? (chance(0.35) ? 2 : 1), fh = 3.1;
  const wall = o.wall ?? pick(WALLS), acc = pick(ACCENTS), rc = pick(ROOFS);
  site(P, w, d, { height: floors * fh + 2, margin: 2.5 }); B.tag = 'house';
  B.box(w + 0.2, 1.6, d + 0.2, 0xa9a39b, 0, -0.6, 0);
  B.box(w, fh, d, wall, 0, fh / 2 + 0.2, 0);
  B.box(w + 0.05, 0.35, d + 0.05, mixHex(wall, 0x8a8178, 0.35), 0, 0.37, 0);     // plint bawah
  B.box(1.0, 2.2, 0.08, pick([PAL.door, 0x5a6f7a, 0x7a5a3e]), w * 0.18, 1.3, -d / 2 - 0.04);
  windowAt(-w * 0.22, 1.9, -d / 2, Math.min(1.6, w * 0.25), 1.2, acc, { lit: 0.6, mullion: false });
  B.push(-w * 0.22, 1.9, -d / 2 - 0.13); for (let i = -1; i <= 1; i++) B.box(0.03, 1.2, 0.03, 0x2f2d33, i * 0.4, 0, 0); B.pop();   // teralis
  let top = fh + 0.2;
  if (floors === 2){
    const w2 = w, d2 = d * rr(0.7, 1);
    B.box(w2, fh, d2, mixHex(wall, 0xffffff, 0.15), 0, top + fh / 2, (d - d2) / 2);
    windowAt(-w * 0.2, top + 1.7, -d2 / 2 + (d - d2) / 2, 1.2, 1.2, acc, { lit: 0.5, mullion: false });
    windowAt(w * 0.22, top + 1.7, -d2 / 2 + (d - d2) / 2, 1.0, 1.2, acc, { lit: 0.5, mullion: false });
    if (chance(0.6)){ B.box(w, 0.15, 1.1, acc, 0, top, -d / 2 - 0.55); B.box(w - 0.2, 0.55, 0.06, mixHex(wall, 0xffffff, 0.3), 0, top + 0.35, -d / 2 - 1.05); railing(-w / 2 + 0.1, w / 2 - 0.1, top + 0.45, -d / 2 - 1.05, 0.45, 0x3b4148, 1.6); }
    top += fh;
  }
  if (chance(0.55)) B.hip(w + 0.9, d + 0.9, rr(1.8, 2.6), rc, 0, top, 0);
  else { B.prism(d + 0.9, rr(1.8, 2.4), w + 0.9, rc, 0, top, 0, Math.PI / 2); B.box(w, 0.1, 0.1, rc, 0, top, -d / 2); }
  // kanopi teras + kursi + pot + motor
  B.push(0, 2.75, -d / 2 - 0.9, 0, -0.15); B.box(w, 0.06, 1.9, pick([0x7aa0b8, 0x9aa4a8, 0xc8704f, 0x8fb39a])); B.pop();
  for (const x of [-w / 2 + 0.15, w / 2 - 0.15]) B.box(0.08, 2.6, 0.08, 0x55595f, x, 1.4, -d / 2 - 1.75);
  if (chance(0.6)) for (let i = 0; i < ri(1, 2); i++){ B.push(-w / 2 + 0.5 + i * 0.7, 0, -d / 2 - 0.4); flowerPot(); B.pop(); }
  if (chance(0.45)){ B.push(w * 0.3, 0, -d / 2 - 1.2, Math.PI / 2 + rr(-0.2, 0.2)); motorParked(pick([0xc4423c, 0x2f4e8a, 0x222226, 0xe0e0e0])); B.pop(); }
  if (chance(0.3)){ B.push(-w * 0.3, 0, -d / 2 - 1.0, 0); B.box(0.5, 0.45, 0.5, pick([0x2f6e8a, 0x8a3a2f]), 0, 0.22, 0); B.pop(); }
  if (chance(0.55)){ const fc = pick([0x2f2d33, 0xe8e2d6, 0x3f6e5c]); B.box(w / 2 - 0.6, 0.5, 0.12, pick([0xd8d2c6, 0xc9b9a6]), -w / 4 - 0.3, 0.45, -d / 2 - 1.9); railing(-w / 2, -0.6, 0.7, -d / 2 - 1.9, 0.6, fc, 1.4); }
  if (chance(0.35)){ B.cyl(0.5, 0.5, 1.0, 10, pick([0xd8673f, 0x2f6e8a, 0xe8e2d6]), w / 2 - 0.9, top + 1.0, d / 2 - 1.0); B.box(1.2, 0.5, 1.2, 0x8d9298, w / 2 - 0.9, top + 0.3, d / 2 - 1.0); }
  if (chance(0.2)){ B.push(-w / 2 + 0.8, top + 0.6, 0.5, 0.6, -0.5); B.hemi(0.55, 0xdedede, 0, 0, 0, 0.35, 7); B.pop(); }
  if (chance(0.3)) B.box(0.8, 0.5, 0.25, 0xe8e8e8, w / 2 + 0.13, 2.3, 0.5);                                   // AC
  // mural di dinding samping (gang estetik): stiker datar menempel di dinding, tidak keluar dari bidang dinding
  if (o.mural || chance(0.18)) muralPanel(chance(0.5) ? 1 : -1, w, d, Math.min(fh - 0.2, 3.0));
  return { w, d, floors };
}
/**
 * Mural datar di dinding samping (x = side·w/2). Digambar ke lapisan 'surf' (polygonOffset) → tidak berkedip,
 * dan semua bentuk dijepit di dalam bidang dinding sehingga tidak ada yang mencuat.
 */
const MURAL_PAL = [[0x2f5d7c, 0xf2a365, 0xf6d36b, 0xe86f6f, 0x5fb3a3], [0x3d2f5c, 0xb36fd6, 0xf2a3b6, 0x7ad0e8, 0xf6d36b], [0x1f4f46, 0x9ed07a, 0xf6d36b, 0xe98c6b, 0xf4efe4], [0x6a2f2f, 0xf2c14e, 0xf4efe4, 0x5fb3a3, 0xe86f6f]];
function muralPanel(side, w, d, H){
  const pal = pick(MURAL_PAL), L = d - 0.9, z0 = -L / 2, y0 = 0.35, x = side * (w / 2 + 0.015);
  const prevT = B.target; B.target = 'surf';
  // titik (u = sepanjang dinding, v = tinggi) → lokal; dua sisi agar selalu terlihat
  const P3 = (u, v) => [x, y0 + clamp(v, 0, H - 0.35), z0 + clamp(u, 0, L)];
  const tri = (a, b2, c, col) => { B.quad(P3(...a), P3(...b2), P3(...c), P3(...c), col); B.quad(P3(...c), P3(...b2), P3(...a), P3(...a), col); };
  const rect = (u0, v0, u1, v1, col) => { tri([u0, v0], [u1, v0], [u1, v1], col); tri([u0, v0], [u1, v1], [u0, v1], col); };
  const disc = (cu, cv, r, col, n = 14) => { for (let i = 0; i < n; i++){ const a1 = i / n * Math.PI * 2, a2 = (i + 1) / n * Math.PI * 2; tri([cu, cv], [cu + Math.cos(a1) * r, cv + Math.sin(a1) * r], [cu + Math.cos(a2) * r, cv + Math.sin(a2) * r], col); } };
  const Hh = H - 0.35;
  rect(0, 0, L, Hh, pal[0]);                                                     // cat dasar
  const sunR = Math.min(Hh * 0.28, L * 0.18), su = rr(sunR + 0.2, L - sunR - 0.2);
  disc(su, Hh * 0.68, sunR, pal[2], 16); disc(su, Hh * 0.68, sunR * 0.62, pal[3], 14);   // matahari
  for (let i = 0; i < 3; i++){ const c0 = rr(0, L), wd = rr(L * 0.3, L * 0.6); tri([c0 - wd / 2, 0], [c0 + wd / 2, 0], [c0, Hh * rr(0.35, 0.6)], pal[1 + (i % 2) * 3]); }   // gunung
  for (let i = 0; i < 5; i++){ const u = rr(0.2, L - 0.2), r = rr(0.1, 0.22); disc(u, rr(0.15, Hh * 0.3), r, pal[4], 8); }        // bunga/bulatan
  rect(0, Hh - 0.12, L, Hh, pal[3]); rect(0, 0, L, 0.1, pal[1]);                 // pita atas & bawah
  B.target = prevT;
}
/** Warung kecil dengan jajanan tergantung. */
function warung(P, label){
  const w = 4.5, d = 3.5;
  site(P, w, d, { height: 3 }); B.tag = 'warung';
  B.box(w, 0.9, 0.8, 0x9c7a55, 0, 0.45, -d / 2 + 0.4);
  for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) B.box(0.1, 2.6, 0.1, 0x6e4a3a, x, 1.3, z);
  B.box(w, 2.4, 0.1, 0xd6cbb6, 0, 1.4, d / 2);
  B.push(0, 2.65, 0, 0, -0.1); B.box(w + 0.8, 0.06, d + 1.2, pick([0x3f7fb0, 0xc8704f, 0x5f9f6a])); B.pop();
  for (let i = 0; i < 10; i++) B.box(0.18, 0.35, 0.04, pick([0xf6d36b, 0xe86f6f, 0x7ac0e8, 0xffffff, 0x9ed07a]), -w / 2 + 0.4 + i * 0.4, 2.15, -d / 2 + 0.1);
  for (let i = 0; i < 3; i++) B.box(w - 0.6, 0.04, 0.4, 0x9c7a55, 0, 1.2 + i * 0.4, d / 2 - 0.3);
  if (label) B.sign(label, signW(label, 'warung', 0.42), 0.42, 'warung', 0, 2.45, -d / 2 - 0.45);
}
/** Gapura gang dengan papan nama. */
function gapura(P, name, width){
  const h0 = H2(P.dir); B.begin(P.dir, P.fwd, h0); B.tag = 'gapura';
  for (const s of [-1, 1]){
    for (let i = 0; i < 6; i++) B.box(0.55, 0.6, 0.55, i % 2 ? 0xd8443c : 0xf4f1ea, s * (width / 2 + 0.35), 0.3 + i * 0.6, 0);
    B.cone(0.42, 0.7, 4, 0xd8443c, s * (width / 2 + 0.35), 3.95, 0, Math.PI / 4);
  }
  B.box(width + 1.3, 0.7, 0.35, 0xf4f1ea, 0, 3.4, 0);
  B.sign(name, Math.min(width + 1, signW(name, 'gang', 0.55)), 0.55, 'gang', 0, 3.4, -0.2, 0, true);
  for (const s of [-1, 1]){ const pd = P.dir.clone().multiplyScalar(R).addScaledVector(new V3().crossVectors(P.fwd, P.dir).normalize(), s * (width / 2 + 0.35)).normalize(); addColCircle(pd, 0.4, { h: 4 }); occCircle(pd, 0.55, 'gapura'); }
}

/* =====================================================================
   05. JARINGAN JALAN: jalan raya, jalan kota, jalan kampung, gang
   Tiap jalan = rangkaian busur lingkaran besar. Trotoar berpola, kerb, marka,
   zebra cross, lampu & pohon. Persimpangan dipotong otomatis.
   ===================================================================== */
const ROADS = [];
const LANES = [];          // jalur pejalan kaki di trotoar: { seg, off, t0, t1 }
const ROAD_STYLE = {
  ring:    { width: 12, sw: 4.5, asphalt: PAL.asphalt, pattern: 'main', lamps: 'street', lampStep: 26, trees: 'rain', treeStep: 18, center: 'double', edge: true },
  braga:   { width: 8, sw: 6.2, asphalt: 0x6a6670, cobble: true, pattern: 'braga', lamps: 'braga', lampStep: 11, trees: null, center: null, edge: false },
  city:    { width: 8, sw: 3.6, asphalt: PAL.asphalt, pattern: 'city', lamps: 'braga', lampStep: 16, trees: 'round', treeStep: 16, center: 'dash', edge: false },
  avenue:  { width: 10, sw: 4.2, asphalt: PAL.asphalt, pattern: 'main', lamps: 'street', lampStep: 24, trees: 'round', treeStep: 15, center: 'dash', edge: true },
  local:   { width: 6, sw: 1.6, asphalt: 0x666870, pattern: 'concrete', lamps: 'street', lampStep: 34, trees: null, center: 'dash', edge: false },
  hill:    { width: 7, sw: 1.8, asphalt: 0x62646c, pattern: 'concrete', lamps: 'street', lampStep: 30, trees: 'pine', treeStep: 20, center: 'dash', edge: true },
  gang:    { width: 2.4, sw: 0, asphalt: 0xb9b2a6, pattern: null, lamps: null, trees: null, center: null, edge: false, gutter: true },
  path:    { width: 3, sw: 0, asphalt: 0xc9bfae, pattern: null, lamps: null, trees: null, center: null, edge: false },
};
/** Daftarkan jalan dari titik-titik arah (polyline). opts: style, name, lanes (boolean), skipLamps... */
function addRoad(points, style, opts = {}){
  const st = ROAD_STYLE[style], segs = [];
  for (let i = 0; i < points.length - 1; i++){
    const s = makeSeg(points[i], points[i + 1]);
    if (s.len < 0.5) continue;
    Object.assign(s, { style, st, name: opts.name, hw: st.width / 2 + st.sw + 0.4, margin: style === 'gang' ? 3 : 7, opts, road: segs });
    padHash.road.insert(s, segPoint(s, 0.5), s.len / 2 + s.hw + s.margin + 2);
    roadHash.insert(s, segPoint(s, 0.5), s.len / 2 + s.hw + 2);
    const step = 3;
    for (let k = 0; k <= Math.ceil(s.len / step); k++) occCircle(segPoint(s, Math.min(1, k * step / s.len)), st.width / 2 + st.sw + (style === 'gang' ? 0.15 : 0.6), 'road');
    segs.push(s); ROADS.push(s);
  }
  return segs;
}
const roadHash = new SphereHash(2);
/** Apakah titik d berada di badan jalan lain (selain segmen `self`)? */
function inOtherCarriage(d, self, extra = 0){
  let hit = false;
  roadHash.query(d, 2, (s) => {
    if (s === self || (self && s.road === self.road)) return;
    const sd = segDist(s, d);
    if (sd.lat < s.st.width / 2 + extra && sd.t > 0 && sd.t < 1){ hit = true; return true; }
    if (sd.lat < s.st.width / 2 + extra && (sd.t === 0 || sd.t === 1) && arcDist(sd.t === 0 ? s.A : s.B, d) < s.st.width / 2 + extra){ hit = true; return true; }
  });
  return hit;
}
/** Titik di jalan: parameter t, offset lateral (m, + = kiri dari arah A→B). */
const _rs = new V3();
function roadPoint(s, t, off, out = new V3()){
  segPoint(s, t, out);
  if (off){ const side = _rs.crossVectors(s.n, out).normalize(); /* arah maju */ const left = new V3().crossVectors(out, side).normalize(); expmap(out, left, off, out); }
  return out;
}
function roadDir(s, t){ const p = segPoint(s, t); return new V3().crossVectors(s.n, p).normalize(); }

/* ---------- Pola trotoar ---------- */
function tileColor(pattern, i, j, nAcross){
  switch (pattern){
    case 'braga': {   // batu andesit halus: variasi lembut per ubin, pita krem tiap ~5,6 m, tepi gelap
      if (j === 0) return 0x6e6a6b;
      if (i % 8 === 0) return 0xb6a88f;
      const v = ((i * 73 + j * 151) % 7) - 3;
      return ((0x96 + v) << 16) | ((0x92 + v) << 8) | (0x8c + v);
    }
    case 'main': return j === 0 ? 0xa66a55 : ((i + j) % 2 ? 0xb8b3ab : 0xaca79f);
    case 'city': return (i % 6 === 0) ? 0x9d8f80 : ((i + j) % 2 ? 0xbcb5aa : 0xb2ab9f);
    case 'concrete': return (i % 3 === 0) ? 0xaaa59c : 0xb7b2a9;
    default: return 0xb7b2a9;
  }
}
/** Dinding tipis vertikal di tepi luar permukaan (dua sisi), dari tinggi `top` turun 0,75 m. */
function skirt(ch, A, Bc, off, top, col){
  const a = expmap(A.c, A.left, off), b = expmap(Bc.c, Bc.left, off);
  const a1 = onGround(a, top), b1 = onGround(b, top), a0 = onGround(a, top - 0.75), b0 = onGround(b, top - 0.75);
  const n = new V3().copy(a).sub(A.c).normalize(); if (off < 0) n.negate();
  const cc = rgb(col), buf = ch.surf;
  for (const [p, q, r] of [[a0, b0, b1], [a0, b1, a1], [b1, b0, a0], [a1, b1, a0]]) for (const v of [p, q, r]) buf.push(v.x, v.y, v.z, n.x, n.y, n.z, cc[0], cc[1], cc[2]);
}
/** Bangun mesh semua jalan (dipanggil setelah semua pad terdaftar). */
function buildRoads(){
  for (const s of ROADS){
    const st = s.st, step = s.style === 'gang' ? 1.6 : s.style === 'braga' ? 0.7 : 1.2, n = Math.max(1, Math.ceil(s.len / step));
    const hwC = st.width / 2;
    let prevC = null;
    for (let k = 0; k <= n; k++){
      const t = k / n, c = segPoint(s, t);
      const fw = new V3().crossVectors(s.n, c).normalize(), left = new V3().crossVectors(c, fw).normalize();
      const L = expmap(c, left, hwC), Rt = expmap(c, left.clone().negate(), hwC);
      const cur = { c, left, L, Rt, t };
      if (prevC){
        const ch = nearestChunk(c);
        const lift = s.style === 'gang' ? 0.16 : 0.14;
        let col = st.asphalt;
        if (st.cobble) col = (k % 2) ? 0x6f6a72 : 0x666169;
        else col = mixHex(st.asphalt, 0x707078, (Math.sin(k * 1.7 + s.len) * 0.5 + 0.5) * 0.12);
        const nS = Math.max(1, Math.ceil(st.width / 2.6));
        for (let j = 0; j < nS; j++){
          const o0 = hwC - st.width * j / nS, o1 = hwC - st.width * (j + 1) / nS;
          surfQuad(ch, onGround(expmap(prevC.c, prevC.left, o0), lift), onGround(expmap(prevC.c, prevC.left, o1), lift), onGround(expmap(c, left, o1), lift), onGround(expmap(c, left, o0), lift), col);
        }
        // tepi luar (gang/jalan setapak tanpa trotoar, atau tepi trotoar): dinding kerb turun ke tanah yang direndahkan
        if (st.sw === 0) for (const sgn of [-1, 1]) skirt(ch, prevC, cur, sgn * hwC, lift, 0x8e877c);
        // marka tengah
        const mid = (prevC.t + t) / 2, midP = segPoint(s, mid);
        const junction = inOtherCarriage(midP, s, 1.5);
        if (!junction && st.center){
          const on = st.center === 'double' || (k % 4) < 2;
          if (on){
            const offs = st.center === 'double' ? [-0.18, 0.18] : [0];
            for (const o of offs){
              const a0 = onGround(expmap(prevC.c, prevC.left, o + 0.07), lift + 0.02), a1 = onGround(expmap(prevC.c, prevC.left, o - 0.07), lift + 0.02);
              const b1 = onGround(expmap(c, left, o - 0.07), lift + 0.02), b0 = onGround(expmap(c, left, o + 0.07), lift + 0.02);
              surfQuad(ch, a0, a1, b1, b0, PAL.marking);
            }
          }
        }
        if (!junction && st.edge) for (const sgn of [-1, 1]){
          const o = sgn * (hwC - 0.35);
          surfQuad(ch, onGround(expmap(prevC.c, prevC.left, o + 0.06), lift + 0.02), onGround(expmap(prevC.c, prevC.left, o - 0.06), lift + 0.02), onGround(expmap(c, left, o - 0.06), lift + 0.02), onGround(expmap(c, left, o + 0.06), lift + 0.02), PAL.marking);
        }
        // trotoar + kerb (dipotong di persimpangan)
        if (st.sw > 0) for (const sgn of [-1, 1]){
          const inner = sgn * hwC, outer = sgn * (hwC + st.sw);
          const testP = expmap(c, left, sgn * (hwC + st.sw * 0.5));
          if (inOtherCarriage(testP, s, 0.2) || inOtherCarriage(expmap(prevC.c, prevC.left, sgn * (hwC + st.sw * 0.5)), s, 0.2)) continue;
          const nA = Math.max(2, Math.round(st.sw / (s.style === 'braga' ? 0.7 : 1.0)));
          for (let j = 0; j < nA; j++){
            const o0 = inner + (outer - inner) * j / nA, o1 = inner + (outer - inner) * (j + 1) / nA;
            const hl = 0.24;
            const q0 = onGround(expmap(prevC.c, prevC.left, o0), hl), q1 = onGround(expmap(prevC.c, prevC.left, o1), hl);
            const q2 = onGround(expmap(c, left, o1), hl), q3 = onGround(expmap(c, left, o0), hl);
            surfQuad(ch, q0, q1, q2, q3, tileColor(st.pattern, k, sgn > 0 ? j : nA - 1 - j, nA));
          }
          if (!inOtherCarriage(expmap(c, left, sgn * (hwC + st.sw + 0.6)), s, 0.2)) skirt(ch, prevC, cur, outer, 0.24, s.style === 'braga' ? 0x5f5b5e : 0x8a857d);
          // kerb: dinding kecil di tepi badan jalan
          const kc = s.style === 'braga' ? ((k % 2) ? 0x2f2d33 : 0xeeeae2) : PAL.kerb;
          const e0 = onGround(expmap(prevC.c, prevC.left, inner), 0.1), e1 = onGround(expmap(c, left, inner), 0.1);
          const f0 = onGround(expmap(prevC.c, prevC.left, inner + sgn * 0.02), 0.25), f1 = onGround(expmap(c, left, inner + sgn * 0.02), 0.25);
          surfQuad(ch, e0, e1, f1, f0, kc);
        }
        if (st.gutter) for (const sgn of [-1, 1]){
          const o = sgn * (hwC - 0.15);
          surfQuad(ch, onGround(expmap(prevC.c, prevC.left, o + 0.12), lift + 0.01), onGround(expmap(prevC.c, prevC.left, o - 0.12), lift + 0.01), onGround(expmap(c, left, o - 0.12), lift + 0.01), onGround(expmap(c, left, o + 0.12), lift + 0.01), 0x8e877c);
        }
      }
      prevC = cur;
    }
    // zebra cross di dekat ujung jalan kota & Braga
    if (['braga', 'city', 'avenue', 'ring'].includes(s.style) && s.len > 30) for (const t of [6 / s.len, 1 - 6 / s.len]){
      const c = segPoint(s, t); if (inOtherCarriage(c, s, 0)) continue;
      const fw = new V3().crossVectors(s.n, c).normalize(), left = new V3().crossVectors(c, fw).normalize(), ch = nearestChunk(c);
      for (let o = -hwC + 0.5; o < hwC - 0.3; o += 1.0){
        const a = expmap(expmap(c, left, o), fw, -1.6), b = expmap(expmap(c, left, o + 0.5), fw, -1.6), cc = expmap(expmap(c, left, o + 0.5), fw, 1.6), d = expmap(expmap(c, left, o), fw, 1.6);
        surfQuad(ch, onGround(a, 0.13), onGround(b, 0.13), onGround(cc, 0.13), onGround(d, 0.13), 0xf1eee6);
      }
    }
  }
}
/** Lampu, pohon, perabot di trotoar + jalur pejalan kaki. Dipanggil setelah bangunan ditempatkan (cek okupansi). */
function furnishRoads(){
  for (const s of ROADS){
    const st = s.st; if (!st.sw) continue;
    const hwC = st.width / 2, furnOff = hwC + 0.75;
    // jalur pejalan kaki (bagian tengah trotoar) — potong di persimpangan
    for (const sgn of [-1, 1]){
      const off = sgn * (hwC + st.sw * 0.58);
      let t0 = null;
      const N = Math.ceil(s.len / 2);
      for (let k = 0; k <= N; k++){
        const t = k / N, p = roadPoint(s, t, off), bad = inOtherCarriage(p, s, 1.2);
        if (!bad && t0 === null) t0 = t;
        if ((bad || k === N) && t0 !== null){ const t1 = bad ? (k - 1) / N : t; if ((t1 - t0) * s.len > 12) LANES.push({ seg: s, off, t0, t1 }); t0 = null; }
      }
    }
    if (s.opts.noFurniture) continue;
    // lampu
    if (st.lamps){
      for (let x = st.lampStep / 2, i = 0; x < s.len; x += st.lampStep, i++){
        const sides = st.lamps === 'braga' ? [-1, 1] : [i % 2 ? 1 : -1];
        for (const sgn of sides){
          const t = x / s.len, p = roadPoint(s, t, sgn * furnOff);
          if (inOtherCarriage(p, s, 2.5) || !colFree(p, 0.5)) continue;
          const fw = roadDir(s, t), facing = fw.clone().applyAxisAngle(p, sgn > 0 ? -Math.PI / 2 : Math.PI / 2);   // lengan lampu menghadap ke jalan
          B.begin(p, facing, groundH(p) + 0.24);
          if (st.lamps === 'braga') lampBraga(); else lampStreet(1.8);
          addColCircle(p, 0.25, { h: 4 });
        }
      }
    }
    // pohon di lubang pohon (bukan di jalur pejalan kaki)
    if (st.trees){
      for (let x = st.treeStep * 0.75, i = 0; x < s.len; x += st.treeStep, i++){
        for (const sgn of [-1, 1]){
          const t = x / s.len, p = roadPoint(s, t, sgn * furnOff);
          if (inOtherCarriage(p, s, 3) || !colFree(p, 1.2)) continue;
          const ch = nearestChunk(p), fw = roadDir(s, t);
          const a = onGround(expmap(expmap(p, fw, -0.6), new V3().crossVectors(p, fw), -0.6), 0.26), b = onGround(expmap(expmap(p, fw, 0.6), new V3().crossVectors(p, fw), -0.6), 0.26);
          const c = onGround(expmap(expmap(p, fw, 0.6), new V3().crossVectors(p, fw), 0.6), 0.26), d = onGround(expmap(expmap(p, fw, -0.6), new V3().crossVectors(p, fw), 0.6), 0.26);
          surfQuad(ch, a, b, c, d, 0x6f5a46);
          plantTree(p, st.trees === 'rain' && chance(0.3) ? 'flame' : st.trees, rr(0.85, 1.05), { occ: false });
        }
      }
    }
  }
}
function colFree(d, r){ let free = true; colHash.query(d, r + 2, (o) => {
  if (o.kind === 'circle'){ if (arcDist(o.up, d) < o.r + r){ free = false; return true; } }
  else { const [x, y] = obbLocal(o, d); if (Math.abs(x) < o.hw + r && Math.abs(y) < o.hd + r){ free = false; return true; } }
}); return free; }

/* =====================================================================
   06. KOMPOSISI DUNIA
   Peta kasar (lintang, bujur):
   - Jalan lingkar khatulistiwa: Jl. Asia Afrika (bujur −40..40), Jl. Raya Pos, dan Jl. Dipatiukur (aset UNIKOM, 49..131)
   - Kota (Braga, Naripan, Perintis Kemerdekaan, Banceuy, Sunda) di utara Asia Afrika, bujur 0
   - Gasibu & Gedung Sate (lintang 52), Jl. Siliwangi melingkar di lintang 75
   - Dago (bujur 140) & Setiabudhi–Lembang (bujur 200) naik ke utara
   - Selatan: Jl. Pungkur (−14), rel kereta (−30), Jl. Soekarno-Hatta (−58), stasiun (bujur 300)
   ===================================================================== */
const P = (F, e, n, yaw = 0) => ({ dir: F.at(e, n), fwd: F.fwd(e, n, yaw) });
const PL = (lat, lon, yaw = 0) => { const d = ll(lat, lon); return { dir: d, fwd: forwardAt(d, yaw) }; };
const latPts = (lat, lon0, lon1, step = 5) => { const a = [], n = Math.max(1, Math.ceil(Math.abs(lon1 - lon0) / step)); for (let i = 0; i <= n; i++) a.push(ll(lat, lon0 + (lon1 - lon0) * i / n)); return a; };
const lonPts = (lon, lat0, lat1, step = 4) => { const a = [], n = Math.max(1, Math.ceil(Math.abs(lat1 - lat0) / step)); for (let i = 0; i <= n; i++) a.push(ll(lat0 + (lat1 - lat0) * i / n, lon)); return a; };
const onLat = (lat, d) => ll(lat, lonOf(d));
const m2deg = (m) => m / R * 180 / Math.PI;

const KF = makeFrame(13, 0);          // Kota / Braga
const GF = makeFrame(52, 0);          // Gasibu & Gedung Sate
const UF = makeFrame(0, 90);          // aset UNIKOM (e = x + 62.5, n = y + 42.5)
const DF = makeFrame(28, 140);        // Dago
const LF = makeFrame(38, 212);        // Lembang
const nRing = -13 * Math.PI / 180 * R;
const ASSET = { x0: -62.5, y0: -42.5, eMin: -142.5, eMax: 142.5, nMin: -38.5, nMax: 67.5 };
const ASSET_W = UF.at(ASSET.eMin, 0), ASSET_E = UF.at(ASSET.eMax, 0);
const NORTH_LAT = 75, SOUTH_LAT = -58, PUNGKUR_LAT = -14, RAIL_LAT = -30, STATION_LON = 300;

/* ---------- 1. Relief & zona rata ---------- */
addHill(ll(35, 140), 16, 60);          // bukit Dago
addHill(ll(40, 214), 12, 75);          // dataran tinggi Lembang
addHill(ll(52, 226), 9, 30);           // bukit observatorium
addHill(ll(83, 30), 20, 55);           // gunung di utara
addHill(ll(62, 178), 7, 40);           // lereng kebun teh
addHill(ll(-45, 82), 8, 40); addHill(ll(-42, 252), 9, 45); addHill(ll(-72, 178), 7, 50); addHill(ll(-20, 170), 5, 35);
const flatZone = (dir, fwd, hw, hd, margin, h) => addZonePad(makeOBB(dir, fwd, hw, hd), h ?? H0(dir), margin);
{
  const hK = H0(KF.at(0, 10));
  flatZone(KF.at(0, 12), KF.fwd(0, 12), 88, 66, 26, hK);
  flatZone(GF.at(0, 14), GF.fwd(0, 14), 74, 62, 22);   // Gasibu + Gedung Sate skala nyata (±104 m)
  flatZone(ll(-26, STATION_LON), forwardAt(ll(-26, STATION_LON), 0), 34, 22, 15);
  flatZone(ll(-10, -19), forwardAt(ll(-10, -19), 0), 34, 28, 14, hK);
  // aset kampus: dipotong 6 kotak agar akurat di permukaan bola
  for (let i = 0; i < 6; i++){
    const e = ASSET.eMin + (i + 0.5) * (ASSET.eMax - ASSET.eMin) / 6, n = (ASSET.nMin + ASSET.nMax) / 2;
    addZonePad(makeOBB(UF.at(e, n), UF.fwd(e, n), (ASSET.eMax - ASSET.eMin) / 12 + 0.5, (ASSET.nMax - ASSET.nMin) / 2), -0.25, 12);
  }
  addZonePad(makeOBB(UF.at(62.5, 26.5), UF.fwd(62.5, 26.5), 26.5, 15.5), -4.6, 0.6);     // basement parkir
}

/* ---------- 2. Jalan ---------- */
addRoad(latPts(0, -40, 40, 4), 'ring', { name: 'Jl. Asia Afrika' });
addRoad(latPts(0, 40, lonOf(ASSET_W), 4), 'ring', { name: 'Jl. Raya Pos' });
addRoad(latPts(0, lonOf(ASSET_E), 320, 5), 'ring', { name: 'Jl. Raya Pos' });
const ringLon = (F, e, n) => ll(0, lonOf(F.at(e, n)));
const BRAGA = addRoad([ringLon(KF, 0, nRing), KF.at(0, 70)], 'braga', { name: 'Jl. Braga' });
addRoad([KF.at(-72, 12), KF.at(72, 12)], 'city', { name: 'Jl. Naripan' });
addRoad([KF.at(-72, 70), KF.at(72, 70)], 'city', { name: 'Jl. Perintis Kemerdekaan' });
addRoad([ringLon(KF, -72, nRing), KF.at(-72, 70)], 'city', { name: 'Jl. Banceuy' });
addRoad([ringLon(KF, 72, nRing), KF.at(72, 70)], 'city', { name: 'Jl. Sunda' });
addRoad([KF.at(0, 70), GF.at(0, -48)], 'avenue', { name: 'Jl. Cilaki' });
addRoad([GF.at(-30, -48), GF.at(30, -48)], 'city', { name: 'Jl. Gasibu' });
addRoad([GF.at(-30, -48), GF.at(-30, 22)], 'city', { name: 'Jl. Sentot Alibasyah' });
addRoad([GF.at(30, -48), GF.at(30, 22)], 'city', { name: 'Jl. Surapati' });
addRoad([GF.at(-74, 22), GF.at(74, 22)], 'avenue', { name: 'Jl. Diponegoro' });
const nNorth = (NORTH_LAT - 52) * Math.PI / 180 * R;
for (const s of [-1, 1]) addRoad([GF.at(74 * s, 22), onLat(NORTH_LAT, GF.at(74 * s, nNorth))], 'avenue', { name: s < 0 ? 'Jl. Sulanjana' : 'Jl. Trunojoyo' });
addRoad(latPts(NORTH_LAT, 0, 360, 12), 'avenue', { name: 'Jl. Siliwangi' });
addRoad(lonPts(140, 0, NORTH_LAT, 3), 'avenue', { name: 'Jl. Ir. H. Juanda (Dago)' });
addRoad(lonPts(200, 0, NORTH_LAT, 3), 'hill', { name: 'Jl. Setiabudhi' });
for (const [lon, name] of [[40, 'Jl. Otista'], [120, 'Jl. Buah Batu'], [215, 'Jl. Kopo'], [330, 'Jl. Pasirkoja']]) addRoad(lonPts(lon, 0, SOUTH_LAT, 3), 'local', { name });
addRoad(latPts(PUNGKUR_LAT, 40, 330, 6), 'local', { name: 'Jl. Pungkur' });
addRoad(lonPts(STATION_LON, 0, PUNGKUR_LAT, 3), 'avenue', { name: 'Jl. Kebon Jati' });
addRoad(latPts(SOUTH_LAT, 0, 360, 8), 'avenue', { name: 'Jl. Soekarno-Hatta' });
// gang tembus bermural dari Braga ke Jl. Sunda & dari Braga ke Banceuy
const GANG_AFFANDI = addRoad([KF.at(4, -7.5), KF.at(68, -7.5)], 'gang', { name: 'Gg. Affandi', mural: true });
addRoad([KF.at(-4, 33.5), KF.at(-68, 33.5)], 'gang', { name: 'Gg. Cikapundung', mural: true });

/* ---------- 3. Kawasan terlarang untuk kampung (taman, kebun, lapangan) ---------- */
const reserve = (dir, fwd, hw, hd, tag = 'reserve') => occOBB(dir, fwd, hw, hd, tag);
for (let i = 0; i < 6; i++){ const e = ASSET.eMin + (i + 0.5) * (ASSET.eMax - ASSET.eMin) / 6, n = (ASSET.nMin + ASSET.nMax) / 2; reserve(UF.at(e, n), UF.fwd(e, n), (ASSET.eMax - ASSET.eMin) / 12 + 1, (ASSET.nMax - ASSET.nMin) / 2 + 1, 'asset'); }
reserve(GF.at(0, -13), GF.fwd(0, -13), 22.5, 26.5);                     // lapangan Gasibu
reserve(GF.at(0, 33), GF.fwd(0, 33), 34, 3.2);                         // plaza Gedung Sate
reserve(ll(-10.5, -19), forwardAt(ll(-10.5, -19), 0), 29, 22);         // alun-alun
reserve(ll(-21.5, STATION_LON), forwardAt(ll(-21.5, STATION_LON), 0), 30, 8);  // plaza stasiun
const RAIL_RES = []; for (let lon = 0; lon < 360; lon += 2) RAIL_RES.push(occCircle(ll(RAIL_LAT, lon), 4.2, 'rail'));
reserve(LF.at(-8, 2), LF.fwd(-8, 2), 18, 14);                          // kebun stroberi
reserve(LF.at(22, 12), LF.fwd(22, 12), 14, 14);                         // padang sapi
reserve(ll(52, 225), forwardAt(ll(52, 225), 0), 16, 14);                // observatorium
const TEA = { dir: ll(63, 176), fwd: forwardAt(ll(63, 176), 90), hw: 34, hd: 20 };
reserve(TEA.dir, TEA.fwd, TEA.hw, TEA.hd);
const SAWAH = [ll(-44, 160), ll(-40, 280), ll(-68, 60)];
for (const d of SAWAH) reserve(d, forwardAt(d, 0), 26, 18);
const PARK = ll(-82, 30); reserve(PARK, forwardAt(PARK, 0), 34, 34);
const FIELD = ll(-22, 165); reserve(FIELD, forwardAt(FIELD, 90), 22, 14);

/* ---------- 4. Bangunan Kota: Braga, Asia Afrika, Naripan ---------- */
const AREAS = [];
const addArea = (name, desc, dir, r) => AREAS.push({ name, desc, dir: dir.clone().normalize(), r });
const FRIEZES = ['WINKEL', 'APOTHEEK', 'BOEKHANDEL', 'BAKKERIJ', 'KLEERMAKER', 'IMPORT', 'HORLOGERIE', 'MODEHUIS', 'CONFISERIE', 'DRUKKERIJ', 'JUWELIER', 'KOFFIEHUIS'];
const CAFES = ['Kopi Braga', 'Roti Kenangan', 'Es Krim Baheula', 'Toko Lukisan', 'Kedai Senja', 'Teh Hangat'];
bldMerdeka(P(KF, -42, -21, 180));
{
  let fi = 0, ci = 0;
  const slots = { west: [[-28.2, 12.4], [-15.7, 12.4], [-3.2, 12.4], [26.3, 12.4], [43.8, 12.4], [56.0, 11]], east: [[-28.2, 12.4], [-15.8, 12.4], [-0.9, 9], [26.3, 12.4], [38.8, 12.4], [51.3, 12.4]] };
  // gap Gg. Cikapundung di sisi barat utara (n=33.5): slot 26.3 (20.1..32.5) & 43.8 (37.6..50) → celah ±2.5 di 33.5... sesuaikan
  slots.west[3] = [25.7, 11]; slots.west[4] = [42.0, 11]; slots.west[5] = [54.3, 11];
  for (const side of ['west', 'east']){
    const sg = side === 'west' ? -1 : 1;
    slots[side].forEach(([n, w], i) => {
      const e = sg * (10.6 + 6.2), yaw = sg < 0 ? 90 : -90, Pp = P(KF, e, n, yaw);
      const corner = i === 0 || i === 3;
      if ((i + (sg > 0 ? 1 : 0)) % 3 === 1) bldDeco(Pp, { w, d: 12, h: rr(9.5, 11.5), color: pick([0xe3ece6, 0xeee6d6, 0xe8e0ee, 0xdfe8ee, 0xf2e6d8]), accent: pick([0x5f8f86, 0x7d6aa8, 0xb36a5e, 0x5f7f9a]), sign: CAFES[ci++ % CAFES.length], round: i === 2 });
      else bldIndies(Pp, { w, d: 12, frieze: FRIEZES[fi++ % FRIEZES.length], turret: corner ? (sg < 0 ? 1 : -1) : 0, arcade: i % 3 === 2, arches: chance(0.5), shutters: chance(0.4) ? 0x5f8f7a : null, wall: pick([PAL.white, PAL.ivory, 0xf2efe6]) });
    });
  }
}
addArea('Jalan Braga', 'Pertokoan Hindia Belanda · trotoar batu andesit', KF.at(0, 10), 40);
// lukisan-lukisan dipajang di trotoar Braga (ciri khas Braga)
for (let n = -30; n < 60; n += 7.5){
  if (Math.abs(n - 12) < 10 || Math.abs(n + 7.5) < 3) continue;
  for (const sg of [-1, 1]){
    if (chance(0.45)) continue;
    const e = sg * (4 + 6.2 - 0.7), Pp = P(KF, e, n, sg < 0 ? 90 : -90);
    B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir) + 0.24);
    for (let k = 0; k < 3; k++){
      const x = (k - 1) * 1.1;
      B.box(0.05, 1.5, 0.05, 0x7a5a3e, x, 0.75, 0.05, 0, -0.2);
      B.box(0.9, 0.7, 0.04, 0x5a4636, x, 1.1, -0.12, 0, -0.2);
      const cols = [0xe8945a, 0x5fa3c4, 0xd8c46a, 0x7bbf8a, 0xc46a8a, 0x3f5f8a];
      for (let q = 0; q < 4; q++) B.box(rr(0.2, 0.4), rr(0.15, 0.3), 0.02, pick(cols), x + rr(-0.25, 0.25), 1.1 + rr(-0.2, 0.2), -0.15, 0, -0.2);
    }
    addColOBB(Pp.dir, Pp.fwd, 1.7, 0.35, { h: 1.5 });
  }
}
// kafe trotoar Braga: meja bulat & payung di sisi bangunan
for (const [n, sg] of [[-21, 1], [-12, -1], [30, 1], [46, -1], [-25, -1], [48, 1]]){
  const e = sg * (4 + 6.2 - 1.3), Pp = P(KF, e, n, sg < 0 ? 90 : -90);
  B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir) + 0.24);
  for (const x of [-1.6, 1.6]){
    B.cyl(0.45, 0.45, 0.05, 12, 0xf4f1ea, x, 0.78, 0); B.cyl(0.05, 0.05, 0.78, 6, 0x333338, x, 0.39, 0);
    B.cyl(0.035, 0.035, 2.4, 5, 0x333338, x, 1.2, 0); B.cone(1.35, 0.45, 12, pick([0x3f6e5c, 0xb36a5e, 0xeee2c4]), x, 2.55, 0);
    for (const s of [-1, 1]) B.box(0.42, 0.06, 0.42, 0x9c6b48, x + s * 0.75, 0.46, 0);
  }
  addColOBB(Pp.dir, Pp.fwd, 2.6, 1.0, { h: 1.2 });
}
// Asia Afrika sisi selatan
{
  const latS = (d) => -(10.9 + d / 2 + 0.6) / R * 180 / Math.PI;
  bldStreamline(PL(latS(16), 14, 0), 'HOTEL HOMANN');
  bldDeco(PL(latS(14), 31, 0), { w: 22, d: 14, h: 14, color: 0xeef2ee, accent: 0x5f7f9a, sign: 'HOTEL PREANGER', signStyle: 'hotel', round: true });
  bldIndies(PL(latS(12), -34, 0), { w: 16, d: 12, frieze: 'HANDELSHUIS', turret: -1 });
  B.begin(ll(-2.7, 3), forwardAt(ll(-2.7, 3), 0), groundH(ll(-2.7, 3)) + 0.24);
  B.box(1.6, 0.5, 1.6, PAL.stone, 0, 0.25, 0); B.push(0, 0, 0, Math.PI / 4); B.emit(T.cyl(0.45, 0.65, 4), B._m(0, 1.85, 0, 1, 2.7, 1), 0xf4f1ea); B.pop();
  B.push(0, 0, 0, Math.PI / 4); B.emit(T.cyl(0, 0.5, 4), B._m(0, 3.45, 0, 1, 0.5, 1), PAL.gold); B.pop();
  B.sign('KM 0 BANDUNG', 1.2, 0.36, 'km', 0, 1.4, -0.52);
  addColCircle(ll(-2.7, 3), 0.9, { h: 3 });
  addArea('Jalan Asia Afrika', 'Jalan Raya Pos · Titik Nol Bandung', ll(-2, 4), 30);
}
// alun-alun: rumput sintetis, beringin kembar, bangku
{
  const c = ll(-10.5, -19), F = makeFrame(-10.5, -19);
  const ch = nearestChunk(c);
  const quadFlat = (e0, n0, e1, n1, col, lift) => surfQuad(ch, onGround(F.at(e0, n0), lift), onGround(F.at(e1, n0), lift), onGround(F.at(e1, n1), lift), onGround(F.at(e0, n1), lift), col);
  for (let e = -28; e < 28; e += 4) for (let n = -21; n < 21; n += 4) quadFlat(e, n, e + 4, n + 4, ((e + n) / 4) % 2 ? 0xb9b2a6 : 0xb1aa9e, 0.08);
  for (let e = -22; e < 22; e += 2) for (let n = -16; n < 16; n += 2) quadFlat(e, n, e + 2, n + 2, ((e + n) / 2) % 2 ? 0x6faa5c : 0x67a256, 0.12);
  for (const e of [-10, 10]){ const d = F.at(e, 0); B.begin(d, forwardAt(d, rr(0, 360)), groundH(d)); treeRain(1.35, PAL.leafC); addColCircle(d, 0.7, { h: 4 }); }
  for (const [e, n, yaw] of [[-24, -18, 0], [-12, -18, 0], [12, -18, 0], [24, -18, 0], [-24, 18, 180], [24, 18, 180], [0, 18, 180]]){ const Pp = P(F, e, n, yaw); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir) + 0.1); bench(); addColOBB(Pp.dir, Pp.fwd, 0.95, 0.35, { h: 1 }); }
  for (const [e, n] of [[-27, -20], [27, -20], [-27, 20], [27, 20]]){ const d = F.at(e, n); B.begin(d, forwardAt(d, 0), groundH(d) + 0.1); lampBraga(); addColCircle(d, 0.3, { h: 4 }); }
  { const d = F.at(0, 0); B.begin(d, forwardAt(d, 0), groundH(d) + 0.12); flagPole(14); B.cyl(1.2, 1.4, 0.6, 12, PAL.stone, 0, 0.3, 0); addColCircle(d, 1.3, { h: 2 }); }
  addArea('Alun-alun Bandung', 'Rumput hijau · beringin kembar · tempat ngariung', c, 30);
}
/* ---------- 5. Gasibu & Gedung Sate ---------- */
const SATE = bldGedungSate(P(GF, 0, 50.5, 180));   // muka gedung di n≈42, serambi di n≈36
{
  const ch = nearestChunk(GF.at(0, -13));
  const q = (e0, n0, e1, n1, col, lift) => surfQuad(ch, onGround(GF.at(e0, n0), lift), onGround(GF.at(e1, n0), lift), onGround(GF.at(e1, n1), lift), onGround(GF.at(e0, n1), lift), col);
  for (let e = -22; e < 22; e += 2) for (let n = -40; n < 14; n += 2) {
    const path = Math.abs(e + 1) < 1.5 || Math.abs(n + 13) < 1.5 || Math.abs(Math.abs(e + 1) - 19) < 1.2 || Math.abs(n + 38) < 1.2 || Math.abs(n - 11) < 1.2;
    q(e, n, e + 2, n + 2, path ? (((e + n) / 2) % 2 ? 0xc9c0b0 : 0xbfb6a5) : (((e + n) / 2) % 2 ? 0x76b062 : 0x6ea85b), 0.1);
  }
  for (let e = -34; e < 34; e += 2) for (let n = 30; n < 36; n += 2) q(e, n, e + 2, n + 2, ((e + n) / 2) % 2 ? 0xd5cdbf : 0xcbc3b4, 0.1);
  // taman rumput di kiri-kanan serambi, sepanjang muka gedung
  for (let e = -60; e < 60; e += 4) for (let n = 36; n < 41; n += 2.5){ if (Math.abs(e + 2) < 10) continue; q(e, n, e + 4, n + 2.5, ((e / 4 + n) | 0) % 2 ? 0x74aa5c : 0x6ea456, 0.08); }
  // dinding huruf "GEDUNG SATE" + air mancur
  for (const [x, txt] of [[-27, 'GEDUNG'], [27, 'SATE']]){
    const Pp = P(GF, x, 38.2, 180); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir));
    B.box(13, 1.4, 1.0, 0x9e9890, 0, 0.7, 0); B.box(13.2, 0.15, 1.1, 0x8a847c, 0, 1.45, 0);
    B.sign(txt, signW(txt, 'red', 1.7), 1.7, 'red', 0, 2.4, -0.1);
    addColOBB(Pp.dir, Pp.fwd, 6.5, 0.5, { h: 1.5 });
  }
  for (let x = -14; x <= 14; x += 2.3){ if (Math.abs(x) < 2.5) continue; const d = GF.at(x, 31.6); B.begin(d, forwardAt(d, 0), groundH(d) + 0.1); B.cyl(0.4, 0.45, 0.25, 10, 0x9e9890, 0, 0.12, 0); B.glowOn(); B.cyl(0.05, 0.1, 1.6, 6, 0xcfeaf5, 0, 1.0, 0); B.glowOff(); }
  for (let n = -38; n <= 10; n += 6) for (const e of [-20.5, 18.5]){ const d = GF.at(e, n); plantTree(d, 'palm', rr(0.95, 1.1), { occ: false }); }
  { const d = GF.at(-1, -13); B.begin(d, forwardAt(d, 0), groundH(d) + 0.1); B.cyl(4, 4.3, 0.6, 20, 0x9e9890, 0, 0.3, 0); B.glowOn(); B.cyl(3.6, 3.6, 0.12, 20, 0x8fd0e8, 0, 0.62, 0); B.cyl(0.15, 0.35, 3.2, 8, 0xcfeaf5, 0, 2.0, 0); B.glowOff(); B.cyl(1.2, 1.0, 0.3, 12, 0x9e9890, 0, 1.6, 0); addColCircle(d, 4.3, { h: 1 }); }
  for (const [e, n, yaw] of [[-13, -36, 0], [11, -36, 0], [-13, 9, 180], [11, 9, 180], [-19, -20, 90], [17, -20, -90], [-19, 0, 90], [17, 0, -90]]){ const Pp = P(GF, e, n, yaw); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir) + 0.1); bench(); addColOBB(Pp.dir, Pp.fwd, 0.95, 0.35, { h: 1 }); }
  addArea('Gedung Sate', 'Lapangan Gasibu · enam "tusuk sate" di puncak menara', GF.at(0, 10), 40);
}
/* ---------- 6. Stasiun ---------- */
bldStation(PL(-24.4, STATION_LON, 0));
{
  const F = makeFrame(-18.2, STATION_LON), ch = nearestChunk(F.o);
  for (let e = -24; e < 24; e += 2) for (let n = -6; n < 9; n += 2) surfQuad(ch, onGround(F.at(e, n), 0.1), onGround(F.at(e + 2, n), 0.1), onGround(F.at(e + 2, n + 2), 0.1), onGround(F.at(e, n + 2), 0.1), ((e + n) / 2) % 2 ? 0xc6bfb2 : 0xbcb4a6);
  for (const e of [-18, -10, 10, 18]){ const d = F.at(e, 0); B.begin(d, forwardAt(d, 0), groundH(d) + 0.1); lampBraga(); addColCircle(d, 0.3, { h: 4 }); }
  for (const e of [-22, 22]){ const d = F.at(e, 6); plantTree(d, 'palm', 1.0, { occ: false }); }
  addArea('Stasiun Bandung', 'Kereta uap keliling planet', F.o, 28);
}
/* ---------- 7. Dago ---------- */
{
  const side = (sg, n, d) => P(DF, sg * (9.6 + d / 2 + 0.6), n, sg < 0 ? 90 : -90);
  bldKos(side(-1, -60, 11), { floors: 3, color: 0xf3dfe0, accent: 0xb35d6b, label: 'KOS PUTRI' });
  bldKos(side(1, -48, 11), { floors: 2, color: 0xe3ecd8, accent: 0x4f7d5c, label: 'KOS PUTRA' });
  bldKos(side(-1, -20, 11), { floors: 2, color: 0xf6edc9, accent: 0xc49a4a, label: 'KOS AMAN' });   // kos Kang Dimas
  bldCafe(side(1, -22, 10), { label: 'Kopi Nanjak' });
  bldKos(side(1, 4, 11), { floors: 3, color: 0xeee6f2, accent: 0x7a6aa8 });
  bldCafe(side(-1, 18, 10), { label: 'Kopi Senja', color: 0xf2e4d2, accent: 0xb36a5e });
  bldVilla(side(-1, -40, 14)); bldVilla(side(1, 30, 14)); bldVilla(side(-1, 44, 14)); bldVilla(side(1, 58, 14));
  bldCafe(side(1, 76, 10), { label: 'Dago Thee Huis', color: 0xe9e1cf, accent: 0x3f6e5c });
  // teras lesehan Kang Dimas di depan Kos Aman
  const Pd = P(DF, -9.4, -17.4, 90);
  B.begin(Pd.dir, Pd.fwd, groundH(Pd.dir) + 0.25);
  B.box(2.2, 0.03, 2.0, 0xd9c59a, 0, 0.02, 0.2);
  addArea('Dago', 'Jalan nanjak · kos-kosan · vila tua · kafe', DF.at(0, -10), 60);
}
/* ---------- 8. Lembang ---------- */
const LEMBANG = { pasture: LF.at(22, 12) };
{
  // kebun stroberi
  const F = LF, ch = nearestChunk(F.at(-8, 2));
  for (let e = -24; e < 8; e += 2) for (let n = -10; n < 14; n += 2) surfQuad(ch, onGround(F.at(e, n), 0.06), onGround(F.at(e + 2, n), 0.06), onGround(F.at(e + 2, n + 2), 0.06), onGround(F.at(e, n + 2), 0.06), 0x8a6248);
  for (let n = -8; n <= 12; n += 2.2){
    for (let e = -22; e <= 4; e += 3.4){
      const Pp = P(F, e, n, 90); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir));
      B.box(3.2, 0.35, 1.0, 0x6f4a36, 0, 0.17, 0);
      for (const k of [-1.1, -0.35, 0.4, 1.15]){ B.ico(0.3, 0x4f9a55, k, 0.48, 0, 1, 0.7, 1, 0, true); if (chance(0.8)) B.ico(0.08, 0xe0354a, k + rr(-0.15, 0.15), 0.45, rr(-0.25, 0.25), 1, 1.2, 1, 0, true); if (chance(0.5)) B.ico(0.08, 0xe0354a, k + rr(-0.15, 0.15), 0.42, rr(-0.25, 0.25), 1, 1.2, 1, 0, true); }
    }
    addColOBB(F.at(-9, n), F.fwd(-9, n, 90), 0.5, 14, { h: 0.6 });
  }
  // padang sapi berpagar + kandang
  const pc = LF.at(22, 12), pf = makeFrame(latOf(pc), lonOf(pc));
  for (let i = 0; i < 40; i++){
    const a = i / 40 * Math.PI * 2; if (Math.abs(a - Math.PI * 1.5) < 0.25) continue;
    const d = pf.at(Math.cos(a) * 12, Math.sin(a) * 12);
    B.begin(d, pf.fwd(Math.cos(a) * 12, Math.sin(a) * 12, -a * 180 / Math.PI), groundH(d));
    B.box(0.15, 1.2, 0.15, 0x9c7a55, 0, 0.6, 0); B.box(0.08, 0.1, 1.9, 0xb08a60, 0, 1.0, 0); B.box(0.08, 0.1, 1.9, 0xb08a60, 0, 0.5, 0);
    addColCircle(d, 0.5, { h: 1.2 });
  }
  { const Pp = P(pf, 0, 18, 180); site(Pp, 10, 7, { height: 6 }); B.box(10, 4.4, 7, 0xc77b62, 0, 2.3, 0); B.prism(10.8, 2.8, 7.8, 0x8e4a3c, 0, 4.5, 0); B.box(3, 3.4, 0.1, 0xf4f1ea, 0, 1.9, -3.55); }
  // observatorium berkubah perak di bukit
  for (const [lat, lon, r] of [[52, 224, 5.2], [53.6, 228, 3.2]]){
    const Pp = PL(lat, lon, 200); site(Pp, r * 2.2, r * 2.2, { height: 9 });
    B.cyl(r, r + 0.2, 6, 24, PAL.white, 0, 3, 0); B.cyl(r + 0.35, r + 0.35, 0.4, 24, PAL.cream, 0, 6.1, 0);
    B.hemi(r * 1.02, 0xdbe2ea, 0, 6.2, 0, 1, 20); B.box(0.9, r, 0.3, 0x2f3238, 0, 6.2 + r * 0.45, -r * 0.82, 0, 0.55);
    B.box(1.6, 2.6, 0.1, PAL.door, 0, 1.3, -r - 0.15);
  }
  addArea('Observatorium', 'Kubah peneropong bintang di bukit Lembang', ll(52.5, 225), 18);
  // vila streamline putih di jalan ke Lembang
  { const Pp = PL(22, 205.3, -90); site(Pp, 20, 12, { height: 12 });
    B.box(20, 3.6, 12, PAL.white, 0, 1.9, 0); B.box(15, 3.4, 10, PAL.white, 0, 5.4, 0.5); B.box(9, 3.2, 8, PAL.white, 0, 8.7, 1);
    for (const [w, y, z] of [[18, 2.2, -6.05], [13.5, 5.6, -4.55], [7.8, 8.9, -3.05]]){ B.glowOn(); B.box(w, 1.2, 0.08, 0xffe1b0, 0, y, z); B.glowOff(); }
    for (const [w, y, d, z] of [[20.6, 3.75, 12.6, 0], [15.6, 7.15, 10.6, 0.5], [9.6, 10.35, 8.6, 1]]) B.box(w, 0.3, d, 0xd5e1e8, 0, y, z);
    B.cyl(4.2, 4.2, 3.6, 22, PAL.white, 0, 1.9, -4.8); B.cyl(4.35, 4.35, 0.3, 22, 0xd5e1e8, 0, 3.75, -4.8);
  }
  // warung surabi Teh Euis di tepi Jl. Setiabudhi
  { const Pp = P(LF, -24.5, -12, -90); warung(Pp, 'SURABI TEH EUIS'); B.cyl(0.35, 0.42, 0.5, 10, 0xb56b48, -1, 1.15, -0.9); B.cyl(0.35, 0.42, 0.5, 10, 0xb56b48, 1, 1.15, -0.9); }
  // saung petani
  { const Pp = P(LF, -27, 10, -90); site(Pp, 4, 3.5, { height: 3.5 }); for (const [x, z] of [[-1.8, -1.5], [1.8, -1.5], [-1.8, 1.5], [1.8, 1.5]]) B.box(0.18, 2.6, 0.18, 0x7a5a3e, x, 1.3, z); B.box(4, 0.15, 3.4, 0xb08a60, 0, 0.6, 0); B.prism(4.6, 1.6, 4.2, 0xd9c27a, 0, 2.6, 0); }
  addArea('Lembang', 'Kebun stroberi · sapi perah · kabut tipis', LF.at(0, 0), 55);
}
/* ---------- 9. Kebun teh, sawah, taman danau, lapangan bola ---------- */
{
  const F = makeFrame(latOf(TEA.dir), lonOf(TEA.dir), 90);
  for (let n = -TEA.hd + 2; n <= TEA.hd - 2; n += 2.0){
    for (let e = -TEA.hw + 2; e <= TEA.hw - 2; e += 1.25){
      const Pp = P(F, e + Math.sin(n * 0.3) * 1.5, n, 90); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir));
      B.ico(0.66, (Math.round(e) % 3) ? 0x4f9a55 : 0x5fab5c, 0, 0.42, 0, 1.15, 0.72, 1.15, 0, true, e);
    }
    for (let e = -TEA.hw + 2; e <= TEA.hw - 2; e += 2.6) addColCircle(F.at(e + Math.sin(n * 0.3) * 1.5, n), 0.55, { h: 0.8 });
  }
  BIOMES.push({ dir: TEA.dir, r: 40, color: 0x6c9a5c });
  addArea('Kebun Teh', 'Hamparan teh di lereng utara', TEA.dir, 34);
  // sawah berundak (petak air + pematang)
  SAWAH.forEach((d, si) => {
    const F2 = makeFrame(latOf(d), lonOf(d)), ch = nearestChunk(d);
    for (let e = -24; e < 24; e += 6) for (let n = -16; n < 16; n += 4){
      const green = si === 1 ? 0xb4c46a : 0x7fb56a;
      surfQuad(ch, onGround(F2.at(e + 0.3, n + 0.3), 0.06), onGround(F2.at(e + 5.7, n + 0.3), 0.06), onGround(F2.at(e + 5.7, n + 3.7), 0.06), onGround(F2.at(e + 0.3, n + 3.7), 0.06), (e / 6 + n / 4) % 3 ? green : 0x8fb7a8);
    }
    BIOMES.push({ dir: d, r: 34, color: 0x8a9a62 });
    const Ps = P(F2, 0, 0, 0); B.begin(Ps.dir, Ps.fwd, groundH(Ps.dir));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(0.15, 2.2, 0.15, 0x7a5a3e, x, 1.1, z); B.prism(2.8, 1.2, 2.8, 0xd9c27a, 0, 2.2, 0);
    B.push(8, 0, 6); B.box(0.08, 1.8, 0.08, 0x7a5a3e, 0, 0.9, 0); B.box(1.2, 0.08, 0.08, 0x7a5a3e, 0, 1.4, 0); B.sph(0.22, 0xe8d9b5, 0, 1.9, 0); B.cone(0.4, 0.3, 8, 0xd9c27a, 0, 2.15, 0); B.pop();
    addColCircle(d, 1.6, { h: 2 });
    addArea('Sawah', 'Petak sawah hijau di pinggir kota', d, 26);
  });
  // taman danau di kutub selatan
  { const F2 = makeFrame(latOf(PARK), lonOf(PARK)), ch = nearestChunk(PARK);
    for (let r0 = 0; r0 < 22; r0 += 2) for (let a = 0; a < 32; a++){
      const a0 = a / 32 * Math.PI * 2, a1 = (a + 1) / 32 * Math.PI * 2, r1 = r0 + 2;
      const pt = (r, aa) => onGround(F2.at(Math.cos(aa) * r, Math.sin(aa) * r), 0.15);
      surfQuad(ch, pt(r0, a0), pt(r1, a0), pt(r1, a1), pt(r0, a1), r0 < 18 ? (r0 < 8 ? 0x6fb3cf : 0x7cbcd5) : 0xbfb6a5);
    }
    for (let a = 0; a < 28; a++){ const aa = a / 28 * Math.PI * 2; addColCircle(F2.at(Math.cos(aa) * 18.5, Math.sin(aa) * 18.5), 2.1, { h: 0.5 }); }
    for (let a = 0; a < 10; a++){ const aa = a / 10 * Math.PI * 2 + 0.3, d = F2.at(Math.cos(aa) * 26, Math.sin(aa) * 26); plantTree(d, pick(['frangi', 'flame', 'rain', 'palm']), rr(0.9, 1.2), { occ: false }); }
    addArea('Situ Taman Kota', 'Danau tenang di ujung selatan', PARK, 30);
  }
  // lapangan bola kampung
  { const F2 = makeFrame(latOf(FIELD), lonOf(FIELD), 90), ch = nearestChunk(FIELD);
    for (let e = -20; e < 20; e += 4) for (let n = -12; n < 12; n += 4) surfQuad(ch, onGround(F2.at(e, n), 0.08), onGround(F2.at(e + 4, n), 0.08), onGround(F2.at(e + 4, n + 4), 0.08), onGround(F2.at(e, n + 4), 0.08), ((e + n) / 4) % 2 ? 0x7cb35f : 0x74aa58);
    for (const s of [-1, 1]){ const Pp = P(F2, s * 19, 0, s < 0 ? 90 : -90); B.begin(Pp.dir, Pp.fwd, groundH(Pp.dir) + 0.1); B.box(0.12, 2.2, 0.12, 0xffffff, -2.5, 1.1, 0); B.box(0.12, 2.2, 0.12, 0xffffff, 2.5, 1.1, 0); B.box(5.1, 0.12, 0.12, 0xffffff, 0, 2.2, 0); }
    addArea('Lapangan Bola', 'Tempat anak kampung main bola sore-sore', FIELD, 20);
  }
}

/* =====================================================================
   07. GENERATOR KAMPUNG: gang bercabang, rumah, ruko, warung, pohon pengisi
   ===================================================================== */
const GANG_NAMES = ['Gg. Rahayu', 'Gg. Sukaasih', 'Gg. Mawar', 'Gg. Melati', 'Gg. Kujang', 'Gg. Cempaka', 'Gg. Babakan', 'Gg. Sadang',
  'Gg. H. Umar', 'Gg. Tamim', 'Gg. Kebon Kawung', 'Gg. Kenanga', 'Gg. Sukaresmi', 'Gg. Bojong', 'Gg. Cibadak', 'Gg. Sukajadi', 'Gg. Margahayu',
  'Gg. Pasundan', 'Gg. Lio', 'Gg. Sukamulya', 'Gg. Cigadung', 'Gg. Sekeloa', 'Gg. Tubagus', 'Gg. Bangbayang', 'Gg. Ciumbuleuit', 'Gg. Cisitu'];
const RUKO_NAMES = ['TOKO SINAR', 'FOTOKOPI', 'APOTEK SEHAT', 'BENGKEL MOTOR', 'LAUNDRY KILAT', 'PANGKAS RAMBUT', 'TOKO KUE', 'KONTER PULSA',
  'TOKO BANGUNAN', 'WARUNG NASI', 'MIE KOCOK', 'BAKSO MANG UDIN', 'SURABI', 'TOKO BUKU', 'PERCETAKAN', 'TOKO KAIN', 'ROTI BAKAR', 'BATAGOR', 'SEBLAK', 'CILOK GOANG'];
const WARUNG_NAMES = ['WARUNG BU IMAS', 'WARKOP', 'WARUNG KOPI', 'WARUNG MANG OJO', 'LOTEK', 'GORENGAN', 'NASI KUNING', 'ES CENDOL'];
let HOUSES = 0;
const HOUSE_CAP = isMobile ? 1000 : 1700;
const freeCircle = (d, r) => occFree(d, forwardAt(d, 0), r, r, 0);
/** Ruko 2–3 lantai dengan rolling door & papan nama. */
function bldRuko(Pp, o = {}){
  const w = o.w ?? rr(5, 7), d = o.d ?? rr(10, 13), floors = o.floors ?? pick([2, 2, 3]), fh = 3.4, H = floors * fh, c = o.color ?? pick(WALLS), a = pick(ACCENTS);
  site(Pp, w, d, { height: H + 1, margin: 3 }); B.tag = 'ruko';
  B.box(w + 0.2, 1.6, d + 0.2, 0xa9a39b, 0, -0.6, 0);
  B.box(w, H, d, c, 0, H / 2 + 0.2, 0);
  for (let i = 0; i < 9; i++) B.box(w * 0.86, 0.3, 0.08, i % 2 ? 0xa5aab0 : 0x959aa0, 0, 0.35 + i * 0.32, -d / 2 - 0.04);
  B.glowOn(); B.box(w * 0.86, 0.5, 0.06, chance(0.5) ? 0xffe1b0 : 0x6c7890, 0, 3.2, -d / 2 - 0.04); B.glowOff();
  const lbl = o.label ?? pick(RUKO_NAMES);
  B.box(w * 0.95, 0.9, 0.15, a, 0, fh + 0.1, -d / 2 - 0.1);
  B.sign(lbl, Math.min(w * 0.9, signW(lbl, 'shop', 0.7)), 0.7, 'shop', 0, fh + 0.1, -d / 2 - 0.2);
  for (let f = 1; f < floors; f++){ windowAt(-w * 0.22, f * fh + 1.9, -d / 2, w * 0.3, 1.5, 0xeeeae2, { lit: 0.55 }); windowAt(w * 0.22, f * fh + 1.9, -d / 2, w * 0.3, 1.5, 0xeeeae2, { lit: 0.55 }); }
  B.box(w + 0.3, 0.35, d + 0.3, a, 0, H + 0.3, 0);
  if (chance(0.5)){ B.push(0, 3.0, -d / 2 - 0.9, 0, -0.2); B.box(w, 0.06, 1.8, pick([0x3f7fb0, 0xc8704f, 0x5f9f6a, 0xe0b04a])); B.pop(); }
  if (chance(0.4)){ B.push(w * 0.25, 0, -d / 2 - 1.2, Math.PI / 2); motorParked(pick([0xc4423c, 0x2f4e8a, 0x222226])); B.pop(); }
}
/** Tiang bambu + untaian bendera/lampu melintang gang (meriah). */
function gangFestive(s, t, flags){
  const c = segPoint(s, t), fw = roadDir(s, t);
  B.begin(c, fw, groundH(c) + 0.12); B.tag = 'festive';
  const hw = s.st.width / 2 - 0.05;
  for (const x of [-hw, hw]) B.cyl(0.05, 0.06, 4.2, 5, 0xc9b27a, x, 2.1, 0);
  if (flags) stringBetween([-hw, 4.0, 0], [hw, 4.0, 0], 0.4, 'flags', [0xd8443c, 0xf4f1ea]);
  else stringBetween([-hw, 4.0, 0], [hw, 4.0, 0], 0.45, 'lights', [0xffd27a, 0xff8f6b, 0x8fd0ff, 0xb8f08a]);
}
/** Tumbuhkan gang dari titik awal ke arah t; berhenti jika terhalang atau terlalu curam. */
function growGang(start, tdir, maxLen){
  const step = 2.5; let p = start.clone(), t = tdir.clone(), len = 0;
  while (len < maxLen){
    const q = expmap(p, t, step);
    if (!freeCircle(q, 2.0)) break;
    if (Math.abs(H2(q) - H2(p)) > 1.4) break;
    t = projT(t.clone(), q).normalize(); p = q; len += step;
  }
  return { end: p, len };
}
/** Arah hadap ke jalan dari sisi sg. */
function towardRoad(s, t, sg, at){ const p = segPoint(s, t), fw = roadDir(s, t), left = new V3().crossVectors(p, fw).normalize(); return projT(left.multiplyScalar(-sg), at).normalize(); }
/** Deretkan rumah sepanjang segmen jalan/gang di sisi sg. kind: 'gang' | 'road' | 'colonial' */
function lineHouses(s, sg, kind, x0 = 2, x1 = null){
  const L = x1 ?? s.len - 2, edge = s.st.width / 2 + s.st.sw + (s.style === 'gang' ? 0.15 : 0.6) + 0.35;   // tepat di luar zona okupansi jalan
  let x = x0;
  while (x < L && HOUSES < HOUSE_CAP){
    const w = kind === 'colonial' ? rr(11, 15) : kind === 'road' ? rr(5.5, 8) : rr(4.6, 6.6);
    const d = kind === 'colonial' ? 12 : kind === 'road' ? rr(8, 11) : rr(5.2, 7.2);
    if (x + w > L) break;
    const t = (x + w / 2) / s.len, dir = roadPoint(s, t, sg * (edge + d / 2)), fwd = towardRoad(s, t, sg, dir);
    if (occFree(dir, fwd, w / 2, d / 2, 0.15) && Math.abs(H2(dir) - H2(roadPoint(s, t, sg * edge))) < 1.6){
      const Pp = { dir, fwd };
      if (kind === 'colonial') (chance(0.6) ? bldIndies(Pp, { w, d, frieze: pick(FRIEZES), wall: pick([PAL.white, PAL.ivory, 0xf2efe6, 0xeee2c4]), turret: chance(0.15) ? 1 : 0, arcade: chance(0.25) }) : bldDeco(Pp, { w, d, h: rr(9, 11), color: pick([0xe3ece6, 0xeee6d6, 0xe8e0ee, 0xdfe8ee]), accent: pick(ACCENTS) }));
      else if (kind === 'road' && chance(0.45)) bldRuko(Pp, { w, d });
      else if (kind === 'road' && chance(0.12)) warung(Pp, pick(WARUNG_NAMES));
      else {
        houseKampung(Pp, { w, d, mural: s.opts.mural });
        if (chance(0.2)){ B.push(-w / 2 + 0.3, 0, -d / 2 - 1.6); flagPole(5); B.pop(); }
      }
      HOUSES++;
      x += w + (kind === 'gang' ? rr(0.15, 0.8) : rr(0.4, 1.6));
    } else x += 1.2;
  }
}
/** Generator utama. */
function generateKampung(){
  const roots = ROADS.filter((s) => ['ring', 'city', 'avenue', 'local', 'hill'].includes(s.style));
  const nearKota = (d) => arcDist(d, KF.at(0, 10)) < 105;
  const gangs = [];
  let gi = 0; const ST = window.__gangStats = { tries: 0, start: 0, short: 0, ok: 0 };
  // 1. gang utama dari jalan (dihitung sepanjang jalan utuh, bukan per potongan)
  const byRoad = new Map();
  for (const s of roots){ if (!byRoad.has(s.road)) byRoad.set(s.road, []); byRoad.get(s.road).push(s); }
  for (const segs of byRoad.values()){
    let next = { '-1': rr(12, 24), '1': rr(20, 34) }, cum = 0;
    for (const s of segs){
      const st = s.st, hwAll = st.width / 2 + st.sw;
      for (const sg of [-1, 1]){
        while (next[sg] < cum + s.len){
          const x = next[sg] - cum; next[sg] += rr(22, 34);
          if (x < 4 || x > s.len - 4) continue;
          ST.tries++;
          const t = x / s.len, start = roadPoint(s, t, sg * (hwAll + 2.6));
          if (inOtherCarriage(start, s, 4) || !freeCircle(start, 1.4)){ ST.start++; continue; }
          const dirAway = towardRoad(s, t, sg, start).negate();
          const g = growGang(start, dirAway, rr(30, 75));
          if (g.len < 12){ ST.short++; continue; } ST.ok++;
          const name = GANG_NAMES[gi++ % GANG_NAMES.length];
          const from = roadPoint(s, t, sg * (st.width / 2 - 0.3));
          const gs = addRoad([from, g.end], 'gang', { name, mural: chance(0.3) });
          if (!gs.length) continue;
          gangs.push(gs[0]);
          gapura({ dir: roadPoint(s, t, sg * (hwAll + 1.0)), fwd: dirAway.clone().negate() }, name, 2.4);
        }
      }
      cum += s.len;
    }
  }
  // 2. cabang gang, bercabang lagi (kedalaman 2) supaya lahan di belakang terisi
  const branches = [], queue = gangs.map((g) => ({ g, depth: 1 }));
  while (queue.length){
    const { g, depth } = queue.shift();
    for (let x = rr(8, 12); x < g.len - 6; x += rr(13, 18)){
      if (chance(depth === 1 ? 0.15 : 0.35)) continue;
      const sg = chance(0.5) ? 1 : -1;
      const t = x / g.len, start = roadPoint(g, t, sg * 2.8), dirAway = towardRoad(g, t, sg, start).negate();
      const b = growGang(start, dirAway, rr(12, depth === 1 ? 40 : 26));
      if (b.len < 8) continue;
      const segs = addRoad([roadPoint(g, t, sg * 0.6), b.end], 'gang', { name: g.name, mural: g.opts.mural });
      if (!segs.length) continue;
      branches.push(segs[0]);
      if (depth < 2) queue.push({ g: segs[0], depth: depth + 1 });
    }
  }
  ST.branches = branches.length;
  // 3. bangunan muka jalan dulu (wajah kota), baru rumah-rumah di dalam gang
  for (const s of roots){
    const colonial = nearKota(segPoint(s, 0.5)) && s.style !== 'local';
    for (const sg of [-1, 1]) lineHouses(s, sg, colonial ? 'colonial' : 'road', 4);
  }
  // 4. rumah sepanjang gang
  for (const g of [...gangs, ...branches, ...ROADS.filter((s) => s.style === 'gang' && !gangs.includes(s) && !branches.includes(s))]){
    for (const sg of [-1, 1]) lineHouses(g, sg, 'gang', 3);
    // hiasan meriah
    for (let x = 8; x < g.len - 4; x += rr(9, 14)) if (chance(0.55)) gangFestive(g, x / g.len, chance(0.5));
  }
}
/** Isi sisa lahan dengan pohon, semak, kebun pisang kecil. */
function fillGreens(){
  const N = isMobile ? 6500 : 9000, ga = Math.PI * (3 - Math.sqrt(5));
  let trees = 0; const CAP = isMobile ? 420 : 650;
  for (let i = 0; i < N && trees < CAP; i++){
    const y = 1 - (i + 0.5) / N * 2, r = Math.sqrt(1 - y * y), t = ga * i;
    const d = new V3(Math.cos(t) * r, y, Math.sin(t) * r);
    const j = expmap(d, tangentFrame(d).east, rr(-2.5, 2.5));
    if (!freeCircle(j, 2.4)) continue;
    const lat = latOf(j), h = H2(j);
    let type;
    if (arcDist(j, LF.o) < 70 || lat > 55) type = chance(0.75) ? 'pine' : 'round';
    else if (h > 7) type = pick(['pine', 'round', 'rain']);
    else type = pick(['rain', 'round', 'round', 'flame', 'palm', 'frangi', 'bamboo', 'rain']);
    if (chance(0.22)){ B.begin(j, forwardAt(j, rr(0, 360)), groundH(j)); bush(rr(0.8, 1.3), pick([PAL.leafC, PAL.leafB, 0x5f9a5c]), pick([null, 0xd35b8e, 0xf6c344, 0xffffff])); occCircle(j, 1.0, 'bush'); continue; }
    plantTree(j, type, rr(0.85, 1.3));
    trees++;
  }
}

/* =====================================================================
   08. ASET KAMPUS UNIKOM (Jl. Dipatiukur) — dari dipatiukur.blend milik pengguna
   Data biner (gzip) → ditekuk ke permukaan planet. Jalan di aset menyatu
   dengan jalan lingkar. Bagian > 18 m tetap tegak (menara tidak melebar).
   ===================================================================== */
async function loadAssetBuffer(){
  const [metaRes, binRes] = await Promise.all([fetch(ASSET_URL + 'dipatiukur.meta.json'), fetch(ASSET_URL + 'dipatiukur.bin.gz')])
  if (!metaRes.ok || !binRes.ok) throw new Error('File aset kampus tidak ditemukan di ' + ASSET_URL)
  ASSET_META = await metaRes.json()
  const raw = new Uint8Array(await binRes.arrayBuffer())
  if (raw[0] === 0x1f && raw[1] === 0x8b){
    if (!('DecompressionStream' in window)) throw new Error('Browser tidak mendukung DecompressionStream')
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
    return await new Response(stream).arrayBuffer()
  }
  return raw.buffer
}
const ASSET_GLOW_WARM = [255, 214, 150];
const ASSET_FLOOR = [];   // segitiga lantai/undakan rendah aset (z <= 0.7 m) → permukaan yang bisa diinjak
function buildAsset(buf){
  const meta = ASSET_META;
  const pal = meta.palette.map(([r, g, b, emis, glass]) => ({ c: [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)], emis, glass }));
  const tmpA = new V3(), tmpB = new V3(), tmpC = new V3(), n = new V3(), e1 = new V3(), e2 = new V3();
  const logoTris = { p: [], uv: [] };
  let tris = 0;
  const mapV = (x, y, z, upC, out) => {
    const d = UF.at(x - ASSET.x0, y - ASSET.y0);
    const low = Math.min(z, 18), high = Math.max(0, z - 18);
    return out.copy(d).multiplyScalar(R + low).addScaledVector(upC, high);
  };
  for (const h of meta.recs){
    const nv = h.nv, pos = new Int16Array(buf, h.vo, nv * 3), col = new Uint8Array(buf, h.co, nv);
    const idx = nv < 65536 ? new Uint16Array(buf, h.io, h.nt * 3) : new Uint32Array(buf, h.io, h.nt * 3);
    const uvs = h.k === 2 ? new Uint16Array(buf, h.uo, nv * 2) : null;
    const upC = UF.at(h.cx - ASSET.x0, h.cy - ASSET.y0), ch = nearestChunk(upC);
    // posisi aset (meter) untuk tiap vertex
    const X = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++){ X[i * 3] = pos[i * 3] / 100 + h.cx; X[i * 3 + 1] = pos[i * 3 + 1] / 100 + h.cy; X[i * 3 + 2] = pos[i * 3 + 2] / 100; }
    const emitTri = (a, b, c, ci, uvA, uvB, uvC) => {
      // pecah segitiga besar (di bidang datar) agar ikut melengkung
      const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]), lc = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const mx = Math.max(la, lb, lc);
      if (mx > 5 && !uvA){
        const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
        if (mx === la){ const m = mid(a, b); emitTri(a, m, c, ci); emitTri(m, b, c, ci); }
        else if (mx === lb){ const m = mid(b, c); emitTri(a, b, m, ci); emitTri(a, m, c, ci); }
        else { const m = mid(c, a); emitTri(a, b, m, ci); emitTri(m, b, c, ci); }
        return;
      }
      mapV(a[0], a[1], a[2], upC, tmpA); mapV(b[0], b[1], b[2], upC, tmpB); mapV(c[0], c[1], c[2], upC, tmpC);
      n.crossVectors(e1.subVectors(tmpB, tmpA), e2.subVectors(tmpC, tmpA));
      if (n.lengthSq() < 1e-12) return;
      n.normalize();
      if (uvA){ for (const [p, uv] of [[tmpA, uvA], [tmpB, uvB], [tmpC, uvC]]){ logoTris.p.push(p.x, p.y, p.z); logoTris.uv.push(uv[0], uv[1]); } return; }
      const P = pal[ci], glow = P.emis || P.glass;
      const buf2 = glow ? ch.glow : ch.solid;
      let cc = P.c;
      if (P.glass) cc = [Math.min(255, P.c[0] * 0.6 + ASSET_GLOW_WARM[0] * 0.4), Math.min(255, P.c[1] * 0.6 + ASSET_GLOW_WARM[1] * 0.4), Math.min(255, P.c[2] * 0.6 + ASSET_GLOW_WARM[2] * 0.4)];
      if (P.emis) cc = P.c.map((v) => Math.min(255, v * 1.2 + 30));
      for (const p of [tmpA, tmpB, tmpC]) buf2.push(p.x, p.y, p.z, n.x, n.y, n.z, cc[0], cc[1], cc[2]);
      if (!glow && Math.max(a[2], b[2], c[2]) <= 0.7) ASSET_FLOOR.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z, tmpC.x, tmpC.y, tmpC.z);
      tris++;
    };
    for (let t = 0; t < h.nt; t++){
      const ia = idx[t * 3], ib = idx[t * 3 + 1], ic = idx[t * 3 + 2];
      const a = [X[ia * 3], X[ia * 3 + 1], X[ia * 3 + 2]], b = [X[ib * 3], X[ib * 3 + 1], X[ib * 3 + 2]], c = [X[ic * 3], X[ic * 3 + 1], X[ic * 3 + 2]];
      if (uvs) emitTri(a, b, c, col[ia], [uvs[ia * 2] / 65535, uvs[ia * 2 + 1] / 65535], [uvs[ib * 2] / 65535, uvs[ib * 2 + 1] / 65535], [uvs[ic * 2] / 65535, uvs[ic * 2 + 1] / 65535]);
      else emitTri(a, b, c, col[ia]);
    }
  }
  // logo UNIKOM (tekstur dari aset)
  if (logoTris.p.length){
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(logoTris.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(logoTris.uv, 2));
    g.computeVertexNormals();
    const tex = new THREE.TextureLoader().load(ASSET_URL + 'unikom-logo.png'); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    m.receiveShadow = true; planet.add(m);
  }
  // collider dinding & gedung
  for (const [x0, y0, x1, y1, hh] of meta.boxes){
    const e = (x0 + x1) / 2 - ASSET.x0, nn = (y0 + y1) / 2 - ASSET.y0;
    addColOBB(UF.at(e, nn), UF.fwd(e, nn, 0), Math.max(0.12, (x1 - x0) / 2), Math.max(0.12, (y1 - y0) / 2), { tall: hh > 3.5, h: hh });
  }
  addArea('Kampus UNIKOM', 'Jl. Dipatiukur · Gedung Miracle & Smart Building', UF.at(34, 32), 60);
  addArea('Masjid Baiturrahman', 'Masjid di samping kampus UNIKOM', UF.at(-13, 32), 16);
  addArea('Radio UNIKOM', 'Radio kampus · #SAMBUNGIN', UF.at(-50, 8), 16);
  addArea('Jalan Dipatiukur', 'Jalan kampus yang selalu ramai mahasiswa', UF.at(0, 0), 140);
  window.__assetTris = tris; return tris;
}

/* =====================================================================
   09. PENYELESAIAN DUNIA: terrain, permukaan jalan, perabot, mesh per chunk,
       halo lampu, lampu titik malam hari
   ===================================================================== */
/**
 * Tanah (mesh segitiga ±3 m) diturunkan di bawah jalan & trotoar agar rumput tidak pernah menembus
 * permukaan jalan di lereng/lengkungan. Tepi trotoar diberi dinding kerb luar (lihat 05_roads).
 */
function roadDip(d){
  let k = 0;
  roadHash.query(d, 2, (s) => {
    const sd = segDist(s, d), x = sd.lat - (s.st.width / 2 + s.st.sw);
    const kk = x <= 0.6 ? 1 : x >= 2.8 ? 0 : 1 - (x - 0.6) / 2.2;
    if (kk > k) k = kk;
  });
  return k * 0.9; // dari 0.6 jadi 0.9 agar tidak ada tanah menembus jalan
}
function buildTerrain(){
  const geo = new THREE.IcosahedronGeometry(1, Q.terrainDetail), pos = geo.attributes.position;
  const cache = new Map(), v = new V3(), H = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++){
    v.fromBufferAttribute(pos, i);
    const key = Math.round(v.x * 1e5) + ',' + Math.round(v.y * 1e5) + ',' + Math.round(v.z * 1e5);
    let h = cache.get(key);
    if (h === undefined){ v.normalize(); h = groundH(v) - roadDip(v); cache.set(key, h); }
    H[i] = h;
  }
  for (const c of CHUNKS) c.terrain = new VBuf();
  const a = new V3(), b = new V3(), c3 = new V3(), cen = new V3(), n = new V3(), e1 = new V3(), e2 = new V3(), col = new THREE.Color();
  for (let f = 0; f < pos.count; f += 3){
    a.fromBufferAttribute(pos, f).normalize().multiplyScalar(R + H[f]);
    b.fromBufferAttribute(pos, f + 1).normalize().multiplyScalar(R + H[f + 1]);
    c3.fromBufferAttribute(pos, f + 2).normalize().multiplyScalar(R + H[f + 2]);
    cen.copy(a).add(b).add(c3).normalize();
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c3, a)).normalize();
    terrainColor(cen, (H[f] + H[f + 1] + H[f + 2]) / 3, col);
    col.offsetHSL(0, 0, (Math.sin(f * 12.9898) * 0.5) * 0.03);
    const r = Math.round(col.r * 255), g = Math.round(col.g * 255), bb = Math.round(col.b * 255);
    const buf = nearestChunk(cen).terrain;
    for (const p of [a, b, c3]) buf.push(p.x, p.y, p.z, n.x, n.y, n.z, r, g, bb);
  }
  geo.dispose();
}
let LAMP_POINTS = null;
const POOL_LIGHTS = [];
/* =====================================================================
   PERMUKAAN INJAK: tinggi kaki diambil dari segitiga yang BENAR-BENAR dirender
   (terrain, aspal/trotoar/ubin 'surf', lantai rendah aset), bukan dari fungsi groundH.
   Segitiga menghadap atas diindeks di grid 3D 6 m; query = sinar radial dari pusat planet.
   ===================================================================== */
const WALK = { cell: 4, map: new Map(), src: [], Q: 4194304, STEP: 1.3 };
const wkKey = (ix, iy, iz) => ((ix + 512) << 20) | ((iy + 512) << 10) | (iz + 512);
/**
 * Indeks segitiga menghadap atas. PENTING: setiap segitiga dimasukkan ke SEMUA sel yang
 * disentuh bounding-box-nya (bukan hanya sel titik beratnya), sehingga segitiga besar
 * (lantai, plaza, jalan panjang) tidak pernah terlewat saat dicari dari bawah kaki.
 */
function indexWalk(){
  const { cell, map, src, Q } = WALK;
  WALK.tris = 0;
  for (let si = 0; si < src.length; si++){
    const a = src[si], nt = Math.floor(a.length / 9);
    for (let t = 0; t < nt; t++){
      const o = t * 9, ax = a[o], ay = a[o + 1], az = a[o + 2], bx = a[o + 3], by = a[o + 4], bz = a[o + 5], cx2 = a[o + 6], cy2 = a[o + 7], cz2 = a[o + 8];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx2 - ax, e2y = cy2 - ay, e2z = cz2 - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const cx = (ax + bx + cx2) / 3, cy = (ay + by + cy2) / 3, cz = (az + bz + cz2) / 3;
      const nl = Math.hypot(nx, ny, nz), cl = Math.hypot(cx, cy, cz);
      if (nl < 1e-9 || Math.abs(nx * cx + ny * cy + nz * cz) < 0.55 * nl * cl) continue;   // buang dinding/kerb tegak
      const x0 = Math.floor(Math.min(ax, bx, cx2) / cell), x1 = Math.floor(Math.max(ax, bx, cx2) / cell);
      const y0 = Math.floor(Math.min(ay, by, cy2) / cell), y1 = Math.floor(Math.max(ay, by, cy2) / cell);
      const z0 = Math.floor(Math.min(az, bz, cz2) / cell), z1 = Math.floor(Math.max(az, bz, cz2) / cell);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 6000) continue;                  // segitiga raksasa abnormal
      const id = si * Q + t;
      for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++){
        const k = wkKey(ix, iy, iz);
        let l = map.get(k); if (!l){ l = []; map.set(k, l); }
        l.push(id);
      }
      WALK.tris++;
    }
  }
}
const _wkKeys = [];
/**
 * Tinggi (m di atas R) permukaan terlihat di arah d (satuan, koordinat lokal planet).
 * Menyusuri sinar radial dari (ref - 3) sampai (ref + STEP + 0.5) dan memeriksa tiap sel yang dilalui.
 * Memilih permukaan tertinggi yang tidak lebih dari STEP di atas `ref` (naik trotoar/undakan boleh);
 * jika semuanya lebih tinggi, ambil yang terendah. null bila tidak ada segitiga.
 */
function walkSurface(d, ref){
  const { cell, map, src, Q } = WALK, lim = ref + WALK.STEP;
  const gh = groundHFast(d), fin = Number.isFinite(ref);
  const lo = Math.min(fin ? ref - 3 : gh - 3, gh - 2.5), hi = Math.max(fin ? lim + 0.5 : gh + 12, gh + 1);
  _wkKeys.length = 0;
  for (let r = lo; r <= hi + cell * 0.3; r += cell * 0.45){
    const rr_ = R + Math.min(r, hi);
    const k = wkKey(Math.floor(d.x * rr_ / cell), Math.floor(d.y * rr_ / cell), Math.floor(d.z * rr_ / cell));
    if (_wkKeys.length === 0 || _wkKeys[_wkKeys.length - 1] !== k) _wkKeys.push(k);
  }
  let below = -Infinity, low = Infinity;
  for (let q = 0; q < _wkKeys.length; q++){
    const l = map.get(_wkKeys[q]); if (!l) continue;
    for (let i = 0; i < l.length; i++){
      const id = l[i], si = Math.floor(id / Q), o = (id - si * Q) * 9, a = src[si];
      const ax = a[o], ay = a[o + 1], az = a[o + 2];
      const e1x = a[o + 3] - ax, e1y = a[o + 4] - ay, e1z = a[o + 5] - az, e2x = a[o + 6] - ax, e2y = a[o + 7] - ay, e2z = a[o + 8] - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const nd = nx * d.x + ny * d.y + nz * d.z; if (Math.abs(nd) < 1e-9) continue;
      const s = (nx * ax + ny * ay + nz * az) / nd;                       // sinar radial: P = d·s
      const h = s - R;
      if (h < lo - 1 || h > hi + 1) continue;
      const wx = d.x * s - ax, wy = d.y * s - ay, wz = d.z * s - az;
      const d00 = e1x * e1x + e1y * e1y + e1z * e1z, d01 = e1x * e2x + e1y * e2y + e1z * e2z, d11 = e2x * e2x + e2y * e2y + e2z * e2z;
      const d20 = wx * e1x + wy * e1y + wz * e1z, d21 = wx * e2x + wy * e2y + wz * e2z;
      const den = d00 * d11 - d01 * d01; if (Math.abs(den) < 1e-12) continue;
      const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
      if (v < -0.004 || w < -0.004 || v + w > 1.004) continue;            // toleransi celah antar segitiga
      if (h <= lim && h > below) below = h;
      if (h < low) low = h;
    }
  }
  return below > -Infinity ? below : (low < Infinity ? low : null);
}
/** Tambahan tinggi permukaan yang bisa diinjak (aspal, trotoar, lantai kampus) di atas tanah. */
function walkLiftAt(d){
  const [e, n] = UF.inv(d)
  if (e > ASSET.eMin && e < ASSET.eMax && n > ASSET.nMin && n < ASSET.nMax) return 0.25
  let lift = 0
  roadHash.query(d, 8, (s) => {
    const sd = segDist(s, d), hw = s.st.width / 2
    if (sd.lat <= hw) lift = Math.max(lift, s.style === 'gang' ? 0.12 : 0.1)
    else if (s.st.sw > 0 && sd.lat <= hw + s.st.sw) lift = Math.max(lift, 0.24)
  })
  return lift
}
/**
 * PONDASI DASAR: batas bawah mutlak pijakan. Dihitung analitik (tidak bergantung pada mesh/indeks),
 * sehingga pemain TIDAK PERNAH bisa tembus ke bawah walau segitiga permukaan terlewat.
 * Di badan jalan/trotoar tanah sengaja digali (roadDip) di bawah aspal, jadi lantainya mengikuti aspal, bukan tanah galian.
 */
function walkFloor(d){
  const g = groundHFast(d), [e, n] = UF.inv(d)
  if (e > ASSET.eMin && e < ASSET.eMax && n > ASSET.nMin && n < ASSET.nMax) return g + 0.05
  const lift = walkLiftAt(d)
  return lift > 0 ? g + lift - 0.07 : g - roadDip(d) - 0.05
}
/** Tinggi pijakan akhir: permukaan mesh terlihat, tidak pernah lebih rendah dari pondasi. */
function walkHeight(d, ref){
  const g = groundHFast(d), lift = walkLiftAt(d)
  const surf = walkSurface(d, ref ?? g + lift + 0.3)
  const fb = lift > 0 ? g + lift : g - roadDip(d)
  return Math.max(surf === null ? fb : surf, walkFloor(d))
}
/** Titik d berada di badan jalan kendaraan (aspal untuk mobil/motor, bukan gang/setapak). */
function isVehicleRoad(d, margin = 0){
  const [e, n] = UF.inv(d)
  if (e >= ASSET.eMin && e <= ASSET.eMax && Math.abs(n) <= 6.0 + margin) return true
  let hit = false
  roadHash.query(d, 10 + margin, (s) => {
    if (s.style === 'gang' || s.style === 'path') return
    const sd = segDist(s, d)
    if (sd.lat <= s.st.width / 2 + margin){ hit = true; return true }
  })
  return hit
}
/** Titik d layak dilalui pejalan kaki: trotoar/plaza (bukan badan jalan, bukan gang/rumput) dan bebas rintangan. */
function onWalkway(d){
  if (isVehicleRoad(d, 0.9)) return false
  if (walkLiftAt(d) < 0.22) return false
  return colFree(d, 0.4)
}
function finalizeChunks(){
  const atlasTex = new THREE.CanvasTexture(ATLAS.canvas);
  atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 8; atlasTex.generateMipmaps = true;
  MAT.sign = new THREE.MeshLambertMaterial({ map: atlasTex, transparent: true, alphaTest: 0.35, emissive: 0x000000, emissiveMap: atlasTex });
  let tris = 0; window.__triBy = {};
  for (const c of CHUNKS){
    const add = (buf, mat, cast, recv) => {
      if (!buf || !buf.v) return;
      const m = new THREE.Mesh(buf.geometry(), mat);
      m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; m.updateMatrix();
      if (mat === MAT.terrain || mat === MAT.surf) WALK.src.push(m.geometry.attributes.position.array);
      planet.add(m); c.meshes.push(m); tris += buf.v / 3; window.__triBy[mat.uuid === MAT.terrain.uuid ? 'terrain' : mat === MAT.solid ? 'solid' : mat === MAT.surf ? 'surf' : mat === MAT.glow ? 'glow' : 'sign'] = (window.__triBy[mat === MAT.terrain ? 'terrain' : mat === MAT.solid ? 'solid' : mat === MAT.surf ? 'surf' : mat === MAT.glow ? 'glow' : 'sign'] || 0) + buf.v / 3;
    };
    add(c.terrain, MAT.terrain, false, true);
    add(c.solid, MAT.solid, true, true);
    add(c.surf, MAT.surf, false, true);
    add(c.glow, MAT.glow, false, false);
    add(c.sign, MAT.sign, false, true);
    c.terrain = c.solid = c.surf = c.glow = c.sign = null;
  }
  if (ASSET_FLOOR.length) WALK.src.push(new Float32Array(ASSET_FLOOR));
  indexWalk();
  // halo lampu (satu draw call untuk semua lampu)
  const pts = new Float32Array(LIGHTS.length * 3);
  LIGHTS.forEach((l, i) => { pts[i * 3] = l.p.x; pts[i * 3 + 1] = l.p.y; pts[i * 3 + 2] = l.p.z; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  LAMP_POINTS = new THREE.Points(g, new THREE.PointsMaterial({ size: 4.2, map: glowSprite(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc98a, opacity: 0, sizeAttenuation: true }));
  LAMP_POINTS.frustumCulled = false; planet.add(LAMP_POINTS);
  for (let i = 0; i < (isMobile ? 2 : 4); i++){ const l = new THREE.PointLight(0xffc68a, 0, 16, 1.6); planet.add(l); POOL_LIGHTS.push(l); }
  return tris;
}
function glowSprite(){
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,230,190,0.55)'); gr.addColorStop(1, 'rgba(255,200,140,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** Tampilkan hanya chunk di sekitar titik fokus (yang lain tersembunyi di balik cakrawala). */
function updateChunks(focus){
  const lim = Math.cos(Q.cullAngle);
  for (const c of CHUNKS){ const vis = c.c.dot(focus) > lim; for (const m of c.meshes) m.visible = vis; }
}
let _lightT = 0;
function updatePoolLights(focus, nightK, dt){
  _lightT -= dt;
  if (_lightT > 0) return; _lightT = 0.4;
  if (nightK < 0.05){ for (const l of POOL_LIGHTS) l.intensity = 0; return; }
  const fp = focus.clone().multiplyScalar(R);
  const near = [];
  for (const L of LIGHTS){ const d = L.p.distanceToSquared(fp); if (d < 3600) near.push([d, L]); }
  near.sort((a, b) => a[0] - b[0]);
  POOL_LIGHTS.forEach((l, i) => { const L = near[i]; if (L){ l.position.copy(L[1].p); l.intensity = 9 * nightK; } else l.intensity = 0; });
}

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

/* =====================================================================
   11. KENDARAAN: sepeda & motor kurir, lalu lintas (angkot, mobil, motor,
       delman, becak), kereta uap berukuran nyata
   ===================================================================== */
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

/* =====================================================================
   12. LANGIT, WAKTU, AWAN, COLOR GRADING
   Waktu berjalan otomatis (1 jam game = 40 detik) atau dipilih: Subuh, Pagi, Siang, Sore, Malam.
   ===================================================================== */
const SKY = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  depthTest: false,
  fog: false,
  uniforms: {
    uUp: { value: new V3(0, 1, 0) }, uSun: { value: new V3(0, 1, 0) }, uMoon: { value: new V3(0, -1, 0) },
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
    uNight: { value: 0 }, uTime: { value: 0 },
  },
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uUp, uSun, uMoon, uTop, uHor, uSunCol;
    uniform float uNight, uTime;
    varying vec3 vDir;
    float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    void main() {
      vec3 d = normalize(vDir);
      float h = clamp(dot(d, uUp), -1.0, 1.0);
      // Gradien langit lebih halus dan bersih tanpa banding keras
      float t = pow(clamp(h, 0.0, 1.0), 0.45);
      vec3 col = mix(uHor, uTop, t);
      // Bawah horizon meredup lembut ke warna kabut
      col = mix(col, uHor * 0.78, smoothstep(0.0, -0.18, h));
      // Matahari & pendaran atmosfer
      float s = max(dot(d, uSun), 0.0);
      float sunFade = smoothstep(-0.08, 0.06, dot(uSun, uUp));
      col += uSunCol * (pow(s, 8.0) * 0.28 + pow(s, 64.0) * 0.55) * (1.0 - uNight * 0.85) * sunFade;
      col += uSunCol * smoothstep(0.9992, 0.9996, s) * 2.5 * sunFade;
      // Bintang & bulan saat malam
      if (uNight > 0.05 && h > 0.02) {
        vec3 g = floor(d * 320.0);
        float st = hash(g);
        float tw = 0.75 + 0.25 * sin(uTime * 1.5 + st * 40.0);
        col += vec3(0.92, 0.96, 1.0) * step(0.9972, st) * uNight * smoothstep(0.02, 0.22, h) * tw * 1.4;
      }
      float m = dot(d, uMoon);
      col += vec3(0.88, 0.92, 1.0) * (smoothstep(0.9988, 0.9992, m) * 1.5 + pow(max(m, 0.0), 48.0) * 0.12) * uNight;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
}));
SKY.frustumCulled = false;
SKY.renderOrder = -1000;
group.add(SKY);

/* ---------- Cahaya ---------- */
const hemi = new THREE.HemisphereLight(0xbcd3ea, 0x6d7a5f, 0.9);
const sun = new THREE.DirectionalLight(0xfff0d6, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
Object.assign(sun.shadow.camera, { left: -Q.shadowRange, right: Q.shadowRange, top: Q.shadowRange, bottom: -Q.shadowRange, near: 1, far: 220 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.14;
group.add(hemi, sun, sun.target);

/* ---------- Kunci waktu (jam → suasana) ---------- */
const C = (h) => new THREE.Color(h);
const KEYS = [
  // jam, langit atas, horizon, matahari, int. matahari, hemi langit, hemi tanah, int. hemi, kabut, malam(0..1), awan, grading{sat, con, lift, gain, tint, exp}
  { h: 0,    top: C(0x060a18), hor: C(0x18233c), sun: C(0x7f92c0), si: 0.26, hs: C(0x31406a), hg: C(0x14161c), hi: 1.04, fog: C(0x141c30), night: 1,   cloud: C(0x3a4560), g: [0.82, 0.95, [0.010, 0.018, 0.05], [0.95, 0.98, 1.08], [0.92, 0.98, 1.1], 1.0] },
  { h: 4.6,  top: C(0x0d1a3a), hor: C(0x3c4f80), sun: C(0x8fa0d0), si: 0.3,  hs: C(0x4a5b8a), hg: C(0x1e222a), hi: 1.23, fog: C(0x37466e), night: 0.9, cloud: C(0x55638a), g: [0.8, 0.94, [0.012, 0.02, 0.06], [0.96, 0.98, 1.08], [0.92, 0.98, 1.12], 1.0] },
  { h: 5.6,  top: C(0x26407a), hor: C(0x8a93c0), sun: C(0xffb98a), si: 0.81,  hs: C(0x7f90c0), hg: C(0x3a3a42), hi: 1.42, fog: C(0x7c86ae), night: 0.6, cloud: C(0xb8a6c8), g: [0.84, 0.94, [0.012, 0.02, 0.05], [0.98, 0.98, 1.04], [0.95, 0.99, 1.06], 1.0] },
  { h: 6.6,  top: C(0x5f8cc4), hor: C(0xf2c6a2), sun: C(0xffc08a), si: 2.29,  hs: C(0xb6c8e2), hg: C(0x8a8470), hi: 1.9, fog: C(0xcdb8b0), night: 0.1, cloud: C(0xffd9c4), g: [0.88, 0.93, [0.01, 0.02, 0.04], [1.02, 1.0, 0.99], [0.99, 1.0, 1.02], 1.08] },
  { h: 9,    top: C(0x4d8cc8), hor: C(0xc4dbe8), sun: C(0xfff0d8), si: 3.24,  hs: C(0xbfd6ec), hg: C(0x6f7a5e), hi: 1.8, fog: C(0xb6cadb), night: 0,   cloud: C(0xffffff), g: [0.86, 0.92, [0.01, 0.022, 0.045], [0.98, 1.0, 1.02], [0.97, 1.0, 1.04], 0.95] },
  { h: 12.5, top: C(0x4a88c8), hor: C(0xc2d8e6), sun: C(0xffffff), si: 3.65,  hs: C(0xc8dcef), hg: C(0x737e60), hi: 1.9,  fog: C(0xb3c8da), night: 0,   cloud: C(0xffffff), g: [0.85, 0.91, [0.012, 0.024, 0.05], [0.97, 1.0, 1.03], [0.96, 1.0, 1.05], 0.92] },
  { h: 15.5, top: C(0x5486c0), hor: C(0xd2d6d8), sun: C(0xfff0d0), si: 3.24,  hs: C(0xc4d2e4), hg: C(0x737a5e), hi: 1.8, fog: C(0xbcc8d4), night: 0,   cloud: C(0xfff6ea), g: [0.86, 0.92, [0.01, 0.02, 0.045], [0.99, 1.0, 1.01], [0.98, 1.0, 1.03], 0.95] },
  { h: 17.4, top: C(0x56709e), hor: C(0xf0a070), sun: C(0xff9a5a), si: 2.56,  hs: C(0xc0a8b8), hg: C(0x8a7660), hi: 1.85,  fog: C(0xd0a48e), night: 0.05, cloud: C(0xffb08a), g: [0.9, 0.93, [0.012, 0.016, 0.04], [1.03, 0.99, 0.96], [1.0, 0.99, 0.99], 1.08] },
  { h: 18.4, top: C(0x2a3a6a), hor: C(0xb07890), sun: C(0xff7a5a), si: 0.81,  hs: C(0x6a6a98), hg: C(0x30303a), hi: 1.33,  fog: C(0x6e6080), night: 0.6, cloud: C(0xc88aa0), g: [0.84, 0.93, [0.014, 0.018, 0.06], [0.98, 0.96, 1.04], [0.95, 0.97, 1.08], 1.0] },
  { h: 19.4, top: C(0x0e1834), hor: C(0x2e3a64), sun: C(0x7f92c0), si: 0.26, hs: C(0x3a4a78), hg: C(0x181a22), hi: 1.14,  fog: C(0x1e2844), night: 1,   cloud: C(0x46527a), g: [0.82, 0.95, [0.012, 0.02, 0.06], [0.95, 0.98, 1.08], [0.92, 0.98, 1.12], 1.0] },
  { h: 24,   top: C(0x060a18), hor: C(0x18233c), sun: C(0x7f92c0), si: 0.26, hs: C(0x31406a), hg: C(0x14161c), hi: 1.04, fog: C(0x141c30), night: 1,   cloud: C(0x3a4560), g: [0.82, 0.95, [0.010, 0.018, 0.05], [0.95, 0.98, 1.08], [0.92, 0.98, 1.1], 1.0] },
];
const PRESETS = { subuh: 4.9, pagi: 7.6, siang: 12.0, sore: 17.3, malam: 21.0 };
const TOD = { hour: 17.3, auto: true, rate: 1 / 40, cur: null };
function sampleTime(h){
  h = ((h % 24) + 24) % 24;
  let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = smooth(h, a.h, b.h);
  const lc = (x, y) => x.clone().lerp(y, t), ln = (x, y) => lerp(x, y, t), lv = (x, y) => x.map((v, k) => lerp(v, y[k], t));
  return { top: lc(a.top, b.top), hor: lc(a.hor, b.hor), sun: lc(a.sun, b.sun), si: ln(a.si, b.si), hs: lc(a.hs, b.hs), hg: lc(a.hg, b.hg), hi: ln(a.hi, b.hi),
    fog: lc(a.fog, b.fog), night: ln(a.night, b.night), cloud: lc(a.cloud, b.cloud),
    g: [ln(a.g[0], b.g[0]), ln(a.g[1], b.g[1]), lv(a.g[2], b.g[2]), lv(a.g[3], b.g[3]), lv(a.g[4], b.g[4]), ln(a.g[5], b.g[5])] };
}

/* ---------- Awan bervolume (gumpalan bola halus, bawah keabu-biruan) ---------- */
const CLOUD_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.95, emissive: 0x000000 });
const CLOUDS = [];
function setupClouds(){
  const n = isMobile ? 26 : 42;
  for (let i = 0; i < n; i++){
    const k = new Kit(), puffs = ri(6, 12), w = rr(14, 30);
    for (let j = 0; j < puffs; j++){
      const x = rr(-w / 2, w / 2), z = rr(-w / 4, w / 4), r = rr(4, 8) * (1 - Math.abs(x) / w * 0.8), y = rr(0, r * 0.5);
      k.add(T.sph(14, 10), k.M(x, y, z, r, r * 0.72, r), 0xffffff);
    }
    // warna: atas putih, bawah biru keabuan
    for (let v = 0; v < k.p.length; v += 3){ const y = k.p[v + 1], t = clamp((y + 3) / 9, 0, 1), c = 0.68 + 0.32 * t; k.c[v] = c * 0.97; k.c[v + 1] = c * 0.98; k.c[v + 2] = c * 1.0; }
    const m = k.mesh(CLOUD_MAT, false);
    const pivot = new THREE.Group(); planet.add(pivot);
    const d = new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize();
    m.position.copy(d).multiplyScalar(R + rr(65, 115)); orient(m, d, tangentFrame(d).east); pivot.add(m);
    CLOUDS.push({ pivot, axis: new V3(rr(-0.3, 0.3), 1, rr(-0.3, 0.3)).normalize(), speed: rr(0.003, 0.008) });
  }
}

/* ---------- Terapkan waktu ---------- */
const _sd = new V3(), _md = new V3();
function updateTime(dt, focusUp, focusPos, camFwd){
  if (TOD.auto) TOD.hour = (TOD.hour + dt * TOD.rate) % 24;
  const s = sampleTime(TOD.hour); TOD.cur = s;
  const { east, north } = tangentFrame(focusUp);
  const th = (TOD.hour - 6) / 12 * Math.PI;
  _sd.copy(east).multiplyScalar(Math.cos(th)).addScaledVector(focusUp, Math.sin(th) * 0.9).addScaledVector(north, 0.38).normalize();
  _md.copy(_sd).negate().addScaledVector(focusUp, 0.6).normalize();
  const sunUp = _sd.dot(focusUp) > 0.02;
  const L = sunUp ? _sd : _md;
  sun.position.copy(focusPos).addScaledVector(L, 120);
  sun.target.position.copy(focusPos);
  sun.shadow.camera.up.copy(camFwd);
  sun.color.copy(s.sun); sun.intensity = s.si * (sunUp ? smooth(_sd.dot(focusUp), 0.02, 0.18) * 0.85 + 0.15 : 1);
  hemi.position.copy(focusUp); hemi.color.copy(s.hs); hemi.groundColor.copy(s.hg); hemi.intensity = s.hi * 1.2;
  FOG.color.copy(s.fog);
  const U = SKY.material.uniforms;
  U.uUp.value.copy(focusUp); U.uSun.value.copy(_sd); U.uMoon.value.copy(_md); U.uTop.value.copy(s.top); U.uHor.value.copy(s.hor); U.uSunCol.value.copy(s.sun); U.uNight.value = s.night; U.uTime.value += dt;
  SKY.position.copy(camera.position); SKY.scale.setScalar(Math.max(20, Math.min((camera.far || 1000) * 0.9, 900)));
  CLOUD_MAT.color.copy(s.cloud); CLOUD_MAT.emissive.copy(s.cloud).multiplyScalar(0.55);
  for (const c of CLOUDS) c.pivot.rotateOnAxis(c.axis, c.speed * dt);
  // lampu, jendela, papan nama
  const nk = s.night;
  MAT.glow.color.setRGB(lerp(0.34, 0.98, nk), lerp(0.38, 0.78, nk), lerp(0.46, 0.5, nk));   // malam: kuning hangat, tidak putih menyilaukan
  if (MAT.sign) MAT.sign.emissive.setScalar(nk * 0.55);
  if (LAMP_POINTS) LAMP_POINTS.material.opacity = smooth(nk, 0.25, 0.8) * 0.85;
  // grading
  renderer.toneMappingExposure = s.g[5];
  return s;
}
return {
  planet, FOG, SKY, hemi, sun, TOD, KF, UF, AREAS, R,
  groundHFast, walkSurface, resolveCollision, expmap, tangentFrame, V3, nearestChunk,
  walkHeight, walkFloor, walkLiftAt, isVehicleRoad, onWalkway, colFree, segDist, roadHash, orient, projT,
  makeMotorbike, makeHuman, animateHuman, forwardAt,
  async build(progress){
    const tick = () => new Promise((r) => setTimeout(r, 0))
    progress(10, 'Memuat kampus UNIKOM…'); await tick()
    try { const buf = await loadAssetBuffer(); buildAsset(buf) } catch (e) { console.warn('Aset kampus gagal dimuat:', e) }
    progress(30, 'Menata gang dan rumah…'); await tick()
    generateKampung()
    progress(52, 'Menanam pohon…'); await tick()
    fillGreens()
    progress(65, 'Memasang rel dan jalan…'); await tick()
    buildRailway(); buildRoads(); furnishRoads()
    progress(80, 'Membentuk bukit…'); await tick()
    buildTerrain()
    progress(92, 'Menyalakan lampu…'); await tick()
    finalizeChunks()
    setupClouds(); setupTraffic(); setupTrain()
    progress(100, 'Siap')
  },
  step(dt, focusLocal, camFwd, groundPos, npcPos){
    const s = updateTime(dt, new V3(0, 1, 0), groundPos, camFwd)
    updateChunks(focusLocal)
    updateTraffic(dt, camera.position, true, npcPos || [])
    updateTrain(dt, camera.position, true)
    updatePoolLights(focusLocal, s ? s.night : 0, dt)
    return s
  },
  /** Tambahan tinggi permukaan yang bisa diinjak (aspal, trotoar, lantai kampus) di atas tanah. */
  walkLift(d){ return walkLiftAt(d) },
  placeAt(d){
    let best = null
    for (const a of AREAS) if (arcDist(d, a.dir) < a.r && (!best || a.r < best.r)) best = a
    if (best) return { name: best.name, desc: best.desc }
    let rs = null, bd = 1e9
    roadHash.query(d, 10, (s) => { if (!s.name) return; const sd = segDist(s, d); if (sd.lat < s.hw + 2 && sd.lat < bd){ bd = sd.lat; rs = s } })
    if (!rs) return null
    const DESC = { ring: 'Jalan lingkar planet', braga: 'Pertokoan Hindia Belanda · trotoar batu andesit', city: 'Jalan pusat kota', avenue: 'Jalan protokol', local: 'Jalan lokal', hill: 'Jalan menanjak ke Lembang', gang: 'Gang kampung bermural', path: 'Jalan setapak' }
    return { name: rs.name, desc: DESC[rs.style] || '' }
  },
}
}

/* =====================================================================
   ADAPTER: API lama unikomTiles (groundH, createUnikomTiles)
   ===================================================================== */
const START_E = 12, START_N = -1.5, START_YAW = 90   // titik awal di Jl. Dipatiukur (kerangka UF), menghadap timur
let WORLD: any = null
let ready = false
const _q = new THREE.Quaternion()
const _v = new THREE.Vector3()

/** Tinggi tanah di bawah titik datar (x, z). Pemain berdiri di puncak planet, jadi cukup tinggi di arah fokus. */
export function groundH(x: number, z: number): number {
  if (!ready || !WORLD) return 0
  return WORLD.groundHFast(localDirAt(x, z, _v))
}

function localDirAt(x: number, z: number, out: THREE.Vector3) {
  const p = WORLD.planet
  const dx = x - p.position.x, dz = z - p.position.z
  out.set(dx, Math.sqrt(Math.max(1, R * R - dx * dx - dz * dz)), dz).normalize()
  return out.applyQuaternion(_q.copy(p.quaternion).invert())
}

/**
 * Tinggi permukaan yang diinjak, diambil dari mesh terrain/jalan/lantai yang benar-benar dirender,
 * lalu DIJAMIN tidak lebih rendah dari pondasi analitik (walkFloor) — pemain tidak bisa tembus ke bawah.
 * ref = tinggi kaki saat ini (agar bisa naik trotoar/undakan, tapi tidak lompat ke permukaan tak terjangkau).
 */
export function walkH(x: number, z: number, ref?: number): number {
  if (!ready || !WORLD) return 0
  localDirAt(x, z, _v)
  return WORLD.walkHeight(_v, ref)
}

/** Pondasi dasar (batas bawah mutlak) di titik datar (x, z). -Infinity bila dunia belum siap. */
export function floorH(x: number, z: number): number {
  if (!ready || !WORLD) return -Infinity
  localDirAt(x, z, _v)
  return WORLD.walkFloor(_v)
}

/** Permukaan tertinggi di (x, z) — dipakai untuk menjaga kamera tetap di atas tanah. -Infinity bila dunia belum siap. */
export function surfaceTop(x: number, z: number): number {
  if (!ready || !WORLD) return -Infinity
  localDirAt(x, z, _v)
  const h = WORLD.walkSurface(_v, Infinity)
  const fl = WORLD.walkFloor(_v)
  return h === null ? Math.max(fl, WORLD.groundHFast(_v) - 0.5) : Math.max(h, fl)
}

/** Panggil tiap frame dengan posisi PEMAIN (bukan kamera): planet berputar di bawah kakinya. */
let anchored = false, homeSet = false, aX = 0, aZ = 0, homeX = 0, homeZ = 0
const _dq = new THREE.Quaternion(), _ax = new THREE.Vector3()
export function moveWorld(x: number, z: number, fromCamera = false): void {
  if (!fromCamera) anchored = true
  if (!homeSet) { homeSet = true; aX = homeX = x; aZ = homeZ = z }
  if (!ready || !WORLD) { aX = x; aZ = z; return }
  const p = WORLD.planet, dx = x - aX, dz = z - aZ
  aX = x; aZ = z
  if (Math.hypot(dx, dz) > 60) {                       // restart / teleport
    if (Math.hypot(x - homeX, z - homeZ) < 5) p.quaternion.copy(WORLD.q0)
  } else if (dx || dz) {
    _ax.set(-dz, 0, dx).normalize()
    p.quaternion.premultiply(_dq.setFromAxisAngle(_ax, Math.hypot(dx, dz) / R)).normalize()
  }
  p.position.set(x, -R, z)
  p.updateMatrixWorld(true)
}

/** Dorong posisi datar (x,z) keluar dari bangunan/pohon. Opsional dipakai main.ts. */
export function resolveWorldCollision(pos: { x: number; z: number }, radius = 0.4): void {
  if (!ready || !WORLD) return
  const p = WORLD.planet
  const dl = localDirAt(pos.x, pos.z, new THREE.Vector3())
  const out = WORLD.resolveCollision(dl, radius)
  if (out === dl) return
  const ow = out.clone().applyQuaternion(p.quaternion)
  pos.x = p.position.x + ow.x * R
  pos.z = p.position.z + ow.z * R
}

function startOrientation(W: any): THREE.Quaternion {
  const D0 = W.UF.at(START_E, START_N), E0 = W.UF.fwd(START_E, START_N, START_YAW)
  const X = new THREE.Vector3().crossVectors(E0, D0), Z = E0.clone().negate()
  const M = new THREE.Matrix4().makeBasis(X, D0, Z)
  return new THREE.Quaternion().setFromRotationMatrix(M).invert()
}

function mountUI(onTime: (m: string) => void, onRain: (on: boolean) => void) {
  for (const id of ['unikomLocationHUD', 'unikomWeatherBar', 'unikomLoading', 'unikomClock']) document.getElementById(id)?.remove()
  const css = (el: HTMLElement, o: Record<string, string>) => Object.assign(el.style, o)
  const loc = document.createElement('div')
  loc.id = 'unikomLocationHUD'; loc.textContent = 'Memuat…'
  css(loc, { position: 'fixed', top: '16px', left: '16px', padding: '8px 14px', borderRadius: '10px', background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(255,255,255,0.2)', color: '#ffd166', fontFamily: 'sans-serif', fontSize: '13px', fontWeight: '700', zIndex: '50' })
  document.body.appendChild(loc)
  const bar = document.createElement('div')
  bar.id = 'unikomWeatherBar'
  css(bar, { position: 'fixed', top: '16px', right: '16px', display: 'flex', gap: '6px', zIndex: '50', fontFamily: 'sans-serif', flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: '60vw' })
  const mk = (label: string, fn: (b: HTMLButtonElement) => void) => {
    const b = document.createElement('button')
    b.textContent = label
    css(b, { padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(15,23,42,0.72)', color: '#f8fafc', cursor: 'pointer', fontSize: '12px', fontWeight: '600' })
    b.onclick = () => fn(b); bar.appendChild(b)
  }
  for (const [id, label] of [['subuh', 'Subuh'], ['pagi', 'Pagi'], ['siang', 'Siang'], ['sore', 'Sore'], ['malam', 'Malam'], ['auto', 'Auto']]) mk(label, () => onTime(id))
  let rain = false
  mk('Hujan', (b) => { rain = !rain; b.style.background = rain ? 'rgba(59,130,246,0.85)' : 'rgba(15,23,42,0.72)'; onRain(rain) })
  const clk = document.createElement('div')
  clk.id = 'unikomClock'; clk.textContent = '--:--'
  css(clk, { padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(15,23,42,0.72)', color: '#ffd166', fontSize: '12px', fontWeight: '700' })
  bar.insertBefore(clk, bar.firstChild)
  document.body.appendChild(bar)
  document.getElementById('unikomBanner')?.remove()
  const bn = document.createElement('div')
  bn.id = 'unikomBanner'
  css(bn, { position: 'fixed', left: '50%', top: '26%', transform: 'translate(-50%, 8px)', textAlign: 'center', pointerEvents: 'none', opacity: '0', transition: 'opacity .6s ease, transform .6s ease', zIndex: '60', fontFamily: '"Trebuchet MS","Segoe UI",system-ui,sans-serif', color: '#fff', textShadow: '0 2px 10px rgba(0,0,0,.55)', width: 'max-content', maxWidth: '90vw' })
  bn.innerHTML = '<div id="unikomBannerT" style="font-size:clamp(28px,5vw,52px);font-weight:800;letter-spacing:.01em"></div><div id="unikomBannerS" style="font-size:clamp(13px,1.6vw,18px);margin-top:4px;color:#f3e6d8"></div>'
  document.body.appendChild(bn)
  let bnTimer: any = 0
  const banner = (title: string, sub: string) => {
    (document.getElementById('unikomBannerT') as HTMLElement).textContent = title
    ;(document.getElementById('unikomBannerS') as HTMLElement).textContent = sub
    bn.style.opacity = '1'; bn.style.transform = 'translate(-50%, 0)'
    clearTimeout(bnTimer)
    bnTimer = setTimeout(() => { bn.style.opacity = '0'; bn.style.transform = 'translate(-50%, 8px)' }, 3200)
  }
  const ld = document.createElement('div')
  ld.id = 'unikomLoading'
  css(ld, { position: 'fixed', inset: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', background: 'rgba(14,19,28,0.88)', color: '#e9eef2', fontFamily: 'sans-serif', fontSize: '16px', zIndex: '100', transition: 'opacity .6s' })
  ld.innerHTML = '<div id="unikomLoadTxt">Memuat dunia…</div><div style="width:240px;height:6px;border-radius:4px;background:rgba(255,255,255,.15);overflow:hidden"><div id="unikomLoadFill" style="height:100%;width:0;background:#f2a65a"></div></div>'
  document.body.appendChild(ld)
  return {
    loc, banner, clk,
    progress(p: number, t: string) { (document.getElementById('unikomLoadFill') as HTMLElement).style.width = p + '%'; (document.getElementById('unikomLoadTxt') as HTMLElement).textContent = t },
    done() { ld.style.opacity = '0'; setTimeout(() => ld.remove(), 700) },
  }
}

/* =====================================================================
   GAMEPLAY: NPC misi, pejalan kaki (hanya di trotoar), motor parkir/tunggangan
   Semua objek dunia dimasukkan ke WORLD.planet agar ikut berputar bersama planet.
   ===================================================================== */
interface NpcEntry {
  id: string; name: string; role: string; lines: string[]; missionStep: number
  rig: any; root: THREE.Object3D; dir: THREE.Vector3; h: number
}
interface WalkPoint { d: THREE.Vector3; h: number }
interface WalkerEntry {
  rig: any; root: THREE.Object3D; pts: WalkPoint[]; len: number; s: number; sign: 1 | -1; speed: number
}
type Interaction = { kind: 'talk' | 'mount' | 'dismount' | 'next'; label: string; key: string } | null
type InteractResult = { action: 'none' | 'mount' | 'dismount' | 'dialog'; x?: number; z?: number; heading?: number }

const GAME = {
  ready: false,
  npcs: [] as NpcEntry[],
  walkers: [] as WalkerEntry[],
  bike: null as any,
  bikeHome: null as null | { dir: THREE.Vector3; h: number; yaw: number },
  bikeParked: true,
  mission: 0,
  dialogOpen: false,
  dialogLine: 0,
  active: null as NpcEntry | null,
  pool: [] as THREE.Vector3[],
  dlg: null as HTMLDivElement | null,
  hud: null as HTMLDivElement | null,
}
const _gw = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gf = new THREE.Vector3()
const _gUp = new THREE.Vector3(), _gDir = new THREE.Vector3(), _gT = new THREE.Vector3()

function worldFlat(obj: THREE.Object3D) { obj.getWorldPosition(_gw); return _gw }
const flatDist = (obj: THREE.Object3D, x: number, z: number) => { const p = worldFlat(obj); return Math.hypot(p.x - x, p.z - z) }

/** Taruh objek di permukaan planet (koordinat lokal planet). forward = arah hadap (−Z lokal objek). */
function placeOnPlanet(obj: THREE.Object3D, dir: THREE.Vector3, h: number, forward: THREE.Vector3) {
  const W = WORLD
  obj.position.copy(dir).multiplyScalar(R + h)
  W.orient(obj, dir, forward)
}

/** Cari titik trotoar/plaza terdekat dari (e, n) pada frame F — tidak pernah di badan jalan. */
function findWalkSpot(F: any, e: number, n: number, maxR = 14): THREE.Vector3 | null {
  const W = WORLD
  for (let r = 0; r <= maxR; r += 0.5) {
    const steps = r === 0 ? 1 : Math.max(8, Math.round(r * 6))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const d = F.at(e + Math.cos(a) * r, n + Math.sin(a) * r)
      if (W.onWalkway(d)) return d
    }
  }
  return null
}

/** Arah tangen dari d menuju badan jalan terdekat (untuk NPC yang menghadap jalan). null bila tak ada. */
function towardRoad(d: THREE.Vector3): THREE.Vector3 | null {
  const W = WORLD
  const { east, north } = W.tangentFrame(d)
  for (let dist = 1.5; dist <= 7; dist += 1) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      const t = east.clone().multiplyScalar(Math.cos(a)).addScaledVector(north, Math.sin(a))
      const p = W.expmap(d, t, dist)
      if (W.isVehicleRoad(p, 0)) return t
    }
  }
  return null
}

/**
 * Jalur pejalan kaki: titik tiap 0,5 m, HANYA yang lolos onWalkway (trotoar/plaza, ≥0,9 m dari badan jalan, bebas rintangan).
 * Mencoba beberapa pergeseran lateral dan memilih jalur terpanjang yang menyambung dari titik awal.
 */
function buildWalkPath(F: any, e0: number, n0: number, axis: 'e' | 'n', half: number): WalkPoint[] | null {
  const W = WORLD, step = 0.5
  let best: THREE.Vector3[] | null = null
  for (const lat of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4]) {
    const at = (off: number) => axis === 'e' ? F.at(e0 + off, n0 + lat) : F.at(e0 + lat, n0 + off)
    if (!W.onWalkway(at(0))) continue
    const neg: THREE.Vector3[] = [], pos: THREE.Vector3[] = []
    for (let o = step; o <= half; o += step) { const d = at(-o); if (!W.onWalkway(d)) break; neg.push(d) }
    for (let o = step; o <= half; o += step) { const d = at(o); if (!W.onWalkway(d)) break; pos.push(d) }
    const line = [...neg.reverse(), at(0), ...pos]
    if (!best || line.length > best.length) best = line
  }
  if (!best || best.length < 8) return null          // < 3,5 m: tidak layak untuk berjalan
  return best.map((d) => ({ d, h: W.walkHeight(d) }))
}

function mountGameUI() {
  for (const id of ['unikomDialog', 'unikomMission']) document.getElementById(id)?.remove()
  const dlg = document.createElement('div')
  dlg.id = 'unikomDialog'
  Object.assign(dlg.style, {
    position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: isTouch ? '230px' : '120px',
    width: 'min(520px, 92vw)', padding: '12px 16px', borderRadius: '14px', background: 'rgba(15,23,42,0.92)',
    border: '1px solid rgba(56,189,248,0.45)', color: '#e2e8f0', font: '500 14px/1.45 system-ui, sans-serif',
    zIndex: '46', display: 'none', cursor: 'pointer', touchAction: 'manipulation',
  })
  dlg.addEventListener('click', () => advanceDialog())
  document.body.appendChild(dlg)
  GAME.dlg = dlg
  const hud = document.createElement('div')
  hud.id = 'unikomMission'
  Object.assign(hud.style, {
    position: 'fixed', top: '58px', left: '16px', maxWidth: 'min(360px, 70vw)', padding: '8px 14px', borderRadius: '10px',
    background: 'rgba(15,23,42,0.72)', color: '#e2e8f0', font: '500 12px/1.4 system-ui, sans-serif', zIndex: '35', pointerEvents: 'none',
  })
  document.body.appendChild(hud)
  GAME.hud = hud
  refreshMission()
}

function refreshMission() {
  if (!GAME.hud) return
  GAME.hud.textContent = GAME.mission === 0
    ? 'Misi: Temui Pak Darto di trotoar Jl. Dipatiukur'
    : GAME.mission === 1
      ? 'Misi: Antarkan berkas ke Teh Rina di Jl. Braga (selatan Jl. Naripan)'
      : 'Misi selesai — bebas jelajah Bandung'
}

function showDialog() {
  const n = GAME.active
  if (!n || !GAME.dlg) return
  GAME.dlg.style.display = 'block'
  GAME.dlg.innerHTML =
    `<strong style="color:#38bdf8">${n.name}</strong> <span style="opacity:.7;font-size:12px">${n.role}</span>` +
    `<div style="margin-top:6px">${n.lines[GAME.dialogLine]}</div>` +
    `<div style="margin-top:8px;font-size:11px;opacity:.65">${isTouch ? 'Ketuk untuk lanjut' : 'Klik atau tekan E untuk lanjut'}</div>`
}

function closeDialog() {
  GAME.dialogOpen = false
  GAME.dialogLine = 0
  GAME.active = null
  if (GAME.dlg) GAME.dlg.style.display = 'none'
}

function advanceDialog() {
  const n = GAME.active
  if (!n) return closeDialog()
  GAME.dialogLine++
  if (GAME.dialogLine >= n.lines.length) {
    if (n.missionStep === GAME.mission) { GAME.mission++; refreshMission() }
    return closeDialog()
  }
  showDialog()
}

function nearestNpc(x: number, z: number, maxD: number) {
  let best: NpcEntry | null = null, bd = maxD
  for (const n of GAME.npcs) { const d = flatDist(n.root, x, z); if (d < bd) { bd = d; best = n } }
  return { npc: best, dist: bd }
}

/** Apa yang bisa dilakukan pemain di (x, z) sekarang? Dipakai UI untuk menampilkan tombol aksi. */
export function interactionAt(x: number, z: number, riding: boolean): Interaction {
  if (!GAME.ready) return null
  if (GAME.dialogOpen) {
    if (GAME.active && flatDist(GAME.active.root, x, z) > 6.5) closeDialog()
    else return { kind: 'next', label: 'Lanjut', key: 'E' }
  }
  if (riding) return { kind: 'dismount', label: 'Turun Motor', key: 'G' }
  const bikeD = GAME.bikeParked && GAME.bike ? flatDist(GAME.bike, x, z) : Infinity
  const { npc, dist } = nearestNpc(x, z, 3.4)
  if (bikeD < 2.8 && bikeD <= dist) return { kind: 'mount', label: 'Naik Motor', key: 'G' }
  if (npc) return { kind: 'talk', label: `Bicara: ${npc.name}`, key: 'E' }
  return null
}

/** Parkir motor di titik datar (x, z) menghadap `facing` (konvensi walk.ts: maju = (−sin f, −cos f)). */
function parkBike(x: number, z: number, facing: number) {
  const W = WORLD, p = W.planet
  const dir = localDirAt(x, z, new THREE.Vector3())
  const h = W.walkHeight(dir)
  _gf.set(-Math.sin(facing), 0, -Math.cos(facing)).applyQuaternion(_gq.copy(p.quaternion).invert())
  placeOnPlanet(GAME.bike, dir, h, _gf)
  GAME.bike.visible = true
  GAME.bikeParked = true
}

/** Lakukan aksi interaksi. intent: 'talk' (E) | 'vehicle' (G) | 'any' (tombol layar). */
export function interact(x: number, z: number, facing: number, riding: boolean, intent: 'any' | 'talk' | 'vehicle' = 'any'): InteractResult {
  if (!GAME.ready) return { action: 'none' }
  if (riding) {
    if (intent === 'talk') return { action: 'none' }
    // motor diparkir di sisi kiri pemain agar tidak bertumpuk dengan badannya
    parkBike(x - Math.cos(facing) * 0.9, z + Math.sin(facing) * 0.9, facing)
    return { action: 'dismount' }
  }
  if (GAME.dialogOpen) { if (intent !== 'vehicle') { advanceDialog(); return { action: 'dialog' } } }
  const it = interactionAt(x, z, false)
  if (!it) return { action: 'none' }
  if (it.kind === 'mount' && intent !== 'talk') {
    const b = GAME.bike
    const p = worldFlat(b)
    const bx = p.x, bz = p.z
    b.getWorldQuaternion(_gq)
    _gf.set(0, 0, -1).applyQuaternion(_gq)
    b.visible = false
    GAME.bikeParked = false
    return { action: 'mount', x: bx, z: bz, heading: Math.atan2(-_gf.x, -_gf.z) }
  }
  if (it.kind === 'talk' && intent !== 'vehicle') {
    const { npc } = nearestNpc(x, z, 3.4)
    if (!npc) return { action: 'none' }
    GAME.active = npc; GAME.dialogOpen = true; GAME.dialogLine = 0
    showDialog()
    return { action: 'dialog' }
  }
  return { action: 'none' }
}

export const isDialogOpen = () => GAME.dialogOpen

/** Kembalikan misi & motor ke keadaan awal (dipanggil saat restart). */
export function resetGame() {
  if (!GAME.ready) return
  closeDialog()
  GAME.mission = 0
  refreshMission()
  const home = GAME.bikeHome
  if (home && GAME.bike) {
    placeOnPlanet(GAME.bike, home.dir, home.h, WORLD.forwardAt(home.dir, home.yaw))
    GAME.bike.visible = true
    GAME.bikeParked = true
  }
}

/** Motor yang dikendarai pemain (mesh baru, tanpa pengendara). Null bila dunia belum siap. */
export function createRideBike(): { group: THREE.Group; wheels: THREE.Object3D[] } | null {
  if (!ready || !WORLD) return null
  const m = WORLD.makeMotorbike(0xc4423c, 0xf1f0ea)
  m.group.traverse((o: any) => { if (o.isMesh) { o.castShadow = !isMobile; o.receiveShadow = false } })
  return { group: m.group, wheels: m.wheels }
}

function spawnGameplay() {
  const W = WORLD, planet = W.planet
  mountGameUI()
  const castShadow = !isMobile

  // ---- NPC misi: berdiri di trotoar (hasil snap ke onWalkway), menghadap jalan ----
  const specs = [
    { id: 'pak_darto', name: 'Pak Darto', role: 'Koordinator Kurir', F: W.UF, e: 20, n: -7.8, missionStep: 0,
      opts: { hat: 'cap', shirt: 0x0f766e, pants: 0x1f2937 },
      lines: ['Antarkan berkas kampus ini ke pos Braga di selatan Jl. Naripan.', 'Motor terparkir di trotoar dekat sini — tekan G atau tombol "Naik Motor".'] },
    { id: 'teh_rina', name: 'Teh Rina', role: 'Penerima Dokumen Braga', F: W.KF, e: -6.8, n: -4, missionStep: 1,
      opts: { hairStyle: 'hijab', female: true, shirt: 0xb91c1c, pants: 0x334155 },
      lines: ['Terima kasih, berkas dari Dipatiukur sudah saya terima dengan aman!', 'Silakan lanjut keliling Bandung atau kembali ke Dipatiukur.'] },
  ]
  for (const sp of specs) {
    const d = findWalkSpot(sp.F, sp.e, sp.n, 14)
    if (!d) { console.warn('NPC', sp.id, 'tidak menemukan trotoar — dilewati'); continue }
    const rig = W.makeHuman(sp.opts)
    rig.mesh.castShadow = castShadow
    const toward = towardRoad(d) ?? W.tangentFrame(d).north
    const h = W.walkHeight(d)
    placeOnPlanet(rig.group, d, h, toward)
    planet.add(rig.group)
    GAME.npcs.push({ id: sp.id, name: sp.name, role: sp.role, lines: sp.lines, missionStep: sp.missionStep, rig, root: rig.group, dir: d.clone(), h })
  }

  // ---- Pejalan kaki: jalur hanya di titik trotoar yang tervalidasi ----
  const routes = [
    { F: W.UF, e: 10, n: -7.8, axis: 'e', half: 13, speed: 1.45, shirt: 0x2563eb },
    { F: W.UF, e: 26, n: 7.8, axis: 'e', half: 12, speed: 1.25, shirt: 0xd97706 },
    { F: W.UF, e: -10, n: 7.8, axis: 'e', half: 11, speed: 1.55, shirt: 0x7c3aed },
    { F: W.UF, e: 36, n: -7.8, axis: 'e', half: 10, speed: 1.3, shirt: 0x059669 },
    { F: W.KF, e: -6.8, n: -10, axis: 'n', half: 13, speed: 1.2, shirt: 0xe11d48 },
    { F: W.KF, e: 6.8, n: -10, axis: 'n', half: 13, speed: 1.35, shirt: 0x0891b2 },
    { F: W.KF, e: -6.8, n: 34, axis: 'n', half: 13, speed: 1.15, shirt: 0x4f46e5 },
    { F: W.KF, e: 6.8, n: 34, axis: 'n', half: 13, speed: 1.4, shirt: 0xca8a04 },
  ] as const
  routes.forEach((rt, i) => {
    const pts = buildWalkPath(rt.F, rt.e, rt.n, rt.axis, rt.half)
    if (!pts) { console.warn('Rute pejalan', i, 'tidak punya trotoar yang layak — dilewati'); return }
    const rig = W.makeHuman({ shirt: rt.shirt, female: i % 3 === 1, hairStyle: i % 4 === 1 ? 'hijab' : i % 3 === 1 ? 'long' : 'short' })
    rig.mesh.castShadow = castShadow
    planet.add(rig.group)
    GAME.walkers.push({ rig, root: rig.group, pts, len: (pts.length - 1) * 0.5, s: Math.random() * (pts.length - 1) * 0.5, sign: i % 2 ? -1 : 1, speed: rt.speed })
  })

  // ---- Motor parkir di trotoar Dipatiukur ----
  const spot = findWalkSpot(W.UF, 23.8, -7.8, 16)
  const bike = W.makeMotorbike(0xc4423c, 0xf1f0ea)
  bike.group.traverse((o: any) => { if (o.isMesh) o.castShadow = castShadow })
  GAME.bike = bike.group
  planet.add(bike.group)
  if (spot) {
    const yaw = 90
    GAME.bikeHome = { dir: spot.clone(), h: W.walkHeight(spot), yaw }
    placeOnPlanet(bike.group, spot, GAME.bikeHome.h, W.forwardAt(spot, yaw))
  } else {
    console.warn('Tempat parkir motor tidak ditemukan di trotoar Dipatiukur')
    bike.group.visible = false; GAME.bikeParked = false
  }

  const total = GAME.npcs.length + GAME.walkers.length
  for (let i = 0; i < total; i++) GAME.pool.push(new THREE.Vector3())
  GAME.ready = true
}

const _wp = new THREE.Vector3(), _wd = new THREE.Vector3(), _wf = new THREE.Vector3()
/** Gerakkan pejalan kaki di jalurnya, animasikan yang dekat, dan kembalikan posisi dunia semua NPC (untuk rem lalu lintas). */
function updateGameplay(dt: number, cam: THREE.Vector3): THREE.Vector3[] {
  if (!GAME.ready) return GAME.pool
  const W = WORLD, near2 = Q.npcRange * Q.npcRange
  let k = 0
  for (const n of GAME.npcs) {
    n.root.getWorldPosition(GAME.pool[k++])
    if (GAME.pool[k - 1].distanceToSquared(cam) < near2)
      W.animateHuman(n.rig, { dt, mode: 'ground', speed: 0, talk: GAME.dialogOpen && GAME.active === n })
  }
  for (const w of GAME.walkers) {
    w.s += w.sign * w.speed * dt
    if (w.s >= w.len) { w.s = w.len; w.sign = -1 } else if (w.s <= 0) { w.s = 0; w.sign = 1 }
    const f = w.s / 0.5, i = Math.min(w.pts.length - 2, Math.floor(f)), u = f - i
    const a = w.pts[i], b = w.pts[i + 1]
    _wd.copy(a.d).lerp(b.d, u).normalize()
    const h = a.h + (b.h - a.h) * u
    _wf.copy(b.d).sub(a.d).multiplyScalar(w.sign)
    if (_wf.lengthSq() > 1e-12) placeOnPlanet(w.root, _wd, h, _wf)
    else { w.root.position.copy(_wd).multiplyScalar(R + h) }
    w.root.getWorldPosition(GAME.pool[k++])
    if (GAME.pool[k - 1].distanceToSquared(cam) < near2) W.animateHuman(w.rig, { dt, mode: 'ground', speed: w.speed })
  }
  return GAME.pool
}

export function createUnikomTiles(camera: Camera, renderer: any): { group: THREE.Group; tiles: null; update: () => void } {
  const group = new THREE.Group()
  group.name = 'UNIKOM_Planet_Paris_van_Java'
  let sceneRoot: any = null
  const attachFog = () => {
    let root: any = group
    while (root.parent) root = root.parent
    if (root.isScene) { sceneRoot = root; if (WORLD) root.fog = WORLD.FOG }
  }
  group.addEventListener('added', attachFog)

  // pengaturan renderer yang dibutuhkan dunia (bayangan + tone mapping)
  renderer.setPixelRatio(Q.pixelRatio)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95

  let rainOn = false, rainK = 0
  const ui = mountUI(
    (m) => { if (!WORLD) return; if (m === 'auto') WORLD.TOD.auto = true; else { WORLD.TOD.auto = false; WORLD.TOD.hour = ({ subuh: 4.9, pagi: 7.6, siang: 12.0, sore: 17.3, malam: 21.0 } as any)[m] } },
    (on) => { rainOn = on },
  )

  // ---- hujan garis yang mengikuti kamera ----
  const RN = isMobile ? 1100 : 1800, BOX = 36, RAIN_H = 22, RAIN_LEN = 0.78
  const rpos = new Float32Array(RN * 6), rvel = new Float32Array(RN)
  for (let i = 0; i < RN; i++) {
    rvel[i] = 14 + Math.random() * 8
    const x = (Math.random() - 0.5) * BOX, y = Math.random() * RAIN_H, z = (Math.random() - 0.5) * BOX, o = i * 6
    rpos[o] = x; rpos[o + 1] = y; rpos[o + 2] = z; rpos[o + 3] = x - 0.04; rpos[o + 4] = y - RAIN_LEN; rpos[o + 5] = z
  }
  const rgeo = new THREE.BufferGeometry()
  rgeo.setAttribute('position', new THREE.BufferAttribute(rpos, 3))
  const rmat = new THREE.LineBasicMaterial({ color: 0xcbdcf5, transparent: true, opacity: 0.42, depthWrite: false, fog: false })
  const rain = new THREE.LineSegments(rgeo, rmat)
  rain.frustumCulled = false; rain.visible = false
  group.add(rain)
  const updateRain = (dt: number) => {
    rain.visible = rainK > 0.01
    rmat.opacity = 0.42 * rainK
    if (!rain.visible) return
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, half = BOX * 0.5, wind = -1.2
    for (let i = 0; i < RN; i++) {
      const o = i * 6
      let x = rpos[o] + wind * dt, y = rpos[o + 1] - rvel[i] * dt, z = rpos[o + 2]
      if (y < cy - 3 || Math.abs(x - cx) > half || Math.abs(z - cz) > half) {
        x = cx + (Math.random() - 0.5) * BOX; z = cz + (Math.random() - 0.5) * BOX; y = cy + RAIN_H * (0.45 + Math.random() * 0.55)
      }
      rpos[o] = x; rpos[o + 1] = y; rpos[o + 2] = z
      rpos[o + 3] = x + wind * 0.035; rpos[o + 4] = y - RAIN_LEN; rpos[o + 5] = z
    }
    rgeo.attributes.position.needsUpdate = true
  }

  let lastT = performance.now(), locT = 0, lastName = '__', pendKey = '', pendT = 0
  const focus = new THREE.Vector3(), camFwd = new THREE.Vector3(), gp = new THREE.Vector3()

  // ---- bangun dunia setelah frame pertama (agar overlay "Memuat dunia" sempat tampil) ----
  requestAnimationFrame(() => requestAnimationFrame(async () => {
    try {
      WORLD = createParisWorld(camera, renderer, group)
      group.add(WORLD.planet)
      if (sceneRoot) sceneRoot.fog = WORLD.FOG
      await WORLD.build((p: number, t: string) => ui.progress(p, t))
      WORLD.q0 = startOrientation(WORLD)
      WORLD.planet.quaternion.copy(WORLD.q0)
      WORLD.planet.position.set(camera.position.x, -R, camera.position.z)
      WORLD.planet.updateMatrixWorld(true)
      ready = true
      spawnGameplay()
      ui.loc.textContent = 'Dipatiukur'
    } catch (err) {
      console.error('Gagal membangun dunia:', err)
      ui.progress(100, 'Gagal memuat dunia — lihat console')
    }
    ui.done()
  }))

  const update = () => {
    const now = performance.now()
    const dt = Math.min(0.05, Math.max(0.0005, (now - lastT) / 1000))
    lastT = now
    rainK += ((rainOn ? 1 : 0) - rainK) * (1 - Math.exp(-3 * dt))
    updateRain(dt)
    if (!ready || !WORLD) return
    if (!anchored) moveWorld(camera.position.x, camera.position.z, true)
    localDirAt(camera.position.x, camera.position.z, focus)
    camera.getWorldDirection(camFwd); camFwd.y = 0
    if (camFwd.lengthSq() < 1e-6) camFwd.set(0, 0, -1)
    camFwd.normalize()
    gp.set(camera.position.x, 0, camera.position.z)
    const npcPos = updateGameplay(dt, camera.position)
    WORLD.step(dt, focus, camFwd, gp, npcPos)

    // jam & nama lokasi
    const hr = WORLD.TOD.hour
    ui.clk.textContent = `${String(Math.floor(hr) % 24).padStart(2, '0')}:${String(Math.floor((hr % 1) * 60)).padStart(2, '0')}`
    locT -= dt
    if (locT <= 0) {
      locT = 0.3
      const pl = WORLD.placeAt(focus)
      const key = pl ? pl.name : ''
      if (key === lastName) { pendKey = key; pendT = 0 }
      else {
        if (key !== pendKey) { pendKey = key; pendT = 0 } else pendT += 0.3
        if (pendT >= 0.6) {
          lastName = key
          ui.loc.textContent = pl ? pl.name : 'Bandung'
          if (pl) ui.banner(pl.name, pl.desc || '')
        }
      }
    }
  }

  const dispose = () => {
    document.getElementById('unikomDialog')?.remove()
    document.getElementById('unikomMission')?.remove()
    rgeo.dispose(); rmat.dispose(); rain.removeFromParent()
  }
  ;(group as any).userData.dispose = dispose

  return { group, tiles: null, update }
}
