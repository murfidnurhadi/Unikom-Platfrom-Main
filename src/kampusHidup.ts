// @ts-nocheck
/** Pekerja TPA, pedagang kaki lima seberang kampus, angkot depan kampus, dan penghalus NPC. */
import * as THREE from 'three'
import { box, mesh } from './tpaSarimukti'

/** Haluskan normal rig (sudut tajam dipertahankan) agar garis segi-segi tidak terlihat. */
export function smoothRig(rig) {
  const m = rig.mesh, geo = m?.geometry
  if (!geo || geo.userData.halus) return rig
  geo.computeVertexNormals()
  const p = geo.attributes.position, n = geo.attributes.normal, map = new Map(), v = new THREE.Vector3()
  const key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
  for (let i = 0; i < p.count; i++) { const k = key(i); if (!map.has(k)) map.set(k, []); map.get(k).push(new THREE.Vector3().fromBufferAttribute(n, i)) }
  for (let i = 0; i < p.count; i++) {
    const own = new THREE.Vector3().fromBufferAttribute(n, i)
    v.set(0, 0, 0); for (const o of map.get(key(i))) if (o.dot(own) > 0.25) v.add(o)
    v.normalize(); n.setXYZ(i, v.x, v.y, v.z)
  }
  geo.userData.halus = true
  for (const mt of [].concat(m.material)) { mt.flatShading = false; mt.needsUpdate = true }
  return rig
}

/** Pekerja di peta TPA: berjalan bolak-balik, berhenti, lalu membungkuk memilah. */
export function tpaWorkers(W, g) {
  const list = [[-6, 8, -3, 2], [12, 10, 17, 3], [19, 24, 29, 24], [-4, -6, -16, -18], [10, -8, 22, -22], [0, 12, -7, 16]].map(([x0, z0, x1, z1], i) => {
    const rig = W.makeHuman({ hat: 'cap', shirt: [0xea580c, 0x84cc16, 0x2563eb][i % 3], pants: 0x1f2937 })
    g.add(rig.group)
    return { rig, a: new THREE.Vector3(x0, 0, z0), b: new THREE.Vector3(x1, 0, z1), t: i * 2.3 }
  })
  return (dt) => {
    for (const w of list) {
      w.t += dt
      const len = w.a.distanceTo(w.b), T = len / 1.1, c = w.t % (2 * (T + 3)), back = c >= T + 3, u = back ? c - T - 3 : c
      const from = back ? w.b : w.a, to = back ? w.a : w.b, walking = u < T
      w.rig.group.position.lerpVectors(from, to, Math.min(1, u / T))
      w.rig.group.rotation.set(0, Math.atan2(from.x - to.x, from.z - to.z), 0, 'YXZ')
      if (!walking) w.rig.group.rotation.x = -0.35 * Math.sin(((u - T) / 3) * Math.PI)
      W.animateHuman(w.rig, { dt, mode: 'ground', speed: walking ? 1.1 : 0 })
    }
  }
}

function banner(g, text, col, y) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64
  const q = c.getContext('2d'); q.fillStyle = col; q.fillRect(0, 0, 256, 64); q.fillStyle = '#fff'; q.font = 'bold 28px sans-serif'; q.textAlign = 'center'; q.fillText(text, 128, 42)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), side: THREE.DoubleSide }))
  m.position.set(0, y, 0); m.rotation.y = Math.PI; g.add(m)
}
/** place([e, n]) = grup di permukaan planet. Mengembalikan fungsi update per frame. */
export function buildKampus(W, place) {
  // cari tepi selatan Jl. Dipatiukur (jalan tepat di depan kampus, n ≈ 0)
  let top = null, road = null
  for (let n = 4; n > -14; n -= 0.25) {
    if (W.isVehicleRoad(W.UF.at(16, n), 0)) { top ??= n; road = n } else if (top !== null) break
  }
  road ??= -5.5
  console.info('[kampus] tepi jalan n =', road)
  const sellers = []
  ;[['BUBUR AYAM', '#b45309'], ['KOPI KELILING', '#78350f'], ['BATAGOR', '#c2410c'], ['PECEL LELE', '#15803d'], ['WARKOP WARMINDO', '#b91c1c']].forEach(([nama, col], i) => {
    const g = place([[28, 33, 38, 43, 50][i], road - 1.8]), warkop = i === 4, w = warkop ? 3.6 : 1.8
    box(g, w, 0.8, 0.8, 0x2563eb + i * 0x231100, 0, 0.75, 0)
    if (i === 1) { box(g, 0.7, 0.5, 0.6, 0x222222, 0, 1.4, 0) } else for (let k = 0; k < 3; k++) mesh(g, new THREE.CylinderGeometry(0.16, 0.14, 0.25, 12), 0xcbd5e1, -0.5 + k * 0.5, 1.28, 0)
    for (const x of [-w / 2, w / 2]) { box(g, 0.07, 2.4, 0.07, 0x444444, x, 1.2, 0); mesh(g, new THREE.TorusGeometry(0.3, 0.06, 8, 16), 0x111111, x, 0.33, 0.35).rotation.y = Math.PI / 2 }
    box(g, w + 0.5, 0.1, 1.5, warkop ? 0x8d9298 : 0xdc2626, 0, 2.45, 0.1)
    banner(g, nama, col, 2.15)
    if (warkop) {
      box(g, w + 0.5, 2.4, 0.12, 0xfacc15, 0, 1.2, 1.4); box(g, w, 0.08, 0.3, 0x7a5032, 0, 1.5, 1.25)
      for (let k = 0; k < 8; k++) box(g, 0.25, 0.3, 0.2, [0xdc2626, 0x16a34a, 0xf97316, 0x2563eb][k % 4], -1.4 + k * 0.4, 1.7, 1.25)
    }
    if (warkop || i === 3) for (const z of [-1.2, -2]) box(g, w, 0.08, z < -1.5 ? 0.35 : 0.6, 0x9c6b48, 0, z < -1.5 ? 0.45 : 0.75, z)
    const rig = W.makeHuman({ shirt: [0xf1f5f9, 0x0f766e, 0x7c3aed, 0x1d4ed8, 0xb91c1c][i], hat: i < 3 ? 'cap' : undefined })
    rig.group.position.set(0, 0, 0.9); g.add(rig.group); sellers.push(rig)
  })
  return (dt) => {
    for (const r of sellers) W.animateHuman(r, { dt, mode: 'ground', speed: 0 })
  }
}
