/** jumpFx.ts — efek lompat: hentakan kamera (pegas), kepulan debu, dan FOV melebar saat di udara. */
import * as T from 'three'

const LIFE = 0.55, COUNT = 36

export function jumpFx(scene: T.Scene | undefined, camera: T.PerspectiveCamera) {
  const geo = new T.IcosahedronGeometry(1, 0)
  const puffs = Array.from({ length: scene ? COUNT : 0 }, () => {
    const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xd8cbb2, transparent: true, depthWrite: false }))
    mesh.visible = false
    scene!.add(mesh)
    return { mesh, vel: new T.Vector3(), age: LIFE, size: 0.1 }
  })
  let next = 0, dip = 0, dipVel = 0, kick = 0

  function burst(x: number, y: number, z: number, strength: number) {
    const n = Math.round(10 + 10 * strength)
    for (let i = 0; i < n && puffs.length; i++) {
      const p = puffs[next = (next + 1) % COUNT]
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, speed = (1.4 + Math.random() * 1.6) * (0.6 + strength)
      p.mesh.position.set(x + Math.cos(a) * 0.3, y + 0.08, z + Math.sin(a) * 0.3)
      p.vel.set(Math.cos(a) * speed, 0.4 + Math.random() * 0.8, Math.sin(a) * speed)
      p.size = 0.06 + Math.random() * 0.07 * (0.5 + strength)
      p.age = 0
      p.mesh.visible = true
    }
  }

  return {
    takeoff(x: number, y: number, z: number) {
      dipVel -= 0.9
      burst(x, y, z, 0.2)
    },
    land(x: number, y: number, z: number, impact: number) {
      const strength = Math.min(1, impact / 8)
      dipVel -= 4 * strength
      burst(x, y, z, strength)
    },
    /** Panggil tiap frame. Mengembalikan geseran tinggi mata (meter). */
    update(dt: number, airborne: boolean) {
      const h = Math.min(dt, 0.033)
      dipVel += (-170 * dip - 17 * dipVel) * h
      dip += dipVel * h

      // FOV diubah sebagai selisih, supaya nilai dasar dari resize/motor tidak tertimpa
      const want = T.MathUtils.damp(kick, airborne ? 5 : 0, 9, h)
      const next = Math.abs(want) < 0.01 ? 0 : want
      if (next !== kick) {
        camera.fov += next - kick
        kick = next
        camera.updateProjectionMatrix()
      }

      for (const p of puffs) {
        if (!p.mesh.visible) continue
        p.age += h
        if (p.age >= LIFE) { p.mesh.visible = false; continue }
        const u = p.age / LIFE
        p.mesh.position.addScaledVector(p.vel, h)
        p.vel.multiplyScalar(Math.exp(-4 * h))
        p.mesh.scale.setScalar(p.size * (1 + u * 1.8))
        ;(p.mesh.material as T.MeshBasicMaterial).opacity = 0.75 * (1 - u)
      }
      return dip
    },
  }
}
