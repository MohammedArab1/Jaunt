import { expect, test, type Browser, type Page } from '@playwright/test'
import path from 'node:path'

const password = 'supersecret123'
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080'

function localDayKey(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function uniqueEmail(prefix: string): string {
  return `${prefix}+${Date.now()}-${Math.floor(Math.random() * 10_000)}@example.com`
}

async function register(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: /Good/ })).toBeVisible()
}

async function switchToSignIn(page: Page) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Jaunt.' })).toBeVisible()
}

async function addPlan(page: Page, name: string) {
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill(name)
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: `View ${name}` })).toBeVisible()
}

async function loginOnNewDevice(browser: Browser, email: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'en-US',
  })
  const page = await context.newPage()
  await page.goto('/')
  await switchToSignIn(page)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Good/ })).toBeVisible()
  return { page, close: () => context.close() }
}

test('syncs plans, completions, and ticket files across devices', async ({ page, browser }) => {
  const email = uniqueEmail('mo.sync')
  await register(page, email)
  await addPlan(page, 'Synced plan')

  await page.getByRole('button', { name: 'View Synced plan' }).click()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.locator('input[type="file"]').setInputFiles(path.resolve('public/pwa-192x192.png'))
  await expect(page.getByText('1/12', { exact: true })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles(path.resolve('tests/fixtures/sample.pdf'))
  await expect(page.getByText('2/12', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByRole('button', { name: 'View Synced plan' }).click()
  await page.getByRole('button', { name: 'Open sample.pdf' }).click()
  await expect(page.locator('canvas[aria-label="sample.pdf page 1"]')).toBeVisible()
  await page.getByRole('button', { name: 'Close viewer' }).click()

  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await expect(second.page.getByRole('button', { name: 'View Synced plan' })).toBeVisible()
    await second.page.getByRole('button', { name: 'View Synced plan' }).click()
    await expect(second.page.getByRole('button', { name: /^Open / }).first()).toBeVisible()
    await second.page.getByRole('button', { name: 'Close' }).click()

    await second.page.getByRole('button', { name: 'Mark Synced plan as done' }).click()
    await expect(second.page.getByRole('button', { name: 'Mark Synced plan as not done' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await second.page.waitForTimeout(3000)
  } finally {
    await second.close()
  }

  await page.reload()
  await expect(page.getByRole('button', { name: 'Mark Synced plan as not done' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('syncs pinned idea and plan locations across devices', async ({ page, browser }) => {
  await page.route('**/api/places**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        results: [
          {
            id: 'node-pinned-cafe',
            name: 'Pinned Cafe',
            address: '1 Test Street, Testville',
            latitude: 35.0035,
            longitude: 135.764,
            kind: 'cafe',
          },
        ],
      }),
    })
  })

  const email = uniqueEmail('mo.places')
  await register(page, email)

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Pinned trip')
  await page.locator('#trip-start').fill(localDayKey(2))
  await page.locator('#trip-end').fill(localDayKey(4))
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Pinned trip' })).toBeVisible()

  await page.getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Pinned plan')
  await page.getByLabel('Address or place').fill('Pinned Cafe')
  await page.getByRole('option', { name: /Pinned Cafe/ }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Pinned plan' })).toBeVisible()

  await page.getByRole('link', { name: 'Open ideas for Pinned trip' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await page.getByLabel('Idea').fill('Pinned idea')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Pinned idea' }).click()
  await page.getByLabel('Address or place').fill('Pinned Cafe')
  await page.getByRole('option', { name: /Pinned Cafe/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()
  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await second.page.getByRole('link', { name: 'Trips' }).click()
    await second.page.getByRole('link', { name: /Pinned trip/ }).click()
    await expect(second.page.getByRole('button', { name: 'View Pinned plan' })).toBeVisible()
    await second.page.getByRole('button', { name: 'View Pinned plan' }).click()
    await second.page.getByRole('button', { name: 'Edit' }).click()
    await expect(second.page.getByText('Pinned to the map')).toBeVisible()
    await second.page.getByRole('button', { name: 'Cancel' }).click()

    await second.page.getByRole('link', { name: 'Open ideas for Pinned trip' }).click()
    await second.page.getByRole('button', { name: 'Edit Pinned idea' }).click()
    await expect(second.page.getByText('Pinned to the map')).toBeVisible()
  } finally {
    await second.close()
  }
})

test('full resync recovers rows skipped by a stale cursor', async ({ page, browser }) => {
  const email = uniqueEmail('mo.resync')
  await register(page, email)

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Resync trip')
  await page.locator('#trip-start').fill(localDayKey(2))
  await page.locator('#trip-end').fill(localDayKey(4))
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Resync trip' })).toBeVisible()
  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await second.page.getByRole('link', { name: 'Trips' }).click()
    await expect(second.page.getByRole('link', { name: /Resync trip/ })).toBeVisible()
    await second.page.waitForTimeout(1000)

    // Simulate an older app build that saved a cursor beyond rows it did not
    // understand. From now on this device would never ask for those rows.
    await second.page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('jaunt')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('syncMeta', 'readwrite')
        const store = transaction.objectStore('syncMeta')
        const request = store.openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) return
          cursor.update({ ...cursor.value, lastRevision: 999_999_999 })
          cursor.continue()
        }
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
      })
      database.close()
    })

    // A new idea from the first device now sits below the corrupted cursor.
    await page.getByRole('link', { name: 'Open ideas for Resync trip' }).click()
    await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
    await page.getByLabel('Idea', { exact: true }).fill('Recovered idea')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Edit Recovered idea' })).toBeVisible()
    await page.waitForTimeout(4000)

    await second.page.goto('/settings')
    await second.page.getByRole('link', { name: 'Trips' }).click()
    await second.page.getByRole('link', { name: /Resync trip/ }).click()
    await second.page.getByRole('link', { name: 'Open ideas for Resync trip' }).click()
    await expect(second.page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
    await expect(second.page.getByRole('button', { name: 'Edit Recovered idea' })).toHaveCount(0)

    await second.page.goto('/settings')
    await second.page.getByRole('button', { name: 'Full resync' }).click()
    await expect(second.page.getByText(/Full resync complete/)).toBeVisible()

    await second.page.getByRole('link', { name: 'Trips' }).click()
    await second.page.getByRole('link', { name: /Resync trip/ }).click()
    await second.page.getByRole('link', { name: 'Open ideas for Resync trip' }).click()
    await expect(second.page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
    await expect(second.page.getByRole('button', { name: 'Edit Recovered idea' })).toBeVisible()
  } finally {
    await second.close()
  }
})

test('keeps working offline and syncs queued edits afterward', async ({ page, context, browser }) => {
  const email = uniqueEmail('mo.offline')
  await register(page, email)
  await addPlan(page, 'Before offline')
  await expect
    .poll(() =>
      page.evaluate(async () => {
        await navigator.serviceWorker.ready
        return Boolean(navigator.serviceWorker.controller)
      }),
    )
    .toBe(true)
  await page.waitForTimeout(3000)

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'View Before offline' })).toBeVisible()
  await addPlan(page, 'Queued offline plan')
  await context.setOffline(false)
  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await expect(second.page.getByRole('button', { name: 'View Before offline' })).toBeVisible()
    await expect(second.page.getByRole('button', { name: 'View Queued offline plan' })).toBeVisible()
  } finally {
    await second.close()
  }
})

test('imports an offline profile into an account', async ({ page }) => {
  const email = uniqueEmail('mo.import')
  await register(page, email)

  await page.getByRole('link', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Sign out of this device' }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Create your account.' })).toBeVisible()

  await page.getByRole('button', { name: 'Use without an account' }).click()
  await page.getByLabel('Your name').fill('Offline Tester')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page.getByRole('heading', { name: /Good/ })).toBeVisible()
  await addPlan(page, 'Guest plan')
  await page.getByRole('button', { name: 'View Guest plan' }).click()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.locator('input[type="file"]').setInputFiles(path.resolve('public/pwa-192x192.png'))
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.waitForTimeout(500)

  await page.getByRole('link', { name: 'More' }).click()
  await page.getByRole('link', { name: /Sync across your devices/ }).click()
  await switchToSignIn(page)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Good/ })).toBeVisible()

  await page.getByRole('link', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Import', exact: true }).first().click()
  await page.getByRole('button', { name: 'Import plans' }).click()
  await expect(page.getByText(/Imported .* plan/)).toBeVisible()

  await page.getByRole('link', { name: 'Today' }).click()
  await expect(page.getByRole('button', { name: 'View Guest plan' })).toBeVisible()
  await page.getByRole('button', { name: 'View Guest plan' }).click()
  await expect(page.getByRole('button', { name: /^Open / })).toBeVisible()
})

test('syncs a trip across devices and keeps plans when the trip is deleted', async ({ page, browser }) => {
  const email = uniqueEmail('mo.trip')
  await register(page, email)

  const start = (() => {
    const date = new Date()
    date.setDate(date.getDate() + 2)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })()
  const end = (() => {
    const date = new Date()
    date.setDate(date.getDate() + 4)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })()

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Sync trip')
  await page.locator('#trip-start').fill(start)
  await page.locator('#trip-end').fill(end)
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Sync trip' })).toBeVisible()

  await page.getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Trip plan')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()
  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await second.page.getByRole('link', { name: 'Trips' }).click()
    await expect(second.page.getByRole('link', { name: /Sync trip/ })).toBeVisible()
    await second.page.getByRole('link', { name: /Sync trip/ }).click()
    await expect(second.page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()
  } finally {
    await second.close()
  }

  await page.getByRole('button', { name: 'Delete trip' }).click()
  await page.getByRole('button', { name: 'Delete trip, keep the plans' }).click()
  await expect(page).toHaveURL(/\/trips$/)
  await page.waitForTimeout(4000)

  await page.goto(`/calendar?date=${start}`)
  await expect(page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()

  const check = await loginOnNewDevice(browser, email)
  try {
    await check.page.goto(`/calendar?date=${start}`)
    await expect(check.page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()
    await check.page.getByRole('link', { name: 'Trips' }).click()
    await expect(check.page.getByText('Sync trip')).toHaveCount(0)
  } finally {
    await check.close()
  }
})


test('syncs a packing list across devices', async ({ page, browser }) => {
  const email = uniqueEmail('mo.packing')
  await register(page, email)

  const start = (() => {
    const date = new Date()
    date.setDate(date.getDate() + 2)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })()
  const end = (() => {
    const date = new Date()
    date.setDate(date.getDate() + 4)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })()

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Packing sync')
  await page.locator('#trip-start').fill(start)
  await page.locator('#trip-end').fill(end)
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Packing sync' })).toBeVisible()

  await page.getByRole('link', { name: 'Open packing list for Packing sync' }).click()
  await page.getByRole('button', { name: 'Documents', exact: true }).click()
  await page.getByLabel('Packing item').fill('Passport')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Passport' })).toBeVisible()
  await page.waitForTimeout(4000)

  const second = await loginOnNewDevice(browser, email)
  try {
    await second.page.getByRole('link', { name: 'Trips' }).click()
    await second.page.getByRole('link', { name: /Packing sync/ }).click()
    await second.page.getByRole('link', { name: 'Open packing list for Packing sync' }).click()
    await expect(second.page.getByRole('button', { name: 'Edit Passport' })).toBeVisible()

    await second.page.getByRole('button', { name: 'Mark Passport as packed' }).click()
    await expect(second.page.getByRole('button', { name: 'Mark Passport as not packed' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await second.page.waitForTimeout(3000)
  } finally {
    await second.close()
  }

  await page.reload()
  await expect(page.getByRole('button', { name: 'Mark Passport as not packed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('invites another account into a shared trip and keeps packing lists personal', async ({ browser }) => {
  const base = baseURL
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' }
  const alexContext = await browser.newContext({ baseURL: base, ...phone })
  const samContext = await browser.newContext({ baseURL: base, ...phone })
  const alex = await alexContext.newPage()
  const sam = await samContext.newPage()

  try {
    await register(alex, uniqueEmail('alex.share'))
    await register(sam, uniqueEmail('sam.share'))

    await alex.getByRole('link', { name: 'Trips' }).click()
    await alex.getByRole('button', { name: 'New trip' }).click()
    await alex.getByLabel('Trip name').fill('Shared trip')
    await alex.getByLabel('Destination').fill('Kuala Lumpur')
    await alex.keyboard.press('Enter')
    await alex.getByLabel('Destination').fill('Langkawi')
    await alex.keyboard.press('Enter')
    await alex.locator('#trip-start').fill(localDayKey(2))
    await alex.locator('#trip-end').fill(localDayKey(4))
    await alex.getByRole('button', { name: 'Create trip' }).click()
    await expect(alex.getByRole('heading', { name: 'Shared trip' })).toBeVisible()

    await alex.getByRole('button', { name: 'Trip members' }).click()
    const samUser = await sam.evaluate(() => {
      const cached = localStorage.getItem('jaunt.cachedUser')
      return cached ? JSON.parse(cached) : null
    })
    const alexName = await alex.evaluate(() => {
      const cached = localStorage.getItem('jaunt.cachedUser')
      return cached ? JSON.parse(cached).displayName : 'Alex'
    })
    const samEmail = samUser?.email ?? ''
    const samName = samUser?.displayName ?? 'Sam'
    await alex.getByPlaceholder('their@email.com').fill(samEmail)
    await alex.getByRole('button', { name: 'Invite', exact: true }).click()
    await expect(alex.getByText(samEmail)).toBeVisible()
    await alex.getByRole('button', { name: 'Done' }).click()

    await sam.reload()
    await sam.getByRole('link', { name: 'Trips' }).click()
    await expect(sam.getByText('Trip invitations')).toBeVisible()
    await sam.getByRole('button', { name: 'Accept' }).click()
    await expect(sam.getByRole('link', { name: /Shared trip/ })).toBeVisible()
    await sam.getByRole('link', { name: /Shared trip/ }).click()
    await expect(sam.getByRole('heading', { name: 'Shared trip' })).toBeVisible()
    await expect(sam.getByRole('button', { name: 'Edit trip' })).toHaveCount(0)

    await sam.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
    await sam.getByLabel('What is it?').fill('Plan from Sam')
    await sam.getByRole('button', { name: 'Add plan', exact: true }).click()
    await expect(sam.getByRole('button', { name: 'View Plan from Sam' })).toBeVisible()

    await alex.waitForTimeout(4000)
    await alex.reload()
    await alex.getByRole('button', { name: 'View Plan from Sam' }).waitFor({ timeout: 20_000 })

    await alex.getByRole('link', { name: 'Open packing list for Shared trip' }).click()
    await alex.getByLabel('Packing item').fill('Alex charger')
    await alex.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(alex.getByRole('button', { name: 'Edit Alex charger' })).toBeVisible()

    await sam.getByRole('link', { name: 'Open packing list for Shared trip' }).click()
    await sam.getByLabel('Packing item').fill('Sam sunscreen')
    await sam.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(sam.getByRole('button', { name: 'Edit Sam sunscreen' })).toBeVisible()

    await alex.waitForTimeout(4000)
    await sam.waitForTimeout(4000)
    await alex.reload()
    await sam.reload()

    await expect(alex.getByRole('button', { name: 'You', exact: true })).toBeVisible()
    await alex.getByRole('button', { name: samName, exact: true }).click()
    await expect(alex.getByText('Sam sunscreen')).toBeVisible()
    await expect(alex.getByRole('button', { name: 'Edit Sam sunscreen' })).toHaveCount(0)
    await expect(alex.getByText(new RegExp(`Only ${samName} can add or check off items`))).toBeVisible()
    await expect(alex.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0)

    await alex.getByRole('button', { name: 'You', exact: true }).click()
    await expect(alex.getByRole('button', { name: 'Edit Alex charger' })).toBeVisible()

    await sam.getByRole('button', { name: alexName, exact: true }).click()
    await expect(sam.getByText('Alex charger')).toBeVisible()
    await expect(sam.getByRole('button', { name: 'Edit Alex charger' })).toHaveCount(0)
    await expect(sam.getByText(new RegExp(`Only ${alexName} can add or check off items`))).toBeVisible()
  } finally {
    await alexContext.close()
    await samContext.close()
  }
})

test('creates a read-only public link and revokes it', async ({ browser }) => {
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' }
  const ownerContext = await browser.newContext({ baseURL, ...phone })
  const publicContext = await browser.newContext({ baseURL, ...phone })
  const owner = await ownerContext.newPage()
  const publicPage = await publicContext.newPage()

  try {
    await register(owner, uniqueEmail('alex.public'))

    await owner.getByRole('link', { name: 'Trips' }).click()
    await owner.getByRole('button', { name: 'New trip' }).click()
    await owner.getByLabel('Trip name').fill('Public trip')
    await owner.getByLabel('Destination').fill('Lisbon')
    await owner.keyboard.press('Enter')
    await owner.locator('#trip-start').fill(localDayKey(2))
    await owner.locator('#trip-end').fill(localDayKey(4))
    await owner.getByRole('button', { name: 'Create trip' }).click()
    await expect(owner.getByRole('heading', { name: 'Public trip' })).toBeVisible()

    await owner.getByRole('button', { name: 'Add a plan', exact: true }).first().click()
    await owner.getByLabel('What is it?').fill('Sunset cruise')
    await owner.getByLabel('Address or place').fill('Marina Bay')
    await owner.getByLabel('Confirmation number').fill('SECRET123')
    await owner.getByLabel('Notes').fill('Bring a jacket')
    await owner.getByRole('button', { name: 'Add plan', exact: true }).click()
    await expect(owner.getByRole('button', { name: 'View Sunset cruise' })).toBeVisible()
    await owner.waitForTimeout(3000)

    await owner.getByRole('button', { name: 'Share trip' }).click()
    await owner.getByRole('button', { name: 'Create public link' }).click()
    const shareUrl = await owner
      .getByRole('link', { name: 'Open public page' })
      .getAttribute('href')
    expect(shareUrl).toContain('/share/')
    if (!shareUrl) throw new Error('The public link was not rendered.')

    await publicPage.goto(shareUrl)
    await expect(publicPage.getByRole('heading', { name: 'Public trip' })).toBeVisible()
    await expect(publicPage.getByText('Sunset cruise')).toBeVisible()
    await expect(publicPage.getByText('Marina Bay')).toBeVisible()
    await expect(publicPage.getByText('SECRET123')).toHaveCount(0)
    await expect(publicPage.getByText('Bring a jacket')).toHaveCount(0)
    await expect(publicPage.getByText('Read-only', { exact: true })).toBeVisible()
    await expect(publicPage.getByText('Made with Jaunt')).toBeVisible()
    await expect(publicPage.getByRole('link', { name: 'Plan your own trip' })).toHaveAttribute(
      'href',
      '/',
    )

    const themeToggle = publicPage.getByRole('button', { name: /Switch to (light|dark) mode/ })
    await expect(themeToggle).toBeVisible()
    const initialTheme = (await publicPage.locator('html').getAttribute('data-theme')) ?? 'dark'
    await themeToggle.click()
    await expect(publicPage.locator('html')).not.toHaveAttribute('data-theme', initialTheme)

    await owner.getByRole('button', { name: 'Stop sharing' }).click()
    await owner.getByRole('button', { name: 'Turn off link' }).click()
    await expect(owner.getByRole('button', { name: 'Create public link' })).toBeVisible()

    await publicPage.reload()
    await expect(publicPage.getByText(/This link is no longer available/)).toBeVisible()
  } finally {
    await ownerContext.close()
    await publicContext.close()
  }
})

test('changes the account password and signs out other devices', async ({ page, browser }) => {
  const email = uniqueEmail('mo.password')
  const newPassword = 'newsupersecret123'
  await register(page, email)

  const second = await loginOnNewDevice(browser, email)
  try {
    await page.getByRole('link', { name: 'More' }).click()
    await page.getByRole('button', { name: 'Change password' }).click()
    await page.getByLabel('Current password', { exact: true }).fill(password)
    await page.getByLabel('New password', { exact: true }).fill(newPassword)
    await page.getByLabel('Confirm new password', { exact: true }).fill(newPassword)
    await page.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByText(/Password changed/)).toBeVisible()

    await second.page.reload()
    await expect(second.page.getByRole('heading', { name: 'Create your account.' })).toBeVisible()

    await page.getByRole('button', { name: 'Sign out of this device' }).click()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Create your account.' })).toBeVisible()

    await switchToSignIn(page)
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveText(/Email or password is incorrect/)

    await page.getByLabel('Password', { exact: true }).fill(newPassword)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: /Good/ })).toBeVisible()
  } finally {
    await second.close()
  }
})
