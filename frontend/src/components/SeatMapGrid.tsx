import {LockKeyhole,Clock3,Check,X} from 'lucide-react'
import type {SeatDTO} from '@/lib/types'

const labels={AVAILABLE:'Available',BOOKED:'Booked',LOCKED:'Held by another guest',PAYMENT_PENDING:'Payment pending'}
type Props={seats:SeatDTO[],selected:string,onSelect:(s:SeatDTO)=>void,disabled:boolean,map:boolean}
export function SeatMapGrid({seats,selected,onSelect,disabled,map}:Props){
 return <>
  {map&&<div className="screen">Screen</div>}
  {seats.map(s=>{
   const active=s.id===selected, own=s.ownedByMe&&s.state==='LOCKED'
   const status=own?'Held by you':labels[s.state]
   const Icon=s.state==='BOOKED'?X:s.state==='PAYMENT_PENDING'?Clock3:s.state==='LOCKED'?LockKeyhole:active?Check:null
   return <button key={s.id} data-id={s.id} aria-pressed={active} className={'pin '+(own?'mine':s.state)}
    aria-label={s.id+' '+status} title={s.id+' · '+status} disabled={disabled} onClick={()=>onSelect(s)}>
     {Icon&&<Icon/>}{s.id}
   </button>
  })}
 </>
}
