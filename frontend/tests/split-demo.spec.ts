import { expect, test, type Locator, type Page } from '@playwright/test'

async function expectPhoto(container: Locator) {
  const image = container.locator('img')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
}

// Hold every readiness probe, including React StrictMode's initial aborted request.
// Session and feed requests still use the local server through Vite.
async function delayReadiness(page: Page) {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/')) requests.push(path)
  })
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/ready', async (route) => {
    await pending
    await route.fulfill({ json: { status: 'ready' } })
  })
  return { requests, release }
}

if (process.env.TEST_SPLIT_DEMO === '1') {
  test('sample photos open before any API traffic and give way to the live feed', async ({ page }) => {
    const { requests, release } = await delayReadiness(page)
    const sample = page.getByRole('heading', { name: 'Sample feed' })
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      await expect(sample).toBeVisible()
      const photo = page.getByRole('button', { name: 'Enlarge photo by Minna Park' })
      await expectPhoto(photo)
      await photo.click()
      const dialog = page.getByRole('dialog', { name: 'Minna Park' })
      await expect(dialog).toBeVisible()
      await expectPhoto(dialog)
      await dialog.getByRole('button', { name: 'Close' }).click()
      await expect(dialog).toBeHidden()
      expect(requests).toEqual([])
    } finally {
      release()
    }
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    await expect(sample).toBeHidden()
    await expect(page.getByRole('article').first()).toBeVisible()
    expect(requests).toContain('/api/v1/posts')
  })

  test('a failed readiness check offers a reload that restores the live feed', async ({ page }) => {
    let failed = true
    await page.route('**/ready', (route) =>
      failed ? route.fulfill({ status: 403 }) : route.fulfill({ json: { status: 'ready' } }),
    )
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status')).toContainText('Couldn’t connect')
    failed = false
    await Promise.all([
      page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
      page.getByRole('button', { name: 'Try again' }).click(),
    ])
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
    await expect(page.getByRole('article').first()).toBeVisible()
  })

  test('sign-in accepts typing while connecting but only enables submission once ready', async ({
    page,
  }) => {
    const { requests, release } = await delayReadiness(page)
    const username = page.getByPlaceholder('Your username')
    const password = page.getByPlaceholder('Your password')
    const submit = page.getByRole('button', { name: 'Sign in' })
    try {
      await page.goto('/login', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('status')).toContainText('Connecting')
      await username.fill('sample_guest')
      await password.fill('test-only-password')
      await expect(submit).toBeDisabled()
      await password.press('Enter')
      expect(requests).toEqual([])
    } finally {
      release()
    }
    await expect(submit).toBeEnabled()
    await expect(username).toHaveValue('sample_guest')
    await expect(page).toHaveURL('/login')
    expect(requests).not.toContain('/api/v1/auth/login')
  })
}
