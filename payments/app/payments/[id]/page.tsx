import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatCents, formatMs, formatTime, REASONS } from '../../../src/format.ts'
import { findPayment, listAccounts } from '../../../src/payments.ts'
import { db } from '../../../src/server.ts'
import { AutoRefresh } from '../../AutoRefresh.tsx'

export const metadata: Metadata = { title: 'Payment · Payment Trail' }

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const payment = await findPayment(db(), (await params).id)
  if (!payment) notFound()

  const accounts = await listAccounts(db())
  const nameOf = (id: string) => accounts.find((account) => account.id === id)?.name ?? id
  const steps = [
    ['Saved', 'In one transaction with the event that announces it.', payment.requested_at],
    ['Published', 'Kafka confirmed the event.', payment.published_at],
    ['Decided', 'The ledger booked the entries, or refused the payment.', payment.decided_at],
    ['Finished', 'The payments service heard the decision.', payment.finished_at],
  ] as const

  return (
    <>
      {payment.status === 'requested' && <AutoRefresh />}
      <Link href="/">All payments</Link>
      <h1>
        {formatCents(payment.amount_cents)} from {nameOf(payment.from_account)} to {nameOf(payment.to_account)}
      </h1>
      {payment.reason && <p className="error">Refused: {REASONS[payment.reason] ?? payment.reason}.</p>}
      <ol className="trail">
        {steps.map(([name, explanation, at]) => (
          <li key={name} className={at ? 'done' : undefined}>
            <h2>{name}</h2>
            <p>{explanation}</p>
            <p>
              {at
                ? `${formatTime(at)}, ${formatMs(at.getTime() - payment.requested_at.getTime())} after the request`
                : 'Not yet'}
            </p>
          </li>
        ))}
      </ol>
    </>
  )
}
