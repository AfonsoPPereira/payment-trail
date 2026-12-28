const euros = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' })
const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: 'Europe/Lisbon' })

export const formatCents = (cents: number) => euros.format(cents / 100)
export const formatTime = (date: Date) => time.format(date)
export const formatMs = (ms: number | null) => (ms === null ? '–' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

/** "12.5" to 1250. Undefined when it is not an amount. Never goes through a float. */
export function parseEuros(text: string): number | undefined {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim())

  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : undefined
}

export const REASONS: Record<string, string> = {
  insufficient_funds: 'not enough money',
  unknown_account: 'unknown account',
}
export const STATUS = { requested: 'Waiting', completed: 'Completed', refused: 'Refused' } as const
