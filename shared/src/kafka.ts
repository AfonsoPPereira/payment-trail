import confluent from '@confluentinc/kafka-javascript'
import type { KafkaJS } from '@confluentinc/kafka-javascript'
import { retry } from './retry.ts'

const { Kafka, logLevel } = confluent.KafkaJS

export function createKafka(clientId: string, brokers: string): KafkaJS.Kafka {
  return new Kafka({ kafkaJS: { clientId, brokers: brokers.split(','), logLevel: logLevel.WARN } })
}

export async function createProducer(kafka: KafkaJS.Kafka): Promise<KafkaJS.Producer> {
  const producer = kafka.producer({
    // Every replica in sync has the message before Kafka confirms it.
    kafkaJS: { acks: -1, idempotent: true },
    // Gives up before the outbox transaction has been open for too long.
    'message.timeout.ms': 10_000,
  })
  await producer.connect()

  return producer
}

/** Waits for Kafka, so that services can start in any order. */
export async function ensureTopics(kafka: KafkaJS.Kafka, topics: string[]): Promise<void> {
  const admin = kafka.admin()
  await retry('Kafka', () => admin.connect())
  await retry('Topics', () =>
    admin.createTopics({ topics: topics.map((topic) => ({ topic, numPartitions: 3, replicationFactor: 1 })) }),
  )
  await admin.disconnect()
}
