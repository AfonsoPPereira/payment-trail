import type { KafkaJS } from '@confluentinc/kafka-javascript'
import { transaction, type Pool, type Transaction } from './db.ts'
import { sleep } from './retry.ts'

const BATCH = 200
const PAUSE_MS = 100

export type OutgoingEvent = { event_id: string; type: string }

/**
 * Saves an event in the same transaction as the change that it announces. Writing to
 * the database and then to Kafka would lose the event if the process died in between.
 */
export async function addToOutbox(tx: Transaction, topic: string, key: string, event: OutgoingEvent): Promise<void> {
  await tx.query('INSERT INTO outbox (event_id, topic, key, payload) VALUES ($1, $2, $3, $4)', [
    event.event_id,
    topic,
    key,
    event,
  ])
}

/**
 * Publishes what is waiting, in order. If the process dies after sending and before the
 * commit, the same events are sent again: consumers must expect duplicates.
 */
export async function publishOutbox(pool: Pool, producer: Pick<KafkaJS.Producer, 'sendBatch'>): Promise<number> {
  return transaction(pool, async (tx) => {
    // Only one relay at a time, or two of them could change the order.
    const lock = await tx.query("SELECT pg_try_advisory_xact_lock(hashtext('outbox')) AS taken")
    if (!lock.rows[0].taken) return 0

    const { rows } = await tx.query(
      'SELECT id, topic, key, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT $1',
      [BATCH],
    )
    if (rows.length === 0) return 0

    const topics = Map.groupBy(rows, (row) => row.topic as string)
    await producer.sendBatch({
      topicMessages: [...topics].map(([topic, events]) => ({
        topic,
        messages: events.map(({ key, payload }) => ({ key, value: JSON.stringify(payload) })),
      })),
    })
    await tx.query('UPDATE outbox SET published_at = clock_timestamp() WHERE id = ANY($1)', [rows.map(({ id }) => id)])

    return rows.length
  })
}

export async function runRelay(pool: Pool, producer: KafkaJS.Producer, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    try {
      if ((await publishOutbox(pool, producer)) < BATCH) await sleep(PAUSE_MS)
    } catch (error) {
      console.error('Events not published, trying again:', (error as Error).message)
      await sleep(1000)
    }
  }
}
