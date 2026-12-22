import { Queue } from 'bullmq'
import { env, logger } from '../config.js'

export const queueName = 'flsocial-media'
export const connection = { url: env.REDIS_URL }
let queue: Queue | undefined

// Only uploads require this producer. A Redis outage must not block unrelated requests.
export function mediaQueue() {
  if (!queue) {
    queue = new Queue(queueName, {
      connection: { ...connection, maxRetriesPerRequest: 1, connectTimeout: 2000 },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    })
    queue.on('error', (error) => logger.error({ type: error.name }, 'Media queue unavailable'))
  }
  return queue
}

export async function enqueueImage(id: string) {
  // Redis can be completely unreachable during queue initialization. Bound how long
  // the HTTP request waits even if the underlying producer continues reconnecting.
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Queue timeout')), 5000)
  })
  try {
    return await Promise.race([mediaQueue().add('image', { id }, { jobId: id }), deadline])
  } finally {
    clearTimeout(timer)
  }
}

export async function closeQueue() {
  await queue?.close()
  queue = undefined
}
