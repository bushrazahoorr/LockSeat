// Run with Bun to rebuild the editable concept boards.
for (const light of [false,true]) {
const [bg,paper,ink,muted,line,accent] = light?['#f4f3ef','#fff','#1b1b20','#625e58','#dedbd5','#985005']:['#101113','#1a1b1f','#faf9f6','#aaaab1','#323338','#ffc16a']
const box=(x,y,w,h,c,r=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
const label=(x,y,s,size=15,c=ink,b=500)=>`<text x="${x}" y="${y}" font-family="Manrope,Arial" font-weight="${b}" font-size="${size}" fill="${c}">${s}</text>`
let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="940"><defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#0a1426"/><stop offset=".55" stop-color="#695976"/><stop offset="1" stop-color="#ffb25e"/></linearGradient>
<linearGradient id="velvet" x2=".1" y2="1"><stop stop-color="#dd4550"/><stop offset=".45" stop-color="#a91f34"/><stop offset="1" stop-color="#430f1c"/></linearGradient></defs>`
svg+=box(0,0,1440,940,bg)+box(0,79,1440,1,line)+label(66,50,'◩  LockSeat',26,ink,800)+label(600,47,'Seat booking',16,accent,700)+label(760,47,'Monitor')+label(1250,47,'◐   '+(light?'Dark':'Light')+' mode')
svg+=label(64,162,'Choose your seat',40,ink,800)+label(1050,153,'01   Seats      —      02   Checkout      —      03   Ticket',15,muted)
svg+=box(64,206,922,650,'#09090d',22)+box(64,796,922,66,paper,12)+label(90,250,'●    LIVE     /     Screen 01',14,'white')+label(818,250,'3D view     Map',15,'white')
svg+=box(270,275,510,105,'url(#sky)',5)+label(426,343,'B E Y O N D   O R B I T',18,'white',700)
for(let i=0;i<4;i++){
const w=72+i*10,y=405+i*86
for(const side of [-1,1]){
svg+=box(515+side*w*3.4,y+45,34,3,'#ffbf71')+label(518+side*w*2.85,y+31,'ABCD'[i],14,'#ffcf97')
}
for(let j=-2;j<=2;j++){
const id='ABCD'[i]+(j+3),x=525+j*w,c=id==='C3'?'#ffba52':id==='B4'?'#668ede':'url(#velvet)'
svg+=box(x-w*.44,y,w*.88,64,'#180e12',11)+box(x-w*.38,y,w*.76,58,c,10)+box(x-w*.35,y+6,w*.7,13,c,5)
if(['C2','A4','B1','D5'].includes(id))svg+=box(x-23,y+9,46,29,'#20212a',13)+box(x-13,y-9,26,29,'#392e29',13)
svg+=label(x-9,y+49,id,13,'white',700)
}}
svg+=label(360,778,'Drag to rotate     ·     Scroll to zoom',14,'#ccc')+label(130,835,'●  Available            ●  Selected            ●  Booked            ●  Held            ●  Pending',16,ink)
svg+=box(1010,206,366,656,paper,22)+box(1028,224,330,156,'url(#sky)',12)+label(1040,432,'Beyond Orbit',28,ink,800)+label(1040,466,'Sci-Fi    /    2h 18m    /    English',15,muted)
for(const [i,[a,b]] of [['Cinema','Campus Cinema'],['Showtime','Today, 8:00 PM'],['Screen','01  ·  Atmos'],['Seat','C3'],['Total','PKR 500']].entries())svg+=label(1040,523+i*50,a,15,muted)+label(1195,523+i*50,b,16,ink,700)
svg+=box(1040,760,306,56,'#ffbc60',12)+label(1120,795,'Reserve C3    →',18,'#201508',800)+'</svg>'
await Bun.write(import.meta.dir+'/'+(light?'Light':'Dark')+'.svg',svg)
}
