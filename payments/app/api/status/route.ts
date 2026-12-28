import { systemStatus } from '../../../src/server.ts'

export const dynamic = 'force-dynamic'

export const GET = async () => Response.json(await systemStatus())
