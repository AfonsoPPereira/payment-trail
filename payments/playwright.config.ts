import { defineConfig, devices } from '@playwright/test'

// Runs against the whole system: `docker compose up -d --build --wait`.
export default defineConfig({
  testDir: 'e2e',
  outputDir: '../test-results',
  // The tests share the accounts, and one of them stops the ledger.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:3030', trace: 'retain-on-failure' },
})
