import * as T from 'three'
import { Soundscape } from './audio'
import { waterMargin, splash } from './waterline'
import { transit } from './transit'
import type { stationUI } from './ui'
import type { createAvatar } from './avatar'
import { chaseCamera } from './chase'
import { jumpFx } from './jumpFx'
import { StepCycle, paceScale, runSpeed, walkSpeed } from './steps'
import { moveWorld, walkH, floorH, surfaceTop, resolveWorldCollision, interactionAt, interact, resetGame, createRideBike } from './unikomTiles'

const { damp, clamp } = T.MathUtils
// tinggi mata di atas kaki (meter)
const EYE_HEIGHT = 1.55, CROUCH_DROP = 0.55, EYE_RIDE = 1.42
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const dampAngle = (cur: number, dst: number, lambda: number, dt: number) =>
  cur + wrapAngle(dst - cur) * (1 - Math.exp(-lambda * dt))

const start = { x: 0, z: 30, yaw: 0, pitch: 0 }
const isMovementKey = (code: string) => /^Key[WASD]$/.test(code)
const isRunKey = (code: string) => code === 'ShiftLeft' || code === 'ShiftRight'

type RideBikeWithSteer = NonNullable<ReturnType<typeof createRideBike>> & { steer?: T.Object3D }

export function walker(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  ui: ReturnType<typeof stationUI>,
  avatar?: ReturnType<typeof createAvatar>,
  scene?: T.Scene
) {
  const fx3d = jumpFx(scene, camera)
  const chase = chaseCamera(canvas, camera)
  const cam = avatar?.cam
  const player = avatar?.root ?? new T.Object3D()
  const pos = new T.Vector2(start.x, start.z)
  let heldYaw: number | undefined
  const velocity = new T.Vector2()
  const target = new T.Vector2()
  const last = new T.Vector2()
  const keys = new Set<string>()
  const audio = new Soundscape()
  const help = (show: boolean) => document.body.classList.toggle('help', show)
  let pitch = start.pitch, yaw = start.yaw, facing = yaw
  let footY: number | undefined
  const steps = new StepCycle()
  let aim = yaw, tilt = pitch, crouch = 0
  let dragging = false, crouchToggle = false
  let lookPointerId: number | null = null, lookX = 0, lookY = 0
  let stickPointerId: number | null = null, stickX = 0, stickY = 0
  let turnFrom: number | undefined
  let tiltFrom = 0, manual = false
  // ---- fisika lompat (mode jalan kaki) ----
  let jumpVel = 0, grounded = true, coyoteT = 0, jumpBuf = 0
  const GRAVITY = 20
  const JUMP_VEL = 6.6 // tinggi puncak ≈ 1,09 m
  // ---- mode motor ----
  let riding = false, rideSpeed = 0, rideSteer = 0, rideThrottle = 0, heading = 0, bikePitch = 0, bikeRoll = 0
  let rideRig: T.Group | null = null
  let rideBike: ReturnType<typeof createRideBike> = null
  const touch = { brake: false, boost: false }
  // kokpit first person: ditaruh di Scene (bukan kamera) agar motor tetap menapak jalan saat menengok ke atas
  let cockpit: T.Group | null = null, cockpitPivot: T.Group | null = null
  let cockpitBike: ReturnType<typeof createRideBike> = null
  let sceneRoot: T.Scene | null = scene ?? null
  let rideLookYaw = 0, rideLookIdle = 0
  let baseFov: number | null = null
  const FP_BIKE_Z = -0.22 // posisi motor first-person: mendekati 0 = duduk makin maju, makin negatif = makin mundur
  const TP_BIKE_Z = 0.14  // posisi motor third-person: turunkan mis. ke 0.08 kalau third-person terasa agak mundur
  const BIKE_MAX = 20, BIKE_BOOST = 28, BIKE_REV = -3
  const stick = document.getElementById('stick')
  const stickKnob = document.getElementById('stickKnob')
  const btnCrouch = document.getElementById('btnCrouch')
  const btnMute = document.getElementById('btnMute')
  const btnRestart = document.getElementById('btnRestart')

  function resetJump() {
    jumpVel = 0
    grounded = true
    coyoteT = 0
    jumpBuf = 0
  }

  function triggerJump() {
    if (riding || !document.body.classList.contains('ready')) return
    jumpBuf = 0.12
  }

  function resetStick() {
    stickPointerId = null
    stickX = 0; stickY = 0
    stick?.classList.remove('active')
    if (stickKnob) stickKnob.style.transform = ''
  }

  function updateStick(clientX: number, clientY: number) {
    if (!stick || !stickKnob) return
    const rect = stick.getBoundingClientRect()
    const radius = rect.width * 0.34
    const dx = clientX - (rect.left + rect.width * 0.5)
    const dy = clientY - (rect.top + rect.height * 0.5)
    const dist = Math.hypot(dx, dy)
    const clamped = Math.min(dist, radius)
    const nx = dist > 0 ? dx / dist : 0, ny = dist > 0 ? dy / dist : 0
    const mag = clamped / radius
    stickKnob.style.transform = `translate(${(nx * clamped).toFixed(1)}px,${(ny * clamped).toFixed(1)}px)`
    if (mag < 0.08) { stickX = 0; stickY = 0 }
    else {
      const scaled = (mag - 0.08) / 0.92
      stickX = nx * scaled
      stickY = -ny * scaled
    }
  }

  function move(dx: number, dy: number) {
    if (transit.seconds >= 0 && (dx || dy)) manual = true
    const dYaw = clamp(dx, -120, 120) * 0.00192
    const dPitch = clamp(dy, -120, 120) * 0.00192
    if (riding && !chase.streaming) {
      rideLookYaw = clamp(rideLookYaw - dYaw, -1.13, 1.13) // batas ±65° agar tidak berputar 360° ke belakang
      if (Math.abs(dx) > 0.5) rideLookIdle = 0
      aim = wrapAngle(heading + rideLookYaw)
    } else {
      aim = wrapAngle(aim - dYaw)
    }
    tilt = clamp(tilt - dPitch, -1.08, 0.42)
  }

  const locked = () => document.pointerLockElement === canvas

  function begin() {
    transit.running = true
    audio.start()
    if (!chase.streaming) help(false)
  }

  function resetPointer() {
    dragging = false
    if (lookPointerId !== null && canvas.hasPointerCapture(lookPointerId)) {
      canvas.releasePointerCapture(lookPointerId)
    }
    lookPointerId = null
    resetStick()
  }

  function clear() {
    resetPointer()
    keys.clear()
    heldYaw = undefined
    velocity.set(0, 0)
    jumpBuf = 0
    touch.brake = false; touch.boost = false
    document.getElementById('btnBrake')?.classList.remove('on')
    document.getElementById('btnBoost')?.classList.remove('on')
  }

  function restart() {
    stopRide()
    resetJump()
    resetGame()
    pos.set(start.x, start.z)
    footY = undefined
    aim = yaw = wrapAngle(start.yaw)
    tilt = pitch = start.pitch
    facing = yaw
    rideLookYaw = 0
    rideLookIdle = 0
    document.body.classList.remove('riding')
    chase.restart()
    avatar?.restart()
    steps.reset()
    crouch = 0
    crouchToggle = false
    btnCrouch?.setAttribute('aria-pressed', 'false')
    transit.restart()
    ui.resetCrossing()
    begin()
    clear()
  }

  function nextMode() {
    if (!cam) return
    chase.nextMode()
    help(!locked() || chase.streaming)
    if (!chase.firstPerson && !chase.streaming) return
    resetPointer()
    for (const code of keys) {
      if (!isMovementKey(code) && !isRunKey(code)) keys.delete(code)
    }
    heldYaw = undefined
    if (![...keys].some(isMovementKey)) velocity.set(0, 0)
    steps.turn = 0
    if (transit.seconds >= 0) manual = true
    if (chase.streaming) {
      if (locked()) document.exitPointerLock()
      void cam.start()
    } else {
      cam.stop()
      rideLookYaw = 0
      rideLookIdle = 0
      aim = yaw = wrapAngle(facing)
    }
  }

  document.getElementById('mode')!.onclick = nextMode
  window.addEventListener('pagehide', () => { if (chase.streaming) nextMode() })
  document.addEventListener('pointerlockchange', () => {
    if (chase.streaming || locked()) resetPointer()
    else clear()
    if (chase.streaming && locked()) document.exitPointerLock()
    help(!locked())
  })
  window.addEventListener('blur', () => { clear(); audio.pause() })
  window.addEventListener('focus', () => { if (transit.running) audio.start() })

  canvas.addEventListener('pointerdown', event => {
    if (!document.body.classList.contains('ready')) return
    if (chase.streaming || event.pointerType === 'touch') {
      if (chase.streaming) {
        if (event.pointerType !== 'mouse' || event.button !== 0) return
        canvas.focus()
      } else begin()
      if (lookPointerId === null) {
        lookPointerId = event.pointerId
        lookX = event.clientX
        lookY = event.clientY
        try { canvas.setPointerCapture(event.pointerId) } catch { /* ignore */ }
      }
      return
    }
    if (event.button !== 0) return
    dragging = true
    begin()
    canvas.focus()
    if (!locked()) {
      try { void canvas.requestPointerLock?.()?.catch(() => {}) } catch { /* drag */ }
    }
  })

  canvas.addEventListener('pointermove', event => {
    if (event.pointerId === lookPointerId) {
      const dx = event.clientX - lookX, dy = event.clientY - lookY
      lookX = event.clientX; lookY = event.clientY
      if (chase.streaming) chase.orbit(dx, dy)
      else move(dx * 1.45, dy * 1.45)
    }
  })

  const endLook = (event: PointerEvent) => {
    if (event.pointerId === lookPointerId) {
      lookPointerId = null
      dragging = false
    }
  }
  canvas.addEventListener('pointerup', endLook)
  canvas.addEventListener('pointercancel', endLook)
  canvas.addEventListener('lostpointercapture', endLook)
  canvas.addEventListener('dblclick', () => { if (chase.streaming) chase.front() })
  canvas.addEventListener('touchend', () => { if (transit.running) audio.start() }, { passive: true })

  if (stick) {
    stick.addEventListener('pointerdown', event => {
      if (!document.body.classList.contains('ready') || stickPointerId !== null) return
      event.stopPropagation()
      begin()
      stickPointerId = event.pointerId
      stick.classList.add('active')
      try { stick.setPointerCapture(event.pointerId) } catch { /* ignore */ }
      updateStick(event.clientX, event.clientY)
    })
    stick.addEventListener('pointermove', event => {
      if (event.pointerId !== stickPointerId) return
      event.stopPropagation()
      updateStick(event.clientX, event.clientY)
    })
    const endStick = (event: PointerEvent) => {
      if (event.pointerId === stickPointerId) resetStick()
    }
    stick.addEventListener('pointerup', endStick)
    stick.addEventListener('pointercancel', endStick)
  }

  window.addEventListener('pointerup', () => { dragging = false })
  window.addEventListener('mousemove', e => {
    if (!chase.streaming && (locked() || dragging) && (e.movementX || e.movementY)) {
      move(e.movementX, e.movementY)
    }
  })

  function cross() {
    ui.acknowledgeTravel()
    if (!chase.streaming) begin()
    transit.travel()
    canvas.focus()
  }

  document.querySelectorAll('#cross,#mobileCross,#returnHint').forEach(button => button.addEventListener('click', cross))
  btnCrouch?.addEventListener('click', () => {
    begin()
    crouchToggle = !crouchToggle
    btnCrouch.setAttribute('aria-pressed', String(crouchToggle))
  })
  btnMute?.addEventListener('click', () => {
    begin()
    const muted = audio.toggle()
    btnMute.setAttribute('aria-pressed', String(muted))
  })
  btnRestart?.addEventListener('click', restart)

  // ---------- Dock aksi & tombol lompat (PC = E/G/Spasi, Android = tombol kanan-bawah) ----------
  const isFine = matchMedia('(pointer: fine)').matches
  document.getElementById('actionDockStyle')?.remove()
  const st = document.createElement('style')
  st.id = 'actionDockStyle'
  st.textContent = `
    #actionDock{position:fixed;z-index:45;display:none;gap:10px;align-items:center;pointer-events:none;
      right:max(14px,env(safe-area-inset-right));bottom:calc(max(14px,env(safe-area-inset-bottom)) + 168px);flex-direction:column-reverse}
    #actionDock.show{display:flex}
    #actionDock button,#btnJump{pointer-events:auto;font:700 15px system-ui,sans-serif;color:#f8fafc;background:rgba(15,23,42,.86);
      border:1px solid rgba(255,255,255,.3);border-radius:999px;padding:13px 20px;min-width:104px;min-height:48px;
      touch-action:none;user-select:none;-webkit-user-select:none;backdrop-filter:blur(8px);cursor:pointer}
    #actionDock button:active,#actionDock button.on,#btnJump:active{background:rgba(37,99,235,.92)}
    #actionDock button[disabled]{opacity:.55}
    #actionDock kbd{margin-left:8px;padding:1px 7px;border-radius:6px;background:rgba(255,255,255,.18);font:700 12px system-ui,sans-serif}
    #btnBrake,#btnBoost{display:none}
    #actionDock.riding #btnBrake,#actionDock.riding #btnBoost{display:block}
    #btnJump{position:fixed;z-index:45;display:none;right:max(14px,env(safe-area-inset-right));
      bottom:calc(max(14px,env(safe-area-inset-bottom)) + 104px)}
    body.ready:not(.riding) #btnJump{display:block}
    @media (pointer:fine){
      #actionDock{left:50%;right:auto;transform:translateX(-50%);bottom:28px;flex-direction:row}
      #actionDock.riding #btnBrake,#actionDock.riding #btnBoost{display:none}
      body.ready:not(.riding) #btnJump{display:none}
    }
    #speedo{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:44;display:none;padding:6px 16px;border-radius:999px;
      background:rgba(15,23,42,.78);color:#ffd166;font:800 16px system-ui,sans-serif;pointer-events:none;letter-spacing:.02em}`
  document.head.appendChild(st)
  document.getElementById('actionDock')?.remove()
  document.getElementById('speedo')?.remove()
  document.getElementById('btnJump')?.remove()
  const dock = document.createElement('div')
  dock.id = 'actionDock'
  dock.innerHTML = '<button id="btnAction" type="button"></button><button id="btnBoost" type="button">TURBO</button><button id="btnBrake" type="button">REM</button>'
  document.body.appendChild(dock)
  const btnJump = document.createElement('button')
  btnJump.id = 'btnJump'
  btnJump.type = 'button'
  btnJump.textContent = 'LOMPAT'
  document.body.appendChild(btnJump)
  btnJump.addEventListener('pointerdown', e => {
    e.preventDefault()
    e.stopPropagation()
    begin()
    triggerJump()
  })
  const speedo = document.createElement('div')
  speedo.id = 'speedo'
  document.body.appendChild(speedo)
  const btnAction = document.getElementById('btnAction') as HTMLButtonElement

  const holdButton = (id: string, key: 'brake' | 'boost') => {
    const b = document.getElementById(id)!
    const release = (e: PointerEvent) => { touch[key] = false; b.classList.remove('on'); e.stopPropagation() }
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation()
      touch[key] = true; b.classList.add('on'); begin()
      try { b.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    })
    b.addEventListener('pointerup', release)
    b.addEventListener('pointercancel', release)
    b.addEventListener('lostpointercapture', release)
  }
  holdButton('btnBrake', 'brake')
  holdButton('btnBoost', 'boost')

  function startRide(r: { x?: number; z?: number; heading?: number }) {
    const bike = rideBike ?? (rideBike = createRideBike())
    if (!bike || r.x === undefined || r.z === undefined || r.heading === undefined) return
    resetJump()
    pos.set(r.x, r.z)
    heading = facing = wrapAngle(r.heading)
    rideLookYaw = 0
    rideLookIdle = 0
    if (!chase.streaming) { aim = yaw = heading }
    velocity.set(0, 0)
    rideSpeed = 0; rideSteer = 0; rideThrottle = 0; bikePitch = 0; bikeRoll = 0
    if (!rideRig) {
      rideRig = new T.Group()
      bike.group.rotation.y = Math.PI          // moncong motor (−Z) → depan model pemain (+Z)
      bike.group.position.z = TP_BIKE_Z        // posisi duduk third-person
      rideRig.add(bike.group)
    }
    rideRig.visible = !(!chase.streaming && chase.firstPerson && chase.blend === 0)
    player.add(rideRig)
    riding = true
    document.body.classList.add('riding')
    crouchToggle = false
    btnCrouch?.setAttribute('aria-pressed', 'false')
    ;(window as any).__unikomRiding = true
    speedo.style.display = 'block'
    promptKey = ''
  }

  function stopRide() {
    if (!riding) return
    riding = false
    document.body.classList.remove('riding')
    resetJump()
    if (cockpit) cockpit.visible = false
    rideLookYaw = 0
    rideLookIdle = 0
    aim = yaw = wrapAngle(heading)
    if (baseFov !== null && Math.abs(camera.fov - baseFov) > 0.01) {
      camera.fov = baseFov
      camera.updateProjectionMatrix()
    }
    rideSpeed = 0; rideSteer = 0; rideThrottle = 0
    rideRig?.removeFromParent()
    ;(window as any).__unikomRiding = false
    speedo.style.display = 'none'
    velocity.set(0, 0)
    touch.brake = false; touch.boost = false
    promptKey = ''
  }

  function doInteract(intent: 'any' | 'talk' | 'vehicle') {
    if (!document.body.classList.contains('ready')) return
    begin()
    if (riding) {
      if (intent === 'talk' || rideSpeed > 5) return          // turun hanya saat sudah pelan
      const r = interact(pos.x, pos.y, facing, true, intent)
      if (r.action === 'dismount') stopRide()
      return
    }
    const r = interact(pos.x, pos.y, facing, false, intent)
    if (r.action === 'mount') startRide(r)
    promptKey = ''
  }
  btnAction.addEventListener('click', () => doInteract('any'))

  function updateCockpit(dt: number) {
    const firstPerson = !chase.streaming && chase.firstPerson && chase.blend === 0
    if (rideRig) rideRig.visible = !firstPerson           // di first person yang tampil hanya kokpit

    if (baseFov === null) baseFov = camera.fov
    const wantFov = (riding && firstPerson) ? 74 : baseFov
    if (Math.abs(camera.fov - wantFov) > 0.05) {
      camera.fov = damp(camera.fov, wantFov, 10, dt)
      camera.updateProjectionMatrix()
    }

    if (!firstPerson) {
      if (cockpit) cockpit.visible = false
      return
    }

    if (!cockpit) {
      const b = createRideBike()
      if (!b) return
      cockpitBike = b
      b.group.position.set(0, 0, FP_BIKE_Z)
      b.group.traverse((o: any) => {
        o.frustumCulled = false
        if (o.isMesh) { o.castShadow = false; o.receiveShadow = false }
      })
      cockpitPivot = new T.Group()
      cockpitPivot.add(b.group)
      cockpit = new T.Group()
      cockpit.add(cockpitPivot)
    }

    // tempel ke Scene (bukan camera) agar motor tidak ikut naik/muter saat kepala menengok
    if (!sceneRoot) {
      let r: any = camera.parent ?? player
      while (r?.parent) r = r.parent
      if (!r?.isScene) {
        r = player
        while (r?.parent) r = r.parent
      }
      if (r?.isScene) sceneRoot = r
    }
    if (sceneRoot && cockpit.parent !== sceneRoot) sceneRoot.add(cockpit)
    if (!cockpit.parent) return

    const groundY = footY ?? (camera.position.y - 1.42)
    cockpit.visible = true
    cockpit.position.set(pos.x, groundY, pos.y)
    cockpit.rotation.order = 'YXZ'
    cockpit.rotation.set(bikePitch, heading, -bikeRoll)

    if (cockpitBike) {
      const steerGroup = (cockpitBike as RideBikeWithSteer).steer
      if (steerGroup) {
        steerGroup.rotation.y = -rideSteer * 0.35
      }
      cockpitPivot!.rotation.y = 0
      for (const w of cockpitBike.wheels) w.rotation.x -= rideSpeed * dt / 0.3
    }
  }

  let promptT = 0, promptKey = ''
  function refreshPrompt(dt: number) {
    promptT -= dt
    if (promptT > 0) return
    promptT = 0.1
    if (riding) speedo.textContent = `${Math.round(Math.abs(rideSpeed) * 3.6)} km/j`
    let label = '', key = '', off = false
    if (riding) { off = rideSpeed > 5; label = off ? 'Pelankan untuk turun' : 'Turun Motor'; key = 'G' }
    else {
      const it = interactionAt(pos.x, pos.y, false)
      if (it) { label = it.label; key = it.key }
    }
    const sig = `${label}|${key}|${off}|${riding}`
    if (sig === promptKey) return
    promptKey = sig
    btnAction.innerHTML = label ? (isFine ? `${label}<kbd>${key}</kbd>` : label) : ''
    btnAction.disabled = off
    btnAction.style.display = label ? '' : 'none'
    dock.classList.toggle('show', !!label || riding)
    dock.classList.toggle('riding', riding)
  }

  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || !document.body.classList.contains('ready')) return
    if (e.target instanceof HTMLSelectElement && e.code.startsWith('Arrow')) return
    if (e.code === 'KeyF') { ui.toggleReflections(); return }
    if (e.code === 'KeyH') { document.body.classList.toggle('help'); return }
    if (e.code === 'KeyM') { const muted = audio.toggle(); btnMute?.setAttribute('aria-pressed', String(muted)); return }
    if (e.code === 'KeyP') { ui.togglePerf(); return }
    if (e.code === 'KeyT') { e.preventDefault(); cross(); return }
    if (e.code === 'Escape') { clear(); help(true); return }
    if (e.code === 'KeyV') { nextMode(); return }
    if (e.code === 'KeyE' || (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement))) { e.preventDefault(); doInteract('talk'); return }
    if (e.code === 'KeyG') { e.preventDefault(); doInteract('vehicle'); return }
    if (e.code === 'Space') {
      e.preventDefault()
      keys.add('Space')
      begin()
      if (!riding) triggerJump()
      return
    }
    const { streaming } = chase
    if (streaming && e.code === 'KeyN') { cam?.recenter(); return }
    if (!streaming && e.code === 'KeyR') { restart(); return }
    const lookOrCrouch = !streaming && /^(KeyC|Arrow(Up|Down|Left|Right))$/.test(e.code)
    if (!isMovementKey(e.code) && !isRunKey(e.code) && !lookOrCrouch) return
    e.preventDefault()
    if (isMovementKey(e.code)) heldYaw = undefined
    keys.add(e.code)
    begin()
  })

  window.addEventListener('keyup', e => {
    if (keys.delete(e.code) && isMovementKey(e.code)) heldYaw = undefined
  })

  const down = (code: string) => Number(keys.has(code))

  function update(dt: number, t: number) {
    const { streaming } = chase
    const jDt = Math.min(Math.max(dt, 0), 0.05)
    const time = transit.seconds
    if (time < 0) {
      manual = false
      turnFrom = undefined
    }
    move(857 * dt * (down('ArrowRight') - down('ArrowLeft')), 631 * dt * (down('ArrowDown') - down('ArrowUp')))
    const strafe = clamp(down('KeyD') - down('KeyA') + stickX, -1, 1)
    const forward = clamp(down('KeyW') - down('KeyS') + stickY, -1, 1)
    const stickMag = Math.hypot(stickX, stickY)

    if (!streaming && !transit.manual && time > 0.4 && time < 4.5) {
      if (strafe || forward) manual = true
      if (!manual) {
        if (turnFrom === undefined) { turnFrom = aim; tiltFrom = tilt }
        const u = T.MathUtils.smootherstep(time, 0.67, 4.18)
        const arc = -0.396 - turnFrom
        aim = wrapAngle(turnFrom + wrapAngle(arc) * u)
        tilt = T.MathUtils.lerp(tiltFrom, 0.117, u)
      }
    }

    if (!riding) {
      if (jumpBuf > 0) jumpBuf = Math.max(0, jumpBuf - jDt)
      if (grounded) coyoteT = 0.12
      else coyoteT = Math.max(0, coyoteT - jDt)
    }

    yaw = wrapAngle(dampAngle(yaw, aim, riding ? 12 : 26, dt))
    pitch = damp(pitch, tilt, 25, dt)
    crouch = damp(crouch, streaming ? 0 : riding ? 0.3 : !grounded ? 0 : Math.max(down('KeyC'), crouchToggle ? 1 : 0), 10, dt)

    if (riding) {
      // ===== MOTOR: gaya dorong − hambatan (kecepatan puncak alami), kemudi diperhalus, tanpa head-bob langkah =====
      const gas = Math.max(0, forward)
      const spaceBrake = down('Space') > 0 || touch.brake
      const reverseIn = Math.max(0, -forward)
      const brakeIn = spaceBrake ? 1 : reverseIn
      const boost = down('ShiftLeft') > 0 || down('ShiftRight') > 0 || touch.boost
      rideThrottle = damp(rideThrottle, gas, 5, dt)
      let v = rideSpeed
      const thrust = rideThrottle * (boost ? 14.5 : 8.5)          // m/s²
      const drag = 0.9 + 0.0177 * v * v                              // puncak ≈ 20 m/s, turbo ≈ 28 m/s
      if (brakeIn < 0.1) v += thrust * dt
      v -= Math.sign(v) * Math.min(Math.abs(v) / Math.max(dt, 1e-4), drag) * dt
      if (v > 0.3 && brakeIn > 0.1) v = Math.max(0, v - brakeIn * 16 * dt)
      else if (v <= 0.3 && reverseIn > 0.3 && !spaceBrake) v = Math.max(BIKE_REV, v - 3.2 * dt)
      else if (v < 0 && reverseIn <= 0.3) v = Math.min(0, v + 6 * dt)
      if (gas === 0 && Math.abs(v) < 0.04) v = 0
      rideSpeed = v

      // kemudi: peka di kecepatan rendah, stabil di kecepatan tinggi
      rideSteer = damp(rideSteer, strafe, strafe ? 7 : 10, dt)
      const sp = Math.abs(rideSpeed)
      const yawRate = rideSteer * 1.9 * Math.min(1, sp / 2.5) / (1 + Math.pow(sp / 11, 1.7)) * (rideSpeed < 0 ? -1 : 1)
      const dH = -yawRate * dt
      heading = wrapAngle(heading + dH)
      if (!streaming) {
        rideLookIdle += dt
        if (sp > 1.5 && rideLookIdle > 0.6) rideLookYaw = damp(rideLookYaw, 0, 3.0, dt)
        aim = wrapAngle(heading + rideLookYaw)
      }
      facing = heading

      // gerak per sub-langkah agar tidak menembus dinding saat ngebut
      const dist = rideSpeed * dt
      const n = Math.max(1, Math.ceil(Math.abs(dist) / 0.3))
      let pushed = 0
      for (let i = 0; i < n; i++) {
        const bx = pos.x - Math.sin(heading) * dist / n, bz = pos.y - Math.cos(heading) * dist / n
        const hit = { x: bx, z: bz }
        resolveWorldCollision(hit, 0.55)
        pushed += Math.hypot(hit.x - bx, hit.z - bz)
        pos.set(hit.x, hit.z)
      }
      if (Math.abs(dist) > 1e-5 && pushed > 0.003) rideSpeed *= 1 - 0.6 * clamp(pushed / Math.abs(dist), 0, 1)
      velocity.set(-Math.sin(heading) * rideSpeed, -Math.cos(heading) * rideSpeed)
      steps.steer(dt, 0)
      steps.advance(dt, 0, 0, crouch, 0)
    } else {
      const fast = down('ShiftLeft') || down('ShiftRight') || stickMag > 0.85
      const pace = (fast ? runSpeed * 2.2 : walkSpeed * 1.6) * (1 - crouch * 0.5)
      const moveScale = Math.min(1, Math.hypot(strafe, forward))
      const viewYaw = heldYaw ?? (streaming ? chase.viewYaw : yaw)
      const sin = Math.sin(viewYaw), cos = Math.cos(viewYaw)
      target.set(strafe * cos - forward * sin, -forward * cos - strafe * sin)
      if (target.lengthSq() > 0) target.normalize().multiplyScalar(pace * moveScale)

      const fixedFacing = streaming || heldYaw !== undefined
      let rotation = 0
      if (fixedFacing) {
        if (target.lengthSq()) {
          const lateral = (target.y * Math.sin(facing) - target.x * Math.cos(facing)) / target.length()
          target.multiplyScalar(paceScale(lateral))
        }
        steps.steer(dt, 0)
      } else {
        const desired = target.lengthSq() ? Math.atan2(-target.x, -target.y) - facing : 0
        const angle = wrapAngle(desired)
        rotation = steps.steer(dt, angle)
        facing = wrapAngle(facing + rotation)
      }

      const accel = !grounded ? 3.5 : target.lengthSq() ? 8 : 10
      velocity.lerp(target, 1 - Math.exp(-dt * accel))
      last.copy(pos)
      pos.addScaledVector(velocity, dt)

      if (velocity.lengthSq() > 0) {
        const hit = { x: pos.x, z: pos.y }
        resolveWorldCollision(hit, 0.35)
        pos.set(hit.x, hit.z)
      }

      const traveled = pos.distanceTo(last)
      const speed = traveled / Math.max(0.0001, dt)
      if (fixedFacing && traveled > 0.00001) {
        steps.direction = Math.atan2(pos.x - last.x, pos.y - last.y) - (facing + Math.PI)
      } else if (!fixedFacing && moveScale) {
        steps.direction = 0
      }

      if (grounded) {
        if (steps.advance(dt, traveled, speed, crouch, rotation)) {
          const side = Math.floor(steps.cycle / Math.PI) % 2 ? 0.111 : -0.111
          const h = facing
          const x = pos.x + side * Math.cos(h) - 0.17 * Math.sin(h)
          const z = pos.y - side * Math.sin(h) - 0.17 * Math.cos(h)
          const wet = transit.age.value > 0.5 ? T.MathUtils.smoothstep(waterMargin(x, z), 0, 0.21) : 0
          if (wet > 0) splash(x, z, t)
          audio.step(Math.max(speed, Math.abs(steps.turn)), Math.abs(pos.x) > 2.95, wet, side)
        }
      } else {
        steps.advance(dt, 0, 0, crouch, rotation)
      }
    }

    const { weight } = steps
    // Planet berputar di bawah kaki, lalu kaki selalu menempel di atas permukaan jalan/tanah
    moveWorld(pos.x, pos.y)
    const fx = -Math.sin(facing), fz = -Math.cos(facing)
    let ground: number
    if (riding) {
      // tiga titik (depan, tengah, belakang): badan motor naik-turun halus dan miring mengikuti jalan
      const gC = walkH(pos.x, pos.y, footY)
      const gF = walkH(pos.x + fx * 0.75, pos.y + fz * 0.75, footY)
      const gR = walkH(pos.x - fx * 0.75, pos.y - fz * 0.75, footY)
      ground = Math.max(gC, (gF + gR) / 2)
      bikePitch = damp(bikePitch, clamp(Math.atan2(gF - gR, 1.5), -0.35, 0.35), 12, dt)
    } else {
      ground = Math.max(
        walkH(pos.x, pos.y, footY),
        walkH(pos.x + fx * 0.4, pos.y + fz * 0.4, footY),
        walkH(pos.x - fx * 0.4, pos.y - fz * 0.4, footY)
      )
    }

    const baseGround = Math.max(ground, floorH(pos.x, pos.y))

    if (footY === undefined || dt === 0) {
      footY = baseGround
      resetJump()
    } else if (riding) {
      footY = damp(footY, ground, 20, dt)
      if (footY < ground - 0.04) footY = ground - 0.04
      if (footY < floorH(pos.x, pos.y)) footY = floorH(pos.x, pos.y)
    } else {
      if (jumpBuf > 0 && (grounded || coyoteT > 0)) {
        jumpVel = JUMP_VEL
        fx3d.takeoff(pos.x, footY, pos.y)
        grounded = false
        coyoteT = 0
        jumpBuf = 0
        crouchToggle = false
        btnCrouch?.setAttribute('aria-pressed', 'false')
      }

      if (grounded) {
        if (footY - baseGround > 0.18) {
          // melangkah turun dari tepi tinggi → jatuh alami + coyote time
          grounded = false
          jumpVel = 0
          coyoteT = 0.12
        } else {
          footY = damp(footY, baseGround, 16, dt)
          if (footY < baseGround) footY = baseGround
        }
      }

      if (!grounded) {
        jumpVel -= GRAVITY * jDt
        footY += jumpVel * jDt
        if (footY <= baseGround) {
          const impact = Math.abs(jumpVel)
          footY = baseGround
          jumpVel = 0
          grounded = true
          coyoteT = 0.12
          if (impact > 2.2) {
            fx3d.land(pos.x, footY, pos.y, impact)
            const wet = transit.age.value > 0.5 ? T.MathUtils.smoothstep(waterMargin(pos.x, pos.y), 0, 0.21) : 0
            if (wet > 0) splash(pos.x, pos.y, t)
            audio.step(Math.min(impact, 4.5), Math.abs(pos.x) > 2.95, wet, 0.111)
          }
        }
      }
    }

    player.position.set(pos.x, footY, pos.y)
    player.rotation.y = facing + Math.PI
    if (riding && rideRig) {
      bikeRoll = damp(bikeRoll, clamp(rideSteer * Math.min(1, Math.abs(rideSpeed) / 12) * 0.38, -0.42, 0.42), 7, dt)
      rideRig.rotation.set(-bikePitch, 0, bikeRoll)
      if (rideBike) {
        for (const w of rideBike.wheels) w.rotation.x -= rideSpeed * dt / 0.3
        const rigSteer = (rideBike as RideBikeWithSteer).steer
        if (rigSteer) rigSteer.rotation.y = -rideSteer * 0.35
      }
      updateCockpit(dt)
    }
    refreshPrompt(dt)
    const motion = (riding || !grounded) ? 0 : weight + 0.39 * steps.run
    const opacity = chase.update(dt, t, player, yaw, pitch, crouch, motion, steps.cycle, riding ? 0 : strafe, wrapAngle(yaw - aim))
    const dip = fx3d.update(dt, !riding && !grounded)
    // mode orang pertama: mata selalu dihitung dari kaki (footY), bukan dari tinggi lantai datar
    if (!chase.streaming && chase.firstPerson && chase.blend === 0) {
      const eye = riding ? EYE_RIDE : EYE_HEIGHT - crouch * CROUCH_DROP
      camera.position.y = footY + eye + dip + Math.sin(steps.cycle * 2) * 0.025 * motion
    }
    // kamera tidak boleh masuk ke bawah permukaan (dari bawah, tanah tak terlihat → dunia tampak "bolong")
    const top = surfaceTop(camera.position.x, camera.position.z)
    if (camera.position.y < top + 0.3) camera.position.y = top + 0.3
    audio.position(pos.x, pos.y, chase.viewYaw)
    const blend = chase.blend
    if (avatar) {
      avatar.opacity = opacity
      avatar.update(dt, t, steps, crouch, blend > 0 ? {
        capture: avatar.cam.capture, lens: camera.position, blend
      } : undefined)
    }
    return motion
  }

  return {
    update,
    get z() { return pos.y },
    get streaming() { return chase.streaming || chase.blend > 0 },
    get riding() { return riding },
    get speed() { return Math.abs(rideSpeed) },
    get grounded() { return grounded }
  }
}
