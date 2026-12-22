import { PrismaClient } from '@prisma/client'
import { env } from './config.js'

export const database = { queries: 0, ms: 0 }
export const db = new PrismaClient({
  datasourceUrl: env.DATABASE_URL,
  log: [{ emit: 'event', level: 'query' }],
})
db.$on('query', (event) => {
  database.queries++
  database.ms += event.duration
})
