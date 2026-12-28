import { runner } from 'node-pg-migrate'
import pg from 'pg'

// Amounts are bigint in the database. They stay far below 2^53, so numbers are exact.
pg.types.setTypeParser(pg.types.builtins.INT8, Number)

export type Pool = pg.Pool
export type Transaction = pg.PoolClient

export function connect(databaseUrl: string): Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl })
  // An idle connection that drops is replaced. Without this listener, it would end the process.
  pool.on('error', (error) => console.error('Database connection lost:', error.message))

  return pool
}

export async function migrate(databaseUrl: string, dir: string): Promise<void> {
  await runner({ databaseUrl, dir, direction: 'up', migrationsTable: 'migrations', log: () => {} })
}

export async function transaction<T>(pool: Pool, work: (tx: Transaction) => Promise<T>): Promise<T> {
  const tx = await pool.connect()
  let broken: Error | undefined
  try {
    await tx.query('BEGIN')
    const result = await work(tx)
    await tx.query('COMMIT')

    return result
  } catch (error) {
    await tx.query('ROLLBACK').catch((cause: Error) => (broken = cause))
    throw error
  } finally {
    tx.release(broken)
  }
}
