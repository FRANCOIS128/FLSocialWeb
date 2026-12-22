import { logger } from './config.js'
import { db } from './db.js'
import { startWorker } from './media/processor.js'
import { closeQueue } from './media/queue.js'
import { closeStorage } from './media/storage.js'

async function closeResources() {
  await closeQueue()
  closeStorage()
  await db.$disconnect()
}

try {
  const worker = await startWorker()
  let closing = false
  async function shutdown() {
    if (closing) return
    closing = true
    await worker.close()
    await closeResources()
    logger.info('Media worker stopped')
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  logger.info('Media worker ready')
} catch (error) {
  logger.error({ type: error instanceof Error ? error.name : 'unknown' }, 'Worker initialization failed')
  await closeResources()
  process.exitCode = 1
}
