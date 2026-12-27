// @ts-nocheck
/**
 * kebunKKN.ts — Kebun terpadu KKN, disusun dari foto lokasi (tata letak & ukuran = perkiraan).
 * Dilihat dari Gg. KKN 1 menghadap utara:
 *   depan : lahan paving segi enam → pos kompos, rak maggot, kandang lalat BSF
 *   kiri  : kolam ikan mas dewasa
 *   kanan : bak lele, kolam teratai, tanaman hias
 *   ujung : kolam ikan mas kecil, di sebelah kirinya kandang ayam
 * Dipanggil dari unikomTiles.ts SEBELUM generateKampung() agar lahannya tidak ditimpa rumah.
 */
const CE = -36, CN = 89          // pusat lahan asli di kerangka kampus (meter)
const NAMA_JALAN = 'Jl. Tubagus Ismail Bawah'

// Lahan kosong di sisi timur kampus (Jl. Tubagus Ismail Bawah): e = meter ke timur, n = meter ke utara
const TE = 115, TN = 55

/** tongkrongan = true → duplikat tertutup beratap seng di lahan kosong timur kampus. */
export function buildKebunKKN(c, { tongkrongan = false } = {}) {
  const { B, UF, H0, makeOBB, addZonePad, occOBB, addColOBB, addArea, surfQuad, onGround, nearestChunk,
    signW, bush, flowerPot, treePalm, treeFrangi, R } = c
  const [ce, cn] = tongkrongan ? [TE, TN] : [CE, CN]

  const at = (x, n) => UF.at(ce + x, cn + n)
  const north = (x, n) => UF.fwd(ce + x, cn + n, 0)
  // di area aset kampus lantainya berada di ketinggian 0, jadi tanah tidak perlu diratakan lagi
  const o = at(0, 0), h0 = tongkrongan ? 0.02 : H0(o)
  if (!tongkrongan) addZonePad(makeOBB(o, north(0, 0), 13, 13), h0, 8)
  const permukaan = tongkrongan ? (d, lift) => d.clone().multiplyScalar(R + h0 + lift) : onGround
  occOBB(o, north(0, 0), 12.6, 10.8, 'kebun')
  const solid = (x, n, hw, hd, h = 1) => addColOBB(at(x, n), north(x, n), hw, hd, { h })

  // Lokal: x = timur, z = -n (utara = -z)
  B.begin(o, north(0, 0), h0); B.tag = 'kebun'
  const box = (w, h, d, col, x, y, n, ry = 0, rx = 0, rz = 0) => B.box(w, h, d, col, x, y, -n, ry, rx, rz)
  const cyl = (rt, rb, h, seg, col, x, y, n, rx = 0, rz = 0) => B.cyl(rt, rb, h, seg, col, x, y, -n, rx, rz)
  const sph = (r, col, x, y, n, sx = 1, sy = 1, sz = 1) => B.sph(r, col, x, y, -n, sx, sy, sz, 8, 6)
  const place = (x, n, fn, ry = 0) => { B.push(x, 0, -n, ry); fn(); B.pop() }
  const label = (text, x, y, n) => B.sign(text, signW(text, 'warung', 0.38), 0.38, 'warung', x, y, -n, Math.PI, true)
  const floor = (x0, n0, x1, n1, col, lift) => surfQuad(nearestChunk(at((x0 + x1) / 2, (n0 + n1) / 2)),
    permukaan(at(x0, n0), lift), permukaan(at(x1, n0), lift), permukaan(at(x1, n1), lift), permukaan(at(x0, n1), lift), col)

  /* ---------- Lantai ---------- */
  for (let x = -12; x < 12; x += 3) for (let n = -10.5; n < 10.5; n += 3)
    floor(x, n, x + 3, n + 3, n < -3 ? 0x8d877c : 0x8a9a6a, 0.04)
  // paving segi enam di lahan depan
  for (let row = 0, n = -10.1; n < -3.2; n += 0.62, row++)
    for (let x = -11.6 + (row % 2) * 0.36; x < 11.7; x += 0.72)
      cyl(0.37, 0.37, 0.05, 6, (row + Math.round(x * 2)) % 3 ? 0xaaa398 : 0x9b958b, x, 0.065, n)
  // jalan setapak keramik putih + alas merah
  for (let n = -3; n < 6.4; n += 0.8) for (const x of [-0.8, 0, 0.8]) floor(x - 0.38, n, x + 0.38, n + 0.76, 0xe4e1d8, 0.08)
  floor(-0.75, -0.4, 0.75, 3.2, 0x9c4a45, 0.1)

  /* ---------- Kolam: dinding, air, ikan ---------- */
  const pond = (x, n, w, d, h, wall, water) => {
    box(w, h, 0.2, wall, x, h / 2, n - d / 2); box(w, h, 0.2, wall, x, h / 2, n + d / 2)
    box(0.2, h, d, wall, x - w / 2, h / 2, n); box(0.2, h, d, wall, x + w / 2, h / 2, n)
    box(w - 0.2, 0.06, d - 0.2, water, x, h - 0.16, n)
    solid(x, n, w / 2 + 0.1, d / 2 + 0.1, h)
  }
  // ikan tampak sedikit di atas permukaan air
  const fish = (x, n, y, len, col, a) => {
    B.push(x, y, -n, a)
    B.sph(len / 2, col, 0, 0, 0, 0.36, 0.2, 1, 8, 5)
    B.box(len * 0.28, 0.02, len * 0.22, col, 0, 0, len * 0.56)
    B.pop()
  }
  const school = (x, n, w, d, y, count, len, cols) => {
    for (let i = 0; i < count; i++) {
      const u = (i * 0.618) % 1, v = (i * 0.414 + 0.2) % 1
      fish(x + (u - 0.5) * (w - 1), n + (v - 0.5) * (d - 1), y, len * (0.8 + (i % 3) * 0.15), cols[i % cols.length], i * 2.3)
    }
  }

  // KIRI: ikan mas dewasa
  pond(-8.2, 1, 6, 6, 0.75, 0x9b958b, 0x3f6f68)
  school(-8.2, 1, 6, 6, 0.64, 14, 0.72, [0xe8862f, 0xd9a43a, 0xc95a2c, 0xece6da])
  label('KOLAM IKAN MAS DEWASA', -8.2, 1.25, -2.2)

  // UJUNG: ikan mas kecil
  pond(1.2, 8.4, 4.4, 3, 0.55, 0xc9c2b4, 0x5a8f86)
  school(1.2, 8.4, 4.4, 3, 0.44, 22, 0.24, [0xf0952f, 0xf2c14e, 0xe0602c])
  label('BIBIT IKAN MAS', 1.2, 1.05, 6.7)

  // KANAN: bak lele (terpal merah, rangka bambu)
  pond(8.2, 0.2, 5, 4.4, 0.8, 0x6d5844, 0x5a3a34)
  for (const s of [-1, 1]) {
    box(5.2, 0.08, 0.3, 0xc23a32, 8.2, 0.83, 0.2 + s * 2.2)
    box(0.3, 0.08, 4.4, 0xc23a32, 8.2 + s * 2.5, 0.83, 0.2)
  }
  school(8.2, 0.2, 5, 4.4, 0.66, 16, 0.55, [0x23242a, 0x35332f])
  for (let i = 0; i < 9; i++) B.ico(0.14, 0x5fa04c, 7 + (i % 3) * 0.3, 0.76, -(1.2 + Math.floor(i / 3) * 0.25), 1, 0.6, 1, 0, true, i)
  // filter ember bertingkat + gayung penyiram hijau
  cyl(0.34, 0.3, 0.6, 12, 0xe6e4dc, 10.2, 0.95, 1.9); cyl(0.34, 0.3, 0.6, 12, 0xd8d6ce, 10.2, 1.55, 1.9)
  box(0.55, 0.3, 0.4, 0x3f8f55, 10.2, 2.0, 1.9); box(0.45, 0.07, 0.07, 0x3f8f55, 9.8, 2.08, 1.9, 0, 0, -0.5)
  cyl(0.035, 0.035, 1.0, 6, 0xc9ced2, 9.45, 1.25, 1.9, 0, Math.PI / 2)
  // talang pakan di sisi depan
  box(0.45, 0.06, 2.0, 0x8d9298, 8.2, 1.0, -2.1, 0, 0.12)
  for (const s of [-1, 1]) box(0.05, 0.14, 2.0, 0xa5aab0, 8.2 + s * 0.22, 1.06, -2.1, 0, 0.12)
  // terpal putih di sisi kanan bak (di samping, agar kolam teratai tidak tertutup)
  box(0.06, 2.0, 4.6, 0xe9e8e3, 10.85, 1.75, 0.2)
  for (const n of [-2.1, 2.5]) cyl(0.07, 0.07, 2.9, 7, 0xb99a62, 10.85, 1.45, n)
  label('BAK LELE', 8.2, 1.3, -2.35)

  // KANAN: kolam teratai
  cyl(1.9, 2.0, 0.5, 18, 0x8f8a86, 8.4, 0.25, 6.4); cyl(1.7, 1.7, 0.08, 18, 0x376257, 8.4, 0.5, 6.4)
  solid(8.4, 6.4, 1.9, 1.9, 0.6)
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, r = 0.3 + (i % 4) * 0.33, x = 8.4 + Math.cos(a) * r, n = 6.4 + Math.sin(a) * r
    cyl(0.28, 0.28, 0.02, 9, i % 2 ? 0x4f9a55 : 0x63ad5c, x, 0.555 + i * 0.002, n)
    if (i % 3 === 0) { B.cone(0.14, 0.2, 7, 0xf08fb8, x, 0.68, -n); sph(0.05, 0xf6d36b, x, 0.8, n) }
  }

  // KANAN: tanaman hias
  for (let i = 0; i < 9; i++) place(5.2 + (i % 2) * 0.35, -2.4 + i * 1.15, flowerPot)
  for (const [x, n] of [[11.3, -2.4], [11.4, 4], [5.6, 9.6]]) place(x, n, () => treePalm(0.55))
  for (const [x, n] of [[11, 8.8], [3.4, 3.4]]) place(x, n, () => treeFrangi(0.7))
  for (const [x, n] of [[10.6, 4.8], [7.2, 9.4], [4.4, 5.4]]) place(x, n, () => bush(1, 0x4d8a5a, 0xd35b8e))
  for (let i = 0; i < 7; i++) {           // lidah mertua dalam pot
    const n = -1.8 + i * 1.1
    cyl(0.2, 0.15, 0.34, 8, 0x55595f, 3.9, 0.17, n)
    for (let k = -1; k <= 1; k++) box(0.08, 0.7 - Math.abs(k) * 0.2, 0.03, 0x5f8f4a, 3.9 + k * 0.09, 0.66, n, k, 0, k * -0.2)
  }

  /* ---------- UJUNG KIRI: kandang ayam ---------- */
  const cage = (x, n, w, d, h, frame, mesh, step) => {
    for (const sx of [-1, 1]) for (const sn of [-1, 1]) box(0.1, h, 0.1, frame, x + sx * w / 2, h / 2, n + sn * d / 2)
    for (const y of [0.12, h / 2, h]) {
      for (const s of [-1, 1]) { box(w, 0.05, 0.05, frame, x, y, n + s * d / 2); box(0.05, 0.05, d, frame, x + s * w / 2, y, n) }
    }
    for (let u = -w / 2 + step; u < w / 2; u += step) for (const s of [-1, 1]) box(0.015, h, 0.015, mesh, x + u, h / 2, n + s * d / 2)
    for (let u = -d / 2 + step; u < d / 2; u += step) for (const s of [-1, 1]) box(0.015, h, 0.015, mesh, x + s * w / 2, h / 2, n + u)
    solid(x, n, w / 2, d / 2, h)
  }
  cage(-5.2, 8.4, 5, 3.4, 1.9, 0x8a6a45, 0x9aa0a4, 0.28)
  box(5.6, 0.08, 4.0, 0x8d9298, -5.2, 2.12, 8.4, 0, 0.1)
  box(4.8, 0.05, 3.2, 0xb08a5a, -5.2, 0.07, 8.4)
  const chicken = (x, n, col, a) => {
    B.push(x, 0.08, -n, a)
    for (const s of [-1, 1]) B.box(0.035, 0.22, 0.035, 0xd9a43a, s * 0.09, 0.11, 0)
    B.sph(0.22, col, 0, 0.38, 0, 0.85, 0.85, 1.15, 8, 6)
    B.sph(0.11, col, 0, 0.64, -0.22, 1, 1, 1, 8, 6)
    B.cone(0.045, 0.1, 5, 0xf2b63c, 0, 0.62, -0.35)
    B.box(0.04, 0.09, 0.12, 0xd0362f, 0, 0.77, -0.21)
    B.box(0.06, 0.26, 0.16, col, 0, 0.54, 0.27, 0, -0.5)
    B.pop()
  }
  ;[[-6.9, 7.7], [-6, 9.2], [-5, 7.9], [-4.2, 9], [-3.5, 7.6], [-6.4, 8.5]].forEach(([x, n], i) =>
    chicken(x, n, [0xf1ece0, 0x8a4a2c, 0xc98a3e, 0x2f2b2a][i % 4], i * 1.9))
  label('KANDANG AYAM', -5.2, 2.45, 6.6)

  /* ---------- Kanopi & rangka (seperti di foto) ---------- */
  for (const x of [-2.6, 2.6]) for (const n of [3.6, 6.2]) { cyl(0.06, 0.06, 2.8, 7, 0x3b3f46, x, 1.4, n); solid(x, n, 0.1, 0.1, 2.8) }
  box(5.8, 0.08, 3.4, 0x59616b, 0, 2.86, 4.9, 0, 0.08)

  /* ---------- DEPAN: pos kompos ---------- */
  ;[[-9.6, 0x2f7d4f], [-8.1, 0x2f7d4f], [-6.6, 0x3f6e8a]].forEach(([x, col]) => {
    cyl(0.55, 0.48, 1.0, 14, col, x, 0.56, -4.6); cyl(0.6, 0.6, 0.09, 14, 0x2f2d33, x, 1.1, -4.6)
    solid(x, -4.6, 0.6, 0.6, 1.1)
  })
  // bak cacah daun & sisa sayur
  for (const s of [-1, 1]) { box(2.6, 0.5, 0.12, 0x8a6a45, -8.4, 0.32, -7.4 + s * 0.8); box(0.12, 0.5, 1.6, 0x8a6a45, -8.4 + s * 1.3, 0.32, -7.4) }
  for (let i = 0; i < 34; i++) B.ico(0.22, [0x6f4a32, 0x7aa04c, 0xb08a48, 0x54733a][i % 4],
    -8.4 + ((i * 0.618) % 1 - 0.5) * 2.1, 0.3 + (i % 3) * 0.08, -(-7.4 + ((i * 0.414) % 1 - 0.5) * 1.2), 1, 0.6, 1, 0, true, i)
  solid(-8.4, -7.4, 1.4, 0.9, 0.6)
  label('PENGUMPULAN KOMPOS', -8.2, 1.5, -5.3)

  /* ---------- DEPAN: rak maggot ---------- */
  for (const x of [0.9, 3.5]) for (const n of [-6.9, -5.9]) box(0.09, 1.5, 0.09, 0x6b6f78, x, 0.75, n)
  for (const y of [0.3, 0.8, 1.3]) {
    box(2.7, 0.05, 1.1, 0x8d9298, 2.2, y, -6.4)
    for (const x of [1.55, 2.85]) {
      box(1.1, 0.16, 0.9, 0x2f6e8a, x, y + 0.11, -6.4); box(0.98, 0.04, 0.78, 0x7a5a38, x, y + 0.2, -6.4)
      for (let i = 0; i < 12; i++) box(0.11, 0.035, 0.035, 0xe8dcb8, x + ((i * 0.618) % 1 - 0.5) * 0.85, y + 0.235, -6.4 + ((i * 0.414) % 1 - 0.5) * 0.65, i * 1.7)
    }
  }
  solid(2.2, -6.4, 1.4, 0.6, 1.5)
  label('KANDANG MAGGOT', 2.2, 1.85, -6.95)

  /* ---------- DEPAN KANAN: kandang lalat BSF (jaring hijau) ---------- */
  cage(8.2, -6.4, 3.6, 2.6, 2.4, 0x2f8f6a, 0x3fae84, 0.2)
  box(4.2, 0.07, 3.2, 0x8d9298, 8.2, 2.62, -6.4, 0, 0.09)
  for (let x = 7.2; x <= 9.3; x += 0.7) box(0.5, 0.2, 0.7, 0x8a6a45, x, 0.2, -6.1)
  for (let i = 0; i < 26; i++) sph(0.035, 0x17181c, 8.2 + ((i * 0.618) % 1 - 0.5) * 3, 0.5 + ((i * 0.733) % 1) * 1.6, -6.4 + ((i * 0.414) % 1 - 0.5) * 2, 1, 0.7, 1.6)
  label('LALAT BSF', 8.2, 2.85, -7.75)

  /* ---------- Pagar bambu (depan terbuka) ---------- */
  const fence = (x0, n0, x1, n1) => {
    const len = Math.hypot(x1 - x0, n1 - n0), num = Math.round(len / 1.5)
    for (let i = 0; i <= num; i++) cyl(0.06, 0.07, 1.2, 6, 0xb99a62, x0 + (x1 - x0) * i / num, 0.6, n0 + (n1 - n0) * i / num)
    const mx = (x0 + x1) / 2, mn = (n0 + n1) / 2, ns = x0 === x1
    for (const y of [0.5, 1.0]) box(ns ? 0.07 : len, 0.07, ns ? len : 0.07, 0xc9ab72, mx, y, mn)
    solid(mx, mn, ns ? 0.1 : len / 2, ns ? len / 2 : 0.1, 1.2)
  }
  if (!tongkrongan) {
    fence(-12.2, -3, -12.2, 10.6); fence(12.2, -3, 12.2, 10.6); fence(-12.2, 10.6, 12.2, 10.6)
    addArea('Kebun KKN', 'Lele · ikan mas · ayam · kompos · maggot BSF', o, 15)
    return
  }

  /* =============== Versi tongkrongan: tembok, rangka besi, atap seng =============== */
  const tembok = (x, n, w, d, col) => { box(w, 3.4, d, col, x, 1.7, n); solid(x, n, w / 2, d / 2, 3.4) }
  tembok(-12.4, 0, 0.3, 22, 0xb9b2a2)                    // kiri: tembok batu
  tembok(12.4, 0, 0.3, 22, 0x3f6f9a)                     // kanan: tembok biru
  tembok(0, 11, 25, 0.3, 0xc9c4b8)                       // belakang
  tembok(-8.4, -11, 8, 0.3, 0xc9c4b8); tembok(8.4, -11, 8, 0.3, 0xc9c4b8)   // depan, pintu masuk 8,8 m
  for (let i = 0; i < 70; i++)                            // tanaman rambat di tembok kiri
    B.ico(0.22 + (i % 3) * 0.08, i % 2 ? 0x4d8a5a : 0x5f9a5c, -12.18, 0.6 + ((i * 0.618) % 1) * 2.6, -(-4 + ((i * 0.414) % 1) * 7), 0.35, 1, 1, 0, true, i)

  const BESI = 0x2f3238
  for (const x of [-12.2, -4.4, 4.4, 12.2]) for (const n of [-10.8, -3.2, 3.6, 10.8]) {
    cyl(0.07, 0.07, 4.2, 7, BESI, x, 2.1, n)
    if (Math.abs(x) < 12 && (n === -3.2 || n === 3.6)) solid(x, n, 0.1, 0.1, 4.2)
  }
  for (const n of [-10.8, -3.2, 3.6, 10.8]) box(25, 0.12, 0.1, BESI, 0, 4.15, n)
  for (const x of [-12.2, -4.4, 4.4, 12.2]) box(0.1, 0.12, 22, BESI, x, 4.15, 0)
  // atap seng bergelombang (selang-seling tinggi dan warna)
  for (let i = 0, x = -12.6; x <= 12.6; x += 0.42, i++)
    box(0.44, 0.06, 23, i % 2 ? 0x8d9298 : 0xa9adb2, x, 4.28 + (i % 2) * 0.07, 0)
  // lampu gantung
  for (const x of [-6, 6]) for (const n of [-7, 2]) {
    box(0.02, 0.6, 0.02, BESI, x, 3.9, n)
    B.glowOn(); sph(0.14, 0xfff1d0, x, 3.52, n); B.glowOff()
    B.lightAt(x, 3.5, -n, 'warm')
  }

  /* ---------- Sudut nongkrong ---------- */
  // meja karambol
  const KX = -3.2, KN = -7.4
  for (const x of [-0.6, 0.6]) for (const n of [-0.6, 0.6]) box(0.09, 0.42, 0.09, 0x8a6a45, KX + x, 0.21, KN + n)
  box(1.5, 0.1, 1.5, 0xd9b27a, KX, 0.47, KN)
  for (const s of [-1, 1]) { box(1.6, 0.08, 0.1, 0x7a6a58, KX, 0.55, KN + s * 0.75); box(0.1, 0.08, 1.6, 0x7a6a58, KX + s * 0.75, 0.55, KN) }
  cyl(0.18, 0.18, 0.01, 16, 0xa0522d, KX, 0.525, KN)
  for (let i = 0; i < 12; i++) cyl(0.045, 0.045, 0.03, 8, i % 2 ? 0xf4f1ea : 0x3f8f55, KX + Math.cos(i * 2.1) * 0.4, 0.54, KN + Math.sin(i * 1.7) * 0.4)
  solid(KX, KN, 0.8, 0.8, 0.6)
  // orang duduk (sosok umum)
  const duduk = (x, n, baju, a, y = 0) => {
    B.push(x, y, -n, a)
    for (const s of [-1, 1]) { B.box(0.16, 0.14, 0.5, 0x2f3440, s * 0.12, 0.3, -0.22); B.box(0.14, 0.3, 0.14, 0x2f3440, s * 0.12, 0.15, -0.44) }
    B.box(0.46, 0.62, 0.28, baju, 0, 0.68, 0.04)
    for (const s of [-1, 1]) B.box(0.11, 0.11, 0.46, baju, s * 0.29, 0.76, -0.14, 0, -0.35)
    B.sph(0.17, 0xc68e68, 0, 1.16, 0, 1, 1.08, 1, 10, 7)
    B.hemi(0.19, 0x1f1a18, 0, 1.19, 0.01, 0.95, 10)
    B.pop()
  }
  duduk(KX - 1.25, KN, 0x34404f, -Math.PI / 2); duduk(KX + 1.25, KN, 0x2563c4, Math.PI / 2)
  // bangku kayu, talenan, dan baskom sayur
  box(2.4, 0.1, 0.6, 0x9c6b48, -5.8, 0.46, -9.6)
  for (const x of [-6.8, -4.8]) box(0.1, 0.42, 0.5, 0x7a5032, x, 0.21, -9.6)
  duduk(-6.3, -9.65, 0xf1f0ec, Math.PI, 0.22)
  cyl(0.28, 0.3, 0.2, 14, 0xc9a271, -5.4, 0.61, -9.6)
  cyl(0.5, 0.4, 0.26, 16, 0x3fae84, -5.3, 0.14, -8.8)
  for (let i = 0; i < 14; i++) box(0.5, 0.025, 0.04, 0x7aa04c, -5.3 + ((i * 0.618) % 1 - 0.5) * 0.4, 0.29, -8.8 + ((i * 0.414) % 1 - 0.5) * 0.4, i * 1.3)
  // kusen jendela kayu dan papan yang disandarkan di tembok depan
  for (const x of [-10.6, -9.2, -6.4]) {
    for (const s of [-1, 0, 1]) box(0.08, 2.0, 0.08, 0x9c6b48, x + s * 0.5, 1.1, -10.75)
    for (const y of [0.14, 0.8, 1.45, 2.08]) box(1.08, 0.08, 0.08, 0x9c6b48, x, y, -10.75)
  }
  for (let i = 0; i < 4; i++) box(0.38, 2.0, 0.07, i % 2 ? 0x6e4a32 : 0x7d563a, -8.35 + i * 0.4, 1.02, -10.76)

  label(NAMA_JALAN.toUpperCase(), 0, 3.7, -11.2)
  label('TONGKRONGAN', -3.2, 2.4, -10.6)
  addArea(NAMA_JALAN, 'Tongkrongan beratap · kebun · karambol', o, 15)
}
