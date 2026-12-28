// Sends payments while it kills the services, Kafka and the database at random.
// Then it compares both databases, payment by payment. Needs `docker compose up`.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { connect } from '../shared/src/db.ts'
import { sleep } from '../shared/src/retry.ts'

const API = 'http://localhost:3030/api'
const DATABASES = 'postgres://postgres:postgres@localhost:5462'
const PAYMENTS = 1000
const CLIENTS = 10
const VICTIMS = ['ledger', 'payments-worker', 'kafka', 'ledger', 'payments-worker', 'db', 'kafka', 'ledger']
const WALLETS = ['ana', 'bruno', 'carla', 'cafe']

const run = promisify(execFile)
const compose = (...args: string[]) => run('docker', ['compose', ...args])
const pick = (max: number) => Math.floor(Math.random() * max)

type Request = { key: string; from: string; to: string; amount_cents: number }
let retries = 0

/** Like a real client: without an answer, it sends the same request again with the same key. */
async function pay({ key, ...body }: Request): Promise<string> {
  for (;;) {
    try {
      const response = await fetch(`${API}/payments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      })
      if (response.ok) return ((await response.json()) as { id: string }).id
      assert.ok(response.status >= 500, `Unexpected answer ${response.status}`)
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error
    }
    retries++
    await sleep(300)
  }
}

const requests = Array.from({ length: PAYMENTS }, (): Request => {
  const from = pick(WALLETS.length)
  const to = (from + 1 + pick(WALLETS.length - 1)) % WALLETS.length

  return { key: randomUUID(), from: WALLETS[from], to: WALLETS[to], amount_cents: 1 + pick(3000) }
})

const sent = new Map<string, Request>()
let isKilling = true

async function client(): Promise<void> {
  for (let request = requests.pop(); request; request = requests.pop()) {
    sent.set(await pay(request), request)
    // Spread over the time of the crashes.
    if (isKilling) await sleep(100 + pick(300))
  }
}

async function killer(): Promise<void> {
  for (const victim of VICTIMS) {
    await sleep(1000 + pick(1500))
    console.log(`Killing ${victim}`)
    await compose('kill', victim)
    await sleep(500 + pick(1000))
    await compose('start', victim)
  }
  isKilling = false
}

// A message that breaks the contract must not stop the ones behind it.
await compose('exec', '-T', 'kafka', 'sh', '-c',
  'echo not-json | /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server kafka:9092 --topic payments.requested')

console.log(`Sending ${PAYMENTS} payments`)
await Promise.all([killer(), ...Array.from({ length: CLIENTS }, client)])
assert.equal(sent.size, PAYMENTS, 'Two requests got the same payment')

const payments = connect(`${DATABASES}/payments`)
const ledger = connect(`${DATABASES}/ledger`)
const all = async (pool: typeof payments, sql: string) => (await pool.query(sql)).rows

console.log('Waiting for the last decisions')
const deadline = Date.now() + 90_000
const waiting = async () => (await all(payments, "SELECT count(*) AS n FROM payments WHERE status = 'requested'"))[0].n
while ((await waiting()) > 0) {
  assert.ok(Date.now() < deadline, `${await waiting()} payments were never decided`)
  await sleep(500)
}

const saved = new Map((await all(payments, 'SELECT * FROM payments')).map((payment) => [payment.id, payment]))
const entries = Map.groupBy(await all(ledger, 'SELECT * FROM entries'), (entry) => entry.transaction_id as string)
let completed = 0
for (const [id, { from, to, amount_cents }] of sent) {
  const status = saved.get(id)?.status
  const booked = Object.fromEntries((entries.get(id) ?? []).map((entry) => [entry.account_id, entry.amount_cents]))
  assert.deepEqual(booked, status === 'completed' ? { [from]: -amount_cents, [to]: amount_cents } : {}, `Payment ${id}`)
  if (status === 'completed') completed++
}

const { ledger: stats } = (await (await fetch(`${API}/status`)).json()) as { ledger: Record<string, number> }
assert.equal(stats.total_cents, 0, 'Money was created or lost')
assert.equal(stats.wrong_balances, 0, 'A balance does not match its entries')
assert.ok(stats.dead_letters > 0, 'The invalid message was not put aside')
const BALANCES = 'SELECT id, balance_cents, version FROM accounts'
assert.deepEqual(
  await all(payments, `${BALANCES} ORDER BY id`),
  await all(ledger, `${BALANCES} WHERE NOT is_source ORDER BY id`),
  'The services disagree about a balance',
)
const [{ n: repeated }] = await all(payments, 'SELECT coalesce(sum(duplicates), 0)::bigint AS n FROM inbox')

console.log(`OK. ${completed} completed and ${PAYMENTS - completed} refused, each one booked exactly once.`)
console.log(`${retries} requests sent again, ${stats.duplicates_ignored + repeated} repeated messages ignored.`)
await Promise.all([payments.end(), ledger.end()])
