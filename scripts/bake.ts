import * as T from 'three'
import { BVHShaderGLSL as glsl, MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, SAH } from 'three-mesh-bvh'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { buildModel, futureModel } from '../src/model'
import { trackLevel, waterExtinction } from '../src/waterline'
import { batchScene } from '../src/batch'
import { sunDir, solarPower, summerSun, summerPower, cells, origin, pitch, skyGLSL } from '../src/daylight'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { loadSurfaces } from '../src/surface'

// Offline diffuse transport for the fixed time of day. Retain the actual
// architecture, omitting sub-centimetre fittings, foliage cutouts and glass.
function geometryOf(group:T.Group,future:boolean) {
  const positions:number[]=[], finishes:number[]=[]
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})!
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  const p=new T.Vector3(),q=new T.Vector3(),albedo=new T.Color(), tint=new T.Color()
  group.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh) || mesh instanceof T.InstancedMesh) return
    const mat=mesh.material as T.MeshStandardMaterial
    if(mat.transparent||mat.alphaTest||!mat.color)return
    const map=mat.map?.image as CanvasImageSource
    tint.copy(mat.color)
    if(map){
      ctx.drawImage(map,0,0,1,1)
      const px=ctx.getImageData(0,0,1,1).data
      tint.multiply(new T.Color().setRGB(px[0]/255,px[1]/255,px[2]/255,T.SRGBColorSpace))
    }
    const em=mat.emissive?.getHex()?mat.emissiveIntensity:0
    const painted=mat.userData.finish==='paint'
    if(!painted)tint.multiplyScalar(1-.52*(mat.metalness||0))
    // Area-average loss of reflectance to oxidation, spalling and ground cover.
    if(future&&!mat.userData.organic)tint.multiply(new T.Color(.71,.74,.62))
    const g=mesh.geometry, pos=g.attributes.position,col=g.attributes.color
    const ix=g.index
    const n=ix?.count??pos.count
    for(let k=0;k<n;k+=3) {
      const j=ix?.getX(k)??k
      a.fromBufferAttribute(pos,j)
      b.fromBufferAttribute(pos,ix?.getX(k+1)??k+1)
      c.fromBufferAttribute(pos,ix?.getX(k+2)??k+2)
      if(p.subVectors(b,a).cross(q.subVectors(c,a)).lengthSq()<(em ? .0000003 : .000016)) continue
      albedo.copy(tint)
      if(painted)albedo.multiplyScalar(1-.052*g.attributes.uv.getY(j))
      if(col)albedo.multiply(new T.Color().fromBufferAttribute(col,j))
      positions.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z)
      for(let i=0;i<3;i++)finishes.push(albedo.r,albedo.g,albedo.b,em)
    }
  })
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  const paint=new FloatVertexAttributeTexture()
  paint.updateFrom(new T.Float32BufferAttribute(finishes,4))
  const bvh=new MeshBVHUniformStruct()
  bvh.updateFrom(new MeshBVH(geo,{strategy:SAH,targetLeafSize:5,maxDepth:45}))
  console.log('Baking '+positions.length/9+' triangles')
  return {bvh,paint}
}

const rays=384
const rows=384
const pathTrace=/*glsl*/`
  precision highp usampler2D;
  precision highp isampler2D;
  ${glsl.common_functions}
  ${glsl.bvh_struct_definitions}
  ${glsl.bvh_ray_functions}
  ${skyGLSL}
  uniform BVH sceneBVH;
  uniform sampler2D swatches;
  uniform vec3 solarPower, origin, cells;
  uniform float pitch, firstRow;
  uniform sampler2D directions;
  float seed;
  float rng() {
    seed=fract(seed*.1031+17.071);
    seed*=seed+33.33;
    seed*=seed+seed;
    return fract(seed);
  }
  vec3 trace(vec3 pos,vec3 dir) {
    vec3 sum=vec3(0), weight=vec3(1);
    uvec4 ids=uvec4(0);
    vec3 n=vec3(0),uv=vec3(0);
    float side=0.,dist=0.;
    for(int bounce=0;bounce<=2;bounce++) {
      bool hit=bvhIntersectFirstHit(sceneBVH,pos,dir,ids,n,uv,side,dist);
      if(!hit){
        vec3 sky=clamp(skyRadiance(dir),vec3(0.),vec3(3.2));
        #ifdef SUMMER
        sum+=weight*mix(vec3(.12,.18,.14),sky*vec3(1.43,1.66,1.86),smoothstep(-.09,.1,dir.y));
        #else
        sum+=weight*mix(vec3(.105,.092,.082),sky*vec3(.32,.36,.41),smoothstep(-.09,.1,dir.y));
        #endif
        break;
      }
      if(bounce==0 && side<0. && dist<.31) return vec3(-1);
      pos+=dir*dist+n*.001;
      vec4 finish=texelFetch1D(swatches,ids.x);
      sum+=weight*finish.rgb*finish.a;
      weight*=min(finish.rgb,vec3(.84));
      #ifdef SUMMER
      // Transport through the flooded track bed. Narrow moving caustics
      // are resolved at display time, only the average tint belongs here.
      if(pos.y<${trackLevel} && (abs(pos.x)>4.25 || abs(pos.z)>54.) && abs(pos.x)<8.36)
        weight*=exp(vec3(${waterExtinction.toArray().join(',')})*(pos.y-(${trackLevel})));
      #endif
      vec3 surf=n;
      float cosine=max(0.,dot(sunDir,surf));
      if(cosine>0. && !bvhIntersectFirstHit(sceneBVH,pos,sunDir,ids,n,uv,side,dist))
        sum+=weight*solarPower*(cosine*.31830989);
      if(bounce==2) break;
      float y=rng()*2.-1., phi=rng()*6.2831853;
      vec2 xz=vec2(cos(phi),sin(phi))*sqrt(1.-y*y);
      dir=normalize(surf+vec3(xz.x,y,xz.y));
    }
    return sum;
  }
  void main() {
    float k=firstRow+floor(gl_FragCoord.y);
    vec3 grid=vec3(mod(k,cells.x),mod(floor(k/cells.x),cells.y),floor(k/(cells.x*cells.y)));
    vec3 pos=origin+grid*pitch;
    vec3 dir=texelFetch(directions,ivec2(int(gl_FragCoord.x),0),0).xyz;
    seed=fract(sin(dot(gl_FragCoord.xy,vec2(31.3,1.24)))*689.43);
    vec3 light=trace(pos,dir);
    gl_FragColor=vec4(light,1.);
  }`

// Six clamped cosine lobes, packed as adjacent slabs on X for trilinear sampling.
function integrate(batch:Float32Array, first:number, dir:Float32Array, dst:Uint16Array) {
  const sum=new Float64Array(24)
  for(let r=0;r<rows;r++){
    sum.fill(0)
    for(let s=0;s<rays;s++){
      const i=(r*rays+s)*4
      if(batch[i]<0)continue
      for(let axis=0;axis<3;axis++){
        const d=dir[s*4+axis],w=Math.abs(d)
        const k=(axis*2+(d<0?1:0))*4
        for(let j=0;j<3;j++) sum[k+j]+=w*batch[i+j]
        sum[k+3]+=w
      }
    }
    const index=first+r, x=index%cells.x
    for(let lobe=0;lobe<6;lobe++){
      const count=sum[lobe*4+3]
      const off=((index-x)*6+cells.x*lobe+x)*4
      for(let j=0;j<3;j++) {
        const v=count>1?sum[lobe*4+j]/count:.06
        if(!Number.isFinite(v))throw Error('Invalid irradiance')
        dst[off+j]=T.DataUtils.toHalfFloat(v)
      }
      dst[off+3]=T.DataUtils.toHalfFloat(1)
    }
  }
}

async function bake() {
  const renderer=new T.WebGLRenderer()
  const gl=renderer.getContext()
  const debug=gl.getExtension('WEBGL_debug_renderer_info')
  console.log(debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):'WebGL2')
  renderer.debug.onShaderError=(gl,program,vs,fs)=>{
    throw new Error([gl.getProgramInfoLog(program),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' '))
  }
  const future=location.search==='?future'
  // Bake against the source radiance and colour swatches, before BC encoding.
  const base='/texture-sources/'
  const loader=new T.TextureLoader()
  const [sky]=await Promise.all([
    new HDRLoader().loadAsync(base+(future?'kloofendal_48d_partly_cloudy_puresky_4k.hdr':'qwantani_sunrise_puresky.hdr')),
    loadSurfaces(async key=>{
      if(key.endsWith('-normal'))return new T.Texture()
      const res=key==='asphalt_02'||key==='corrugated_iron'?'1k':'2k'
      return loader.loadAsync(base+(key==='ballast'?'rails/Diffuse.jpg':'surfaces/'+key+'_diff_'+res+'.jpg'))
    })
  ])
  sky.wrapS=T.RepeatWrapping
  const raw=await buildModel()
  const model=await (future?futureModel(raw):batchScene(raw))
  const {bvh,paint}=geometryOf(model,future)
  const dir=new Float32Array(rays*4)
  for(let i=0;i<rays;i++){
    const az=i*2.39996323
    const y=1-(i+.5)*2/rays
    const r=Math.sqrt(1-y*y)
    dir.set([Math.cos(az)*r,y,Math.sin(az)*r,0],i*4)
  }
  const directions=new T.DataTexture(dir,rays,1,T.RGBAFormat,T.FloatType)
  directions.needsUpdate=true
  const firstRow={value:0}
  const shader=new T.ShaderMaterial({
    defines:future?{SUMMER:1}:{},
    uniforms:{
      sceneBVH:{value:bvh},swatches:{value:paint},sunDir:{value:future?summerSun:sunDir},
      solarPower:{value:future?summerPower:solarPower},
      panorama:{value:sky},origin:{value:origin},cells:{value:cells},pitch:{value:pitch},
      directions:{value:directions},firstRow
    },
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:pathTrace
  })
  const quad=new FullScreenQuad(shader)
  const rt=new T.WebGLRenderTarget(rays,rows,{type:T.FloatType,depthBuffer:false})
  const buf=new Float32Array(rows*rays*4)
  const count=cells.x*cells.y*cells.z
  const data=new Uint16Array(count*24)
  renderer.setRenderTarget(rt)
  for(let i=0;i<count;i+=rows) {
    firstRow.value=i
    quad.render(renderer)
    await renderer.readRenderTargetPixelsAsync(rt,0,0,rays,rows,buf)
    integrate(buf,i,dir,data)
    if(i%(rows*32)===0)console.log('slice',i/rows,'/',count/rows)
  }
  if(!data.some((v,i)=>i%4!==3 && v>0))throw Error('All probes are black')
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data.buffer]))
  a.download=future?'afterlight.bin':'daylight.bin'
  a.click()
}
bake().catch(e=>{throw e})
