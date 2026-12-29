import { Client } from 'pg'
import { readFile } from 'node:fs/promises'

if (!process.env.DATABASE_URL) throw Error('Defina DATABASE_URL.')
const db = new Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
try {
  await db.query('begin')
  await db.query("select pg_advisory_xact_lock(hashtext('metrivo-admin'))")
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
  await db.query('commit')
  console.log('Schema admin atualizado.')
} finally {
  await db.end()
}
