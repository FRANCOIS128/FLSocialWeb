import { createServer } from 'node:http'
import { app } from './app.js'
import { db } from './db.js'
import { redis } from './cache.js'
import { env, logger } from './config.js'
import { startLive, stopLive } from './live/index.js'
import { closeMedia } from './media/index.js'

const server = createServer(app)
startLive(server)
server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'FLsocial listening'))
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  const deadline = setTimeout(() => process.exit(1), 15000).unref()
  await stopLive()
  await closeMedia()
  redis.disconnect()
  await db.$disconnect()
  clearTimeout(deadline)
  logger.info('Stopped')
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
