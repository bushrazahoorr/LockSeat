import "@fontsource-variable/manrope"
import "./globals.css"
import {Navbar} from "@/components/Navbar"
export const metadata={title:"LockSeat | Campus Cinema",description:"Explore the auditorium and reserve a seat for Beyond Orbit."}
export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="en" suppressHydrationWarning>
    <body>
      <script dangerouslySetInnerHTML={{__html:"try{document.documentElement.dataset.theme=localStorage.getItem('lockseat-theme')||'dark'}catch{}"}}/>
      <Navbar/><main>{children}</main>
    </body>
  </html>
}
