import { defineConfig } from 'vitest/config'

// Both suites use a real PostgreSQL: `docker compose up -d --wait db`.
export default defineConfig({
  test: { include: ['{shared,ledger,payments}/test/**/*.test.ts'], fileParallelism: false },
})
