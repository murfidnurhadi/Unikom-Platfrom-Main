import { waterSSR } from './waterline'
import { isMobile } from './device'

const messages = {
  id: {
    controls: { reflectionTitle: 'Pantulan air', planar: 'Planar', ratioAuto: 'Otomatis' },
    touch: { crouch: 'Jongkok', mute: 'Bisu', restart: 'Ulang', perf: 'Statistik' },
    touchCanvas: 'Kawasan UNIKOM & Jalan Dipatiukur, Bandung. Gerak dengan stik kiri dan geser layar untuk melihat sekitar.',
    canvas: 'Kawasan UNIKOM & Jalan Dipatiukur, Bandung. Klik untuk mulai. Gerakkan mouse untuk melihat sekitar. Gunakan scroll wheel untuk zoom di mode TPS dan stream. Gunakan WASD untuk bergerak, Shift untuk lari, C untuk jongkok, V untuk ganti mode FPS, TPS, dan stream, N untuk memusatkan wajah, T atau R untuk reset ke posisi awal, M untuk bisu, P untuk statistik, H untuk kontrol, dan Esc untuk melepas kursor. Seret file VRM ke layar untuk ganti avatar. Di tahun 2126, tekan F untuk ganti pantulan air.',
    nowTitle: 'UNIKOM Bandung | Jalan Dipatiukur',
    futureTitle: 'UNIKOM Bandung 2126 | Jalan Dipatiukur',
    now: 'Masa kini',
    future: '100 tahun lagi',
    station: 'UNIKOM',
    forward: 'Reset Posisi',
    back: 'Reset Posisi',
    webgpu: 'WebGPU tidak dapat dimulai. Gunakan browser yang mendukung WebGPU dengan akselerasi perangkat keras aktif.',
    hdr: 'Adegan ini membutuhkan GPU yang mendukung rendering HDR.',
    lost: 'Koneksi grafis terputus saat memuat. Muat ulang halaman untuk mencoba lagi.',
    compression: 'GPU kamu membutuhkan fitur ini untuk menampilkan tekstur terkompresi.',
    load: 'Gagal memuat data kawasan UNIKOM. Muat ulang halaman untuk mencoba lagi.'
  },
  en: {
    controls: { reflectionTitle: 'Water reflections', planar: 'Planar', ratioAuto: 'Auto' },
    touch: { crouch: 'Crouch', mute: 'Mute', restart: 'Restart', perf: 'Stats' },
    touchCanvas: 'UNIKOM Campus & Dipatiukur Street, Bandung. Move with the left stick and drag to look around.',
    canvas: 'UNIKOM Campus & Dipatiukur Street, Bandung. Click to start. Look around with the mouse. Zoom with the wheel in third-person and stream modes. Use WASD to move, Shift to run, C to crouch, V to cycle through first-person, third-person and stream modes, N to recenter your face, T or R to reset to spawn, M to mute, P to toggle stats, H to show controls, and Esc to release the mouse. Drop a VRM file to change avatars. In 2126, press F to switch water reflections.',
    nowTitle: 'UNIKOM Bandung | Dipatiukur Street',
    futureTitle: 'UNIKOM Bandung 2126 | Dipatiukur Street',
    now: 'Present day',
    future: '100 years later',
    station: 'UNIKOM',
    forward: 'Reset Position',
    back: 'Reset Position',
    webgpu: 'WebGPU could not start. Use a WebGPU-capable browser with hardware acceleration enabled.',
    hdr: 'This scene requires a GPU that supports HDR rendering.',
    lost: 'The graphics context was lost during startup. Reload the page to try again.',
    compression: 'Your GPU needs this feature to display compressed textures.',
    load: 'Could not load the UNIKOM scene. Reload the page to try again.'
  },
  ja: {
    controls: { reflectionTitle: '水面反射', planar: '平面反射', ratioAuto: '自動' },
    touch: { crouch: 'かがむ', mute: '消音', restart: '最初から', perf: '負荷表示' },
    touchCanvas: 'UNIKOM キャンパス・ディパティウクル通り（バンドン）。左のスティックで移動、画面をドラッグして見回します。',
    canvas: 'UNIKOM キャンパス・ディパティウクル通り（バンドン）。クリックして開始。マウスで視点を回転。TPS と配信ではホイールでズーム。WASD で移動、Shift で走る、C でかがむ、V で FPS、TPS、配信の順に視点を切り替え、N で顔の正面を設定、T または R で初期位置にリセット、M で消音、P で負荷表示、H で操作表示、Esc でマウスを解放。VRM ファイルをドロップしてアバターを変更。2126年は F で水面反射を切り替え。',
    nowTitle: 'UNIKOM バンドン ｜ Dipatiukur, Bandung',
    futureTitle: 'UNIKOM バンドン 2126年 ｜ Dipatiukur, Bandung',
    now: '現代',
    future: '100年後',
    station: 'UNIKOM',
    forward: '位置リセット',
    back: '位置リセット',
    webgpu: 'WebGPU を起動できません。WebGPU 対応ブラウザとハードウェア アクセラレーションを有効にしてください。',
    hdr: 'HDR 描画に対応した GPU が必要です。',
    lost: '描画の準備中に GPU との接続が切れました。ページを再読み込みしてください。',
    compression: '圧縮テクスチャの表示には次の機能が必要です。',
    load: 'UNIKOM のデータを読み込めませんでした。ページを再読み込みしてください。'
  }
}

export class StartupError extends Error {
  constructor(readonly reason:'webgpu'|'hdr'|'compression'|'lost',readonly detail='',cause?:unknown){
    super(reason+' '+detail,{cause})
  }
}

let uiAbort: AbortController | null = null

function applyBlueTheme(){
  const styleId = 'unikom-blue-theme'
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null
  if(!styleEl){
    styleEl = document.createElement('style')
    styleEl.id = styleId
    document.head.appendChild(styleEl)
  }
  styleEl.textContent = `
    .badge { border-color: #3461f6 !important; }
    .line:after { background: linear-gradient(90deg, #2563eb, #38bdf8) !important; }
    #rotateHint { border-color: #38bdf855 !important; color: #7dd3fc !important; }
    button { color: #60a5fa; }
    button:hover, button:focus-visible { color: #ffffff; }
    #cross {
      color: #7dd3fc;
      border: 1px solid #38bdf880;
      border-radius: 5px;
      padding: 3px 8px;
      transition: border-color .2s, background .2s, color .2s;
    }
    #cross:hover, #cross:focus-visible {
      border-color: #60a5fa;
      background: #38bdf824;
      color: #ffffff;
    }
    #returnHint:hover { border-color: #38bdf8; }
    #returnHint kbd { background: #38bdf8; color: #0b1628; box-shadow: 0 2px #1d4ed8; }
    .dropping canvas { outline-color: #38bdf8; }
    #perfFps { color: #60a5fa; }
    #pixelRatio { color: #7dd3fc; border-color: #38bdf866; }
    #pixelRatio:hover, #pixelRatio:focus-visible { border-color: #38bdf8; }
    #stick.active #stickKnob { background: #38bdf858; border-color: #38bdf8; }
    #mobileCross { border-color: #38bdf890; color: #7dd3fc; }
    #mobileCross:active { background: #38bdf8; color: #0b1628; }
    .touch-btn[aria-pressed=true] { background: #38bdf8; color: #0b1628; border-color: #38bdf8; }
  `
}

export function stationUI(startInFuture:boolean){
  uiAbort?.abort()
  uiAbort = new AbortController()
  const { signal } = uiAbort

  applyBlueTheme()
  if(isMobile)document.body.classList.add('mobile')

  const reflections=document.getElementById('reflections')!
  const ssr=document.getElementById('ssr')!
  const planar=document.getElementById('planar')!
  const year=document.getElementById('year')!
  const era=document.getElementById('era')!
  const next=document.getElementById('destination')!
  const mobileCross=document.getElementById('mobileCross')!
  const touchUI=document.getElementById('touchUI')!
  const btnCrouch=document.getElementById('btnCrouch')!
  const btnMute=document.getElementById('btnMute')!
  const btnRestart=document.getElementById('btnRestart')!
  const btnPerf=document.getElementById('btnPerf')!
  const cross=document.querySelector<HTMLButtonElement>('#cross')!
  const returnHint=document.getElementById('returnHint')!
  const loading=document.getElementById('loading')!
  const line=loading.querySelector<HTMLElement>('.line')!
  let text=messages.en
  let age=startInFuture?1:0, future=startInFuture, finish=0
  let crossed=startInFuture
  let failure:StartupError | 'load' | undefined
  let peekTimer=0
  let onPerfToggle:(()=>boolean)|undefined
  let onResetHandler:(()=>void)|undefined
  const travelKey='koenji.travelUsed'
  let travelUsed=false
  try { travelUsed=localStorage.getItem(travelKey)==='1' } catch { /* Storage may be blocked. */ }

  function setSSR(enabled:boolean){
    waterSSR.value=enabled
    ssr.setAttribute('aria-pressed',String(enabled))
    planar.setAttribute('aria-pressed',String(!enabled))
  }
  ssr.onclick=()=>setSSR(true)
  planar.onclick=()=>setSSR(false)
  setSSR(waterSSR.value)

  function triggerReset(){
    if(!document.body.classList.contains('ready'))return
    returnHint.classList.remove('show')
    if((window as unknown as { __unikomRiding?: boolean }).__unikomRiding){
      const bikeBtn=document.getElementById('unikomBikeBtn')
      if(bikeBtn && /turun/i.test(bikeBtn.textContent ?? ''))bikeBtn.click()
    }
    if(onResetHandler){
      onResetHandler()
      return
    }
    if(isMobile){
      btnRestart.click()
      return
    }
    const target=document.querySelector('canvas')||document.body
    const opts:KeyboardEventInit={code:'KeyR',key:'r',bubbles:true,cancelable:true}
    target.dispatchEvent(new KeyboardEvent('keydown',opts))
    target.dispatchEvent(new KeyboardEvent('keyup',opts))
  }

  window.addEventListener('click',(e)=>{
    const hit=(e.target as Element|null)?.closest?.('#cross, #mobileCross')
    if(!hit)return
    e.preventDefault()
    e.stopImmediatePropagation()
    triggerReset()
    if(hit instanceof HTMLElement)hit.blur()
  },{capture:true,signal})

  window.addEventListener('keydown',(e)=>{
    if(e.code!=='KeyT'||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
    const el=e.target as HTMLElement|null
    if(el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.isContentEditable))return
    e.preventDefault()
    e.stopImmediatePropagation()
    triggerReset()
  },{capture:true,signal})

  function updateTime(){
    reflections.hidden=age===0
    if(age===1)crossed=true
    mobileCross.hidden=false
    year.textContent=String(2026+Math.round(age*100))
    era.textContent=age===1?text.future:age===0?text.now:text.station
    const label=text.forward
    next.textContent=label
    mobileCross.textContent=label
    const title=age>=.5?text.futureTitle:text.nowTitle
    if(document.title!==title)document.title=title
  }

  function localize(){
    const lang=document.documentElement.lang
    text=lang==='ja'?messages.ja:lang==='id'?messages.id:messages.en
    for(const [id,label] of Object.entries(text.controls))document.getElementById(id)!.textContent=label
    btnCrouch.setAttribute('aria-label',text.touch.crouch)
    btnMute.setAttribute('aria-label',text.touch.mute)
    btnRestart.setAttribute('aria-label',text.touch.restart)
    btnPerf.setAttribute('aria-label',text.touch.perf)
    document.querySelector('canvas')!.setAttribute('aria-label',isMobile?text.touchCanvas:text.canvas)
    updateTime()
    if(failure){
      document.getElementById('status')!.textContent=failure==='load'?text.load:
        [text[failure.reason],failure.detail].filter(Boolean).join(' ')
    }
  }
  localize()
  window.addEventListener('languagechange',localize,{signal})

  return {
    ready(){
      cross.disabled=false
      mobileCross.hidden=false
      touchUI.setAttribute('aria-hidden',String(!isMobile))
      document.body.classList.add('ready')
    },
    resetCrossing(){
      crossed=false
      mobileCross.hidden=false
    },
    acknowledgeTravel(){
      if(travelUsed)return
      travelUsed=true
      returnHint.classList.remove('show')
      try { localStorage.setItem(travelKey,'1') } catch { /* Remember for this page only. */ }
    },
    bindReset(handler:()=>void){
      onResetHandler=handler
    },
    bindPerf(handler:()=>boolean){
      onPerfToggle=handler
      btnPerf.onclick=()=>{
        const on=handler()
        btnPerf.setAttribute('aria-pressed',String(on))
      }
    },
    syncPerf(on:boolean){
      btnPerf.setAttribute('aria-pressed',String(on))
    },
    togglePerf(){
      const on=onPerfToggle?.()
      if(typeof on==='boolean')btnPerf.setAttribute('aria-pressed',String(on))
    },
    toggleReflections(){
      if(reflections.hidden)return
      setSSR(!waterSSR.value)
      if(!document.body.classList.contains('help')){
        reflections.classList.add('peek')
        clearTimeout(peekTimer)
        peekTimer=window.setTimeout(()=>reflections.classList.remove('peek'),1600)
      }
    },
    progress(percent:number){
      line.style.setProperty('--progress',String(percent/100))
      line.setAttribute('aria-valuenow',String(Math.round(percent)))
    },
    display(t:number,value:number,target:boolean){
      if(age!==value||future!==target){
        returnHint.classList.remove('show')
        finish=t+2.15
        age=value
        future=target
        updateTime()
      }
      document.body.classList.toggle('travel',t<finish)
    },
    fail(error:unknown){
      if(failure instanceof StartupError&&failure.reason==='lost')return
      failure=error instanceof StartupError?error:'load'
      loading.classList.add('failed')
      localize()
    }
  }
}
