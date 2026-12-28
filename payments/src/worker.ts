import { connect, migrate } from '@payment-trail/shared/db'
import { required } from '@payment-trail/shared/env'
import { LEDGER_TOPIC, ledgerEvent } from '@payment-trail/shared/events'
import { receive } from '@payment-trail/shared/inbox'
import { retry } from '@payment-trail/shared/retry'
import { runService } from '@payment-trail/shared/service'
import { applyLedgerEvent } from './payments.ts'

// The part of the payments service that talks to Kafka. The Next.js app only uses the database.
const databaseUrl = required('DATABASE_URL')
await retry('Database', () => migrate(databaseUrl, 'payments/migrations'))
const pool = connect(databaseUrl)

await runService({
  name: 'payments',
  pool,
  topic: LEDGER_TOPIC,
  onMessage: (message) => receive(pool, ledgerEvent, message, applyLedgerEvent),
})
