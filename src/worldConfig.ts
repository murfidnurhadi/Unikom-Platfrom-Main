// @ts-nocheck
/**
 * worldConfig.ts — Konstanta bersama dunia "Paris van Java".
 * Dipakai oleh unikomTiles.ts, vehicles.ts, dan npcQuest.ts supaya tidak duplikat
 * dan tidak terjadi import melingkar (circular import) di antara ketiganya.
 */

/** Radius planet (meter). */
export const R = 200

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window
export const isMobile = isTouch && Math.min(innerWidth, innerHeight) < 820

/** Pengaturan kualitas, otomatis lebih ringan di HP. */
export const Q = {
  pixelRatio: Math.min(devicePixelRatio, isMobile ? 1.3 : 1.75),
  shadowMap: isMobile ? 1024 : 2048,
  shadowRange: isMobile ? 34 : 46,
  cullAngle: isMobile ? 0.95 : 1.15,
  npcRange: isMobile ? 55 : 80,
  terrainDetail: isMobile ? 56 : 72,
}

/** Stub suara (belum diimplementasikan di proyek ini). */
export const beep = (..._args: any[]) => {}
