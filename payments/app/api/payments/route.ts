import { z } from 'zod'
import { KeyReusedError, newPayment, requestPayment } from '../../../src/payments.ts'
import { db } from '../../../src/server.ts'

const problem = (status: number, error: string) => Response.json({ error }, { status })

/** 202, not 201: the payment is saved, and the ledger decides later. */
export async function POST(request: Request): Promise<Response> {
  const key = z.uuid().safeParse(request.headers.get('Idempotency-Key'))
  if (!key.success) return problem(400, 'The Idempotency-Key header must be a UUID')

  const input = newPayment.safeParse(await request.json().catch(() => undefined))
  if (!input.success) return problem(422, z.prettifyError(input.error))

  try {
    const { payment, created } = await requestPayment(db(), key.data, input.data)

    return Response.json(payment, { status: created ? 202 : 200, headers: { Location: `/payments/${payment.id}` } })
  } catch (error) {
    if (error instanceof KeyReusedError) return problem(409, error.message)
    throw error
  }
}
