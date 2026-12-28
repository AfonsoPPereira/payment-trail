import { randomUUID } from 'node:crypto'
import type { Pool } from '@payment-trail/shared/db'
import { paymentRequested, type PaymentRequested } from '@payment-trail/shared/events'
import { receive } from '@payment-trail/shared/inbox'
import { publishOutbox } from '@payment-trail/shared/outbox'
import { envelope, message, testDatabase } from '@payment-trail/shared/testing'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { bookPayment, openAccounts } from '../src/book.ts'
import { ledgerStats } from '../src/stats.ts'

let pool: Pool
beforeEach(async () => {
  await pool?.end()
  pool = await testDatabase('ledger')
  await openAccounts(pool, [
    { id: 'ana', name: 'Ana', cents: 1000 },
    { id: 'rui', name: 'Rui', cents: 1000 },
  ])
})
afterAll(() => pool.end())

const payment = (from: string, to: string, amount_cents: number): PaymentRequested => ({
  ...envelope(),
  type: 'payment.requested',
  payment_id: randomUUID(),
  from,
  to,
  amount_cents,
})
const send = (event: unknown) => receive(pool, paymentRequested, message(event), bookPayment)
const balances = async () =>
  Object.fromEntries((await pool.query('SELECT id, balance_cents FROM accounts')).rows.map((a) => [a.id, a.balance_cents]))
const announced = async () =>
  (await pool.query("SELECT payload FROM outbox WHERE payload->>'type' LIKE 'payment.%' ORDER BY id")).rows.map(
    ({ payload }) => payload,
  )

test('books a payment as two entries that add up to zero, and announces it', async () => {
  const event = payment('ana', 'rui', 300)
  expect(await send(event)).toBe('handled')

  expect(await balances()).toEqual({ bank: -2000, ana: 700, rui: 1300 })
  expect(await announced()).toEqual([
    expect.objectContaining({
      type: 'payment.booked',
      payment_id: event.payment_id,
      accounts: expect.arrayContaining([{ id: 'ana', name: 'Ana', balance_cents: 700, version: 2 }]),
    }),
  ])
  expect(await ledgerStats(pool)).toMatchObject({ total_cents: 0, wrong_balances: 0, transactions: 3 })
})

test('a message delivered again, even at the same time, is booked once', async () => {
  const event = payment('ana', 'rui', 300)
  const outcomes = await Promise.all(Array.from({ length: 5 }, () => send(event)))

  expect(outcomes.filter((outcome) => outcome === 'handled')).toHaveLength(1)
  expect(await balances()).toMatchObject({ ana: 700, rui: 1300 })
  expect(await announced()).toHaveLength(1)
  expect(await ledgerStats(pool)).toMatchObject({ duplicates_ignored: 4 })
})

test('refuses what cannot be paid, without moving money', async () => {
  await send(payment('ana', 'rui', 1001))
  await send(payment('ana', 'nobody', 1))
  await send(payment('bank', 'ana', 1))

  expect((await announced()).map(({ reason }) => reason)).toEqual([
    'insufficient_funds',
    'unknown_account',
    'unknown_account',
  ])
  expect(await balances()).toMatchObject({ ana: 1000, rui: 1000 })
})

test('payments in both directions at the same time neither block nor overdraw', async () => {
  await Promise.all(
    Array.from({ length: 60 }, (_, i) => send(i % 2 ? payment('ana', 'rui', 90) : payment('rui', 'ana', 70))),
  )

  const { ana, rui } = await balances()
  expect(ana + rui).toBe(2000)
  expect(Math.min(ana, rui)).toBeGreaterThanOrEqual(0)
  expect(await announced()).toHaveLength(60)
  expect(await ledgerStats(pool)).toMatchObject({ total_cents: 0, wrong_balances: 0 })
})

test('puts aside a message that does not follow the contract', async () => {
  expect(await send('not json')).toBe('dead')
  expect(await send({ ...payment('ana', 'rui', 1), amount_cents: 0.5 })).toBe('dead')
  expect(await send(payment('ana', 'rui', 1))).toBe('handled')
  expect(await ledgerStats(pool)).toMatchObject({ dead_letters: 2 })
})

test('after a failure nothing is saved, and the same message works later', async () => {
  const event = payment('ana', 'rui', 300)
  const failing = receive(pool, paymentRequested, message(event), async (tx, e) => {
    await bookPayment(tx, e)
    throw new Error('crash before the commit')
  })
  await expect(failing).rejects.toThrow('crash')
  expect(await balances()).toMatchObject({ ana: 1000 })
  expect(await send(event)).toBe('handled')
})

test('the database refuses entries that create money or change the past', async () => {
  const insert = pool.query("INSERT INTO entries VALUES (gen_random_uuid(), 'ana', 5)")
  await expect(insert).rejects.toThrow('does not add up to zero')
  await expect(pool.query('UPDATE entries SET amount_cents = 1')).rejects.toThrow('never changed')
  await expect(pool.query('DELETE FROM entries')).rejects.toThrow('never changed')
})

test('the outbox keeps events until Kafka has them, and sends them in order', async () => {
  const sent: string[] = []
  const producer = (fails: boolean) => ({
    sendBatch: async ({ topicMessages = [] }: { topicMessages?: { messages: { key?: unknown }[] }[] }) => {
      if (fails) throw new Error('Kafka is down')
      sent.push(...topicMessages.flatMap(({ messages }) => messages.map(({ key }) => String(key))))
      return []
    },
  })

  await expect(publishOutbox(pool, producer(true))).rejects.toThrow('Kafka is down')
  expect(await publishOutbox(pool, producer(false))).toBe(2)
  expect(await publishOutbox(pool, producer(false))).toBe(0)
  expect(sent).toEqual(['ana', 'rui'])
})
