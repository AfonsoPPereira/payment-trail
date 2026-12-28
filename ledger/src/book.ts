import { randomUUID } from 'node:crypto'
import type { Pool, Transaction } from '@payment-trail/shared/db'
import { transaction } from '@payment-trail/shared/db'
import { LEDGER_TOPIC, type AccountState, type LedgerEvent, type PaymentRequested } from '@payment-trail/shared/events'
import { addToOutbox } from '@payment-trail/shared/outbox'

type Account = AccountState & { is_source: boolean }

/** Books a payment or refuses it, and announces the decision. Runs inside the inbox transaction. */
export async function bookPayment(tx: Transaction, payment: PaymentRequested): Promise<void> {
  const accounts = await lockAccounts(tx, payment.from, payment.to)
  const from = accounts.get(payment.from)
  const to = accounts.get(payment.to)

  if (!from || !to || from.is_source || to.is_source) return refuse(tx, payment, 'unknown_account')
  if (from.balance_cents < payment.amount_cents) return refuse(tx, payment, 'insufficient_funds')

  await announce(tx, payment.payment_id, {
    type: 'payment.booked',
    payment_id: payment.payment_id,
    accounts: await move(tx, payment.payment_id, from.id, to.id, payment.amount_cents),
  })
}

/** Creates the example wallets, once. Their money comes from the bank, so the total stays zero. */
export async function openAccounts(pool: Pool, wallets: { id: string; name: string; cents: number }[]): Promise<void> {
  await transaction(pool, async (tx) => {
    await tx.query("INSERT INTO accounts (id, name, is_source) VALUES ('bank', 'Bank', true) ON CONFLICT DO NOTHING")
    for (const { id, name, cents } of wallets) {
      const created = await tx.query('INSERT INTO accounts (id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, name])
      if (created.rowCount === 0) continue
      const accounts = await move(tx, randomUUID(), 'bank', id, cents)
      await announce(tx, id, { type: 'account.opened', accounts: accounts.filter((account) => account.id === id) })
    }
  })
}

/** Always in the same order, or two payments in opposite directions could wait for each other. */
async function lockAccounts(tx: Transaction, ...ids: string[]): Promise<Map<string, Account>> {
  const { rows } = await tx.query<Account>('SELECT * FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids])

  return new Map(rows.map((account) => [account.id, account]))
}

async function move(tx: Transaction, id: string, from: string, to: string, cents: number): Promise<AccountState[]> {
  await tx.query(
    'INSERT INTO entries (transaction_id, account_id, amount_cents) VALUES ($1, $2, $3), ($1, $4, $5)',
    [id, from, -cents, to, cents],
  )
  const { rows } = await tx.query<AccountState>(
    `UPDATE accounts SET balance_cents = balance_cents + CASE id WHEN $1 THEN -$3::bigint ELSE $3 END,
            version = version + 1
     WHERE id IN ($1, $2) RETURNING id, name, balance_cents, version`,
    [from, to, cents],
  )

  return rows
}

const refuse = (tx: Transaction, { payment_id }: PaymentRequested, reason: 'insufficient_funds' | 'unknown_account') =>
  announce(tx, payment_id, { type: 'payment.refused', payment_id, reason })

type Announcement = LedgerEvent extends infer E ? (E extends unknown ? Omit<E, 'event_id' | 'occurred_at'> : never) : never

async function announce(tx: Transaction, key: string, event: Announcement): Promise<void> {
  await addToOutbox(tx, LEDGER_TOPIC, key, {
    ...event,
    event_id: randomUUID(),
    occurred_at: new Date().toISOString(),
  } as LedgerEvent)
}
