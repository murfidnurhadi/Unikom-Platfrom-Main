// @ts-nocheck
/** TPA Sarimukti (Cipatat, KBB) — tata letak perkiraan: gunungan berteras, jalan truk, kolam lindi, alat berat. */
import * as THREE from 'three'

const mat = (c) => new THREE.MeshLambertMaterial({ color: c })
export function mesh(p, geo, col, x, y, z) { const m = new THREE.Mesh(geo, mat(col)); m.position.set(x, y, z); p.add(m); return m }
export const box = (p, w, h, d, col, x, y, z) => mesh(p, new THREE.BoxGeometry(w, h, d), col, x, y, z)

function sign(g, text, x, y, z, w = 7) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96
  const q = c.getContext('2d'); q.fillStyle = '#14532d'; q.fillRect(0, 0, 512, 96); q.fillStyle = '#fff'; q.font = 'bold 38px sans-serif'; q.textAlign = 'center'; q.fillText(text, 256, 62)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.19), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), side: THREE.DoubleSide }))
  m.position.set(x, y, z); g.add(m)
}
const cyl = (p, rt, rb, h, col, x, y, z) => mesh(p, new THREE.CylinderGeometry(rt, rb, h, 16), col, x, y, z)
const rnd = (a, b) => a + Math.random() * (b - a)

/** Kantong kresek: bulat tak rata, mengerucut ke atas, dengan ikatan. */
function bagGeo() {
  const geo = new THREE.SphereGeometry(0.55, 9, 7), p = geo.attributes.position, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const lump = 1 + 0.14 * Math.sin(v.x * 11) * Math.sin(v.y * 8 + v.z * 7), top = v.y > 0 ? 1 - v.y * 0.7 : 1
    p.setXYZ(i, v.x * lump * top, v.y * 0.85 * lump, v.z * lump * top)
  }
  geo.computeVertexNormals(); return geo
}
const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 10)

function scatter(g, geo, material, n, place, colors) {
  const m = new THREE.InstancedMesh(geo, material, n), o = new THREE.Object3D(), c = new THREE.Color()
  for (let i = 0; i < n; i++) {
    place(o, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix)
    if (colors) m.setColorAt(i, c.set(colors[i % colors.length]))
  }
  g.add(m); return m
}

export function buildTPA() {
  const g = new THREE.Group()
  box(g, 180, 0.2, 180, 0x6b5b45, 0, -0.11, 0)
  const HILLS = [[-28, -34, 22, 14], [18, -42, 26, 18], [34, -6, 14, 10], [-36, 4, 15, 8]]
  for (const [x, z, r, h] of HILLS)
    for (let t = 0; t < 3; t++) cyl(g, r * (0.75 - t * 0.22), r * (1 - t * 0.22), h / 3, 0x55483a, x, h / 6 + t * h / 3, z)

  // kantong sampah: badan + simpul memakai posisi yang sama
  const N = matchMedia('(pointer: coarse)').matches ? 2200 : 4500
  const bags = scatter(g, bagGeo(), mat(0xffffff), N, (o, i) => {
    const [x, z, r, h] = HILLS[i % 4], a = rnd(0, 6.283), k = Math.sqrt(Math.random()), spill = i % 9 === 0
    const d = spill ? r * rnd(1, 1.3) : r * k
    o.position.set(x + Math.cos(a) * d, spill ? 0.35 : Math.ceil((1 - k) * 3) / 3 * h + rnd(0, 0.7), z + Math.sin(a) * d)
    o.rotation.set(rnd(-0.6, 0.6), a, rnd(-0.6, 0.6)); o.scale.setScalar(rnd(0.8, 1.7))
  }, [0x1f2226, 0x1f2226, 0xe8e6df, 0x2f6fb0, 0xc0392b, 0x2f6b45, 0xd9a43a])
  const knots = new THREE.InstancedMesh(new THREE.ConeGeometry(0.17, 0.32, 6).translate(0, 0.6, 0), mat(0xffffff), N)
  knots.instanceMatrix = bags.instanceMatrix; knots.instanceColor = bags.instanceColor; g.add(knots)

  // tumpukan terpilah: galon, botol air mineral, kardus, koran
  const heap = (x, z, r, h, tilt) => (o) => {
    const a = rnd(0, 6.283), k = Math.sqrt(Math.random())
    o.position.set(x + Math.cos(a) * r * k, 0.2 + Math.random() * h * (1 - k), z + Math.sin(a) * r * k)
    o.rotation.set(rnd(-tilt, tilt), a, rnd(-tilt, tilt))
  }
  const galon = lathe([[0, 0], [0.27, 0], [0.29, 0.1], [0.26, 0.18], [0.29, 0.26], [0.29, 0.58], [0.1, 0.74], [0.08, 0.84], [0, 0.84]])
  scatter(g, galon, new THREE.MeshLambertMaterial({ color: 0x4aa8e0, transparent: true, opacity: 0.8 }), 110, heap(-9, 4, 3.5, 2.4, 1.6))
  const botol = lathe([[0, 0], [0.09, 0], [0.09, 0.26], [0.035, 0.34], [0.035, 0.38], [0, 0.38]])
  scatter(g, botol, mat(0xcfeefa), 600, heap(14, 4, 3, 1.8, 1.6))
  scatter(g, new THREE.BoxGeometry(1, 0.14, 0.75), mat(0xffffff), 170, heap(-9, 14, 3.2, 2, 0.35), [0xb58a57, 0x9c7343, 0xc79c68])
  const paper = document.createElement('canvas'); paper.width = paper.height = 128
  const q = paper.getContext('2d'); q.fillStyle = '#e9e4d6'; q.fillRect(0, 0, 128, 128); q.fillStyle = '#222'; q.fillRect(8, 8, 112, 14)
  for (let y = 30; y < 122; y += 7) { q.fillRect(8, y, 52, 3); q.fillRect(68, y, 52, 3) }
  scatter(g, new THREE.BoxGeometry(0.6, 0.06, 0.45), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(paper) }), 260, heap(14, 13, 2.4, 1.4, 0.2))
  sign(g, 'GALON BEKAS', -9, 3.6, 4, 4); sign(g, 'BOTOL PLASTIK', 14, 3, 4, 4); sign(g, 'KARDUS', -9, 3.2, 14, 4); sign(g, 'KORAN BEKAS', 14, 2.6, 13, 4)

  const solids = []   // [x, z, setengah lebar, setengah dalam]
  // hanggar pemilahan & pengomposan: atap, tiang, konveyor, mesin pencacah, cerobong
  box(g, 18, 0.15, 12, 0x9a958c, 25, 0.08, 28)
  box(g, 18, 6, 0.3, 0x8f9aa3, 25, 3, 34); box(g, 0.3, 6, 12, 0x8f9aa3, 34, 3, 28)
  for (const x of [16, 22, 28, 34]) box(g, 0.3, 6, 0.3, 0x333a40, x, 3, 22)
  for (const s of [-1, 1]) box(g, 19, 0.25, 6.8, 0x9b3b32, 25, 6.7, 28 + s * 3.1).rotation.x = s * 0.22
  box(g, 11, 0.2, 1.4, 0x222222, 24, 1.2, 27); for (let x = 19; x <= 29; x += 2.5) box(g, 0.15, 1.2, 1.2, 0x666666, x, 0.6, 27)
  scatter(g, bagGeo(), mat(0x2f3338), 14, (o, i) => { o.position.set(19 + i * 0.75, 1.55, 27); o.scale.setScalar(0.6) })
  box(g, 2.6, 2.4, 2.4, 0xd97706, 31, 1.2, 27); cyl(g, 1.2, 0.4, 1.2, 0x777777, 31, 3, 27)
  cyl(g, 0.6, 0.8, 11, 0xb9b4aa, 32, 5.5, 32); cyl(g, 0.65, 0.65, 0.8, 0xb91c1c, 32, 10.6, 32)
  sign(g, 'PEMILAHAN & KOMPOS', 25, 5.2, 21.7, 10); solids.push([25, 34, 9, 0.3], [34, 28, 0.3, 6], [24, 27, 5.5, 0.8], [31, 27, 1.4, 1.3])
  // instalasi pengolahan air lindi: 3 bak bundar + pipa
  for (const [i, col] of [0x2b2418, 0x4a3f27, 0x5c6b4a].entries()) {
    const x = -13 - i * 7.5
    cyl(g, 3.2, 3.2, 1.3, 0xbdb8ae, x, 0.65, 28); cyl(g, 2.9, 2.9, 0.1, col, x, 1.33, 28); box(g, 5.8, 0.1, 0.5, 0x555f66, x, 1.6, 28)
    solids.push([x, 28, 3, 3])
  }
  box(g, 20, 0.3, 0.3, 0x2563eb, -20, 0.5, 24.4); sign(g, 'IPAL AIR LINDI', -20, 3.6, 28)
  // kantor, jembatan timbang, gerbang
  box(g, 9, 3.4, 6, 0xe7e2d5, 17, 1.7, 52); box(g, 10, 0.5, 7, 0x1d4ed8, 17, 3.65, 52)
  for (const z of [50.5, 53.5]) box(g, 0.1, 1.2, 1.6, 0x1e3a5f, 12.45, 1.9, z)
  sign(g, 'KANTOR TPA', 17, 4.6, 49, 6); solids.push([17, 52, 4.5, 3])
  box(g, 5, 0.15, 9, 0x4b5563, 4, 0.1, 50); box(g, 2, 2.4, 2, 0xf1f0ea, -1, 1.2, 50); sign(g, 'JEMBATAN TIMBANG', 4, 3.6, 50, 6); solids.push([-1, 50, 1, 1])
  for (const x of [-1, 9]) box(g, 0.8, 5, 0.8, 0x14532d, x, 2.5, 62)
  sign(g, 'TPA SARIMUKTI', 4, 5.6, 62, 11)
  // jalan, antrean truk, ekskavator
  box(g, 7, 0.06, 92, 0x8a7458, 4, 0.02, 20)
  const wheel = (x, z) => { cyl(g, 0.6, 0.6, 0.4, 0x151515, x, 0.6, z).rotation.z = Math.PI / 2 }
  for (const z of [-4, 6, 36, 62]) {
    box(g, 2.4, 1.8, 2, 0xd8a21c, 4, 1.5, z - 2.6); box(g, 2.6, 1.4, 4, 0x2e7d4f, 4, 1.5, z + 0.6)
    scatter(g, bagGeo(), mat(0x26292e), 14, (o) => { o.position.set(4 + rnd(-0.9, 0.9), rnd(2.3, 2.9), z + rnd(-0.9, 2.2)) })
    for (const sx of [-1.2, 1.2]) { wheel(4 + sx, z - 2.6); wheel(4 + sx, z + 1.6) }
    solids.push([4, z - 0.4, 1.4, 3.2])
  }
  const exc = new THREE.Group(); exc.position.set(-10, 0, -14); g.add(exc)
  box(exc, 3, 0.8, 4, 0x222222, 0, 0.4, 0); box(exc, 2.4, 2, 2.4, 0xf2b705, 0, 1.8, 0.4)
  const arm = new THREE.Group(); arm.position.set(0, 2, -0.8); exc.add(arm)
  box(arm, 0.45, 0.45, 5, 0xf2b705, 0, 0.8, -2.4).rotation.x = 0.35; box(arm, 1.4, 0.8, 1, 0x444444, 0, 0, -5)
  solids.push([-10, -14, 1.6, 2])
  const marks = [[25, 28, '#ef4444', 'Pabrik'], [-20, 28, '#38bdf8', 'IPAL'], [17, 52, '#e5e7eb', 'Kantor'], [-9, 9, '#f59e0b', 'Terpilah'], [0, -32, '#a16207', 'Gunungan']]
  return { group: g, solids, marks, animate: (t) => { arm.rotation.x = Math.sin(t * 0.9) * 0.3 } }
}

/** Shot: [durasi, posisi awal, posisi akhir, titik pandang, teks] — koordinat lokal peta TPA. */
export const SHOTS = [
  [7, [30, 36, 75], [10, 26, 55], [0, 4, -10], 'TPA Sarimukti: tumpuan sampah Bandung Raya'],
  [6, [4, 3, 74], [4, 3, 44], [4, 2, 0], 'Antrean truk terus berdatangan'],
  [7, [-2, 2, 2], [-6, 9, -6], [-20, 8, -32], 'Gunungan sampah meluap melewati batas'],
  [6, [6, 6, 8], [14, 4, 16], [27, 2, 28], 'Sebagian kecil sempat dipilah dan dikomposkan'],
  [6, [-4, 8, 14], [-12, 6, 18], [-22, 0, 28], 'Air lindi harus diolah agar tidak mencemari'],
  [7, [8, 2.2, 20], [2, 1.9, 16], [-7, 1, 4], 'Setiap hari, para pekerja memilah dengan tangan'],
  [8, [0, 1.7, 22], [0, 1.7, 15], [-6, 1.5, 6], 'Kalau tidak dipilah dari rumah, semuanya berakhir di sini'],
  [6, [0, 1.7, 15], [0, 1.7, 12], [0, 1.6, -10], 'Cerita KKN kami dimulai dari depan kampus UNIKOM…'],
]
