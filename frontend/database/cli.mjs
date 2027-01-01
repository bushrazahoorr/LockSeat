import { openDatabase, counts } from './db.mjs'

const action = process.argv[2]
if (!['migrate','seed','counts'].includes(action)) throw new Error('Expected migrate, seed or counts')
const db = openDatabase(action === 'seed')
console.table(counts(db))
console.log('Foreign key violations:', db.prepare('PRAGMA foreign_key_check').all().length)
db.close()
