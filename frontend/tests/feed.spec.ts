import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

test('guest pagination is stable across a concurrent insert and writes require sign-in', async ({
  page,
  request,
}) => {
  const topic = 'topic_' + randomUUID().slice(0, 8)
  const register = await request.post('/api/v1/auth/register', {
    headers: { 'X-FLsocial': '1' },
    data: { username: topic, password: randomUUID() },
  })
  expect(register.status()).toBe(201)
  const { accessToken } = await register.json()
  const headers = { Authorization: 'Bearer ' + accessToken }
  const published: string[] = []
  async function publish(number: number) {
    const response = await request.post('/api/v1/posts', {
      headers,
      data: { content: topic + ' post ' + number },
    })
    expect(response.status()).toBe(201)
    published.push((await response.json()).id)
  }

  try {
    for (let i = 0; i < 23; i++) await publish(i)
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/search?q=' + topic)
    const posts = page.getByRole('article')
    await expect(posts).toHaveCount(20)
    await publish(23)
    await posts.last().scrollIntoViewIfNeeded()
    await expect(posts).toHaveCount(23)
    await expect(posts.locator('.copy')).toHaveText(
      Array.from({ length: 23 }, (_, i) => topic + ' post ' + (22 - i)),
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await posts.last().getByRole('button', { name: 'Like', exact: true }).click()
    await expect(page).toHaveURL('/login')
  } finally {
    for (const id of published) {
      await request.delete('/api/v1/posts/' + id, { headers })
    }
  }
})

test('the guest feed starts before session restoration finishes and is reused', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/v1/posts') requests.push(path)
  })
  let release!: () => void
  const restoring = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await restoring
    await route.continue()
  })
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect.poll(() => requests.length, { timeout: 5000 }).toBe(1)
  } finally {
    release()
  }
  await expect(page.getByRole('article').first()).toBeVisible()
  expect(requests).toHaveLength(1)
})
