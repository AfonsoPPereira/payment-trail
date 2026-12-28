import type { KafkaJS } from '@confluentinc/kafka-javascript'
import type { Pool } from './db.ts'
import { LEDGER_TOPIC, PAYMENTS_TOPIC } from './events.ts'
import { required } from './env.ts'
import { consume, type Message } from './inbox.ts'
import { createKafka, createProducer, ensureTopics } from './kafka.ts'
import { runRelay } from './outbox.ts'

/** Runs what every service has: a consumer, an outbox relay, and a clean end. */
export async function runService(options: {
  name: string
  pool: Pool
  topic: string
  onMessage: (message: Message) => Promise<unknown>
}): Promise<void> {
  const kafka = createKafka(options.name, required('KAFKA_BROKERS'))
  await ensureTopics(kafka, [PAYMENTS_TOPIC, LEDGER_TOPIC])
  const producer = await createProducer(kafka)
  const stop = new AbortController()
  const relay = runRelay(options.pool, producer, stop.signal)
  const consumer: KafkaJS.Consumer = await consume(kafka, { groupId: options.name, ...options })
  console.log(`${options.name} is running`)

  await new Promise((resolve) => {
    process.once('SIGTERM', resolve)
    process.once('SIGINT', resolve)
  })
  await consumer.disconnect()
  stop.abort()
  await relay
  await producer.disconnect()
  await options.pool.end()
}
