import { expect, test } from '@playwright/test'

test('loads and navigates while offline', async ({ page, context }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)

  await context.setOffline(true)
  await page.reload()
  await page.getByRole('link', { name: 'Campaigns' }).click()

  await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible()
  expect(errors).toEqual([])
})
