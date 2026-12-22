import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  workers: 1,
  use: {
    actionTimeout: 12000,
    baseURL: 'http://localhost:5178',
    browserName: 'chromium',
    channel: process.env.PW_CHANNEL || undefined,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --port 5178',
    env: { VITE_API_URL: '' },
    url: 'http://localhost:5178',
    reuseExistingServer: false,
  },
})
