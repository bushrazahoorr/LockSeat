"use client"
import Link from 'next/link'
import {usePathname} from 'next/navigation'
import {Moon,Sun,Activity,Ticket,Armchair} from 'lucide-react'
export function Navbar(){
 const path=usePathname()
 function toggle(){
   const root=document.documentElement
   root.dataset.theme=root.dataset.theme==='light'?'dark':'light'
   try{localStorage.setItem('lockseat-theme',root.dataset.theme)}catch{}
 }
 const monitor=path==='/monitor',tickets=path==='/payment/success'
 return <header className="top"><div>
  <Link className="brand" href="/"><span/>LockSeat</Link>
  <nav>
   <Link href="/seats" aria-current={!tickets&&!monitor?'page':undefined}><Armchair/>Seats</Link>
   <Link href="/payment/success?latest=1" aria-current={tickets?'page':undefined}><Ticket/>My ticket</Link>
   <Link href="/monitor" aria-current={monitor?'page':undefined}><Activity/>Monitor</Link>
  </nav>
  <button onClick={toggle} aria-label="Switch light and dark mode"><Sun/><Moon/></button>
 </div></header>
}
