// One continuous take from summer 2126 back to the evening train in 2026.
// Run the normal desktop controls on a fixed clock so capture speed cannot
// change the walk, the arrival time of the train or the number of frames.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const fps=60, seconds=31.5
const video='.cache/return.h264',audio='.cache/return.f32'
const server=await createServer({server:{host:'127.0.0.1',port:5378,strictPort:true,watch:null,hmr:false}})
let browser
try{
  await mkdir('.cache',{recursive:true})
  await mkdir('previews',{recursive:true})
  await server.listen()
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']})
  const page=await browser.newPage({viewport:{width:2464,height:1386},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text())
    if(m.type()!=='debug')console.log(m.text())
  })
  await page.goto('http://127.0.0.1:5378/?year=2126')
  await page.locator('body.ready').waitFor({timeout:45000})
  await page.evaluate(async seconds=>{
    // Schedule the game's Web Audio graph against the same clock as the
    // camera. No microphone, system mixer or real-time playback is involved.
    window.playhead=0
    window.AudioContext=class extends OfflineAudioContext {
      constructor(){
        super(2,seconds*48000,48000)
        window.mix=this
      }
      get currentTime(){return window.playhead}
      get state(){return window.filming?'running':'suspended'}
      // Blurring the page on download has no effect on the offline clock.
      async suspend(){}
      // Leave headroom for individual footfalls, birds and wheel impacts.
      // The wind and engine beds are the only looping buffer sources.
      createBufferSource(){
        const source=super.createBufferSource()
        const connect=source.connect.bind(source)
        source.connect=destination=>{
          if(!source.loop)return connect(destination)
          const level=this.createGain()
          level.gain.setValueAtTime(.43,0)
          level.gain.setValueAtTime(.43,11.9)
          level.gain.linearRampToValueAtTime(.83,13.55)
          level.gain.linearRampToValueAtTime(.57,16.4)
          connect(level)
          return level.connect(destination)
        }
        return source
      }
      decodeAudioData(data){
        return window.steps=super.decodeAudioData(data)
      }
    }
  },seconds)
  await page.mouse.click(1232,693)
  await page.waitForFunction(()=>document.pointerLockElement===document.querySelector('canvas')&&!!window.steps)
  const assets=Promise.all([video,audio].map(async file=>{
    const download=await page.waitForEvent('download',{predicate:d=>file.endsWith(d.suggestedFilename()),timeout:240000})
    await download.saveAs(resolve(file))
  }))
  await page.evaluate(async({fps,seconds})=>{
    const {transit}=await import('/src/transit.ts')
    const {trainSpeed,nose}=await import('/src/daylight.ts')
    await window.steps
    const canvas=document.querySelector('canvas')
    const config={codec:'avc1.640033',width:canvas.width,height:canvas.height,
      framerate:fps,bitrate:54000000,avc:{format:'annexb'},latencyMode:'quality'}
    if(!(await VideoEncoder.isConfigSupported(config)).supported)throw Error('H.264 encoder unavailable')
    const chunks=[]
    let failed
    const encoder=new VideoEncoder({
      output:chunk=>{
        const block=new Uint8Array(chunk.byteLength)
        chunk.copyTo(block)
        chunks.push(block)
      },
      error:e=>{failed=e}
    })
    encoder.configure(config)
    const save=(file,data)=>{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob(data))
      link.download=file
      link.click()
    }
    // Seconds, yaw and pitch. Finish one turn later at the original sign.
    const shots=[
      [0,.046,-.036],[1.58,.026,-.031],[3.76,-.59,-.448],[4.12,-.63,-.461],
      [6.68,.251,-.141],[8.35,.354,-.179],[10.56,.427,-.422],[11.14,.428,-.415],
      [12.68,.38,-.128],[14.88,.376,-.117],[18.21,2.99,-.064],[19.03,3.24,-.044],
      [21.05,3.32,-.098],[23.8,4.67,.052],[24.59,4.68,.017],[27.18,5.723,.045],
      [29.45,.046+2*Math.PI,-.036],[seconds,.046+2*Math.PI,-.036]
    ]
    const walk=[[2.82,3.54,'KeyW'],[4.79,8.72,'KeyA'],[8.72,11.88,'KeyW'],
                [18.66,22.19,'KeyW'],[23.48,26.4,'KeyW']]
    const key=(code,down)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code}))
    const pending=[]
    const raf=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=fn=>pending.push(fn)
    const origin=await new Promise(raf)
    if(!pending.length||transit.age.value!==1)throw Error('2126 scene did not start')
    // Start partway through the train's 58 s cycle. Its nose reaches the
    // position of the overgrown cab just as the track becomes visible.
    transit.railSeconds=58-7+(180-2.1)/trainSpeed-14.89
    window.filming=true
    let held='',lastX=0,lastY=0
    const count=Math.round(seconds*fps)
    for(let frame=0;frame<count;frame++){
      const t=window.playhead=frame/fps
      const i=shots.findIndex(k=>k[0]>t)
      const a=shots[i-1],b=shots[i]
      const u=(t-a[0])/(b[0]-a[0])
      const s=u*u*(3-2*u)
      const x=Math.round((shots[0][1]-a[1]-(b[1]-a[1])*s)/.00192)
      const y=Math.round((shots[0][2]-a[2]-(b[2]-a[2])*s)/.00192)
      window.dispatchEvent(new MouseEvent('mousemove',{movementX:x-lastX,movementY:y-lastY}))
      lastX=x
      lastY=y
      const active=walk.find(([begin,end])=>t>=begin&&t<end)?.[2]??''
      if(held!==active){
        if(held)key(held,false)
        if(active)key(active,true)
        held=active
      }
      if(frame===Math.round(11.8*fps)){key('KeyT',true);key('KeyT',false)}
      for(const callback of pending.splice(0))callback(origin+t*1000)
      if(failed)throw failed
      const image=new VideoFrame(canvas,{timestamp:Math.round(t*1000000)})
      encoder.encode(image,{keyFrame:frame%(fps*2)===0})
      image.close()
      while(encoder.encodeQueueSize>6&&!failed)await new Promise(r=>setTimeout(r,2))
      if(frame%(fps*5)===0)console.log(t+' s',document.querySelector('#year').textContent,'train',nose.value.toFixed(2))
    }
    await encoder.flush()
    encoder.close()
    if(chunks.length!==count||transit.age.value!==0||canvas.getContext('webgl2').getError())
      throw Error('Incomplete take')
    save('return.h264',chunks)
    const mix=await window.mix.startRendering()
    const pcm=new Float32Array(mix.length*2)
    for(let c=0;c<2;c++){
      const channel=mix.getChannelData(c)
      for(let i=0;i<mix.length;i++)pcm[i*2+c]=channel[i]
    }
    save('return.f32',[pcm])
  },{fps,seconds})
  await assets
  if(errors.length)throw Error(errors.join(' | '))
}finally{
  await browser?.close()
  await server.close()
}

const picture='scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,fade=out:st=30.46:d=1'
const dates=process.argv.includes('--dates')
execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-framerate',String(fps),'-i',video,
  '-f','f32le','-ar','48000','-ac','2','-i',audio,
  '-vf',dates?picture+',fade=in:d=0.38,ass=scripts/years.ass':picture,
  '-af','highpass=f=32,volume=17.5dB,alimiter=limit=0.79:attack=6:release=90:level=0:latency=1,afade=in:d=0.21,afade=out:st=30.28:d=1.18',
  '-c:v','libx264','-preset','fast','-crf','17','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',
  '-c:a','aac','-b:a','224k','-movflags','+faststart','-metadata','title=高円寺　2126年から2026年へ',
  dates?'previews/koenji-2126-2026.mp4':'previews/return.mp4'],{stdio:'inherit'})
