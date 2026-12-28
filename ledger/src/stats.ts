import type { Pool } from '@payment-trail/shared/db'

export type LedgerStats = {
  /** Always zero, unless money was created or lost. */
  total_cents: number
  /** Accounts whose balance is not the sum of their entries. Always zero. */
  wrong_balances: number
  transactions: number
  duplicates_ignored: number
  dead_letters: number
}

/** Recalculated from the entries each time: this checks the ledger, so it cannot trust the balances. */
export async function ledgerStats(pool: Pool): Promise<LedgerStats> {
  const { rows } = await pool.query<LedgerStats>(`
    SELECT
      (SELECT coalesce(sum(amount_cents), 0)::bigint FROM entries) AS total_cents,
      (SELECT count(*) FROM accounts a WHERE balance_cents <>
        (SELECT coalesce(sum(amount_cents), 0) FROM entries e WHERE e.account_id = a.id)) AS wrong_balances,
      (SELECT count(DISTINCT transaction_id) FROM entries) AS transactions,
      (SELECT coalesce(sum(duplicates), 0)::bigint FROM inbox) AS duplicates_ignored,
      (SELECT count(*) FROM dead_letters) AS dead_letters`)

  return rows[0]
}
