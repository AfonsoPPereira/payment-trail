import { randomUUID } from 'node:crypto'
import { connect, migrate, type Pool } from './db.ts'
import type { Message } from './inbox.ts'

/** An empty database with the migrations of a service. Only databases that end in _test. */
export async function testDatabase(service: 'ledger' | 'payments'): Promise<Pool> {
  const url = `${process.env.TEST_DATABASE_SERVER ?? 'postgres://postgres:postgres@localhost:5462'}/${service}_test`
  const admin = connect(url)
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await admin.end()
  await migrate(url, `${service}/migrations`)

  return connect(url)
}

let offset = 0
export const message = (event: unknown): Message => ({
  topic: 'test',
  partition: 0,
  offset: String(offset++),
  value: typeof event === 'string' ? event : JSON.stringify(event),
})

export const envelope = () => ({ event_id: randomUUID(), occurred_at: new Date().toISOString() })
