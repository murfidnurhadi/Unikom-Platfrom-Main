import * as T from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { isMobile } from './device'
import { stationUI, StartupError } from './ui'
import { perfMonitor } from './perf'
import { walker } from './walk'
import { createUnikomTiles } from './unikomTiles'

const params = new URLSearchParams(location.search)
const showPerf = params.get('perf') === '1'
const ui = stationUI(false)

async function boot() {
  const canvas = document.querySelector('canvas')!
  const scene = new T.Scene()
  scene.background = new T.Color(0xb9d5e8)

  const camera = new T.PerspectiveCamera(61, innerWidth / innerHeight, 0.045, 420)
  camera.coordinateSystem = T.WebGPUCoordinateSystem
  ;(camera as unknown as { _reversedDepth: boolean })._reversedDepth = true

  let renderer: WebGPURenderer
  try {
    renderer = new WebGPURenderer({
      canvas,
      powerPreference: 'high-performance',
      reversedDepthBuffer: true,
      trackTimestamp: true,
    })
    await renderer.init()
  } catch (error) {
    throw new StartupError('webgpu', '', error)
  }
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    throw new StartupError('webgpu')
  }

  // Render langsung tanpa post-processing optics, jadi aktifkan encoding sRGB & tone mapping di renderer
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1

  let lost = false
  renderer.onDeviceLost = () => {
    lost = true
    ui.fail(new StartupError('lost'))
  }

  const maxTexDim =
    (renderer.backend as unknown as { device?: { limits?: { maxTextureDimension2D?: number } } })
      .device?.limits?.maxTextureDimension2D ?? 4096

  ui.progress(20)
  const perf = perfMonitor(renderer, showPerf, layout)
  ui.bindPerf(() => perf.toggle())
  const toggleStats = document.getElementById('toggleStats')
  if (toggleStats) toggleStats.onclick = () => ui.togglePerf()
  ui.syncPerf(showPerf)

  const walk = walker(canvas, camera, ui, undefined, scene)

  function layout() {
    const vw = window.visualViewport?.width ?? innerWidth
    const vh = window.visualViewport?.height ?? innerHeight
    camera.aspect = vw / vh
    camera.fov =
      camera.aspect < 1
        ? T.MathUtils.clamp(68 + (1 - camera.aspect) * 28, 67, 84)
        : T.MathUtils.clamp(68 - (camera.aspect - 1) * 9, 52, 67)
    camera.updateProjectionMatrix()
    const auto = Math.min(
      isMobile ? 1.0 : 1.25,
      devicePixelRatio,
      Math.sqrt((isMobile ? 1000000 : 2500000) / Math.max(1, vw * vh))
    )
    const scale = (!isMobile && perf.pixelRatio) || auto
    renderer.setPixelRatio(Math.min(scale, maxTexDim / Math.max(vw, vh)))
    renderer.setSize(vw, vh, false)
  }

  const width = innerWidth
  const height = innerHeight
  const dpr = devicePixelRatio
  layout()
  walk.update(0, 0)
  ui.progress(55)

  const unikom = createUnikomTiles(camera, renderer)
  scene.add(unikom.group)

  if (lost) return
  if (width !== innerWidth || height !== innerHeight || dpr !== devicePixelRatio) layout()
  window.addEventListener('resize', layout)
  window.visualViewport?.addEventListener('resize', layout)

  let prev = performance.now()
  let elapsed = 0
  function frame(now: number) {
    requestAnimationFrame(frame)
    if (lost || document.hidden) {
      prev = now
      return
    }
    const dt = Math.max(0, Math.min((now - prev) * 0.001, 0.072))
    prev = now
    elapsed += dt

    unikom.update()
    walk.update(dt, elapsed)

    perf.begin(now)
    renderer.render(scene, camera)
    perf.end(now)
  }

  unikom.update()
  renderer.render(scene, camera)
  ui.progress(100)
  ui.ready()
  requestAnimationFrame(frame)
}

boot().catch((error) => {
  console.error(error)
  ui.fail(error)
})