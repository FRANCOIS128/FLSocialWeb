// Render can answer the first request with its HTML wake-up page and a 200.
// Keep all session and data requests behind a single, bounded readiness check.
export async function waitForDemo(signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)])
  let delay = 1000
  while (!deadline.aborted) {
    const response = await fetch('/ready', { cache: 'no-store', signal: deadline }).catch(() => null)
    if (response?.ok) {
      const health = await response.json().catch(() => null)
      if (health?.status === 'ready') return
    } else if (response && response.status < 500) {
      throw new Error('Demo unavailable')
    }
    deadline.throwIfAborted()
    await new Promise<void>((resolve) => setTimeout(resolve, delay))
    delay = Math.min(delay * 2, 5000)
  }
  deadline.throwIfAborted()
}
