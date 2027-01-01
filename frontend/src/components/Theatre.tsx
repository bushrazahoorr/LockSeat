"use client"
import {useEffect,useRef,useState} from 'react'
import {Box,Grid2X2,Plus,Minus,RotateCcw,Eye,ArrowLeft,MoveHorizontal} from 'lucide-react'
import type {SeatDTO} from '@/lib/types'
import type {mountRoom,View} from './auditorium'

import {SeatMapGrid} from './SeatMapGrid'
export function Theatre({seats,selected,onSelect,disabled,live}:{seats:SeatDTO[],selected:string,onSelect:(s:SeatDTO)=>void,disabled:boolean,live:boolean}){
  const [map,setMap]=useState(false),[ready,setReady]=useState(false),[failed,setFailed]=useState(false)
  const [angle,turn]=useState(0),[zoom,scale]=useState(1),[preview,watch]=useState(false)
  const host=useRef<HTMLDivElement>(null),room=useRef<ReturnType<typeof mountRoom>|null>(null)
  const pointer=useRef<{id:number,x:number,y:number,angle:number,dragged:boolean}|null>(null)
  function endGesture(id:number){
    if(pointer.current?.id===id)pointer.current=null
  }
  const signature=useRef('')
  useEffect(()=>{
    let canceled=false
    const el=host.current!
    const fallback=()=>{setFailed(true);setMap(true);watch(false)}
    el.addEventListener('webglcontextlost',fallback,true)
    import('./auditorium').then(({mountRoom})=>{
      if(canceled)return
      room.current=mountRoom(el);setReady(true)
    }).catch(()=>{if(!canceled)fallback()})
    return ()=>{canceled=true;el.removeEventListener('webglcontextlost',fallback,true);room.current?.dispose();room.current=null;signature.current=''}
  },[])
  useEffect(()=>{
    const view:View={seats,selected,angle,zoom,preview}
    const key=[selected,angle,zoom,preview,map,...seats.map(s=>s.id+s.state+s.ownedByMe)].join()
    if(room.current && !map && signature.current!==key){signature.current=key;room.current.update(view)}
    if(map)signature.current=''
  },[seats,selected,angle,zoom,preview,map,ready])
  useEffect(()=>{
    const el=host.current!
    if(map||preview)return
    function wheel(e:WheelEvent){
      if(e.ctrlKey||!el.querySelector("canvas"))return
      e.preventDefault()
      scale(z=>Math.min(1.32,Math.max(.85,z-e.deltaY*.001)))
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[map,preview])
  function reset(){turn(0);scale(1);watch(false)}
  return <section className="theatre">
    <div className={'stage '+(map?'flat':'')+(preview?' preview':'')}>
      <div className="tools">
        <span className="availability"><i className={live?'online':''}/>{live?seats.filter(s=>s.state==='AVAILABLE').length+' of '+seats.length+' available':'Connecting…'}</span>
        {preview?<button onClick={reset}><ArrowLeft/> Back to seats</button>:<div className="seg">
          <button aria-pressed={!map} disabled={failed} onClick={()=>setMap(false)}><Box/>3D view</button>
          <button aria-pressed={map} onClick={()=>{reset();setMap(true)}}><Grid2X2/>Map</button>
        </div>}
      </div>
      <div className="room" ref={host}
        onPointerDown={e=>{
          if(map||preview||!e.isPrimary||e.button!==0||!(e.target instanceof HTMLCanvasElement))return
          pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,angle,dragged:false}
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={e=>{
          const start=pointer.current
          if(!start||start.id!==e.pointerId)return
          endGesture(e.pointerId)
          if(start.dragged||map||preview||disabled||Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)return
          const id=room.current?.pick(e.clientX,e.clientY)
          const seat=seats.find(s=>s.id===id)
          if(seat)onSelect(seat)
        }}
        onPointerCancel={e=>endGesture(e.pointerId)}
        onLostPointerCapture={e=>endGesture(e.pointerId)}
        onPointerLeave={()=>room.current?.hover()}
        onPointerMove={e=>{
          if(!map&&!preview&&!pointer.current&&e.pointerType==="mouse"){
            const id=(e.target as HTMLElement).closest('button')?.dataset.id
            room.current?.hover(id||room.current.pick(e.clientX,e.clientY))
          }
          const start=pointer.current
          if(!start||start.id!==e.pointerId)return
          const dx=e.clientX-start.x
          if(Math.hypot(dx,e.clientY-start.y)>5)start.dragged=true
          if(start.dragged)turn(Math.max(-.36,Math.min(.36,start.angle+dx*.004)))
        }}>
        {!preview&&(map||ready)&&<SeatMapGrid key={map?"flat":"room"} {...{seats,selected,onSelect,disabled,map}}/>}
      </div>
      {!map&&!ready&&<span className="waiting">Lighting the auditorium…</span>}
      <div className="controls">
        {map?<span>{failed?'3D unavailable on this device':'Select a seat on the map'}</span>:preview?null:<>
          <button onClick={()=>watch(true)} disabled={!ready||!seats.length}><Eye/>View from {selected}</button>
          <span className="drag"><MoveHorizontal/>Drag to rotate</span>
          <div className="seg">
            <button aria-label="Zoom out" disabled={zoom<=.85} onClick={()=>scale(Math.max(.85,zoom-.1))}><Minus/></button>
            <button aria-label="Reset view" onClick={reset}><RotateCcw/></button>
            <button aria-label="Zoom in" disabled={zoom>=1.32} onClick={()=>scale(Math.min(1.32,zoom+.1))}><Plus/></button>
          </div>
        </>}
      </div>
    </div>
    <div className="legend">{[['AVAILABLE','Available'],['chosen','Selected / yours'],['BOOKED','Booked'],['LOCKED','Other hold'],['PAYMENT_PENDING','Pending']].map(([k,label])=><span key={k}><i className={k}/>{label}</span>)}</div>
  </section>
}
