// @ts-nocheck
/** Alur KKN: cutscene TPA, Pak RT Toto, rapat dosen, toko material, pungut & pilah, posko, maggot BSF. Tombol F / tombol layar. */
import * as THREE from 'three'
import { isDialogOpen, activeNpcId } from './npcQuest'
import { buildKampus, tpaWorkers } from './kampusHidup'
let kampus, workers = null, fade
import { buildTPA, SHOTS, box, mesh } from './tpaSarimukti'

// (e, n) pada frame UF — sesuaikan bila menabrak bangunan
const POS = { rt: [18, -9], tpa: [10, -9], toko: [-32, -18], rapat: [64, 31], posko: [-36, 76], jauh: [-100, 79] }
const RUMAH = [[24, 79], [55, 79], [100, 98], [-60, 98], [-80, 79], [5, 98]]
const TOKO = { bor: ['Bor listrik (pencacah)', 350], kawat: ['Kawat ram', 200], tang: ['Tang potong', 60], tis: ['Kabel tis', 25], kayu: ['Kayu & bambu', 180], jaring: ['Jaring insect BSF', 150] }
const EDU = ['Sisa makanan itu organik, bisa jadi pakan maggot.', 'Botol dibilas dulu supaya tidak bau dan laku di bank sampah.', 'Baterai & lampu itu limbah B3, jangan dicampur.', 'Pilah dari dapur, TPA jadi jauh lebih ringan.']

// layar loading dan posisi notifikasi (dipasang saat modul dimuat, sebelum game tampil)
const gaya = document.createElement('style')
gaya.textContent = `
#unikomLoading{background:radial-gradient(circle at 50% 35%,#14532d,#052e16 55%,#020617)!important;z-index:9999!important;color:#f0fdf4!important}
#unikomLoading::before{content:'KKN BERDAMPAK\\A Lebak Gede \\B7  RW 13 & 14';white-space:pre;text-align:center;font:800 clamp(22px,4vw,40px)/1.5 sans-serif;color:#fde047;margin-bottom:28px}
#unikomLoading::after{content:'Pilah dari rumah, selamatkan Sarimukti';font:italic 14px sans-serif;opacity:.75;margin-top:24px}
#unikomMission{top:auto!important;right:auto!important;left:12px!important;bottom:90px!important;transform:none!important;max-width:280px!important}
body.kkn-nonotif :is(#unikomMission,#unikomArrow){display:none!important}`
document.head.append(gaya)

export const room = { active: false, name: '', solids: [], marks: [], collide(pos, r) {
  if (!this.g) return
  for (const [x, z, hw, hd] of this.solids) {
    const dx = pos.x - this.g.position.x - x, dz = pos.z - this.g.position.z - z
    const px = hw + r - Math.abs(dx), pz = hd + r - Math.abs(dz)
    if (px > 0 && pz > 0) { if (px < pz) pos.x += Math.sign(dx) * px; else pos.z += Math.sign(dz) * pz }
  }
} }
let mini, home, sel = 0, first = null, lastNpc = null
const S = { dana: 0, punya: new Set(), org: 0, anorg: 0, bawa: null, rumah: new Set(), rt: false, wadah: false, pos2: false, jaring: false, cacah: 0 }
let W, root, cam, renderer, ui, msg, btn, hands, item, cap, spots = [], near = null, cur = null, cut = null, back = null

export function initKKN(world, group, camera, rnd) {
  W = world; root = group; cam = camera; renderer = rnd
  ui = document.createElement('div')
  ui.style.cssText = `position:fixed;left:50%;bottom:${matchMedia('(pointer: coarse)').matches ? 230 : 120}px;transform:translateX(-50%);width:min(520px,90vw);max-height:40vh;overflow-y:auto;z-index:60;background:#0f172aee;color:#e2e8f0;border:1px solid #38bdf873;border-radius:14px;padding:10px 14px;font:14px sans-serif;display:none`
  btn = document.createElement('button')
  btn.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:60;padding:10px 18px;border-radius:20px;border:0;background:#22c55e;font-weight:700;display:none'
  btn.onclick = () => near?.go()
  document.body.append(ui, btn)
  home = document.createElement('button')
  home.textContent = '⬅ Kembali [F]'
  home.style.cssText = 'position:fixed;right:10px;top:52px;z-index:61;padding:4px 10px;border-radius:10px;border:0;background:#fbbf24;font:700 11px sans-serif;display:none'
  home.onclick = () => leave()
  mini = document.createElement('canvas'); mini.width = mini.height = 160
  mini.style.cssText = 'position:fixed!important;right:10px!important;top:86px!important;left:auto!important;bottom:auto!important;width:130px!important;height:130px!important;z-index:55;border-radius:10px;background:#1f2937cc;pointer-events:none;display:none'
  const css = document.createElement('style')
  css.textContent = 'body.kkn-room :is(#unikomMap,#unikomArrow,#unikomBigMap,#unikomMission){display:none!important}'
  document.head.append(css); document.body.append(home, mini)
  addEventListener('keydown', onKey, true)
  spot(POS.tpa, 0x38bdf8, 'Teleport ke TPA Sarimukti', enterTPA)
  spot(POS.rapat, 0xa855f7, 'Teleport ke ruang Bu Dosen', enterRapat, false)
  spot(POS.toko, 0xef4444, 'Toko material', shop)
  spot(POS.posko, 0x22c55e, 'Posko 1 (Kebun KKN)', posko)
  spot(POS.jauh, 0x84cc16, 'Posko RT jauh', () => {
    if (!S.punya.has('kayu')) return say('Butuh kayu & bambu dari toko.')
    S.pos2 = true; say('Rangka kayu-bambu penampung anorganik terpasang.')
  })
  const toko = place(POS.toko)
  box(toko, 5, 0.2, 2.4, 0x8d6e53, 0, 3, -2.4); box(toko, 4.6, 1, 0.8, 0x9c6b48, 0, 0.5, -1.8)
  for (const x of [-2.3, 2.3]) box(toko, 0.15, 3, 0.15, 0x444444, x, 1.5, -2.4)
  for (let i = 0; i < 6; i++) box(toko, 0.5, 0.4, 0.5, [0x999999, 0x777777, 0xcc3333, 0xeeeeee, 0xc2a15a, 0x3fae84][i], -1.8 + i * 0.72, 1.2, -1.8)
  RUMAH.forEach((p, i) => spot(p, 0xe2e8f0, 'Ambil sampah rumah warga', () => pickup(i)))

  hands = new THREE.Group()
  for (const x of [-0.22, 0.22]) box(hands, 0.09, 0.08, 0.34, 0xd9a066, x, -0.3, -0.55)
  item = box(hands, 0.34, 0.26, 0.22, 0x222222, 0, -0.26, -0.7)
  hands.visible = false; root.add(hands)
  kampus = buildKampus(W, place)
  fade = document.createElement('div')
  fade.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;z-index:50;opacity:0;transition:opacity 1.2s'
  document.body.append(fade)
  intro()
}

function place([e, n], geser = true) {
  let d = W.UF.at(e, n)
  for (let r = 1; geser && r < 10 && !W.onWalkway(d); r++)          // geser ke trotoar terdekat
    for (let a = 0; a < 6.28; a += 0.5) { const t = W.UF.at(e + Math.cos(a) * r, n + Math.sin(a) * r); if (W.onWalkway(t)) { d = t; break } }
  const g = new THREE.Group()
  g.position.copy(d).multiplyScalar(W.R + W.walkHeight(d))
  W.orient(g, d, W.forwardAt(d, 0)); W.planet.add(g); return g
}
function spot(pos, col, label, go, geser) {
  const g = place(pos, geser), ring = mesh(g, new THREE.TorusGeometry(1.1, 0.09, 8, 28), col, 0, 0.12, 0)
  ring.rotation.x = Math.PI / 2; spots.push({ obj: g, label, go })
}

function say(text, opts = [['Tutup']]) {
  cur = text; ui.style.display = 'block'; ui.textContent = text
  for (const [label, fn] of opts) {
    const b = document.createElement('button')
    b.textContent = label; b.style.cssText = 'display:block;width:100%;margin-top:6px;padding:8px;border-radius:8px;border:0'
    b.onclick = () => { cur = null; ui.style.display = 'none'; fn?.() }
    ui.append(b)
  }
}

function tugasRT() { S.rt = true; S.punya.add('galon') }
function pickup(i) {
  if (!S.rt) return say('Temui Pak RT Toto dulu.')
  if (S.bawa) return say('Tanganmu penuh. Antar dulu ke Posko 1.')
  if (S.rumah.has(i)) return say('Rumah ini sudah diambil.')
  const benar = i % 2 ? 'anorg' : 'org'
  const isi = benar === 'org' ? 'kulit pisang dan sisa sayur' : 'botol plastik dan kaleng'
  const pilih = (j) => () => {
    if (j !== benar) return say(`Belum tepat. Isinya ${isi}. Coba lagi.`)
    S.bawa = j; S.rumah.add(i); item.material.color.set(j === 'org' ? 0x4d7c0f : 0x2563eb)
    say(`Warga: "${EDU[i % 4]}"`)
  }
  say(`Isi kantong: ${isi}. Termasuk sampah apa?`, [['Organik', pilih('org')], ['Anorganik', pilih('anorg')]])
}
function shop() {
  if (!S.dana) return say('Belum ada dana. Ajukan dulu ke dosen.')
  say(`Toko material — dana Rp${S.dana} ribu`, [...Object.entries(TOKO).filter(([k]) => !S.punya.has(k)).map(([k, [n, h]]) =>
    [`${n} — Rp${h} rb`, () => { if (S.dana >= h) { S.dana -= h; S.punya.add(k) } shop() }]), ['Keluar']])
}
function posko() {
  const has = (...k) => k.every((x) => S.punya.has(x))
  const opts = []
  if (S.bawa) opts.push(['Taruh sampah', () => { S[S.bawa]++; S.bawa = null; posko() }])
  if (!S.wadah && has('kawat', 'tang', 'tis', 'galon')) opts.push(['Potong kawat ram, ikat jadi wadah anorganik', () => { S.wadah = true; posko() }])
  if (!S.jaring && has('jaring')) opts.push(['Pasang jaring insect', () => { S.jaring = true; posko() }])
  if (S.org && has('bor')) opts.push(['Cacah organik pakai bor', () => { S.cacah += S.org; S.org = 0; posko() }])
  if (S.cacah && S.jaring) opts.push(['Panen maggot, pindahkan prepupa ke jaring', () => { S.cacah--; say('Prepupa masuk jaring, nanti menjadi lalat BSF dan bertelur lagi.') }])
  say(`Posko 1 — organik ${S.org}, anorganik ${S.anorg}, cacahan ${S.cacah}`, [...opts, ['Keluar']])
}

function enter(g, start) {
  back = { pos: cam.position.clone(), quat: cam.quaternion.clone() }
  g.position.set(cam.position.x - start[0], 0, cam.position.z - start[2]); root.add(g)
  room.active = true; room.g = g; W.planet.visible = false
  document.body.classList.add('kkn-room'); home.style.display = mini.style.display = 'block'
}
function leave() {
  cut?.rec?.stop(); cut = null; workers = null
  home.textContent = '⬅ Kembali [F]'
  fade.style.transition = 'none'; fade.style.opacity = '1'
  requestAnimationFrame(() => { fade.style.transition = 'opacity 1.2s'; fade.style.opacity = '0' })
  if (cap) root.remove(cap); cap = null
  root.remove(leave.g); room.active = false; room.g = null
  document.body.classList.remove('kkn-room'); home.style.display = mini.style.display = 'none'; W.planet.visible = true
  cam.position.copy(back.pos); cam.quaternion.copy(back.quat); ui.style.display = 'none'; cur = null
}
function enterTPA() {
  const tpa = openTPA()
  say('TPA Sarimukti', [['Putar cutscene', () => play(tpa, false)], ['Putar & rekam video', () => play(tpa, true)], ['Jelajahi TPA'], ['Kembali ke UNIKOM', leave]])
}
function intro() {
  const tpa = openTPA()
  play(tpa, false); cut.intro = true
  home.textContent = 'Lewati ⏭ [F]'
}
function openTPA() {
  const tpa = buildTPA(); leave.g = tpa.group
  room.name = 'TPA Sarimukti'; room.solids = tpa.solids; room.marks = tpa.marks
  workers = tpaWorkers(W, tpa.group)
  enter(tpa.group, [0, 0, 18])
  return tpa
}
function enterRapat() {
  const g = new THREE.Group(); leave.g = g
  box(g, 12, 0.1, 10, 0xb8a58a, 0, -0.06, 0); box(g, 12, 4, 0.2, 0xe5e7eb, 0, 2, -5); box(g, 5, 2, 0.1, 0x14532d, 0, 2.2, -4.85)
  box(g, 5, 0.15, 2, 0x7a5032, 0, 0.8, -1.5)
  const dosen = W.makeHuman({ female: true, hairStyle: 'hijab', shirt: 0x1e3a8a, pants: 0x111827 })
  const body = dosen.root || dosen.group || dosen; body.position.set(0, 0, -3.2); body.rotation.y = Math.PI; g.add(body)
  room.name = 'Ruang Rapat Dosen'; room.solids = [[0, -1.5, 2.5, 1], [0, -5, 6, 0.2]]; room.marks = [[0, -3, '#a855f7', 'Dosen']]
  enter(g, [0, 0, 2.5])
  say('Bu Dosen Pembimbing: "Usul kegiatan: pilah sampah warga, biopond maggot, penampung anorganik, dan edukasi door to door."', [['Ajukan dana KKN', () =>
    say('"Disetujui: Rp1.000 ribu. Catat semua nota belanja."', [['Terima & kembali', () => { if (!leave.paid) { leave.paid = true; S.dana = 1000 } leave() }]])]])
}

function caption(text) {
  if (cap) root.remove(cap)
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96
  const q = c.getContext('2d'); q.fillStyle = '#000a'; q.fillRect(0, 0, 1024, 96); q.fillStyle = '#fff'; q.font = '32px sans-serif'; q.textAlign = 'center'; q.fillText(text, 512, 60)
  cap = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, fog: false }))
  cap.scale.set(0.8, 0.075, 1); cap.renderOrder = 999; root.add(cap)
}
function play(tpa, record) {
  cut = { tpa, i: -1, t: 0, dur: 0, all: 0, rec: null }
  if (record && window.MediaRecorder) {
    const chunks = [], rec = new MediaRecorder(renderer.domElement.captureStream(30))
    rec.ondataavailable = (e) => chunks.push(e.data)
    rec.onstop = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })); a.download = 'cutscene-sarimukti.' + (rec.mimeType.includes('mp4') ? 'mp4' : 'webm'); a.click() }
    rec.start(); cut.rec = rec
  }
}

export function updateKKN(dt) {
  if (!W) return
  kampus?.(dt); workers?.(dt)
  if (cut) {
    cut.t += dt; cut.all += dt; cut.tpa.animate(cut.all)
    if (cut.t >= cut.dur) {
      if (++cut.i >= SHOTS.length) { if (cut.intro) return leave(); cut.rec?.stop(); cut = null; root.remove(cap); say('Kembali ke kampus?', [['Kembali', leave]]); return }
      cut.t = 0; cut.dur = SHOTS[cut.i][0]; caption(SHOTS[cut.i][4])
    }
    const [, a, b, look] = SHOTS[cut.i], o = cut.tpa.group.position, k = THREE.MathUtils.smoothstep(cut.t / cut.dur, 0, 1)
    cam.position.set(...a).lerp(new THREE.Vector3(...b), k).add(o); cam.lookAt(look[0] + o.x, look[1], look[2] + o.z)
    cam.updateMatrixWorld()
    cap.position.set(0, -0.28, -1).applyMatrix4(cam.matrixWorld)
  }
  hands.visible = !!S.bawa && !room.active
  hands.position.copy(cam.position); hands.quaternion.copy(cam.quaternion)
  hands.position.y += Math.sin(performance.now() / 220) * 0.012
  // dialog misi menggantikan dialog cerita, supaya tidak pernah ada dua sekaligus
  const misi = isDialogOpen()
  if (misi && cur) { cur = null; ui.style.display = 'none' }
  if (misi) lastNpc = activeNpcId()
  else if (lastNpc) { if (lastNpc === 'pak_toto' && !S.rt) tugasRT(); lastNpc = null }
  sorot()
  near = null
  if (room.active) { mini.style.display = cut ? 'none' : 'block'; if (!cut) drawMini() }
  const v = new THREE.Vector3()
  if (!room.active && !cur && !misi) near = spots.find((s) => { s.obj.getWorldPosition(v); return Math.hypot(v.x - cam.position.x, v.z - cam.position.z) < 2 }) || null
  btn.style.display = near ? 'block' : 'none'; if (near) btn.textContent = `${near.label} [F]`
}

function drawMini() {
  const q = mini.getContext('2d'), o = room.g.position, k = room.name.startsWith('TPA') ? 1 : 8
  const px = cam.position.x - o.x, pz = cam.position.z - o.z, f = cam.getWorldDirection(new THREE.Vector3())
  q.clearRect(0, 0, 160, 160); q.font = '10px sans-serif'; q.textAlign = 'center'
  for (const [x, z, col, label] of [...room.marks, [px, pz, '#22c55e', 'Kamu']]) {
    const X = 80 + x * k, Y = 80 + z * k
    q.fillStyle = col; q.beginPath(); q.arc(X, Y, 5, 0, 6.3); q.fill(); q.fillStyle = '#fff'; q.fillText(label, X, Y - 8)
  }
  q.strokeStyle = '#22c55e'; q.beginPath(); q.moveTo(80 + px * k, 80 + pz * k); q.lineTo(80 + px * k + f.x * 14, 80 + pz * k + f.z * 14); q.stroke()
}

function dirPemain() {
  const p = W.planet, v = new THREE.Vector3(cam.position.x - p.position.x, 0, cam.position.z - p.position.z)
  v.y = Math.sqrt(Math.max(1, W.R * W.R - v.x * v.x - v.z * v.z))
  return v.normalize().applyQuaternion(p.quaternion.clone().invert())
}
/** Tombol jawaban dari dialog yang sedang terbuka (cerita atau misi). */
function pilihan() {
  const d = cur ? ui : isDialogOpen() ? document.getElementById('unikomDialog') : null
  return d ? { d, list: [...d.querySelectorAll('button')] } : null
}
function onKey(e) {
  if (e.code === 'KeyV') {                      // tampil/sembunyikan notifikasi (menggantikan FPS/TPS)
    if (!e.repeat) document.body.classList.toggle('kkn-nonotif')
    e.preventDefault(); e.stopImmediatePropagation(); return
  }
  if (e.code === 'KeyK' && W && !room.active) { // bantu kalibrasi: koordinat posisi pemain
    const [x, n] = W.UF.inv(dirPemain())
    console.info('[posisi]', x.toFixed(1), n.toFixed(1)); say(`Posisi: [${x.toFixed(1)}, ${n.toFixed(1)}]`); return
  }
  const p = pilihan(), arah = e.code === 'ArrowUp' ? -1 : e.code === 'ArrowDown' ? 1 : 0
  if (p && arah) { if (p.list.length) sel = (sel + arah + p.list.length) % p.list.length }
  else if (e.code !== 'KeyF') return
  else if (!e.repeat) {
    if (p) p.list.length ? p.list[sel % p.list.length].click() : p.d.click()
    else if (room.active) leave()
    else near?.go()
  }
  e.preventDefault(); e.stopImmediatePropagation()
}
function sorot() {
  const p = pilihan()
  if (!p) return
  if (p.list[0] !== first) { first = p.list[0]; sel = 0 }
  p.list.forEach((b, i) => { b.style.outline = i === sel % p.list.length ? '3px solid #fbbf24' : 'none' })
}
