// @ts-nocheck
/**
 * npcQuest.ts — Gameplay: quest "KKN Berdampak: Lampu Kuning Sarimukti", dialog, pejalan kaki,
 * dan motor parkir/tunggangan. Dipisahkan dari unikomTiles.ts (section "GAMEPLAY" asli).
 *
 * Modul ini sudah memakai WORLD lewat antarmuka publiknya saja (bukan lewat closure
 * internal createParisWorld), jadi pemisahannya bersih: unikomTiles.ts tinggal
 * memanggil setWorld(world) sekali setelah dunia selesai dibangun, lalu
 * spawnGameplay()/updateGameplay() seperti sebelumnya.
 */
import * as THREE from 'three'
import { R, Q, isTouch, isMobile } from './worldConfig'

/** Subset antarmuka publik WORLD (hasil createParisWorld) yang dibutuhkan modul ini. */
export interface WorldHandle {
  planet: THREE.Group
  UF: any
  KF: any
  orient: (obj: THREE.Object3D, up: THREE.Vector3, forward: THREE.Vector3) => void
  tangentFrame: (up: THREE.Vector3) => { east: THREE.Vector3; north: THREE.Vector3 }
  expmap: (p: THREE.Vector3, t: THREE.Vector3, dist: number, out?: THREE.Vector3) => THREE.Vector3
  forwardAt: (dir: THREE.Vector3, yawDeg: number) => THREE.Vector3
  onWalkway: (d: THREE.Vector3) => boolean
  walkHeight: (d: THREE.Vector3, ref?: number) => number
  isVehicleRoad: (d: THREE.Vector3, margin?: number) => boolean
  colFree: (d: THREE.Vector3, r: number) => boolean
  makeHuman: (o?: any) => any
  animateHuman: (rig: any, s: any) => void
  makeMotorbike: (color?: number, shield?: number) => { group: THREE.Group; wheels: THREE.Object3D[] }
}

let WORLD: WorldHandle | null = null
let ready = false

/** Dipanggil unikomTiles.ts sekali setelah createParisWorld() selesai & build() sukses. */
export function setWorld(world: WorldHandle, isReady = true) {
  WORLD = world
  ready = isReady
}

const _q = new THREE.Quaternion()
/** Arah satuan (lokal planet) di bawah titik datar (x, z). Sama seperti localDirAt() di unikomTiles.ts. */
function localDirAt(x: number, z: number, out: THREE.Vector3) {
  const p = WORLD!.planet
  const dx = x - p.position.x, dz = z - p.position.z
  out.set(dx, Math.sqrt(Math.max(1, R * R - dx * dx - dz * dz)), dz).normalize()
  return out.applyQuaternion(_q.copy(p.quaternion).invert())
}

interface NpcEntry {
  id: string; name: string; role: string
  rig: any; root: THREE.Object3D; dir: THREE.Vector3; h: number; marker: THREE.Mesh
}
type Option = { label: string; ok?: boolean; reply: string }
type Step = { text: string; options?: Option[] }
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
  stage: 0,
  clues: new Set<string>(),
  persuaded: new Set<string>(),
  sortIdx: 0,
  steps: [] as Step[],
  onDone: null as null | (() => void),
  feedback: null as null | { text: string; ok: boolean },
  pile: null as THREE.Group | null,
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
    width: isTouch ? 'min(420px, 80vw)' : 'min(520px, 92vw)', padding: isTouch ? '8px 12px' : '12px 16px', maxHeight: '45vh', overflowY: 'auto', borderRadius: '14px', background: 'rgba(15,23,42,0.92)',
    border: '1px solid rgba(56,189,248,0.45)', color: '#e2e8f0', font: `500 ${isTouch ? 12 : 14}px/1.45 system-ui, sans-serif`,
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
  hud.style.whiteSpace = 'pre-line'
  GAME.hud = hud
  window.removeEventListener('keydown', onChoiceKey)
  window.addEventListener('keydown', onChoiceKey)
  refreshMission()
}

/* =====================================================================
   QUEST: LAMPU KUNING SARIMUKTI
   0 briefing → 1 selidiki (3 narasumber) → 2 pilah (8 benda) → 3 kompos
   → 4 ajak (5 warga) → 5 lapor → 6 selesai
   Persentase tumpukan adalah angka permainan, bukan data nyata.
   ===================================================================== */
const CLUES: Record<string, string[]> = {
  bu_imas: ['Sisa sayur dan nasi dari warung saya paling berat. Semuanya masuk satu kresek dengan plastik.', 'Kalau sudah tercampur, susah diolah lagi.'],
  kang_ujang: ['Gerobak saya penuh terus, padahal jatah angkut ke TPA terbatas.', 'Kalau dipilah dari rumah, yang harus diangkut jauh lebih sedikit.'],
  asep: ['Anak kos sering pesan makanan. Gelas plastik dan styrofoam menumpuk.', 'Jujur, kami belum tahu mana yang masih bisa didaur ulang.'],
}
const CATS = ['Organik', 'Anorganik (daur ulang)', 'Residu', 'B3 (berbahaya)']
const ITEMS: [string, number, string][] = [
  ['Kulit pisang', 0, 'Sisa tanaman bisa membusuk dan dijadikan kompos.'],
  ['Botol plastik kosong yang sudah dibilas', 1, 'Botol bersih dan kering bisa disetor ke bank sampah.'],
  ['Baterai bekas', 3, 'Baterai mengandung bahan berbahaya, kumpulkan terpisah.'],
  ['Popok sekali pakai bekas', 2, 'Kotor dan campuran bahan, sulit didaur ulang.'],
  ['Kardus kering', 1, 'Kardus kering bisa didaur ulang.'],
  ['Sisa nasi', 0, 'Sisa makanan termasuk organik. Lebih baik lagi: ambil secukupnya.'],
  ['Lampu neon rusak', 3, 'Mengandung merkuri, jangan dipecahkan atau dicampur.'],
  ['Styrofoam bekas makanan berminyak', 2, 'Kotor dan sulit didaur ulang. Bawa wadah sendiri.'],
]
const WARGA: Record<string, { say: string; good: string; bad: string[]; thanks: string }> = {
  warga1: { say: 'Buat apa dipilah? Nanti di truk juga dicampur lagi.', good: 'Yang organik kita olah di sini, yang daur ulang ke bank sampah. Jadi tidak ikut ke truk.', bad: ['Pokoknya harus nurut aturan, Pak.', 'Ya sudah, dibakar saja di halaman.'], thanks: 'Oh, jadi ada tujuannya. Saya coba.' },
  warga2: { say: 'Saya sibuk, tidak sempat memilah.', good: 'Mulai dari dua wadah saja, Bu: basah dan kering.', bad: ['Ibu memang kurang peduli lingkungan.', 'Buang saja ke selokan, nanti terbawa air.'], thanks: 'Kalau cuma dua wadah, bisa.' },
  warga3: { say: 'Kompos itu bau dan mengundang lalat.', good: 'Tutup rapat, tambahkan daun kering, dan jangan masukkan daging atau minyak.', bad: ['Tahan saja baunya demi lingkungan.', 'Siram air yang banyak supaya cepat busuk.'], thanks: 'Baik, nanti saya tambah daun kering.' },
  warga4: { say: 'Saya sudah bayar iuran sampah. Itu urusan petugas.', good: 'Iuran membantu pengangkutan, tapi TPA sudah penuh. Kita perlu kurangi dari sumbernya.', bad: ['Kalau begitu berhenti bayar saja.', 'Suruh saja petugasnya kerja dua kali.'], thanks: 'Saya baru tahu TPA-nya sudah penuh.' },
  warga5: { say: 'Plastik sekali pakai itu praktis.', good: 'Tas dan botol sendiri juga praktis kalau selalu disimpan di ransel atau motor.', bad: ['Orang yang pakai plastik harus dimarahi.', 'Pakai dua lapis supaya tidak sobek.'], thanks: 'Mulai besok tasnya saya taruh di jok motor.' },
}

/** Sisa tumpukan (persen) berdasarkan kemajuan. */
function pileLeft() {
  if (GAME.stage >= 6) return 0
  return 100 - (GAME.stage > 2 ? 20 : 0) - (GAME.stage > 3 ? 20 : 0) - GAME.persuaded.size * 8
}

/** NPC yang punya tugas saat ini (diberi tanda kuning). */
function isTarget(id: string) {
  switch (GAME.stage) {
    case 0: case 5: return id === 'pak_toto'
    case 1: return id in CLUES && !GAME.clues.has(id)
    case 2: return id === 'yuda'
    case 3: return id === 'kang_ujang'
    case 4: return id in WARGA && !GAME.persuaded.has(id)
    default: return false
  }
}

function refreshMission() {
  const left = pileLeft()
  if (GAME.pile) { GAME.pile.visible = left > 0; GAME.pile.scale.setScalar(Math.max(0.01, left / 100)) }
  for (const n of GAME.npcs) n.marker.visible = isTarget(n.id)
  if (!GAME.hud) return
  const text = [
    'KKN hari pertama: temui Pak Toto di Jl. Dipatiukur',
    `Survei kampung belakang kampus (${GAME.clues.size}/3): Bu Imas, Kang Ujang (di Kebun KKN), Asep`,
    'Pilah sampah bersama Pak Yuda di Jl. Tubagus Ismail Bawah',
    'Belajar membuat kompos dengan Kang Ujang di Kebun KKN (utara Gg. KKN 1)',
    `Ajak warga (${GAME.persuaded.size}/5)`,
    'Lapor ke Pak Toto',
    'KKN selesai! Kampung belakang kampus bersih',
  ][GAME.stage]
  GAME.hud.textContent = `Misi: ${text}\nTumpukan sampah: ${left}%`
}

/** Susun percakapan untuk NPC sesuai tahap. */
function talkTo(n: NpcEntry): { steps: Step[]; done?: () => void } {
  const say = (...t: string[]): Step[] => t.map((text) => ({ text }))
  if (!isTarget(n.id)) return { steps: say(GAME.stage >= 6 ? 'Gangnya enak dilewati sekarang. Jangan berhenti memilah, ya.' : 'Cek petunjuk misi, lalu cari orang yang bertanda kuning.') }
  if (GAME.stage === 0) return {
    steps: say('Per 23 Desember 2026, Sekda Jawa Barat menyatakan TPA Sarimukti sudah penuh.', 'Bandung Raya disebut "lampu kuning" darurat sampah. Tumpukan di dekat kampus kita juga makin tinggi.', 'Program KKN-mu di kampung belakang kampus. Lewat gang di ujung Dipatiukur, lalu tanyai Bu Imas, Kang Ujang, dan Pak Asep.'),
    done: () => { GAME.stage = 1 },
  }
  if (GAME.stage === 1) return { steps: say(...CLUES[n.id]), done: () => { GAME.clues.add(n.id); if (GAME.clues.size === 3) GAME.stage = 2 } }
  if (GAME.stage === 2) return {
    steps: ITEMS.map(([item, cat, why], i) => ({
      text: `(${i + 1}/${ITEMS.length}) ${item} masuk kategori apa?`,
      options: CATS.map((label, c) => ({ label, ok: c === cat, reply: c === cat ? `Benar. ${why}` : 'Belum tepat. Bisa membusuk, bisa didaur ulang, sulit diolah, atau berbahaya?' })),
    })).slice(GAME.sortIdx),            // lanjut dari benda terakhir bila percakapan sempat ditinggal
    done: () => { GAME.stage = 3 },
  }
  if (GAME.stage === 3) return {
    steps: [{ text: 'Sampah organik sudah terkumpul. Bagaimana cara mengomposnya?', options: [
      { label: 'Semua sampah dapur dan plastik ditimbun jadi satu', reply: 'Plastik tidak terurai jadi kompos. Coba lagi.' },
      { label: 'Sisa sayur dan buah dicampur daun kering, ditutup, diaduk berkala', ok: true, reply: 'Tepat. Daun kering mengimbangi bahan basah, pengadukan memberi udara.' },
      { label: 'Daging dan minyak bekas ditaruh di ember terbuka', reply: 'Itu mengundang bau dan hama. Coba lagi.' },
    ] }],
    done: () => { GAME.stage = 4 },
  }
  if (GAME.stage === 4) {
    const w = WARGA[n.id]
    const options: Option[] = [
      { label: w.good, ok: true, reply: w.thanks },
      ...w.bad.map((label) => ({ label, reply: 'Hmm, saya jadi malas. Coba jelaskan dengan cara lain.' })),
    ]
    const k = Number(n.id.slice(-1)) % options.length      // posisi jawaban benar berbeda tiap warga
    return { steps: [{ text: w.say, options: [...options.slice(k), ...options.slice(0, k)] }], done: () => { GAME.persuaded.add(n.id); if (GAME.persuaded.size === 5) GAME.stage = 5 } }
  }
  return {
    steps: say('Tumpukannya jauh berkurang. Warga sudah mulai memilah dan mengompos.', 'Ingat urutannya: kurangi, pakai ulang, baru daur ulang. Terima kasih!'),
    done: () => { GAME.stage = 6 },
  }
}

/** Benar bila dialog sedang menunggu pemain memilih jawaban. */
export const activeNpcId = () => (GAME.dialogOpen ? GAME.active?.id : null)
const choosing = () => !GAME.feedback && !!GAME.steps[GAME.dialogLine]?.options

function showDialog() {
  const n = GAME.active, st = GAME.steps[GAME.dialogLine]
  if (!n || !GAME.dlg || !st) return
  GAME.dlg.style.display = 'block'
  GAME.dlg.innerHTML =
    `<strong style="color:#38bdf8">${n.name}</strong> <span style="opacity:.7;font-size:12px">${n.role}</span>` +
    `<div style="margin-top:6px">${GAME.feedback ? GAME.feedback.text : st.text}</div>`
  if (choosing()) st.options!.forEach((o, i) => {
    const b = document.createElement('button')
    b.textContent = `${i + 1}. ${o.label}`
    Object.assign(b.style, { display: 'block', width: '100%', textAlign: 'left', marginTop: isTouch ? '4px' : '6px', padding: isTouch ? '5px 8px' : '8px 10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(56,189,248,0.14)', color: '#f8fafc', cursor: 'pointer', font: 'inherit' })
    b.onclick = (ev) => { ev.stopPropagation(); choose(i) }
    GAME.dlg!.appendChild(b)
  })
  const hint = document.createElement('div')
  Object.assign(hint.style, { marginTop: '8px', fontSize: '11px', opacity: '.65' })
  hint.textContent = choosing() ? (isTouch ? 'Ketuk jawaban' : 'Klik jawaban atau tekan angkanya') : (isTouch ? 'Ketuk untuk lanjut' : 'Klik atau tekan F untuk lanjut')
  GAME.dlg.appendChild(hint)
}

function choose(i: number) {
  if (!GAME.dialogOpen || !choosing()) return
  const o = GAME.steps[GAME.dialogLine].options![i]
  if (!o) return
  GAME.feedback = { text: o.reply, ok: !!o.ok }
  if (o.ok && GAME.stage === 2) GAME.sortIdx++
  // jawaban benar langsung dihitung, sekalipun pemain pergi sebelum menutup dialog
  if (o.ok && GAME.dialogLine === GAME.steps.length - 1) { GAME.onDone?.(); GAME.onDone = null; refreshMission() }
  showDialog()
}

function onChoiceKey(ev: KeyboardEvent) {
  if (ev.key.toLowerCase() === 'm' && !ev.repeat) return toggleMap()
  if (ev.key === 'Escape' && NAV.big) return toggleMap()
  const i = ['1', '2', '3', '4'].indexOf(ev.key)
  if (i >= 0) choose(i)
}

function closeDialog() {
  GAME.dialogOpen = false
  GAME.dialogLine = 0
  GAME.active = null
  GAME.feedback = null
  GAME.steps = []
  GAME.onDone = null
  if (GAME.dlg) GAME.dlg.style.display = 'none'
}

function advanceDialog() {
  if (!GAME.active) return closeDialog()
  if (choosing()) return
  const f = GAME.feedback
  GAME.feedback = null
  if (f && !f.ok) return showDialog()                 // salah: ulangi pertanyaan yang sama
  GAME.dialogLine++
  if (GAME.dialogLine >= GAME.steps.length) {
    GAME.onDone?.()
    closeDialog()
    return refreshMission()
  }
  showDialog()
}

/* =====================================================================
   NAVIGASI: panah arah + jarak rute, dan peta mini interaktif (klik / tombol M).
   Semua perhitungan dalam meter kerangka kampus (e = timur, n = utara).
   Rute dicari dengan A* pada petak 1,5 m sehingga memutari bangunan.
   ===================================================================== */
const NAV = {
  cell: 1.5, e0: -198, n0: -58, w: 264, h: 172,
  free: null as Uint8Array | null, bg: null as HTMLCanvasElement | null,
  map: null as HTMLCanvasElement | null, arrow: null as HTMLDivElement | null,
  big: false, path: [] as [number, number][], target: null as NpcEntry | null, t: 0, name: '',
  goal: null as null | [number, number], pin: null as null | { e: number; n: number; name: string },
  full: null as HTMLDivElement | null, fullCv: null as HTMLCanvasElement | null,
  me: [0, 0] as [number, number], cx: 0, cy: 0, zoom: 1.8,
}
const cellOf = (e: number, n: number): [number, number] => [
  Math.max(0, Math.min(NAV.w - 1, Math.floor((e - NAV.e0) / NAV.cell))),
  Math.max(0, Math.min(NAV.h - 1, Math.floor((n - NAV.n0) / NAV.cell))),
]
const centerOf = (k: number): [number, number] => [NAV.e0 + (k % NAV.w + 0.5) * NAV.cell, NAV.n0 + (Math.floor(k / NAV.w) + 0.5) * NAV.cell]

/** Petakan sekali area yang bisa dilalui, sekaligus gambar latar peta. */
function buildNavGrid() {
  NAV.free = new Uint8Array(NAV.w * NAV.h)
  const bg = document.createElement('canvas'); bg.width = NAV.w; bg.height = NAV.h
  const g = bg.getContext('2d')!
  for (let k = 0; k < NAV.free.length; k++) {
    const [e, n] = centerOf(k), d = WORLD!.UF.at(e, n)
    const inside = Math.hypot(e, n - 14) <= 195, open = inside && WORLD!.colFree(d, 0.35)
    NAV.free[k] = open ? 1 : 0
    g.fillStyle = !inside ? '#0f172a' : !open ? '#94a3b8' : WORLD!.isVehicleRoad(d, 0) ? '#475569' : '#2f4a3a'
    g.fillRect(k % NAV.w, NAV.h - 1 - Math.floor(k / NAV.w), 1, 1)
  }
  NAV.bg = bg
}

/** A* 8 arah. Mengembalikan titik-titik (e, n) dari asal ke tujuan, atau null bila tak tersambung. */
function findPath(from: [number, number], to: [number, number]): [number, number][] | null {
  const { w, h, free } = NAV
  const [sx, sy] = cellOf(...from), [tx, ty] = cellOf(...to), start = sy * w + sx, goal = ty * w + tx
  const cost = new Float32Array(w * h).fill(Infinity), prev = new Int32Array(w * h).fill(-1), done = new Uint8Array(w * h)
  const heap: [number, number][] = []
  const push = (f: number, k: number) => {
    let i = heap.push([f, k]) - 1
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= f) break; heap[i] = heap[p]; i = p }
    heap[i] = [f, k]
  }
  const pop = () => {
    const top = heap[0], last = heap.pop()!
    if (heap.length) {
      let i = 0
      for (;;) {
        let c = i * 2 + 1
        if (c >= heap.length) break
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++
        if (heap[c][0] >= last[0]) break
        heap[i] = heap[c]; i = c
      }
      heap[i] = last
    }
    return top
  }
  cost[start] = 0; push(0, start)
  while (heap.length) {
    const k = pop()[1]
    if (k === goal) {
      const out: [number, number][] = [to]
      for (let c = prev[k]; c >= 0 && c !== start; c = prev[c]) out.push(centerOf(c))
      out.push(from)
      return out.reverse()
    }
    if (done[k]) continue
    done[k] = 1
    const x = k % w, y = Math.floor(k / w)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (!free![j] && j !== goal) continue
      if (dx && dy && (!free![y * w + nx] || !free![ny * w + x])) continue    // jangan memotong sudut dinding
      const c = cost[k] + (dx && dy ? 1.414 : 1)
      if (c < cost[j]) { cost[j] = c; prev[j] = k; push(c + Math.hypot(nx - tx, ny - ty), j) }
    }
  }
  return null
}

/** CSS proyek bisa menimpa ukuran semua <canvas>, jadi ukuran dipasang dengan !important. */
function fixSize(el: HTMLElement, w: string, h: string) {
  el.style.setProperty?.('width', w, 'important')
  el.style.setProperty?.('height', h, 'important')
}
const miniSize = () => (isTouch ? 108 : 160)

function mountNav() {
  for (const id of ['unikomMap', 'unikomArrow', 'unikomBigMap']) document.getElementById(id)?.remove()
  NAV.big = false; NAV.pin = null
  const S = miniSize()

  // ---- minimap kiri atas (gaya Mobile Legends): pemain selalu di tengah ----
  const map = document.createElement('canvas')
  map.id = 'unikomMap'
  map.width = map.height = 320
  Object.assign(map.style, { position: 'fixed', left: '10px', top: '10px', borderRadius: '12px', border: '2px solid rgba(255,209,102,0.8)', cursor: 'pointer', zIndex: '55', touchAction: 'none' })
  fixSize(map, S + 'px', S + 'px')
  map.onclick = (ev) => { ev.stopPropagation(); toggleMap() }
  swallow(map)
  document.body.appendChild(map)
  NAV.map = map
  // geser HUD lokasi & misi ke kanan minimap
  const loc = document.getElementById('unikomLocationHUD')
  if (loc) Object.assign(loc.style, { left: S + 22 + 'px', top: '10px', fontSize: isTouch ? '11px' : '13px', padding: '5px 10px' })
  if (GAME.hud) Object.assign(GAME.hud.style, { left: S + 22 + 'px', top: '46px', maxWidth: `min(320px, calc(100vw - ${S + 34}px))`, fontSize: isTouch ? '11px' : '12px' })

  // ---- peta layar penuh (gaya Genshin): geser, perbesar, tandai tujuan ----
  const full = document.createElement('div')
  full.id = 'unikomBigMap'
  Object.assign(full.style, { position: 'fixed', inset: '0', background: '#0f172a', zIndex: '200', display: 'none', touchAction: 'none' })
  swallow(full)
  const cv = document.createElement('canvas')
  Object.assign(cv.style, { display: 'block', cursor: 'grab', touchAction: 'none' })
  fixSize(cv, '100%', '100%')
  full.appendChild(cv)
  const button = (label: string, pos: Record<string, string>, fn: () => void) => {
    const b = document.createElement('button')
    b.textContent = label
    Object.assign(b.style, { position: 'absolute', minWidth: '38px', height: '38px', padding: '0 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.4)', background: 'rgba(15,23,42,0.85)', color: '#f8fafc', font: '700 15px system-ui, sans-serif', cursor: 'pointer', ...pos })
    b.onclick = (ev) => { ev.stopPropagation(); fn() }
    full.appendChild(b)
  }
  button('✕', { right: '14px', top: '14px' }, () => toggleMap())
  button('+', { right: '14px', bottom: '110px' }, () => zoomBy(1.35))
  button('−', { right: '14px', bottom: '64px' }, () => zoomBy(1 / 1.35))
  button('Hapus tanda', { right: '14px', bottom: '14px' }, () => { NAV.pin = null; NAV.t = 0 })

  // seret = geser, cubit / roda = zoom, ketuk = tandai
  const fingers = new Map<number, [number, number]>()
  let moved = 0
  cv.onpointerdown = (ev) => { cv.setPointerCapture?.(ev.pointerId); if (!fingers.size) moved = 0; fingers.set(ev.pointerId, [ev.clientX, ev.clientY]) }
  cv.onpointermove = (ev) => {
    const old = fingers.get(ev.pointerId)
    if (!old) return
    const other = [...fingers].find(([id]) => id !== ev.pointerId)?.[1]
    if (other) {
      const a = Math.hypot(old[0] - other[0], old[1] - other[1]), b = Math.hypot(ev.clientX - other[0], ev.clientY - other[1])
      if (a > 10) zoomBy(b / a)
      moved = 99
    } else {
      const k = fullScale()
      NAV.cx -= (ev.clientX - old[0]) / k
      NAV.cy += (ev.clientY - old[1]) / k
      moved += Math.abs(ev.clientX - old[0]) + Math.abs(ev.clientY - old[1])
    }
    fingers.set(ev.pointerId, [ev.clientX, ev.clientY])
  }
  cv.onpointerup = (ev) => { fingers.delete(ev.pointerId); if (!fingers.size && moved < 8) tapMap(ev.clientX, ev.clientY) }
  cv.onpointercancel = (ev) => fingers.delete(ev.pointerId)
  cv.onwheel = (ev) => { ev.preventDefault(); zoomBy(ev.deltaY < 0 ? 1.15 : 1 / 1.15) }
  document.body.appendChild(full)
  NAV.full = full; NAV.fullCv = cv

  const arrow = document.createElement('div')
  arrow.id = 'unikomArrow'
  Object.assign(arrow.style, { position: 'fixed', left: '50%', top: '18%', transform: 'translateX(-50%)', textAlign: 'center', color: '#ffd166', font: `700 ${isTouch ? 12 : 14}px system-ui, sans-serif`, textShadow: '0 1px 6px #000', pointerEvents: 'none', zIndex: '40' })
  arrow.innerHTML = `<div id="unikomArrowIcon" style="font-size:${isTouch ? 30 : 42}px;line-height:1">▲</div><div id="unikomArrowText"></div>`
  document.body.appendChild(arrow)
  NAV.arrow = arrow
}
/** Sentuhan pada peta tidak boleh diteruskan ke kontrol jalan / kamera. */
function swallow(el: HTMLElement) {
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'touchmove', 'click', 'wheel']) el.addEventListener?.(t, (ev) => ev.stopPropagation())
}
const fullScale = () => Math.min(innerWidth / (NAV.w * NAV.cell), innerHeight / (NAV.h * NAV.cell)) * NAV.zoom
function zoomBy(f: number) { NAV.zoom = Math.max(1, Math.min(6, NAV.zoom * f)) }
function toggleMap() {
  if (!NAV.full) return
  NAV.big = !NAV.big
  NAV.full.style.display = NAV.big ? 'block' : 'none'
  if (NAV.big) { document.exitPointerLock?.(); NAV.cx = NAV.me[0]; NAV.cy = NAV.me[1]; NAV.zoom = 1.8 }
  NAV.t = 0
}
/** Ketuk NPC = lacak NPC itu; ketuk tempat lain = pasang tanda tujuan. */
function tapMap(px: number, py: number) {
  const k = fullScale(), e = NAV.cx + (px - innerWidth / 2) / k, n = NAV.cy - (py - innerHeight / 2) / k
  let pin = { e, n, name: 'Tanda' }, bd = 24 / k
  for (const npc of GAME.npcs) {
    const [ne, nn] = WORLD!.UF.inv(npc.dir), d = Math.hypot(ne - e, nn - n)
    if (d < bd) { bd = d; pin = { e: ne, n: nn, name: npc.name } }
  }
  NAV.pin = pin
  NAV.t = 0
}

/** Dipanggil tiap frame: perbarui rute (2x per detik), panah, dan peta. */
function updateNav(dt: number, pos: THREE.Vector3, fwd?: THREE.Vector3) {
  if (!NAV.map || !NAV.free) return
  const toUF = (x: number, z: number): [number, number] => WORLD!.UF.inv(localDirAt(x, z, new THREE.Vector3()))
  const me = toUF(pos.x, pos.z)
  const ahead = fwd ? toUF(pos.x + fwd.x * 3, pos.z + fwd.z * 3) : [me[0], me[1] + 3]
  const hl = Math.hypot(ahead[0] - me[0], ahead[1] - me[1]) || 1
  const he = (ahead[0] - me[0]) / hl, hn = (ahead[1] - me[1]) / hl
  NAV.me = me
  if (NAV.pin && !NAV.big && Math.hypot(NAV.pin.e - me[0], NAV.pin.n - me[1]) < 3) { NAV.pin = null; NAV.t = 0 }   // sudah sampai

  NAV.t -= dt
  if (NAV.t <= 0 || (!NAV.pin && NAV.target && !isTarget(NAV.target.id))) {
    NAV.t = 0.5
    let best: NpcEntry | null = null, bd = Infinity
    for (const n of GAME.npcs) {
      if (!isTarget(n.id)) continue
      const [e, nn] = WORLD!.UF.inv(n.dir), d = Math.hypot(e - me[0], nn - me[1])
      if (d < bd) { bd = d; best = n }
    }
    NAV.target = best
    let goal: [number, number] | null = null
    if (NAV.pin) { goal = [NAV.pin.e, NAV.pin.n]; NAV.name = NAV.pin.name }
    else if (best) { goal = WORLD!.UF.inv(best.dir); NAV.name = best.name }
    NAV.goal = goal
    NAV.path = goal ? findPath(me, goal) ?? [me, goal] : []
  }

  const icon = document.getElementById('unikomArrowIcon'), text = document.getElementById('unikomArrowText')
  NAV.arrow!.style.display = NAV.goal && !GAME.dialogOpen && !NAV.big ? 'block' : 'none'
  if (NAV.goal && NAV.path.length) {
    let len = 0, prev = me, aim: [number, number] | null = null
    for (const p of NAV.path.slice(1)) {
      len += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p
      if (!aim && Math.hypot(p[0] - me[0], p[1] - me[1]) >= 5) aim = p       // arahkan ke belokan ±5 m di depan
    }
    aim ??= NAV.path[NAV.path.length - 1]
    const te = aim[0] - me[0], tn = aim[1] - me[1]
    const angle = Math.atan2(te * hn - tn * he, te * he + tn * hn)            // + = belok kanan
    if (icon) icon.style.transform = `rotate(${angle}rad)`
    if (text) text.textContent = `${NAV.name} · ${Math.round(len)} m`
  }
  if (NAV.big) drawFull(me, he, hn)
  else drawMini(me, he, hn)
}

type Proj = (e: number, n: number) => [number, number]
/** Gambar latar, rute, NPC, tanda, dan pemain. s = skala ukuran ikon. */
function drawLayers(g: CanvasRenderingContext2D, P: Proj, k: number, me: [number, number], he: number, hn: number, s: number, names: boolean) {
  g.imageSmoothingEnabled = false
  g.drawImage(NAV.bg!, ...P(NAV.e0, NAV.n0 + NAV.h * NAV.cell), NAV.w * NAV.cell * k, NAV.h * NAV.cell * k)
  if (NAV.path.length) {
    g.strokeStyle = '#ffd166'; g.lineWidth = 4 * s; g.setLineDash([9 * s, 6 * s]); g.beginPath()
    g.moveTo(...P(...me))
    for (const p of NAV.path.slice(1)) g.lineTo(...P(...p))
    g.stroke(); g.setLineDash([])
  }
  for (const n of GAME.npcs) {
    const [x, y] = P(...(WORLD!.UF.inv(n.dir) as [number, number])), on = isTarget(n.id)
    g.fillStyle = on ? '#ffd166' : '#e2e8f0'; g.beginPath(); g.arc(x, y, (on ? 7 : 4) * s, 0, 7); g.fill()
    if (names) { g.font = `700 ${12 * s}px system-ui`; g.textAlign = 'center'; g.fillText(n.name, x, y - 10 * s) }
  }
  if (NAV.pin) { g.strokeStyle = '#f43f5e'; g.lineWidth = 3 * s; g.beginPath(); g.arc(...P(NAV.pin.e, NAV.pin.n), 10 * s, 0, 7); g.stroke() }
  g.save(); g.translate(...P(...me)); g.rotate(Math.atan2(he, hn)); g.scale(s, s)
  g.fillStyle = '#38bdf8'; g.strokeStyle = '#fff'; g.lineWidth = 2
  g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke()
  g.restore()
}
function drawMini(me: [number, number], he: number, hn: number) {
  const c = NAV.map!, g = c.getContext('2d')!, S = c.width, R_VIEW = 40, k = S / (R_VIEW * 2)
  const P: Proj = (e, n) => [S / 2 + (e - me[0]) * k, S / 2 - (n - me[1]) * k]
  const s = S / miniSize()
  g.fillStyle = '#0f172a'; g.fillRect(0, 0, S, S)
  drawLayers(g, P, k, me, he, hn, s, false)
  if (NAV.goal) {      // tujuan di luar jangkauan: tempel titik di tepi minimap
    const de = NAV.goal[0] - me[0], dn = NAV.goal[1] - me[1], far = Math.max(Math.abs(de), Math.abs(dn))
    if (far > R_VIEW) {
      const f = (R_VIEW - 4) / far
      g.fillStyle = '#ffd166'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(...P(me[0] + de * f, me[1] + dn * f), 8 * s, 0, 7); g.fill(); g.stroke()
    }
  }
}
function drawFull(me: [number, number], he: number, hn: number) {
  const c = NAV.fullCv!, dpr = Math.min(2, devicePixelRatio || 1)
  const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr)
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
  const g = c.getContext('2d')!, k = fullScale() * dpr
  const P: Proj = (e, n) => [W / 2 + (e - NAV.cx) * k, H / 2 - (n - NAV.cy) * k]
  g.fillStyle = '#0f172a'; g.fillRect(0, 0, W, H)
  drawLayers(g, P, k, me, he, hn, dpr, true)
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = `700 ${15 * dpr}px system-ui`
  g.fillText('Peta Kampus UNIKOM · utara di atas', 16 * dpr, 28 * dpr)
  g.font = `500 ${11 * dpr}px system-ui`
  g.fillText('Ketuk untuk menandai tujuan · seret untuk menggeser', 16 * dpr, 46 * dpr)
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
    else return { kind: 'next', label: choosing() ? 'Pilih jawaban' : 'Lanjut', key: 'E' }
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
    const talk = talkTo(npc)
    GAME.active = npc; GAME.dialogOpen = true; GAME.dialogLine = 0
    GAME.steps = talk.steps; GAME.onDone = talk.done ?? null; GAME.feedback = null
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
  GAME.stage = 0
  GAME.sortIdx = 0
  GAME.clues.clear()
  GAME.persuaded.clear()
  NAV.pin = null; NAV.t = 0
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

export function spawnGameplay() {
  const W = WORLD, planet = W.planet
  mountGameUI()
  const castShadow = !isMobile

  // ---- NPC misi: semua di area kampus UNIKOM, menghadap jalan ----
  const specs: [string, string, string, number, number, any][] = [
    ['pak_toto', 'Pak Toto', 'Ketua RT 01 Lebak Gede', 20, -7.8, { hat: 'cap', shirt: 0x0f766e, pants: 0x1f2937 }],
    ['bu_imas', 'Bu Imas', 'Pemilik Warung', 24, 76, { female: true, hairStyle: 'hijab', shirt: 0xb45309 }],
    ['kang_ujang', 'Kang Ujang', 'Petugas Kebersihan', -41, 83.2, { hat: 'cap', shirt: 0xea580c }],
    ['asep', 'Asep', 'Petugas Gaslah', -50, 101, { hat: 'cap', shirt: 0x0f766e, pants: 0x1f2937 }],
    ['yuda', 'Yuda', 'Pengurus Bank Sampah', 114, 46.5, { hat: 'cap', shirt: 0x0f766e, pants: 0x1f2937 }],
    ['warga1', 'Pak Asep', 'Warga', -100, 76, { shirt: 0x1d4ed8 }],
    ['warga2', 'Bu Euis', 'Warga', 55, 76, { female: true, hairStyle: 'hijab', shirt: 0xbe185d }],
    ['warga3', 'Kang Deni', 'Warga', 100, 101, { shirt: 0x4d7c0f }],
    ['warga4', 'Pak Yayan', 'Warga', -100, 126, { hat: 'cap', shirt: 0x475569 }],
    ['warga5', 'Sinta', 'Warga', 40, 126, { female: true, hairStyle: 'long', shirt: 0x0891b2 }],
  ]
  const markGeo = new THREE.OctahedronGeometry(0.22), markMat = new THREE.MeshBasicMaterial({ color: 0xffd166 })
  const beamGeo = new THREE.CylinderGeometry(0.12, 0.12, 13, 8, 1, true)
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.35, depthWrite: false })
  for (const [id, name, role, e, n, opts] of specs) {
    // n > 67 = gang belakang kampus; Pak Yuda berdiri di dalam area Buruan SAE
    const diTitik = n > 67 || id === 'yuda'
    const d = diTitik ? W.UF.at(e, n) : findWalkSpot(W.UF, e, n, 16)
    if (!d) { console.warn('NPC', id, 'tidak menemukan trotoar — dilewati'); continue }
    const rig = W.makeHuman(opts)
    rig.mesh.castShadow = castShadow
    const h = W.walkHeight(d)
    // di kebun & buruansae, hadap ke pintu masuk (selatan)
    const hadap = id === 'kang_ujang' || id === 'yuda' ? W.UF.fwd(e, n, 180) : towardRoad(d) ?? W.tangentFrame(d).east
    placeOnPlanet(rig.group, d, h, hadap)
    const marker = new THREE.Mesh(markGeo, markMat)
    marker.position.y = 2.4
    const beam = new THREE.Mesh(beamGeo, beamMat)          // pilar cahaya: terlihat dari jauh
    beam.position.y = 7
    marker.add(beam)
    rig.group.add(marker)
    planet.add(rig.group)
    GAME.npcs.push({ id, name, role, rig, root: rig.group, dir: d.clone(), h, marker })
  }

  // ---- Tumpukan sampah di Gg. KKN 1 (mengecil seiring misi) ----
  const pileSpot = W.UF.at(8, 76)
  if (pileSpot) {
    const pile = new THREE.Group()
    const bag = new THREE.IcosahedronGeometry(0.42, 0)
    const mats = [0x1f2937, 0x334155, 0x2563eb, 0xe5e7eb].map((color) => new THREE.MeshLambertMaterial({ color }))
    for (let i = 0; i < 18; i++) {
      const layer = i < 10 ? 0 : i < 16 ? 1 : 2, a = i * 2.4, r = [1.1, 0.65, 0.2][layer]
      const m = new THREE.Mesh(bag, mats[i % mats.length])
      m.position.set(Math.cos(a) * r, 0.3 + layer * 0.45, Math.sin(a) * r)
      m.rotation.set(a, a * 0.7, 0)
      m.castShadow = castShadow
      pile.add(m)
    }
    placeOnPlanet(pile, pileSpot, W.walkHeight(pileSpot), W.tangentFrame(pileSpot).north)
    planet.add(pile)
    GAME.pile = pile
  }

  // ---- Pejalan kaki: jalur hanya di titik trotoar yang tervalidasi ----
  const routes = [
    { F: W.UF, e: 10, n: -7.8, axis: 'e', half: 13, speed: 1.45, shirt: 0x2563eb },
    { F: W.UF, e: 26, n: 7.8, axis: 'e', half: 12, speed: 1.25, shirt: 0xd97706 },
    { F: W.UF, e: -10, n: 7.8, axis: 'e', half: 11, speed: 1.55, shirt: 0x7c3aed },
    { F: W.UF, e: 36, n: -7.8, axis: 'e', half: 10, speed: 1.3, shirt: 0x059669 },
    { F: W.UF, e: -70, n: 7.8, axis: 'e', half: 13, speed: 1.2, shirt: 0xe11d48 },
    { F: W.UF, e: 70, n: 7.8, axis: 'e', half: 13, speed: 1.35, shirt: 0x0891b2 },
    { F: W.UF, e: -100, n: -7.8, axis: 'e', half: 13, speed: 1.15, shirt: 0x4f46e5 },
    { F: W.UF, e: 100, n: -7.8, axis: 'e', half: 13, speed: 1.4, shirt: 0xca8a04 },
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
  const spot = findWalkSpot(W.UF, 17, -7.8, 16)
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
  buildNavGrid()
  mountNav()
  GAME.ready = true
  refreshMission()
}

const _wp = new THREE.Vector3(), _wd = new THREE.Vector3(), _wf = new THREE.Vector3()
/** Gerakkan pejalan kaki di jalurnya, animasikan yang dekat, dan kembalikan posisi dunia semua NPC (untuk rem lalu lintas). */
export function updateGameplay(dt: number, cam: THREE.Vector3, fwd?: THREE.Vector3): THREE.Vector3[] {
  if (!GAME.ready) return GAME.pool
  updateNav(dt, cam, fwd)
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
