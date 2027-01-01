import {Check} from 'lucide-react'
type Step=1|2|3
export function BookingStepper({step}:{step:Step}){
 return <ol aria-label="Booking progress">{['Seats','Checkout','Ticket'].map((label,i)=>
 <li key={label} aria-current={step===i+1?'step':undefined} className={step>i+1?'done':''}>
 <b>{step>i+1?<Check size={13}/>:i+1}</b>{label}</li>)}</ol>
}
export function PageHeader({title,step}:{title:string,step?:Step}){
 return <div className="heading"><h1>{title}</h1>{step&&<BookingStepper step={step}/>}</div>
}
export function Film(){
 return <div className="poster"><h2>Beyond Orbit</h2><p>Sci-Fi &nbsp; · &nbsp; 2h 18m &nbsp; · &nbsp; English</p></div>
}
