// Desktop smoke run of the packaged site. Capture the canvas without browser
// chrome and route only this page's generated audio into the recording.
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const server=await preview({preview:{host:'127.0.0.1',port:5374,strictPort:true}})
const errors=[]
const manual=process.argv.includes('--century')
const target=manual?'previews/century.mp4':'previews/eclipse.mp4'
let browser
try {
  await mkdir('previews',{recursive:true})
  await mkdir('.cache',{recursive:true})
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']})
  const page=await browser.newPage({locale:'ja-JP',viewport:{width:1920,height:1080},acceptDownloads:true})
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text())
    if(m.type()==='warning')console.warn(m.text())
  })
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
  const began=Date.now()
  await page.goto('http://127.0.0.1:5374/')
  await page.locator('body.ready').waitFor({timeout:45000}).catch(()=>{throw Error(errors.join(' | ')||'Scene did not start')})
  console.log('Rendered in',Date.now()-began,'ms')
  await page.evaluate(()=>{
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(destination,...args){
      if(this.context instanceof AudioContext && destination===this.context.destination){
        window.audioTap=this.context.createMediaStreamDestination()
        connect.call(this,window.audioTap)
      }
      return connect.call(this,destination,...args)
    }
  })
  await page.mouse.click(958,544)
  await page.waitForFunction(()=>document.pointerLockElement===document.querySelector('canvas'),null,{timeout:5000})
  await page.locator('#loading').evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)))
  console.log('Pointer lock acquired')
  await page.screenshot({path:'previews/koenji.jpg',quality:96})
  await page.keyboard.press('r')
  const saved=page.waitForEvent('download',{timeout:60000})
  const report=await page.evaluate(async(manual)=>{
    const canvas=document.querySelector('canvas')
    const stream=canvas.captureStream(60)
    stream.addTrack(window.audioTap.stream.getAudioTracks()[0])
    const mimeType=['video/webm;codecs=h264,opus','video/webm;codecs=vp9,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))
    const recording=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:24000000})
    const data=[]
    const finish=new Promise(res=>{recording.onstop=res})
    recording.ondataavailable=e=>data.push(e.data)
    const offsets=manual?[
      // Follow the reflection up to the backlit leaves, then look down
      // from the edge before crossing the puddles towards the cab.
      [0,0,0],[4.65,0,0],[6.08,-.625,-.397],[6.57,-.625,-.397],
      [9.07,-2.14,.595],[10.57,-2.82,.302],[11.4,-2.82,.28],
      [13.5,-1.22,-.639],[14.49,-1.22,-.639],[16.23,-.24,-.206],
      [19.16,.314,-.159],[20.49,.325,-.227],[21.95,.325,-.227],
      [23.51,.421,-.435],[24.1,.421,-.435],[25.67,.567,-.119],
      [29.87,.567,-.119],[32.28,-.12,.028],[33.49,-.12,.028]
    ]:[
      [0,0,0],[.64,0,0],[2.28,-.21,.064],[2.52,-.21,.064],
      [4.88,1.079,-.027],[5.49,1.079,-.027],[6.12,1.233,.021],
      // Hold still as the time-stop turns the wearer's head towards the sun.
      [10.69,1.233,.021],[12.75,1.061,.093],[13.11,1.061,.093],
      [14.87,1.761,-.317],[15.68,1.761,-.317],[17.51,1.045,.168],
      [19.27,1.045,.168],[21.17,1.634,-.132],[23.49,1.634,-.132],
      [25.42,2.31,-.24],[26.03,2.31,-.24],[29.28,1.04,-.357],[30.58,1.04,-.357]
    ]
    const times=[]
    let lastX=0,lastY=0,held='',crossings=0
    const ages=new Set()
    const key=(code,down)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code}))
    const t0=performance.now()
    recording.start()
    await new Promise(res=>{
      function animate(now){
        const t=Math.max(0,(now-t0)/1000)
        times.push(now)
        const i=offsets.findIndex(k=>k[0]>t)
        if(i===-1){res();return}
        const a=offsets[i-1], b=offsets[i]
        const u=(t-a[0])/(b[0]-a[0])
        const mix=u*u*(3-2*u)
        const x=Math.round(-(a[1]+(b[1]-a[1])*mix)/.00192)
        const y=Math.round(-(a[2]+(b[2]-a[2])*mix)/.00192)
        window.dispatchEvent(new MouseEvent('mousemove',{movementX:x-lastX,movementY:y-lastY}))
        lastX=x
        lastY=y
        if(manual && t>[1.17,26][crossings]){
          key('KeyT',true)
          key('KeyT',false)
          crossings++
        }
        ages.add(document.querySelector('#era').textContent)
        const active=manual
          ? (t>15.58&&t<19?'KeyA':(t>12.65&&t<13.92)||(t>19.12&&t<24.64)?'KeyW':'')
          : ((t>14.66&&t<15.49)||(t>20.92&&t<24.09)||(t>26.91&&t<29.36)?'KeyW':'')
        if(active!==held){
          if(held)key(held,false)
          if(active)key(active,true)
          held=active
        }
        requestAnimationFrame(animate)
      }
      requestAnimationFrame(animate)
    })
    recording.stop()
    await finish
    const el=document.createElement('a')
    el.href=URL.createObjectURL(new Blob(data,{type:mimeType}))
    el.download='walk.webm'
    el.click()
    const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
    const adapter=await navigator.gpu?.requestAdapter()
    const info=adapter?.info
    return {ages:[...ages],year:document.querySelector('#year').textContent,
      renderer:info?[info.vendor,info.architecture,info.device,info.description].filter(Boolean).join(' / ')||'WebGPU':'WebGPU',
      encoder:mimeType,rafHz:Math.round(gaps.length*1000/(times.at(-1)-times[0])),
      median:gaps[gaps.length>>1],p95:gaps[Math.floor(gaps.length*.95)]}
  },manual)
  await (await saved).saveAs(resolve('.cache/walk.webm'))
  console.log(report)
  if(errors.length)throw Error(errors.join(' | '))
  if(!report.ages.includes('100年後') || report.year!==(manual?'2026':'2126'))
    throw Error('Time travel did not reach the expected era')
  await page.keyboard.press('r')
  if(!manual){
    // The year badge updates on the next frame. Don't accept 2126 from the
    // preceding automatic crossing before the reset has taken effect.
    await page.waitForFunction(()=>document.querySelector('#era').textContent==='現代')
    await page.keyboard.press('t')
    await page.waitForFunction(()=>document.querySelector('#era').textContent==='100年後' &&
      !document.body.classList.contains('travel') && getComputedStyle(document.querySelector('#date')).opacity==='0')
    await page.screenshot({path:'previews/2126.jpg',quality:96})
    let lastX=0,lastY=0
    const look=async(x,y)=>{
      await page.evaluate(([x,y])=>{
        const n=Math.ceil(Math.max(Math.abs(x),Math.abs(y))/320)
        for(let i=1;i<=n;i++)window.dispatchEvent(new MouseEvent('mousemove',{
          movementX:Math.round(x*i/n)-Math.round(x*(i-1)/n),
          movementY:Math.round(y*i/n)-Math.round(y*(i-1)/n)
        }))
      },[x-lastX,y-lastY])
      lastX=x
      lastY=y
      await page.waitForTimeout(460)
    }
    await look(1112,-310)
    await page.screenshot({path:'previews/backlight.jpg',quality:96})
    await look(1524,-144)
    await page.screenshot({path:'previews/ivy.jpg',quality:96})
    await look(285,222)
    await page.screenshot({path:'previews/water-lilies.jpg',quality:96})
    await look(0,0)
    // Look down into the sunlit section of track from the platform edge.
    await page.keyboard.down('w')
    await page.waitForTimeout(3730)
    await page.keyboard.up('w')
    await page.keyboard.down('d')
    await page.waitForTimeout(960)
    await page.keyboard.up('d')
    await look(584,344)
    await page.screenshot({path:'previews/submerged.jpg',quality:96})
    await look(0,0)
    await page.keyboard.press('r')
    await page.waitForFunction(()=>document.querySelector('#era').textContent==='現代')
    await page.keyboard.press('t')
    await page.waitForFunction(()=>document.querySelector('#era').textContent==='100年後')
    await page.keyboard.down('a')
    await page.waitForTimeout(3680)
    await page.keyboard.up('a')
    await page.keyboard.down('w')
    await page.waitForTimeout(3250)
    await page.keyboard.up('w')
    await look(-185,140)
    await page.screenshot({path:'previews/flooded-tracks.jpg',quality:96})
    await page.keyboard.press('t')
    await page.waitForFunction(()=>document.querySelector('#era').textContent==='現代')
  }
  await page.setViewportSize({width:1600,height:1000})
  await page.waitForFunction(()=>document.querySelector('canvas').width===1600)
  await page.keyboard.down('c')
  await page.waitForTimeout(510)
  await page.screenshot({path:'.cache/low-angle.jpg',quality:92})
  await page.keyboard.up('c')
  if(errors.length)throw Error(errors.join(' | '))
} finally {
  await browser?.close()
  await new Promise(r=>server.httpServer.close(r))
}
execFileSync('ffmpeg',['-loglevel','error','-y','-i','.cache/walk.webm','-vf','fps=60','-c:v','libx264',
  '-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',
  target],{stdio:'inherit'})
if(!manual)execFileSync('ffmpeg',['-loglevel','error','-y','-ss','11.03','-i',target,
  '-frames:v','1','-q:v','1','previews/eclipse.jpg'],{stdio:'inherit'})
