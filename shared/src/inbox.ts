import type { KafkaJS } from '@confluentinc/kafka-javascript'
import type { z } from 'zod'
import { transaction, type Pool, type Transaction } from './db.ts'
import { sleep } from './retry.ts'

export type Message = { topic: string; partition: number; offset: string; value: string }
export type Outcome = 'handled' | 'duplicate' | 'dead'

/**
 * Handles a message once, even when Kafka delivers it more than once. The event ID and
 * the changes are saved in one transaction: either both are there or none.
 *
 * A message that does not follow the contract will never work, so it is put aside and
 * the ones behind it go on. Any other error is thrown, to try the same message again.
 */
export async function receive<Event extends { event_id: string }>(
  pool: Pool,
  schema: z.ZodType<Event>,
  message: Message,
  handle: (tx: Transaction, event: Event) => Promise<void>,
): Promise<Outcome> {
  const parsed = schema.safeParse(parseJson(message.value))
  if (!parsed.success) {
    await pool.query(
      `INSERT INTO dead_letters (topic, partition, "offset", value, error) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING`,
      [message.topic, message.partition, message.offset, message.value, parsed.error.message],
    )
    return 'dead'
  }

  return transaction(pool, async (tx) => {
    const event = parsed.data
    const first = await tx.query('INSERT INTO inbox (event_id) VALUES ($1) ON CONFLICT DO NOTHING', [event.event_id])
    if (first.rowCount === 0) {
      await tx.query('UPDATE inbox SET duplicates = duplicates + 1 WHERE event_id = $1', [event.event_id])
      return 'duplicate'
    }
    await handle(tx, event)

    return 'handled'
  })
}

/** Offsets are committed after a message is handled, so a crash repeats messages but never skips one. */
export async function consume(
  kafka: KafkaJS.Kafka,
  { groupId, topic, onMessage }: { groupId: string; topic: string; onMessage: (message: Message) => Promise<unknown> },
): Promise<KafkaJS.Consumer> {
  const consumer = kafka.consumer({
    kafkaJS: {
      groupId,
      fromBeginning: true,
      autoCommitInterval: 1000,
      // After a crash, Kafka gives the partitions to the next consumer once this time passes.
      sessionTimeout: 10_000,
      heartbeatInterval: 3000,
    },
  })
  await consumer.connect()
  await consumer.subscribe({ topic })
  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      try {
        await onMessage({ topic, partition, offset: message.offset, value: message.value?.toString() ?? '' })
      } catch (error) {
        console.error(`${topic}/${partition}@${message.offset} failed, trying again:`, (error as Error).message)
        await sleep(1000)
        // Kafka delivers the same message again. The partition waits, to keep the order.
        throw error
      }
    },
  })

  return consumer
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}
