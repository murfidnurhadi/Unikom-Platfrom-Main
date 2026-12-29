// @ts-nocheck
/** Angkot, mobil, dan truk detail: bodi membulat, ban bundar + velg, kaca, lampu, spion, plat. Hidung = -Z. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const MAT = new Map()
const mat = (c) => MAT.get(c) || MAT.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.2 })).get(c)

function kit() {
  const parts = new Map()
  const add = (col, geo) => { if (!parts.has(col)) parts.set(col, []); parts.get(col).push(geo.index ? geo.toNonIndexed() : geo) }
  return {
    add,
    box: (w, h, d, col, x, y, z) => add(col, new THREE.BoxGeometry(w, h, d).translate(x, y, z)),
    /** profil samping [z, y] ditarik selebar w, tepinya dibulatkan */
    profil(pts, w, col) {
      const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), b = 0.09
      add(col, new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4 }).rotateY(-Math.PI / 2).translate(w / 2 - b, 0, 0))
    },
    build(g = new THREE.Group()) { for (const [col, list] of parts) g.add(new THREE.Mesh(mergeGeometries(list), mat(col))); return g },
  }
}

function roda(r) {
  const k = kit()
  k.add(0x141416, new THREE.TorusGeometry(r - 0.11, 0.11, 12, 28).rotateY(Math.PI / 2))
  k.add(0xc9ccd2, new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.14, 24).rotateZ(Math.PI / 2))
  for (let i = 0; i < 5; i++) k.add(0x4b5058, new THREE.BoxGeometry(0.17, r * 0.95, 0.06).rotateX(i * Math.PI / 5))
  k.add(0xe5e7eb, new THREE.SphereGeometry(0.09, 12, 8))
  return k.build()
}
function pasangRoda(g, r, x, zs) {
  g.userData.wheels = []
  for (const z of zs) for (const sx of [-x, x]) { const w = roda(r); w.position.set(sx, r, z); g.add(w); g.userData.wheels.push(w) }
  return g
}
function detail(k, x, zf, zr, y) {
  for (const s of [-1, 1]) {
    k.add(0xfff2c8, new THREE.SphereGeometry(0.13, 14, 10).scale(1, 1, 0.45).translate(s * x, y, zf))
    k.box(0.22, 0.2, 0.06, 0xd8362c, s * x, y, zr)
    k.box(0.22, 0.04, 0.04, 0x1f2937, s * 0.95, y + 0.65, zf + 0.75); k.box(0.08, 0.2, 0.14, 0x1f2937, s * 1.08, y + 0.68, zf + 0.75)
  }
  for (const z of [zf, zr]) { k.box(1.7, 0.18, 0.14, 0x3a3f46, 0, y - 0.32, z); k.box(0.5, 0.14, 0.02, 0xf5f5f5, 0, y - 0.3, z + Math.sign(z) * 0.08) }
}

export function angkot(body = 0x4fae8f, stripe = 0xf2d36b) {
  const k = kit(), KACA = 0x1c2a3a
  k.profil([[-2.15, 0.42], [2.15, 0.42], [2.18, 1.2], [2.05, 1.98], [1.6, 2.14], [-1.05, 2.14], [-1.55, 1.92], [-1.98, 1.22], [-2.17, 1.02]], 1.72, body)
  for (const z of [-0.65, 0.25, 1.15]) k.box(1.76, 0.52, 0.78, KACA, 0, 1.63, z)
  k.add(KACA, new THREE.BoxGeometry(1.5, 0.72, 0.05).rotateX(0.55).translate(0, 1.58, -1.8))
  k.box(1.5, 0.5, 0.04, KACA, 0, 1.6, 2.15)
  k.box(1.76, 0.16, 4.1, stripe, 0, 1.06, 0)
  k.box(0.03, 1.45, 0.8, 0x0f1115, -0.87, 1.22, -0.15)                  // pintu penumpang terbuka (kiri)
  for (const x of [-0.6, 0.6]) k.box(0.05, 0.05, 1.9, 0x9aa0a8, x, 2.24, 0.35)
  k.box(0.8, 0.22, 0.3, 0xffffff, 0, 2.28, -0.85)                        // lampu trayek
  k.box(0.9, 0.2, 0.04, 0x111827, 0, 0.82, -2.2)
  detail(k, 0.6, -2.19, 2.2, 0.82)
  return pasangRoda(k.build(), 0.36, 0.84, [-1.38, 1.38])
}
export function mobil(body = 0xe8e8ec) {
  const k = kit(), KACA = 0x1c2a3a
  k.profil([[-2.2, 0.4], [2.2, 0.4], [2.22, 1.02], [1.85, 1.1], [1.25, 1.66], [-0.45, 1.66], [-1.15, 1.08], [-2.05, 0.94], [-2.22, 0.75]], 1.76, body)
  for (const z of [-0.2, 0.75]) k.box(1.8, 0.38, 0.82, KACA, 0, 1.34, z)
  k.add(KACA, new THREE.BoxGeometry(1.5, 0.76, 0.05).rotateX(0.88).translate(0, 1.38, -0.83))
  k.add(KACA, new THREE.BoxGeometry(1.5, 0.66, 0.05).rotateX(-0.82).translate(0, 1.39, 1.58))
  detail(k, 0.6, -2.23, 2.23, 0.74)
  return pasangRoda(k.build(), 0.34, 0.83, [-1.4, 1.4])
}
export function truk(kabin, bak, tinggi) {
  const k = kit()
  k.profil([[-2.4, 0.6], [-0.95, 0.6], [-0.95, 2.15], [-2.05, 2.15], [-2.42, 1.4]], 1.9, kabin)
  k.box(1.94, 0.5, 0.7, 0x1c2a3a, 0, 1.75, -1.55)
  k.add(0x1c2a3a, new THREE.BoxGeometry(1.6, 0.62, 0.05).rotateX(0.46).translate(0, 1.78, -2.25))
  k.box(1.5, 0.18, 4.4, 0x222428, 0, 0.66, 0)
  k.box(2, 0.12, 3.1, bak, 0, 0.82, 0.8)
  for (const x of [-0.95, 0.95]) { k.box(0.1, tinggi, 3.1, bak, x, 0.85 + tinggi / 2, 0.8); for (let z = -0.6; z < 2.4; z += 0.6) k.box(0.14, tinggi, 0.08, 0x333a40, x, 0.85 + tinggi / 2, z) }
  for (const z of [-0.72, 2.32]) k.box(2, tinggi, 0.1, bak, 0, 0.85 + tinggi / 2, z)
  detail(k, 0.68, -2.45, 2.38, 0.95)
  return pasangRoda(k.build(), 0.42, 0.9, [-1.65, 1.55])
}
