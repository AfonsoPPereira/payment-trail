import type { LedgerStats } from '../../ledger/src/stats.ts'
import { connect, type Pool } from '@payment-trail/shared/db'
import { required } from '@payment-trail/shared/env'
import { paymentStats, type PaymentStats } from './payments.ts'

// Kept between reloads in development, which would open new connections each time.
const cache = globalThis as { paymentsPool?: Pool }

export const db = (): Pool => (cache.paymentsPool ??= connect(required('DATABASE_URL')))

export type Status = { payments: PaymentStats; ledger: LedgerStats | null }

export async function systemStatus(): Promise<Status> {
  const [payments, ledger] = await Promise.all([paymentStats(db()), fetchLedgerStats()])

  return { payments, ledger }
}

/** Null while the ledger is down. Payments are still accepted, and decided when it comes back. */
async function fetchLedgerStats(): Promise<LedgerStats | null> {
  try {
    const response = await fetch(required('LEDGER_URL'), { cache: 'no-store', signal: AbortSignal.timeout(1000) })

    return response.ok ? ((await response.json()) as LedgerStats) : null
  } catch {
    return null
  }
}
