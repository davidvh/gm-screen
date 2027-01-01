import { defineConfig } from '@playwright/test'

const url = 'http://localhost:4173/gm-screen/'

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: url },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url,
    reuseExistingServer: !process.env.CI,
  },
})
