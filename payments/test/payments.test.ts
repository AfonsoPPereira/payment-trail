import { randomUUID } from 'node:crypto'
import type { Pool } from '@payment-trail/shared/db'
import { ledgerEvent } from '@payment-trail/shared/events'
import { receive } from '@payment-trail/shared/inbox'
import { envelope, message, testDatabase } from '@payment-trail/shared/testing'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { applyLedgerEvent, findPayment, KeyReusedError, listAccounts, paymentStats, requestPayment } from '../src/payments.ts'

let pool: Pool
beforeEach(async () => {
  await pool?.end()
  pool = await testDatabase('payments')
})
afterAll(() => pool.end())

const send = (event: object) => receive(pool, ledgerEvent, message({ ...envelope(), ...event }), applyLedgerEvent)
const account = (id: string, balance_cents: number, version: number) => ({ id, name: id, balance_cents, version })
const input = { from: 'ana', to: 'rui', amount_cents: 300 }

test('the same key gives the same payment and one event, even at the same time', async () => {
  const key = randomUUID()
  const results = await Promise.all(Array.from({ length: 5 }, () => requestPayment(pool, key, input)))

  expect(new Set(results.map(({ payment }) => payment.id)).size).toBe(1)
  expect(results.filter(({ created }) => created)).toHaveLength(1)
  expect((await pool.query('SELECT payload FROM outbox')).rows).toEqual([
    { payload: expect.objectContaining({ type: 'payment.requested', payment_id: results[0].payment.id, ...input }) },
  ])
  await expect(requestPayment(pool, key, { ...input, amount_cents: 301 })).rejects.toThrow(KeyReusedError)
})

test('follows the decision of the ledger', async () => {
  const paid = (await requestPayment(pool, randomUUID(), input)).payment
  const refused = (await requestPayment(pool, randomUUID(), input)).payment
  await send({ type: 'payment.booked', payment_id: paid.id, accounts: [account('ana', 700, 2), account('rui', 300, 1)] })
  await send({ type: 'payment.refused', payment_id: refused.id, reason: 'insufficient_funds' })

  expect(await findPayment(pool, paid.id)).toMatchObject({ status: 'completed', finished_at: expect.any(Date) })
  expect(await findPayment(pool, refused.id)).toMatchObject({ status: 'refused', reason: 'insufficient_funds' })
  expect(await paymentStats(pool)).toMatchObject({ total: 2, waiting: 0, median_ms: expect.any(Number) })
  expect(await findPayment(pool, 'not-a-uuid')).toBeUndefined()
})

test('an old event does not replace a newer balance', async () => {
  await send({ type: 'account.opened', accounts: [account('ana', 500, 3)] })
  await send({ type: 'account.opened', accounts: [account('ana', 900, 2)] })

  expect(await listAccounts(pool)).toEqual([account('ana', 500, 3)])
})
