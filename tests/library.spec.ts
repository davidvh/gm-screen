import { expect, test, type Page } from '@playwright/test'

const saved = (page: Page) =>
  expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeVisible()

test('creates, previews, persists, searches and deletes a document', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('./')

  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByLabel('Title').fill('Goblin')
  await page.getByLabel('Tags').fill('monster')
  await page.getByLabel('Document text').fill('# Sneaky\n\n<img src=x onerror=alert(1)>')
  const preview = page.getByRole('article', { name: 'Preview' })
  await expect(preview.getByRole('heading', { name: 'Sneaky' })).toBeVisible()
  await expect(preview.locator('img')).toHaveCount(0)
  await saved(page)

  await page.reload()
  await expect(page.getByLabel('Title')).toHaveValue('Goblin')
  await expect(page.getByLabel('Document text')).toContainText('# Sneaky')

  // Leaving before the autosave delay must not lose text.
  await page.getByLabel('Document text').fill('last words')
  await page.getByRole('link', { name: 'Campaigns' }).click()
  await page.getByRole('link', { name: 'Library' }).click()

  const list = page.getByRole('complementary', { name: 'Documents' })
  await page.getByLabel('Search library').fill('words')
  await list.getByRole('link', { name: 'Goblin' }).click()
  await page.getByLabel('Search library').fill('dragon')
  await expect(list.getByText('No matches.')).toBeVisible()

  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(list.getByText('Your library is empty.')).toBeVisible()
  expect(errors).toEqual([])
})

test('section links scroll the preview without leaving it', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'New document' }).click()
  await page
    .getByLabel('Document text')
    .fill(`[Jump](#far-away)\n\n${'filler\n\n'.repeat(60)}## Far away!`)
  const preview = page.getByRole('article', { name: 'Preview' })
  const url = page.url()

  await preview.getByRole('link', { name: 'Jump' }).click()

  await expect(
    preview.getByRole('heading', { name: 'Far away!' }),
  ).toBeInViewport()
  expect(page.url()).toBe(url)
})

test('keeps a draft that failed to save across navigation', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'New document' }).click()
  await saved(page)
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    Object.assign(window, {
      restore: () => (IDBObjectStore.prototype.put = put),
    })
  })
  await page.getByLabel('Document text').fill('precious')
  await page.getByRole('link', { name: 'Campaigns' }).click()

  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Unsaved changes in Untitled')
  await alert.getByRole('link', { name: 'Untitled' }).click()
  await expect(page.getByLabel('Document text')).toContainText('precious')

  await page.evaluate(() => (window as any).restore())
  await page.getByLabel('Document text').press('End')
  await page.getByLabel('Document text').pressSequentially('!')
  await saved(page)
  await page.reload()
  await expect(page.getByLabel('Document text')).toContainText('precious!')
})

test('recovers an unsaved draft of a document deleted elsewhere', async ({
  page,
  context,
}) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'New document' }).click()
  await saved(page)
  const other = await context.newPage()
  await other.goto(page.url())
  await page.evaluate(() => {
    for (const method of ['put', 'add'] as const) {
      IDBObjectStore.prototype[method] = () => {
        throw new DOMException('full', 'QuotaExceededError')
      }
    }
  })
  await page.getByLabel('Document text').fill('precious')
  await expect(page.getByRole('status').getByText('Not saved')).toBeVisible()
  other.on('dialog', (dialog) => dialog.accept())
  await other.getByRole('button', { name: 'Delete' }).click()

  await page.getByRole('link', { name: 'Campaigns' }).click()
  await page.getByRole('alert').getByRole('link').click()

  await expect(page.getByLabel('Document text')).toContainText('precious')
  await expect(page.getByRole('alert').last()).toContainText('NOT saved')
})

test('keeps the tag filter when another spelling remains', async ({ page }) => {
  await page.goto('./')
  await page.locator('input[type=file]').setInputFiles(
    ['NPC', 'npc'].map((tag, n) => ({
      name: `${n}.md`,
      mimeType: 'text/markdown',
      buffer: Buffer.from(`---\ntitle: Person ${n}\ntags: [${tag}]\n---\n`),
    })),
  )
  const filter = page.getByRole('group', { name: 'Filter by tag' })
  await filter.getByRole('button').click()
  // Delete the document that supplies the label's spelling.
  const label = await filter.getByRole('button').innerText()
  await page
    .getByRole('link', { name: `Person ${label === 'NPC' ? 0 : 1}` })
    .click()
  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Delete' }).click()

  await expect(filter.getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('imports markdown files', async ({ page }) => {
  await page.goto('./')
  await page.locator('input[type=file]').setInputFiles(
    ['a.md', 'b.md'].map((name) => ({
      name,
      mimeType: 'text/markdown',
      buffer: Buffer.from('---\ntitle: Vex\ntags: [npc]\n---\nHello'),
    })),
  )

  await expect(page.getByText('Imported 2 document(s).')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Vex', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Vex 2' })).toBeVisible()
})

test('shows changes made in another tab', async ({ page, context }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'New document' }).click()
  await page.getByLabel('Title').fill('Shared')
  await saved(page)

  const other = await context.newPage()
  await other.goto(page.url())
  await other.getByLabel('Document text').fill('from the other tab')

  await expect(page.getByLabel('Document text')).toContainText(
    'from the other tab',
  )
})
