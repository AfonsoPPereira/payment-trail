import { z } from 'zod'

/** The contract between the services. Only add optional fields: old events stay in the topics. */

export const PAYMENTS_TOPIC = 'payments.requested'
export const LEDGER_TOPIC = 'ledger.events'

const cents = z.int()
const accountState = z.object({ id: z.string(), name: z.string(), balance_cents: cents, version: z.int() })
export type AccountState = z.infer<typeof accountState>

const envelope = { event_id: z.uuid(), occurred_at: z.iso.datetime() }

export const paymentRequested = z.object({
  ...envelope,
  type: z.literal('payment.requested'),
  payment_id: z.uuid(),
  from: z.string(),
  to: z.string(),
  amount_cents: cents.positive(),
})
export type PaymentRequested = z.infer<typeof paymentRequested>

export const ledgerEvent = z.discriminatedUnion('type', [
  z.object({ ...envelope, type: z.literal('account.opened'), accounts: z.array(accountState) }),
  z.object({
    ...envelope,
    type: z.literal('payment.booked'),
    payment_id: z.uuid(),
    accounts: z.array(accountState),
  }),
  z.object({
    ...envelope,
    type: z.literal('payment.refused'),
    payment_id: z.uuid(),
    reason: z.enum(['insufficient_funds', 'unknown_account']),
  }),
])
export type LedgerEvent = z.infer<typeof ledgerEvent>
