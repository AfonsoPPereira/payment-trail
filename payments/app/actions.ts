'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { formatCents, parseEuros } from '../src/format.ts'
import { listAccounts, newPayment, requestPayment } from '../src/payments.ts'
import { db } from '../src/server.ts'

/** `key` changes after each accepted payment, so that sending the same form twice pays once. */
export type FormState = { key: string; message?: string; error?: string }

export async function pay(previous: FormState, form: FormData): Promise<FormState> {
  const input = newPayment.safeParse({
    from: form.get('from'),
    to: form.get('to'),
    amount_cents: parseEuros(String(form.get('amount'))),
  })
  if (!input.success) {
    const isAccount = input.error.issues.some(({ path }) => path[0] !== 'amount_cents')
    return {
      key: previous.key,
      error: isAccount ? 'Choose two different accounts.' : 'Enter an amount between €0.01 and €10,000.',
    }
  }
  await requestPayment(db(), z.uuid().parse(previous.key), input.data)
  revalidatePath('/')

  return { key: randomUUID(), message: `${formatCents(input.data.amount_cents)} requested.` }
}

const BURST = 50

/** Random payments, each one requested twice with the same key, like a client that did not get the answer. */
export async function payMany(): Promise<void> {
  const accounts = await listAccounts(db())
  if (accounts.length < 2) return

  const pick = (max: number) => Math.floor(Math.random() * max)
  await Promise.all(
    Array.from({ length: BURST }, async () => {
      const from = pick(accounts.length)
      const to = (from + 1 + pick(accounts.length - 1)) % accounts.length
      const input = { from: accounts[from].id, to: accounts[to].id, amount_cents: 100 + pick(5000) }
      const key = randomUUID()
      await requestPayment(db(), key, input)
      await requestPayment(db(), key, input)
    }),
  )
  revalidatePath('/')
}
