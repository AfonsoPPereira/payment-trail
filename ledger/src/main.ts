import { createServer } from 'node:http'
import { connect, migrate } from '@payment-trail/shared/db'
import { required } from '@payment-trail/shared/env'
import { paymentRequested, PAYMENTS_TOPIC } from '@payment-trail/shared/events'
import { receive } from '@payment-trail/shared/inbox'
import { retry } from '@payment-trail/shared/retry'
import { runService } from '@payment-trail/shared/service'
import { bookPayment, openAccounts } from './book.ts'
import { ledgerStats } from './stats.ts'

const databaseUrl = required('DATABASE_URL')
await retry('Database', () => migrate(databaseUrl, 'ledger/migrations'))
const pool = connect(databaseUrl)
await openAccounts(pool, [
  { id: 'ana', name: 'Ana', cents: 100_000 },
  { id: 'bruno', name: 'Bruno', cents: 50_000 },
  { id: 'carla', name: 'Carla', cents: 25_000 },
  { id: 'cafe', name: 'Café Central', cents: 10_000 },
])

// Only for the other service. The port is not published.
const server = createServer(async (_request, response) => {
  try {
    response.setHeader('Content-Type', 'application/json').end(JSON.stringify(await ledgerStats(pool)))
  } catch (error) {
    console.error('Stats failed:', (error as Error).message)
    response.writeHead(503).end()
  }
}).listen(4000)

await runService({
  name: 'ledger',
  pool,
  topic: PAYMENTS_TOPIC,
  onMessage: (message) => receive(pool, paymentRequested, message, bookPayment),
})
server.close()
