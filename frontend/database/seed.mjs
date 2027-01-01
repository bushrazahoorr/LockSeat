import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const options = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const key = scryptSync(password, salt, 64, options)
  return ['scrypt', options.N, options.r, options.p, salt, key.toString('hex')].join('$')
}

export function verifyPassword(password, encoded) {
  if (!encoded || !/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(encoded)) return false
  const [, , , , salt, key] = encoded.split('$')
  return timingSafeEqual(scryptSync(password, salt, 64, options), Buffer.from(key, 'hex'))
}

const names = ['Ayesha Khan','Bilal Ahmed','Hira Malik','Omar Ali','Zara Siddiqui',
  'Daniyal Mir','Noor Fatima','Farhan Shah','Maha Iqbal','Saad Raza','Sara Akhtar']
const films = [
  ['Beyond Orbit','Science fiction',124,'The quiet final spacewalk stayed with me.'],
  ['Monsoon Letters','Drama',108,'The rooftop scenes capture Lahore in the rain.'],
  ['Last Train North','Thriller',115,'Great chase sequence through the station.'],
  ['Salt and Saffron','Comedy',99,'The kitchen rivalry made our whole row laugh.'],
  ['Indus at Dawn','Documentary',88,'Beautiful river photography and candid interviews.'],
  ['The Kite Maker','Family',94,'My children loved the festival finale.'],
  ['Under the Floodlights','Sports',121,'The last over felt like a real match.'],
  ['Echoes of Hunza','Adventure',117,'Stunning landscapes, though the middle felt slow.'],
  ['Midnight Frequency','Mystery',103,'The radio clues reward a second viewing.'],
  ['Old City Blues','Musical',111,'A memorable score and beautifully lit streets.']
]

export const showId = 'CAMPUS-EVENING-01'
export const merchant = 'MC-SANDBOX-LOCKSEAT'

export function seedInventory(db) {
  const now = Date.now()
  for (const [i,seat] of ['B4','C2','A4','B1','D5','A1','C3','D4','B2','A5'].entries()) {
    const show = i < 5 ? showId : 'MATINEE-' + i
    const start = i < 5 ? now - 25000 : Date.parse('2026-12-' + (10+i) + 'T14:00:00+05:00')
    const id = 'R-SEED-' + i
    db.prepare("INSERT INTO Reservations VALUES (?,?,?,?,'LOCKED',?,?)")
      .run(id,'account-'+i,show,seat,start,start+60000)
    db.prepare("INSERT INTO Payments VALUES (?,?,50000,'PKR',?,?,NULL,NULL,'PENDING')")
      .run('T-SEED-'+i,id,merchant,new Date(start+5000).toISOString())
    if (i !== 0) db.prepare("UPDATE Payments SET status='VERIFIED_SUCCESS', verified_at=?, booking_id=? WHERE reservation_id=?")
      .run(new Date(start+15000).toISOString(),'LS-SEED-'+i,id)
  }
}

// Run inside the migration transaction. Never replace user data when reseeding.
export function seed(db) {
  if (db.prepare('SELECT 1 FROM Users LIMIT 1').get()) return
  for (const [i,name] of names.entries()) {
    const role = i === 10 ? 'admin' : 'customer'
    const password = process.env[role === 'admin' ? 'LOCKSEAT_SEED_ADMIN_PASSWORD' : 'LOCKSEAT_SEED_CUSTOMER_PASSWORD']
    if (password && password.length < 16) throw new Error('Use at least 16 characters for seed passwords')
    db.prepare('INSERT INTO Users VALUES (?,?,?,?,?)').run('account-'+i,name,
      name.toLowerCase().replace(' ','.')+'@example.com', role, hashPassword(password || randomBytes(32)))
  }
  for (const row of 'ABCD') for (let col=1; col<=5; col++)
    db.prepare('INSERT INTO Seats VALUES (?,?,?)').run(row+col,row,col)
  for (const [i,[title,genre,minutes,review]] of films.entries()) {
    db.prepare('INSERT INTO Movies VALUES (?,?,?,?)').run(i+1,title,genre,minutes)
    db.prepare("INSERT INTO Shows VALUES (?,?,'Campus Cinema',?,50000)").run(
      i === 0 ? showId : 'MATINEE-'+i,i+1,
      i === 0 ? '2027-01-01T20:00:00+05:00' : '2026-12-'+(10+i)+'T15:00:00+05:00')
    db.prepare('INSERT INTO Watchlist(user_id,movie_id) VALUES (?,?)').run('account-'+((i+9)%10),i+1)
    db.prepare('INSERT INTO Reviews(user_id,movie_id,rating,comment) VALUES (?,?,?,?)')
      .run('account-'+i,i+1,[5,4,4,5,5,4,5,3,4,5][i],review)
  }
  seedInventory(db)
}
