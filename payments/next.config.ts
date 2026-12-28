import { join } from 'node:path'
import type { NextConfig } from 'next'

export default {
  output: 'standalone',
  outputFileTracingRoot: join(import.meta.dirname, '..'),
  transpilePackages: ['@payment-trail/shared'],
  // Shares a module with the database code, but the web app never migrates.
  serverExternalPackages: ['node-pg-migrate'],
  poweredByHeader: false,
} satisfies NextConfig
