import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { seed } from './seed.mjs'

export function atomic(db, work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(withSeed = true) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const file = resolve(process.env.LOCKSEAT_DB_PATH || 'data/lockseat.sqlite')
  mkdirSync(dirname(file), {recursive:true})
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout=15000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    atomic(db, () => {
      const {user_version: version} = db.prepare('PRAGMA user_version').get()
      if (version > 1) throw new Error('Unsupported LockSeat database version')
      if (version < 1) {
        db.exec(readFileSync(resolve('database/migrations/001-cinema.sql'),'utf8'))
        db.exec('PRAGMA user_version=1')
      }
      if (withSeed) seed(db)
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function counts(db) {
  return Object.fromEntries(['Users','Movies','Shows','Seats','Reservations','Payments','Watchlist','Reviews']
    .map(table => [table, db.prepare('SELECT count(*) AS n FROM '+table).get().n]))
}
