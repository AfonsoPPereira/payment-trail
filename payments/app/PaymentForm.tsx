'use client'

import { useActionState, useState } from 'react'
import { pay, payMany, type FormState } from './actions.ts'

type Props = { accounts: { id: string; name: string }[]; firstKey: string }

export function PaymentForm({ accounts, firstKey }: Props) {
  const [state, submit, isPending] = useActionState<FormState, FormData>(pay, { key: firstKey })
  // Controlled, because React empties a form after its action, also when there is an error.
  const [from, setFrom] = useState(accounts[0]?.id)
  const [to, setTo] = useState(accounts[1]?.id)
  const [amount, setAmount] = useState('10.00')
  const options = accounts.map(({ id, name }) => (
    <option key={id} value={id}>
      {name}
    </option>
  ))

  return (
    <section className="panel" aria-labelledby="pay-title">
      <h2 id="pay-title">New payment</h2>
      <form action={submit}>
        <label>
          From
          <select name="from" value={from} onChange={(event) => setFrom(event.target.value)}>
            {options}
          </select>
        </label>
        <label>
          To
          <select name="to" value={to} onChange={(event) => setTo(event.target.value)}>
            {options}
          </select>
        </label>
        <label>
          Amount (€)
          <input
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </label>
        <button disabled={isPending}>Pay</button>
      </form>
      <p role="status">{state.message}</p>
      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      <form action={payMany} className="burst">
        <button className="secondary">Send 50 random payments, each one twice</button>
      </form>
    </section>
  )
}
