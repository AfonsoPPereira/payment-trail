import { randomUUID } from 'node:crypto'
import Link from 'next/link'
import { formatCents, formatMs, formatTime, REASONS, STATUS } from '../src/format.ts'
import { listAccounts, listPayments } from '../src/payments.ts'
import { db, systemStatus } from '../src/server.ts'
import { AutoRefresh } from './AutoRefresh.tsx'
import { PaymentForm } from './PaymentForm.tsx'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const [accounts, payments, status] = await Promise.all([listAccounts(db()), listPayments(db()), systemStatus()])
  const names = new Map(accounts.map(({ id, name }) => [id, name]))
  const { ledger } = status
  const isSound = ledger?.total_cents === 0 && ledger.wrong_balances === 0

  return (
    <>
      <AutoRefresh />
      <h1>Payments that are never lost and never booked twice</h1>

      <section aria-labelledby="accounts-title">
        <h2 id="accounts-title">Balances</h2>
        {accounts.length === 0 && <p>Waiting for the ledger to open the accounts…</p>}
        <dl className="tiles">
          {accounts.map(({ id, name, balance_cents }) => (
            <div key={id}>
              <dt>{name}</dt>
              <dd>{formatCents(balance_cents)}</dd>
            </div>
          ))}
        </dl>
      </section>

      {accounts.length > 1 && <PaymentForm accounts={accounts} firstKey={randomUUID()} />}

      <section aria-labelledby="health-title">
        <h2 id="health-title">Is everything right?</h2>
        <p className={isSound ? 'good' : 'error'}>
          {!ledger
            ? 'The ledger is down. New payments are saved and will be decided when it comes back.'
            : isSound
              ? '✓ The ledger adds up to zero, and every balance matches its entries.'
              : '✗ The ledger does not add up.'}
        </p>
        <dl className="tiles">
          <div>
            <dt>Payments</dt>
            <dd>{status.payments.total}</dd>
          </div>
          <div>
            <dt>Waiting</dt>
            <dd>{status.payments.waiting}</dd>
          </div>
          <div>
            <dt>Time to decide (median, 95%)</dt>
            <dd>
              {formatMs(status.payments.median_ms)}, {formatMs(status.payments.p95_ms)}
            </dd>
          </div>
          <div>
            <dt>Repeated messages ignored</dt>
            <dd>{status.payments.duplicates_ignored + (ledger?.duplicates_ignored ?? 0)}</dd>
          </div>
          <div>
            <dt>Invalid messages put aside</dt>
            <dd>{status.payments.dead_letters + (ledger?.dead_letters ?? 0)}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="payments-title">
        <h2 id="payments-title">Last payments</h2>
        {payments.length === 0 ? (
          <p>None yet.</p>
        ) : (
          <ul className="payments">
            {payments.map((payment) => (
              <li key={payment.id}>
                <Link href={`/payments/${payment.id}`} prefetch={false}>
                  <span>
                    {names.get(payment.from_account) ?? payment.from_account} →{' '}
                    {names.get(payment.to_account) ?? payment.to_account}
                  </span>
                  <strong>{formatCents(payment.amount_cents)}</strong>
                  <span className={payment.status}>
                    {STATUS[payment.status]}
                    {payment.reason && `: ${REASONS[payment.reason] ?? payment.reason}`}
                  </span>
                  <time dateTime={payment.requested_at.toISOString()}>{formatTime(payment.requested_at)}</time>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
