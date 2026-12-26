# UNIKOM 3D — Mini Planet Bandung

Jelajahi kawasan kampus **Universitas Komputer Indonesia (UNIKOM)** di Jl. Dipatiukur dalam dunia 3D interaktif berbentuk planet mini bertema Bandung (*Paris van Java*), dibangun dengan **Three.js** dan **WebGPU**.

[Repository GitHub](https://github.com/murfidnurhadi/Unikom-Platfrom-Main)

> **Catatan:** Aplikasi ini mewajibkan browser dengan dukungan **WebGPU**.

## Kawasan & Landmark

Dunia bola berjari-jari 200 meter ini memadukan area kampus UNIKOM dengan sejumlah kawasan dan ikon Bandung:

- **Kampus UNIKOM:** Jl. Dipatiukur, Masjid Baiturrahman, dan Radio UNIKOM (menggunakan data aset di `public/unikom/`).
- **Pusat Kota & Sejarah:** Jl. Asia Afrika (KM 0, Gedung Merdeka, Hotel Homann, Hotel Preanger), Alun-alun Bandung, Gasibu, Gedung Sate, dan Stasiun Bandung.
- **Jl. Braga & Gang Seni:** Pertokoan bergaya Hindia Belanda / Art Deco, kafe trotoar, lukisan, Gg. Affandi, dan Gg. Cikapundung bermural.
- **Dago, Lembang & Sekitarnya:** Kawasan Dago, Lembang (kebun stroberi, padang sapi, observatorium, warung surabi), kebun teh, sawah, situ taman kota, dan lapangan bola.

## Fitur Utama

- **Dunia Hidup:** Lalu lintas kendaraan (angkot, mobil, motor, delman, becak), kereta uap, serta karakter beranimasi (`SkinnedMesh` dengan IK).
- **Siklus Waktu & Cuaca:** Perubahan siang–malam otomatis (1 jam in-game = 40 detik) dengan preset waktu (`Subuh` sampai `Malam` serta mode `Auto`), pencahayaan malam dinamis, dan tombol cuaca hujan.
- **Interaksi & Misi:** Sistem misi kurir NPC singkat (`Pak Darto` → `Teh Rina`), motor yang dapat dinaiki, indikator lokasi, serta banner nama area.
- **Optimasi Planet:** *Chunked geometry*, *horizon culling*, *spatial hashing* untuk kontur tanah/jalan berlapis, serta penyesuaian resolusi untuk desktop dan perangkat mobile.

## Struktur Utama

- `src/main.ts` — Inisialisasi `WebGPURenderer` (*reversed depth buffer* & `ACESFilmicToneMapping`), kamera, kontrol `walker`, pemantau performa, dan *render loop*.
- `src/unikomTiles.ts` — Pembangun dunia planet mini Bandung, kawasan UNIKOM, lalu lintas, kereta, cuaca, siklus waktu, misi, dan UI area.
- `public/unikom/` — Aset kampus UNIKOM (`dipatiukur.bin.gz`, `dipatiukur.meta.json`, dan `unikom-logo.png`).

## Pengembangan Lokal

Pastikan Node.js dan browser yang mendukung WebGPU sudah terpasang.

```sh
npm ci
npm run dev
