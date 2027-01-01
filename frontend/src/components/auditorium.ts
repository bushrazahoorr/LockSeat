import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type {SeatDTO} from '@/lib/types'


export type View = {seats:SeatDTO[], selected:string, preview:boolean, zoom:number, angle:number}
export function mountRoom(host:HTMLDivElement){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'low-power'})
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
  // Three sets an inline display value that would cover the 2D map.
  renderer.domElement.style.removeProperty("display")
  host.prepend(renderer.domElement)
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(41,1,.05,60)
  scene.fog=new T.FogExp2(0x10161b,.021)
  renderer.shadowMap.enabled=true
  // Camera motion and finish changes leave the room geometry unchanged.
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.type=T.PCFShadowMap
  scene.background=new T.Color(0x08080d)
  const surface=(color:string,roughness=.75,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness})
  const lit=(color:string)=>new T.MeshBasicMaterial({color})
  const black=surface('#141319'),wall=surface('#212429'),floor=surface('#11151b')
  const grain=new Uint8Array(256*256*4)
  for(let i=0;i<grain.length;i+=4){
    const v=90+Math.random()*160
    grain.set([v,v,v,255],i)
  }
  const fabric=new T.DataTexture(grain,256,256)
  fabric.needsUpdate=true
  fabric.wrapS=fabric.wrapT=T.RepeatWrapping
  fabric.repeat.set(4,2)
  fabric.minFilter=T.LinearFilter
  floor.map=fabric;floor.roughness=1;floor.metalness=.45
  const metal=surface('#605861',.38,.7), amber=lit('#d6aa72'), velvet=surface('#22685f')
  velvet.bumpMap=fabric;velvet.bumpScale=.00024
  const leather=surface('#231f29',.42)
  const gold=surface('#d4a05a'),pending=surface('#497698'),held=surface('#706683'),taken=surface('#333940')
  const sphere=new T.SphereGeometry(1,24,16)
  function mesh(parent:T.Object3D,geo:T.BufferGeometry,material:T.Material,x:number,y:number,z:number){
    const m=new T.Mesh(geo,material);parent.add(m);m.position.set(x,y,z);return m
  }
  const shapes=new Map<string,T.BufferGeometry>()
  function box(p:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,r=0){
    const key=[w,h,d,r].join()
    if(!shapes.has(key))shapes.set(key,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d))
    return mesh(p,shapes.get(key)!,m,x,y,z)
  }
  function oval(p:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
    const o=mesh(p,sphere,m,x,y,z);o.scale.set(w,h,d);return o
  }
  // Bake static parts by finish to keep draw calls low.
  function bake(group:T.Group){
    const batches=new Map<T.Material,T.BufferGeometry[]>()
    for(const part of group.children){
      if(!(part instanceof T.Mesh))continue
      part.updateMatrix()
      const geo=part.geometry.index?part.geometry.toNonIndexed():part.geometry.clone()
      geo.applyMatrix4(part.matrix)
      if(!batches.has(part.material))batches.set(part.material,[])
      batches.get(part.material)!.push(geo)
    }
    group.clear()
    batches.forEach((parts,m)=>{
      group.add(new T.Mesh(mergeGeometries(parts),m))
      parts.forEach(g=>g.dispose())
    })
  }
  const room=new T.Group();scene.add(room)
  box(room,black,0,3,-5.55,11,8,.25)
  box(room,floor,0,-.15,-2,10,.28,9)
  // Open ceiling for the overhead camera.
  let disposed=false
  const texture=new T.TextureLoader().load('/orbit.png',()=>{
    if(view&&!disposed)update(view)
  })
  texture.colorSpace=T.SRGBColorSpace
  box(room,black,0,2.21,-5.2,7.94,3.34,.23)
  mesh(scene,new T.PlaneGeometry(7.68,3.17),new T.MeshBasicMaterial({map:texture,fog:false}),0,2.21,-5.07)
  box(room,amber,0,.34,-4.94,7.95,.012,.024)
  for(let i=0;i<4;i++){
    const z=i*1.41-1.85,y=i*.32
    box(room,floor,0,y-.25,z,5.7,.5,1.41)
    for(const s of [-1,1]){
      for(let j=0;j<2;j++){
        const step=z+(j-.5)*.705
        box(room,floor,s*3.67,y-.46+j*.16,step,1.64,.62,.705)
        box(room,amber,s*3.67,y-.139+j*.16,step-.298,1.19,.016,.044)
        box(room,metal,s*3.67,y-.144+j*.16,step-.25,1.54,.008,.028)
      }
    }
  }
  for(const s of [-1,1]){
    for(let j=0;j<12;j++){
      const z=-5+j*.95
      box(room,j%2?wall:black,s*4.65,2.55,z,.35,6,.93,.04)
      box(room,metal,s*4.45,2.55,z-.46,.05,6,.025)
      if(j%3===0){
        box(room,amber,s*4.415,1.96,z,.025,1.45,.018)
        const lamp=new T.PointLight(0xffae64,2.4,3.9)
        lamp.position.set(s*4.14,2.1,z);scene.add(lamp)
      }
      for(let k=0;k<6;k++){
        const rib=box(room,leather,s*4.46,2.4,z-.39+k*.15,.026,5.4,.034)
        rib.rotation.y=s*.2
      }
    }
  }
  bake(room)
  room.children.forEach(m=>m.receiveShadow=true)
  scene.add(new T.HemisphereLight(0xfff1ee,0x776378,.95))
  const key=new T.DirectionalLight(0xffeed9,1.65); key.position.set(-4,7,2);key.castShadow=true
  key.shadow.mapSize.set(1024,1024)
  key.shadow.normalBias=.025
  key.shadow.radius=3
  scene.add(key)
  const rim=new T.DirectionalLight(0xc6ecff,3.6);rim.position.set(1,3,-6);scene.add(rim)
  const glow=new T.PointLight(0xffbb83,8,9);glow.position.set(1,2,-4);scene.add(glow)

  const chair=new T.Group()
  box(chair,black,0,.225,.06,.51,.44,.56,.045)
  box(chair,leather,0,.434,-.12,.78,.155,.76,.065)
  for(const side of [-1,1]){
    box(chair,black,side*.447,.375,0,.095,.6,.67,.035)
    box(chair,leather,side*.447,.704,-.055,.144,.092,.79,.045)
    box(chair,metal,side*.447,.657,-.051,.126,.008,.724)
    oval(chair,metal,side*.447,.752,-.29,.06,.008,.06)
    oval(chair,black,side*.447,.758,-.29,.049,.007,.049)
  }
  // Bend and taper the shell, then add piping along the upper seam.
  const shell=new RoundedBoxGeometry(.816,.853,.152,7,.074)
  const pos=shell.getAttribute('position')
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)
    pos.setXYZ(i,x*(1-.1*y-.045*Math.cos(y*6)),y-.18*x*x,z-.56*x*x+y*.145)
  }
  shell.computeVertexNormals()
  const shellBack=mesh(chair,shell,leather,0,.73,.24)
  shellBack.scale.set(.96,.82,.9)
  const seam=new T.CatmullRomCurve3(Array.from({length:13},(_,i)=>{
    const x=(i-6)*.056
    return new T.Vector3(x,1.178-.18*x*x,.46-.56*x*x)
  }))
  const piping=new T.TubeGeometry(seam,20,.0045,5,false)
  mesh(chair,piping,metal,0,0,0)
  bake(chair)
  shellBack.geometry.dispose();piping.dispose()
  const occlusion=document.createElement('canvas')
  occlusion.width=occlusion.height=128
  const ctx=occlusion.getContext('2d')!
  const shade=ctx.createRadialGradient(64,64,19,64,64,64)
  shade.addColorStop(0,'#000000ee');shade.addColorStop(1,'#00000000')
  ctx.fillStyle=shade;ctx.fillRect(0,0,128,128)
  const shadowMap=new T.CanvasTexture(occlusion)
  const shadowMat=new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false})
  const shadowPlane=new T.PlaneGeometry(1.95,1.44)
  const units=Array.from({length:20},(_,i)=>{
    const row=Math.floor(i/5),col=i%5-2
    const base=chair.clone()
    const back=mesh(base,shell,velvet,0,.85,.296)
    const cushion=box(base,velvet,0,.524,-.112,.772,.094,.691,.042)
    const inset=box(base,black,0,.922,.394,.5,.2,.018,.009)
    inset.rotation.x=.145
    base.children.forEach(m=>m.castShadow=true)
    base.position.set(col*1.096,row*.32,row*1.41-1.85-col*col*.045)
    base.rotation.y=col*.048
    mesh(base,shadowPlane,shadowMat,0,.008,0).rotation.x=-Math.PI/2; scene.add(base)
    return {base,back,cushion,inset,label:null as HTMLElement|null,id:'ABCD'[row]+(col+3)}
  })
  let view:View,frame=0,initialized=false
  const target=new T.Vector3(),eye=new T.Vector3(),look=new T.Vector3()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let lastTime=0
  const projected=new T.Vector3()
  let hovered:string|undefined
  function hover(id?:string){
    if(hovered===id)return
    hovered=id
    for(const u of units)u.inset.material=u.id===id?metal:black
    if(view&&!frame)frame=requestAnimationFrame(render)
  }
  function render(time:number){
    frame=0
    const t=reduced.matches||!initialized?1:1-Math.exp(-Math.min(45,time-lastTime)*.014)
    lastTime=time
    camera.position.lerp(eye,t);look.lerp(target,t);camera.lookAt(look)
    initialized=true
    renderer.render(scene,camera)
    if(!view.preview)for(const u of units){
      const label=u.label
      if(!label)continue
      const v=u.base.localToWorld(projected.set(0,.93,.41)).project(camera)
      label.style.visibility=Math.abs(v.z)>1||Math.abs(v.x)>.95||Math.abs(v.y)>.95?'hidden':'visible'
      label.style.left=(50+v.x*50)+'%';label.style.top=(50-v.y*50)+'%'
    }
    if(camera.position.distanceTo(eye)+look.distanceTo(target)>.005)frame=requestAnimationFrame(render)
  }
  function update(next:View){
    if(!view || view.seats.length!==next.seats.length)renderer.shadowMap.needsUpdate=true
    view=next
    const {seats,selected,preview,zoom,angle}=view
    const active=units.find(u=>u.id===selected)??units[2]
    for(const u of units){
      const seat=seats.find(s=>s.id===u.id)
      u.base.visible=!!seat
      const state=seat?.state
      if(!preview&&!u.label?.isConnected)u.label=host.querySelector('[data-id="'+u.id+'"]')
      const finish=state==='BOOKED'?taken:state==='PAYMENT_PENDING'?pending:
        state==='LOCKED'?(seat?.ownedByMe?gold:held):u===active?gold:velvet
      u.back.material=finish
      u.cushion.material=finish
    }
    const ratio=camera.aspect
    if(preview){
      eye.copy(active.base.position).add(new T.Vector3(0,1.66,-.19))
      target.set(0,2.21,-5)
      const distance=eye.distanceTo(target)
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.max(2.28,4.38/ratio)/Math.max(2.2,distance-2.5*Math.abs(eye.x)/distance)))
    }else{
      const d=Math.max(10.85,10.6/ratio)/zoom
      target.set(0,1.66,-.42)
      eye.set(d*.78*Math.sin(angle),d*.626,d*.78*Math.cos(angle)).add(target)
      camera.fov=41
    }
    camera.updateProjectionMatrix()
    if(!frame)frame=requestAnimationFrame(render)
  }
  function resize(){
    const {clientWidth:w,clientHeight:h}=host
    if(!w||!h)return
    renderer.setSize(w,h,false);camera.aspect=w/h
    if(view)update(view)
  }
  const observer=new ResizeObserver(resize);observer.observe(host);resize()
  const ray=new T.Raycaster(),cursor=new T.Vector2()
  const targets=units.map(u=>u.base)
  function pick(x:number,y:number){
    const bounds=host.getBoundingClientRect()
    ray.setFromCamera(cursor.set((x-bounds.left)/bounds.width*2-1,1-(y-bounds.top)/bounds.height*2),camera)
    const hit=ray.intersectObjects(targets,true).find(h=>!(h.object instanceof T.Mesh && h.object.material===shadowMat))
    if(!hit)return
    let root=hit.object
    while(root.parent && root.parent!==scene)root=root.parent
    return units.find(u=>u.base===root)?.id
  }
  return {update,pick,hover,dispose(){
    disposed=true;key.shadow.dispose()
    observer.disconnect();cancelAnimationFrame(frame)
    const resources=new Set<T.Material|T.BufferGeometry>([...shapes.values(),sphere])
    scene.traverse(m=>{if(m instanceof T.Mesh){resources.add(m.geometry);resources.add(m.material)}})
    for(const mat of [gold,pending,held,taken,velvet])resources.add(mat)
    resources.forEach(r=>r.dispose());texture.dispose();shadowMap.dispose();fabric.dispose();renderer.dispose();renderer.domElement.remove()
  }}
}
