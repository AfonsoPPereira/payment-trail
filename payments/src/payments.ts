import { randomUUID } from 'node:crypto'
import { transaction, type Pool, type Transaction } from '@payment-trail/shared/db'
import { PAYMENTS_TOPIC, type AccountState, type LedgerEvent, type PaymentRequested } from '@payment-trail/shared/events'
import { addToOutbox } from '@payment-trail/shared/outbox'
import { z } from 'zod'

export const newPayment = z
  .object({
    from: z.string().min(1).max(50),
    to: z.string().min(1).max(50),
    amount_cents: z.int().positive().max(1_000_000),
  })
  .refine(({ from, to }) => from !== to, { message: 'Choose two different accounts', path: ['to'] })
export type NewPayment = z.infer<typeof newPayment>

export type Payment = {
  id: string
  from_account: string
  to_account: string
  amount_cents: number
  status: 'requested' | 'completed' | 'refused'
  reason: string | null
  requested_at: Date
  published_at: Date | null
  decided_at: Date | null
  finished_at: Date | null
}

/** The same key was used for a different payment: a bug in the client, not a retry. */
export class KeyReusedError extends Error {}

const SELECT = `
  SELECT p.*, o.published_at FROM payments p JOIN outbox o USING (event_id)`

/** Safe to repeat: the same key always gives the same payment. */
export async function requestPayment(
  pool: Pool,
  key: string,
  { from, to, amount_cents }: NewPayment,
): Promise<{ payment: Payment; created: boolean }> {
  return transaction(pool, async (tx) => {
    const event: PaymentRequested = {
      event_id: randomUUID(),
      occurred_at: new Date().toISOString(),
      type: 'payment.requested',
      payment_id: randomUUID(),
      from,
      to,
      amount_cents,
    }
    const inserted = await tx.query(
      `INSERT INTO payments (id, idempotency_key, from_account, to_account, amount_cents, event_id)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (idempotency_key) DO NOTHING`,
      [event.payment_id, key, from, to, amount_cents, event.event_id],
    )
    const created = inserted.rowCount === 1
    // The payer is the key, so the payments of one person are decided in order.
    if (created) await addToOutbox(tx, PAYMENTS_TOPIC, from, event)

    const { rows } = await tx.query<Payment>(`${SELECT} WHERE idempotency_key = $1`, [key])
    const payment = rows[0]
    if (payment.from_account !== from || payment.to_account !== to || payment.amount_cents !== amount_cents) {
      throw new KeyReusedError('This key belongs to a different payment')
    }

    return { payment, created }
  })
}

/** Updates the payment and the copy of the balances. Runs inside the inbox transaction. */
export async function applyLedgerEvent(tx: Transaction, event: LedgerEvent): Promise<void> {
  if (event.type !== 'account.opened') {
    await tx.query(
      `UPDATE payments SET status = $2, reason = $3, decided_at = $4, finished_at = clock_timestamp()
       WHERE id = $1 AND status = 'requested'`,
      [
        event.payment_id,
        event.type === 'payment.booked' ? 'completed' : 'refused',
        event.type === 'payment.refused' ? event.reason : null,
        event.occurred_at,
      ],
    )
  }
  if (event.type === 'payment.refused') return

  // Sorted, so that two consumers never wait for each other.
  for (const account of event.accounts.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
    // Events about one account can arrive in any order. The version keeps the newest.
    await tx.query(
      `INSERT INTO accounts (id, name, balance_cents, version) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET name = $2, balance_cents = $3, version = $4 WHERE accounts.version < $4`,
      [account.id, account.name, account.balance_cents, account.version],
    )
  }
}

export const listAccounts = async (pool: Pool) =>
  (await pool.query<AccountState>('SELECT * FROM accounts ORDER BY name')).rows

export const listPayments = async (pool: Pool) =>
  (await pool.query<Payment>(`${SELECT} ORDER BY requested_at DESC LIMIT 15`)).rows

export async function findPayment(pool: Pool, id: string): Promise<Payment | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined

  return (await pool.query<Payment>(`${SELECT} WHERE p.id = $1`, [id])).rows[0]
}

export type PaymentStats = {
  total: number
  waiting: number
  duplicates_ignored: number
  dead_letters: number
  median_ms: number | null
  p95_ms: number | null
}

export async function paymentStats(pool: Pool): Promise<PaymentStats> {
  const { rows } = await pool.query<PaymentStats>(`
    WITH recent AS (
      SELECT extract(epoch FROM finished_at - requested_at) * 1000 AS ms FROM payments
      WHERE finished_at IS NOT NULL ORDER BY requested_at DESC LIMIT 200
    )
    SELECT
      (SELECT count(*) FROM payments) AS total,
      (SELECT count(*) FROM payments WHERE status = 'requested') AS waiting,
      (SELECT coalesce(sum(duplicates), 0)::bigint FROM inbox) AS duplicates_ignored,
      (SELECT count(*) FROM dead_letters) AS dead_letters,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ms)::float FROM recent) AS median_ms,
      (SELECT percentile_cont(0.95) WITHIN GROUP (ORDER BY ms)::float FROM recent) AS p95_ms`)

  return rows[0]
}
