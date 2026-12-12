import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('jaunt.guestMode', '1')
  })
})
import { readFile } from 'node:fs/promises'

function localDayKey(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function localWeekday(offset: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date)
}

async function onboard(page: Page, name = 'Mo') {
  await page.goto('/')
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page.getByRole('heading', { name: new RegExp(`Good .*${name}`) })).toBeVisible()
}

test('registers the service worker during offline onboarding', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start planning' })).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return false
        await navigator.serviceWorker.ready
        return Boolean(navigator.serviceWorker.controller)
      }),
    )
    .toBe(true)
})

async function addLoosePlan(page: Page, name: string, startTime?: string) {
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill(name)
  if (startTime) {
    await page.getByRole('button', { name: 'Time', exact: true }).click()
    await page.getByLabel('Start time', { exact: true }).fill(startTime)
  }
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: `View ${name}` })).toBeVisible()
}

async function addTimedPlan(page: Page, name: string, startTime: string, endTime?: string) {
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill(name)
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await page.getByLabel('Start time', { exact: true }).fill(startTime)
  if (endTime) await page.getByLabel('End time', { exact: true }).fill(endTime)
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: `View ${name}` })).toBeVisible()
}

function planNames(page: Page) {
  return page
    .getByRole('button', { name: /^View / })
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')?.replace('View ', '')))
}

async function createTrip(page: Page, name: string, start: string, end: string) {
  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill(name)
  await page.locator('#trip-start').fill(start)
  await page.locator('#trip-end').fill(end)
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
}

async function expectTouchControlFonts(page: Page) {
  const controls = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')]
      .filter((element) => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
      })
      .map((element) => ({
        id: element.id,
        type: element.getAttribute('type') ?? element.tagName.toLowerCase(),
        font: Number.parseFloat(getComputedStyle(element).fontSize),
      })),
  )
  expect(controls.length).toBeGreaterThan(0)
  for (const control of controls) {
    expect(control.font, `${control.id || control.type} should not zoom on focus`).toBeGreaterThanOrEqual(16)
  }
}

async function simulateKeyboardOpen(page: Page, offsetTop = 80) {
  await page.setViewportSize({ width: 390, height: 500 })
  await page.evaluate((offset) => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 844 })
    if (offset > 0) {
      Object.defineProperty(window.visualViewport!, 'offsetTop', {
        configurable: true,
        get: () => offset,
      })
    }
    window.visualViewport?.dispatchEvent(new Event('resize'))
  }, offsetTop)
  await page.waitForTimeout(400)
}

async function simulateKeyboardClosed(page: Page) {
  await page.evaluate(() => {
    delete (window as unknown as { innerHeight?: number }).innerHeight
    delete (window.visualViewport as unknown as { offsetTop?: number }).offsetTop
    window.visualViewport?.dispatchEvent(new Event('resize'))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
}

test('plan a day, reorder it, cross things off, and reload offline', async ({ page, context }) => {
  await onboard(page)
  await addLoosePlan(page, 'Late plan', '18:00')
  await addLoosePlan(page, 'Early plan', '09:00')

  const names = () =>
    page
      .getByRole('button', { name: /^View / })
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')?.replace('View ', '')))

  await expect.poll(names).toEqual(['Early plan', 'Late plan'])

  const handle = page.getByRole('button', { name: 'Reorder Early plan' })
  await handle.focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(250)
  await page.keyboard.press('Space')
  await expect.poll(names).toEqual(['Late plan', 'Early plan'])
  await page.waitForTimeout(500)

  await page.reload()
  await expect.poll(names).toEqual(['Late plan', 'Early plan'])

  const check = page.getByRole('button', { name: /Mark Early plan as/ })
  await check.click()
  await expect(page.getByRole('button', { name: 'Mark Early plan as not done' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await expect
    .poll(async () => {
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      return page.evaluate(() => Boolean(navigator.serviceWorker.controller))
    })
    .toBe(true)

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'View Late plan' })).toBeVisible()
  await context.setOffline(false)
})

test('keeps time order unless the day is manually reordered', async ({ page }) => {
  await onboard(page, 'Order')

  await addTimedPlan(page, 'Plan one', '12:30', '17:30')
  await addTimedPlan(page, 'Plan two', '18:00', '21:00')
  await expect.poll(() => planNames(page)).toEqual(['Plan one', 'Plan two'])

  const handle = page.getByRole('button', { name: 'Reorder Plan two' })
  await handle.focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(250)
  await page.keyboard.press('Space')

  await expect.poll(() => planNames(page)).toEqual(['Plan two', 'Plan one'])
  await expect(page.getByText('Custom order')).toBeVisible()

  await page.getByRole('button', { name: 'View Plan one' }).click()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Start time', { exact: true }).fill('09:00')
  await page.getByLabel('End time', { exact: true }).fill('10:00')
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect.poll(() => planNames(page)).toEqual(['Plan one', 'Plan two'])
  await expect(page.getByText('Custom order')).toHaveCount(0)
})

test('flags an incomplete time instead of silently dropping it', async ({ page }) => {
  await onboard(page, 'Clock')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('Half-timed plan')
  await page.getByRole('button', { name: 'Time', exact: true }).click()

  const start = page.getByLabel('Start time', { exact: true })
  await expect(page.getByText('Set a time').first()).toBeVisible()

  await start.focus()
  await page.keyboard.type('9')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()

  await expect(page.getByRole('alert')).toContainText('start time is incomplete')
  await expect(page.getByText('Incomplete — add the hour and minute.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Half-timed plan' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Clear times' }).click()
  await expect(page.getByText('Incomplete — add the hour and minute.')).toHaveCount(0)
  await expect(page.getByText('Set a time').first()).toBeVisible()

  await start.fill('09:30')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()

  await expect(page.getByRole('button', { name: 'View Half-timed plan' })).toBeVisible()
  await expect(page.getByText('9:30 AM').first()).toBeVisible()
})

test('clears a half-entered time instead of saving it', async ({ page }) => {
  await onboard(page, 'Half')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('Cleared time')
  await page.getByRole('button', { name: 'Time', exact: true }).click()

  const start = page.getByLabel('Start time', { exact: true })
  await start.focus()
  await page.keyboard.type('9')
  await start.blur()
  await expect(page.getByText('Incomplete — add the hour and minute.')).toBeVisible()

  await page.getByRole('button', { name: 'Clear times' }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()

  await expect(page.getByRole('button', { name: 'View Cleared time' })).toBeVisible()
  await expect(page.getByText('Any time').first()).toBeVisible()
})

test('re-enters a half-entered time from anywhere in the field', async ({ page }) => {
  await onboard(page, 'Click')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('Clickable time')
  await page.getByRole('button', { name: 'Time', exact: true }).click()

  const start = page.getByLabel('Start time', { exact: true })
  await start.focus()
  await page.keyboard.type('9')
  await start.blur()
  await expect(page.getByText('Incomplete — add the hour and minute.')).toBeVisible()

  const box = await start.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return
  await expect(page.locator('#activity-start + span')).toHaveCSS('user-select', 'none')

  // Safari can focus an inner time segment without firing focus/focusin, so
  // pointerdown alone must dismiss the label.
  await start.dispatchEvent('pointerdown')
  await expect(page.locator('#activity-start + span')).toBeHidden()

  await start.click({ position: { x: box.width - 24, y: box.height / 2 } })
  await expect(start).toBeFocused()
  await expect(page.locator('#activity-start + span')).toBeHidden()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')
  expect(await start.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false)

  await start.fill('09:30')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Clickable time' })).toBeVisible()
  await expect(page.getByText('9:30 AM').first()).toBeVisible()
})

test('keeps mobile form controls at 16px to prevent focus zoom', async ({ page }) => {
  await onboard(page, 'Fonts')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.waitForTimeout(300)
  await expectTouchControlFonts(page)
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await expectTouchControlFonts(page)

  const temporalInputs = await page.evaluate(() =>
    ['activity-date', 'activity-start', 'activity-end'].map((id) => {
      const input = document.getElementById(id) as HTMLInputElement
      const parent = input.parentElement as HTMLElement
      return {
        id,
        display: getComputedStyle(input).display,
        appearance: getComputedStyle(input).appearance,
        width: input.getBoundingClientRect().width,
        parentWidth: parent.getBoundingClientRect().width,
      }
    }),
  )
  for (const input of temporalInputs) {
    expect(input.display, `${input.id} should fill its container`).toBe('block')
    expect(input.appearance, `${input.id} should not use the native iOS pill sizing`).toBe('none')
    expect(input.width, `${input.id} should fill its container`).toBeGreaterThan(input.parentWidth - 2)
  }

  await page.keyboard.press('Escape')

  await page.goto('/trips')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.waitForTimeout(300)
  await expectTouchControlFonts(page)
  await page.keyboard.press('Escape')

  await page.goto('/welcome')
  await page.waitForTimeout(300)
  await expectTouchControlFonts(page)
})

test('does not open the mobile keyboard on the search page until asked', async ({ page }) => {
  await onboard(page, 'Search')
  await page.getByLabel('Search everything').click()
  const search = page.getByRole('searchbox')
  await expect(search).toBeVisible()
  await expect(search).not.toBeFocused()
  await search.click()
  await expect(search).toBeFocused()
})

test('keeps the tab bar and sheet actions out of the keyboard space', async ({ page }) => {
  await onboard(page, 'Keyboard')
  await page.getByLabel('Add a plan', { exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.getByLabel('What is it?').focus()

  const nav = page.locator('nav.fixed')
  await simulateKeyboardOpen(page)

  await expect(nav).toHaveClass(/opacity-0/)
  await expect(nav).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add plan', exact: true })).toHaveCount(0)

  const height = await dialog.evaluate((element) => element.getBoundingClientRect().height)
  expect(height).toBeLessThanOrEqual(500)
  await expect(dialog).toHaveCSS('top', '80px')

  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await simulateKeyboardClosed(page)
  await expect(page.getByRole('button', { name: 'Add plan', exact: true })).toBeVisible()
  await expect(nav).not.toHaveClass(/opacity-0/)
  await page.keyboard.press('Escape')
})

test('hides the bottom bar on scroll up and shows it on scroll down', async ({ page }) => {
  await onboard(page, 'Scroller')
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  const nav = page.locator('nav.fixed')
  const scrollTo = async (top: number) => {
    await page.evaluate((value) => window.scrollTo(0, value), top)
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        }),
    )
  }

  await scrollTo(400)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(350)
  await expect(nav).not.toHaveClass(/opacity-0/)

  // Small movements should not flicker the bar.
  await scrollTo(380)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(380)
  await expect(nav).not.toHaveClass(/opacity-0/)

  await scrollTo(370)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(370)
  await expect(nav).toHaveClass(/opacity-0/)

  // Once hidden, any downward movement brings the bar straight back rather
  // than waiting to scroll back to where the up-scroll started.
  await scrollTo(375)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(375)
  await expect(nav).not.toHaveClass(/opacity-0/)

  await scrollTo(340)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(340)
  await expect(nav).toHaveClass(/opacity-0/)

  await scrollTo(345)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(345)
  await expect(nav).not.toHaveClass(/opacity-0/)

  await scrollTo(400)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(400)
  await expect(nav).not.toHaveClass(/opacity-0/)

  await scrollTo(200)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeLessThan(300)
  await expect(nav).toHaveClass(/opacity-0/)
  await expect(nav).toHaveAttribute('aria-hidden', 'true')

  await scrollTo(600)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(500)
  await expect(nav).not.toHaveClass(/opacity-0/)
  await expect(nav).not.toHaveAttribute('aria-hidden', 'true')

  // A fast downward scroll that rebounds must not flicker the bar.
  await scrollTo(570)
  await scrollTo(600)
  await page.waitForTimeout(200)
  await expect(nav).not.toHaveClass(/opacity-0/)

  await scrollTo(0)
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0)
  await expect(nav).not.toHaveClass(/opacity-0/)
})

test('returns focus to the control that opened a sheet', async ({ page }) => {
  await onboard(page, 'Focus')
  const add = page.getByLabel('Add a plan', { exact: true })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(add).toBeFocused()
})

test('closes a sheet with Back instead of leaving the page', async ({ page }) => {
  await onboard(page, 'Back')
  await page.goto('/calendar')
  await page.waitForTimeout(300)
  await page.getByLabel('Add a plan', { exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(100)

  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/calendar')
  await expect(page.getByLabel('Add a plan', { exact: true })).toBeFocused()
})

test('keeps one history entry while moving from a plan to edit', async ({ page }) => {
  await onboard(page, 'History')
  await addLoosePlan(page, 'History plan')
  await page.getByRole('button', { name: 'View History plan' }).click()
  await page.waitForTimeout(200)
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(100)

  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(page.getByRole('button', { name: 'View History plan' })).toBeFocused()
})

test('keeps long upcoming plans inside the phone viewport', async ({ page }) => {
  await onboard(page, 'Upcoming')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill(
    'Early morning · Check into hotel (Isola KLCC, Trademark Collection by Wyndham)',
  )
  await page.locator('#activity-date').fill(localDayKey(1))
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await page.waitForTimeout(400)

  await expect(page.getByText('Just around the corner')).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)

  const card = page.locator('a[href*="/calendar?date="]').last()
  const box = await card.boundingBox()
  expect(box).not.toBeNull()
  if (box) expect(box.x + box.width).toBeLessThanOrEqual(390)
})

test('restores page scroll after going back', async ({ page }) => {
  await onboard(page, 'Scroll')
  await page.goto('/settings')
  await page.waitForTimeout(300)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(250)
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(500)

  await page.getByRole('link', { name: 'Calendar' }).click()
  await expect(page).toHaveURL(/\/calendar$/)
  await page.goBack()
  await page.waitForTimeout(800)

  const after = await page.evaluate(() => window.scrollY)
  expect(Math.abs(after - before)).toBeLessThan(10)
  expect(new URL(page.url()).pathname).toBe('/settings')
})

test('drags a plan to another day', async ({ page }) => {
  await onboard(page, 'Mover')
  const dayOne = localDayKey(0)
  const dayTwo = localDayKey(1)
  await createTrip(page, 'Moving trip', dayOne, dayTwo)

  const firstDay = page.locator(`[data-day-date="${dayOne}"]`)
  const secondDay = page.locator(`[data-day-date="${dayTwo}"]`)

  await firstDay.getByRole('button', { name: /^Add a plan on/ }).click()
  await page.getByLabel('What is it?').fill('Move me')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(firstDay.getByRole('button', { name: 'View Move me' })).toBeVisible()
  await expect(page.getByText('Trip created. Time to fill the days.')).toBeHidden({ timeout: 6000 })

  await page.evaluate(() => window.scrollTo(0, 400))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)

  await firstDay.scrollIntoViewIfNeeded()

  const planButton = firstDay.getByRole('button', { name: 'View Move me' })
  const planBox = await planButton.boundingBox()
  const targetBox = await secondDay.boundingBox()
  expect(planBox).not.toBeNull()
  expect(targetBox).not.toBeNull()
  if (!planBox || !targetBox) return

  const startX = planBox.x + planBox.width / 2
  const startY = planBox.y + planBox.height / 2
  const targetX = targetBox.x + targetBox.width / 2
  const targetY = targetBox.y + 24

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 10, startY + 10, { steps: 3 })
  await page.waitForTimeout(120)

  const cardBox = await planButton.evaluate((element) => {
    const article = element.closest('article')
    if (!article) return null
    const rect = article.getBoundingClientRect()
    return { x: rect.x, y: rect.y }
  })
  const preview = page.locator('[data-drag-preview]')
  await expect(preview).toBeVisible()
  const previewBox = await preview.boundingBox()
  expect(cardBox).not.toBeNull()
  expect(previewBox).not.toBeNull()
  if (cardBox && previewBox) {
    expect(Math.abs(previewBox.x - cardBox.x)).toBeLessThan(24)
    expect(Math.abs(previewBox.y - cardBox.y)).toBeLessThan(24)
  }

  await page.mouse.move(targetX, targetY, { steps: 15 })
  await page.waitForTimeout(120)
  await page.mouse.up()

  await expect(secondDay.getByRole('button', { name: 'View Move me' })).toBeVisible()
  await expect(firstDay.getByRole('button', { name: 'View Move me' })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('on touch, only the plan grip starts a drag', async ({ page }) => {
  await onboard(page, 'Touch')
  const dayOne = localDayKey(0)
  const dayTwo = localDayKey(1)
  await createTrip(page, 'Touch trip', dayOne, dayTwo)

  const firstDay = page.locator(`[data-day-date="${dayOne}"]`)
  const secondDay = page.locator(`[data-day-date="${dayTwo}"]`)

  await firstDay.getByRole('button', { name: /^Add a plan on/ }).click()
  await page.getByLabel('What is it?').fill('Touch plan')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(firstDay.getByRole('button', { name: 'View Touch plan' })).toBeVisible()
  await expect(page.getByText('Trip created. Time to fill the days.')).toBeHidden({ timeout: 6000 })

  const client = await page.context().newCDPSession(page)
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => {
    await client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x ?? 0, y: y ?? 0 }],
    })
  }
  const touchDrag = async (
    startX: number,
    startY: number,
    targetX: number,
    targetY: number,
    expectDragging = false,
  ) => {
    await touch('touchStart', startX, startY)
    await page.waitForTimeout(120)
    await touch('touchMove', startX + 10, startY + 10)
    await page.waitForTimeout(120)
    await expect
      .poll(() => page.evaluate(() => document.body.classList.contains('is-dragging-plan')))
      .toBe(expectDragging)
    if (expectDragging) {
      expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
    }
    await touch('touchMove', targetX, targetY)
    await page.waitForTimeout(120)
    await touch('touchEnd')
    await expect
      .poll(() => page.evaluate(() => document.body.classList.contains('is-dragging-plan')))
      .toBe(false)
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
  }

  await page.evaluate(() => window.scrollTo(0, 400))
  await firstDay.scrollIntoViewIfNeeded()

  const cardBox = await firstDay.getByRole('button', { name: 'View Touch plan' }).boundingBox()
  const firstTarget = await secondDay.boundingBox()
  expect(cardBox).not.toBeNull()
  expect(firstTarget).not.toBeNull()
  if (!cardBox || !firstTarget) return

  await touchDrag(
    cardBox.x + cardBox.width / 2,
    cardBox.y + cardBox.height / 2,
    firstTarget.x + firstTarget.width / 2,
    firstTarget.y + 24,
  )

  await expect(firstDay.getByRole('button', { name: 'View Touch plan' })).toBeVisible()
  await expect(secondDay.getByRole('button', { name: 'View Touch plan' })).toHaveCount(0)

  await page.evaluate(() => window.scrollTo(0, 400))
  await firstDay.scrollIntoViewIfNeeded()

  const gripBox = await page.getByRole('button', { name: 'Reorder Touch plan' }).boundingBox()
  const secondTarget = await secondDay.boundingBox()
  expect(gripBox).not.toBeNull()
  expect(secondTarget).not.toBeNull()
  if (!gripBox || !secondTarget) return

  await touchDrag(
    gripBox.x + gripBox.width / 2,
    gripBox.y + gripBox.height / 2,
    secondTarget.x + secondTarget.width / 2,
    secondTarget.y + 24,
    true,
  )

  await expect(secondDay.getByRole('button', { name: 'View Touch plan' })).toBeVisible()
})

test('stacks the time fields on a phone', async ({ page }) => {
  await onboard(page, 'Clock')

  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByRole('button', { name: 'Time', exact: true }).click()

  const start = page.getByLabel('Start time', { exact: true })
  const end = page.getByLabel('End time', { exact: true })
  const startBox = await start.boundingBox()
  const endBox = await end.boundingBox()

  expect(startBox).not.toBeNull()
  expect(endBox).not.toBeNull()
  if (!startBox || !endBox) return

  expect(startBox.x).toBeCloseTo(endBox.x, 0)
  expect(startBox.y + startBox.height).toBeLessThanOrEqual(endBox.y + 1)
})

test('interleaves early morning and specific-time plans in time order', async ({ page }) => {
  await onboard(page, 'Buckets')

  const addSlotPlan = async (name: string, slot: RegExp) => {
    await page.getByLabel('Add a plan', { exact: true }).click()
    await page.getByLabel('What is it?').fill(name)
    await page.getByRole('button', { name: 'Part of day' }).click()
    await page.getByRole('button', { name: slot }).click()
    await page.getByRole('button', { name: 'Add plan', exact: true }).click()
    await expect(page.getByRole('button', { name: `View ${name}` })).toBeVisible()
  }

  await addSlotPlan('Red-eye', /^Early morning/)
  await addSlotPlan('Breakfast', /^Morning/)
  await addTimedPlan(page, '3am taxi', '03:00')

  await expect.poll(() => planNames(page)).toEqual(['Red-eye', '3am taxi', 'Breakfast'])
})

test('shows every trip that is active today on the dashboard', async ({ page }) => {
  await onboard(page, 'Traveler')

  await createTrip(page, 'Trip A', localDayKey(0), localDayKey(1))
  await createTrip(page, 'Trip B', localDayKey(0), localDayKey(2))

  await page.goto('/')
  await expect(page.getByRole('link', { name: /Trip A/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Trip B/ })).toBeVisible()
})

test('uses start, any-time, and end timing across multi-day plan instances', async ({ page }) => {
  await onboard(page, 'Long')
  await createTrip(page, 'Long trip', localDayKey(0), localDayKey(2))

  const openEditor = () =>
    page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()

  await openEditor()
  await page.getByLabel('What is it?').fill('Timed journey')
  await page.getByRole('button', { name: 'Multi-day' }).click()
  await page.locator('#activity-date').fill(localDayKey(0))
  await page.locator('#activity-end-date').fill(localDayKey(2))
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await page.getByLabel('Start time', { exact: true }).fill('12:30')
  await page.getByLabel('End time', { exact: true }).fill('17:30')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Timed journey' }).first()).toBeVisible()

  await openEditor()
  await page.getByLabel('What is it?').fill('Evening plan')
  await page.getByRole('button', { name: 'Multi-day' }).click()
  await page.locator('#activity-date').fill(localDayKey(0))
  await page.locator('#activity-end-date').fill(localDayKey(2))
  await page.getByRole('button', { name: 'Part of day' }).click()
  await page.getByRole('button', { name: /^Evening/ }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Evening plan' }).first()).toBeVisible()

  const daySection = (day: number) =>
    page.locator('section').filter({ has: page.getByText(`Day ${day}`, { exact: true }) })

  const day1 = daySection(1)
  await expect(day1.getByText('12:30 PM')).toBeVisible()
  await expect(day1.getByText('Evening', { exact: true })).toBeVisible()
  await expect(day1.getByText('Any time')).toHaveCount(0)

  const day2 = daySection(2)
  await expect(day2.getByText('Any time')).toHaveCount(2)

  const day3 = daySection(3)
  await expect(day3.getByText('5:30 PM')).toBeVisible()
  await expect(day3.getByText('Any time')).toHaveCount(1)
})

test('builds a trip, keeps its plans when deleted, and restores a backup', async ({ page }) => {
  await onboard(page)

  const start = localDayKey(2)
  const end = localDayKey(4)

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Test trip')
  await page.getByLabel('Destination').fill('Testville')
  await page.keyboard.press('Enter')
  await page.getByLabel('Destination').fill('Elsewhere')
  await page.keyboard.press('Enter')
  await page.locator('#trip-start').fill(start)
  await page.locator('#trip-end').fill(end)
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Test trip' })).toBeVisible()
  await expect(page.getByText('Testville · Elsewhere')).toBeVisible()

  await page.getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Trip plan')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()

  await page.getByRole('button', { name: 'Delete trip' }).click()
  await page.getByRole('button', { name: 'Delete trip, keep the plans' }).click()
  await expect(page).toHaveURL(/\/trips$/)

  await page.goto(`/calendar?date=${start}`)
  await expect(page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()

  await page.goto('/settings')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download backup/ }).click()
  const download = await downloadPromise
  const backupPath = test.info().outputPath('backup.json')
  await download.saveAs(backupPath)
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
  expect(backup.format).toBe('jaunt-backup')
  expect(backup.profiles).toHaveLength(1)
  expect(backup.activities.length).toBeGreaterThanOrEqual(1)

  await page.goto('/')
  await addLoosePlan(page, 'Erased by restore')
  await page.goto('/settings')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(backupPath)
  await page.getByRole('button', { name: 'Restore backup' }).click()
  await expect(page.getByText(/Backup restored/)).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'View Erased by restore' })).toHaveCount(0)
  await page.goto(`/calendar?date=${start}`)
  await expect(page.getByRole('button', { name: 'View Trip plan' })).toBeVisible()
})

test('builds a packing list, checks items off, and keeps it after reload', async ({ page }) => {
  await onboard(page, 'Packer')
  await createTrip(page, 'Packing trip', localDayKey(2), localDayKey(4))

  await page.getByRole('link', { name: 'Open packing list for Packing trip' }).click()
  await expect(page.getByRole('heading', { name: 'Packing', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Add essentials' }).click()
  await expect(page.getByRole('button', { name: 'Mark Passport or ID as packed' })).toBeVisible()

  await page.getByLabel('Packing item').fill('Camera')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Camera' })).toBeVisible()

  await page.getByRole('button', { name: 'Mark Camera as packed' }).click()
  await expect(page.getByRole('button', { name: 'Mark Camera as not packed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await page.reload()
  await expect(page.getByRole('button', { name: 'Mark Camera as not packed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await page.getByRole('button', { name: 'Back to trip' }).click()
  await expect(page.getByText('1 of 15 items packed')).toBeVisible()

  const packingUrl = `${page.url()}/packing`
  await page.getByRole('link', { name: 'More' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download backup/ }).click()
  const download = await downloadPromise
  const backupPath = test.info().outputPath('packing-backup.json')
  await download.saveAs(backupPath)
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
  expect(backup.packingItems).toHaveLength(15)

  await page.goto(packingUrl)
  await page.getByLabel('Packing item').fill('Erased item')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Erased item' })).toBeVisible()

  await page.goto('/settings')
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(backupPath)
  await page.getByRole('button', { name: 'Restore backup' }).click()
  await expect(page.getByText(/Backup restored/)).toBeVisible()

  await page.goto(packingUrl)
  await expect(page.getByRole('button', { name: 'Edit Erased item' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mark Camera as not packed' })).toBeVisible()
})

test('saves ideas, promotes one to a plan, and frees it when the plan is deleted', async ({ page }) => {
  await onboard(page, 'Dreamer')
  const start = localDayKey(2)
  const end = localDayKey(4)
  await createTrip(page, 'Ideas trip', start, end)

  await page.getByRole('link', { name: 'Open ideas for Ideas trip' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()

  await page.getByLabel('Idea').fill('Ramen alley')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Ramen alley' })).toBeVisible()

  await page.getByRole('button', { name: 'Shopping', exact: true }).click()
  await page.getByLabel('Idea').fill('Vintage market')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Vintage market' })).toBeVisible()

  // Promoting an idea opens the plan editor with its details already filled in.
  await page.getByRole('button', { name: 'Add Ramen alley to a day' }).click()
  await expect(page.getByLabel('What is it?')).toHaveValue('Ramen alley')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()

  await expect(page.getByRole('button', { name: 'Open plan Ramen alley' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Vintage market to a day' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Open plan Ramen alley' })).toBeVisible()

  // Deleting the plan sends the idea back to the pool.
  await page.getByRole('button', { name: 'Open plan Ramen alley' }).click()
  await page.getByRole('button', { name: 'Delete plan' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add Ramen alley to a day' })).toBeVisible()

  await page.getByRole('button', { name: 'Back to trip' }).click()
  await expect(page.getByText('2 to try')).toBeVisible()
  await expect(page.getByText('None of them have a day yet')).toBeVisible()

  await page.goto('/settings')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download backup/ }).click()
  const download = await downloadPromise
  const backupPath = test.info().outputPath('ideas-backup.json')
  await download.saveAs(backupPath)
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
  expect(backup.tripIdeas).toHaveLength(2)
})

test('returns plans to ideas and keeps their details', async ({ page }) => {
  await onboard(page, 'Returner')
  await createTrip(page, 'Return trip', localDayKey(2), localDayKey(4))

  await page.getByRole('button', { name: /^Add a plan on/ }).first().click()
  await page.getByLabel('What is it?').fill('Museum visit')
  await page.getByLabel('Notes').fill('Closed on Mondays.')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await page.getByRole('button', { name: 'View Museum visit' }).click()

  await page.getByRole('button', { name: 'Return to ideas' }).click()
  await expect(page.getByText('Return this plan to ideas?')).toBeVisible()
  await page.getByRole('button', { name: 'Move to ideas' }).click()
  await expect(page.getByText('Plan returned to ideas.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Museum visit' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Open ideas for Return trip' }).click()
  await expect(page.getByRole('button', { name: 'Edit Museum visit' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit Museum visit' }).click()
  await expect(page.getByLabel('Notes')).toHaveValue('Closed on Mondays.')
  await page.getByRole('button', { name: 'Cancel' }).click()

  // Promote the returned idea again, then convert the linked plan back once more.
  await page.getByRole('button', { name: 'Add Museum visit to a day' }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await page.getByRole('button', { name: 'Open plan Museum visit' }).click()
  await page.getByRole('button', { name: 'Return to ideas' }).click()
  await page.getByRole('button', { name: 'Move to ideas' }).click()
  await expect(page.getByRole('button', { name: 'Open plan Museum visit' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit Museum visit' })).toBeVisible()
})

test('edits an idea, hides planned ones, and finds ideas in search', async ({ page }) => {
  await onboard(page, 'Planner')
  await createTrip(page, 'Search trip', localDayKey(2), localDayKey(4))

  await page.getByRole('link', { name: 'Open ideas for Search trip' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await page.getByLabel('Idea').fill('Tacos')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.getByRole('button', { name: 'Edit Tacos' }).click()
  await page.getByLabel('What is it?').fill('Taco stand')
  await page.getByLabel('Address or place').fill('Centro')
  await page.getByRole('button', { name: 'Save idea' }).click()
  await expect(page.getByRole('button', { name: 'Edit Taco stand' })).toBeVisible()
  await expect(page.getByText('Centro')).toBeVisible()

  await page.getByRole('button', { name: 'Add Taco stand to a day' }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open plan Taco stand' })).toBeVisible()

  await page.getByRole('button', { name: 'Hide planned' }).click()
  await expect(page.getByRole('heading', { name: 'Every idea has a day.' })).toBeVisible()
  await page.getByRole('button', { name: 'Show planned ideas' }).click()
  await expect(page.getByRole('button', { name: 'Open plan Taco stand' })).toBeVisible()

  await page.goto('/search')
  await page.getByRole('searchbox').fill('Centro')
  await expect(page.getByRole('link', { name: 'Open idea Taco stand' })).toBeVisible()
})

test('selects located ideas on the map and adds them to a day', async ({ page }) => {
  await page.route('**/api/places**', async (route) => {
    const url = new URL(route.request().url())
    const query = (url.searchParams.get('q') ?? '').toLowerCase()
    const results = query.includes('ramen')
      ? [
          {
            id: 'node-ramen',
            name: 'Ramen Alley',
            address: 'Downtown, Kyoto, Japan',
            latitude: 35.0035,
            longitude: 135.764,
            kind: 'restaurant',
          },
        ]
      : query.includes('market')
        ? [
            {
              id: 'node-market',
              name: 'Nishiki Market',
              address: 'Nakagyo Ward, Kyoto, Japan',
              latitude: 35.005,
              longitude: 135.7655,
              kind: 'marketplace',
            },
          ]
        : []
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results }),
    })
  })

  await onboard(page, 'Areas')
  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Kyoto areas')
  await page.getByLabel('Destination').fill('Kyoto')
  await page.keyboard.press('Enter')
  await page.locator('#trip-start').fill(localDayKey(2))
  await page.locator('#trip-end').fill(localDayKey(4))
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Kyoto areas' })).toBeVisible()

  await page.getByRole('link', { name: 'Open ideas for Kyoto areas' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await page.getByLabel('Idea').fill('Ramen Alley')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Ramen Alley' }).click()
  await page.getByLabel('Address or place').fill('Ramen Alley')
  await page.getByRole('option', { name: /Ramen Alley/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()

  await page.getByRole('button', { name: 'Shopping', exact: true }).click()
  await page.getByLabel('Idea').fill('Nishiki Market')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Nishiki Market' }).click()
  await page.getByLabel('Address or place').fill('Nishiki Market')
  await page.getByRole('option', { name: /Nishiki Market/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()

  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())

  await page.getByRole('button', { name: 'By area' }).click()
  await expect(page.getByRole('region', { name: 'Map of unplanned ideas' })).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(2)

  await page.getByRole('button', { name: 'Add Ramen Alley to your selection' }).click()
  await page.getByRole('button', { name: 'Add Nishiki Market to your selection' }).click()
  await expect(page.getByText('2 ideas selected')).toBeVisible()
  await expect(page.getByText(/min walking/)).toBeVisible()

  await page.getByRole('button', { name: 'Add 2 ideas to a day' }).click()
  await expect(page.getByRole('heading', { name: 'Add selected to a day' })).toBeVisible()
  await expect(page.getByText('Best fit')).toBeVisible()
  await page.getByRole('button', { name: /^Add 2 plans to/ }).click()

  await expect(page.getByText(/2 ideas added to/)).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/Plans removed/)).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(2)

  await page.getByRole('button', { name: 'Select Ramen Alley on the map' }).click()
  await expect(page.getByText('1 idea selected')).toBeVisible()
  await page.getByRole('button', { name: 'Select Nishiki Market on the map' }).click()
  await page.getByRole('button', { name: 'Add 2 ideas to a day' }).click()
  await page.getByRole('button', { name: /^Add 2 plans to/ }).click()
  await expect(page.getByText(/2 ideas added to/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Every idea has a day.' })).toBeVisible()

  await page.getByRole('button', { name: 'Back to trip' }).click()
  await expect(page.getByRole('button', { name: 'View Ramen Alley' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Nishiki Market' })).toBeVisible()
})

test('maps every pinned plan and unplanned idea, with day filters', async ({ page }) => {
  await page.route('**/api/places**', async (route) => {
    const url = new URL(route.request().url())
    const query = (url.searchParams.get('q') ?? '').toLowerCase()
    const results = query.includes('ramen')
      ? [
          {
            id: 'node-ramen',
            name: 'Ramen Alley',
            address: 'Downtown, Kyoto, Japan',
            latitude: 35.0035,
            longitude: 135.764,
            kind: 'restaurant',
          },
        ]
      : query.includes('market')
        ? [
            {
              id: 'node-market',
              name: 'Nishiki Market',
              address: 'Nakagyo Ward, Kyoto, Japan',
              latitude: 35.005,
              longitude: 135.7655,
              kind: 'marketplace',
            },
          ]
        : []
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results }),
    })
  })
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())

  await onboard(page, 'Mapper')
  await createTrip(page, 'Map trip', localDayKey(0), localDayKey(2))

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Ramen Alley')
  await page.getByLabel('Address or place').fill('Ramen Alley')
  await page.getByRole('option', { name: /Ramen Alley/ }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Ramen Alley' })).toBeVisible()

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Loose stop')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Loose stop' })).toBeVisible()

  await page.getByRole('link', { name: 'Open ideas for Map trip' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await page.getByLabel('Idea', { exact: true }).fill('Nishiki Market')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Nishiki Market' }).click()
  await page.getByLabel('Address or place').fill('Nishiki Market')
  await page.getByRole('option', { name: /Nishiki Market/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()
  await page.getByRole('button', { name: 'Back to trip' }).click()

  await page.getByRole('link', { name: 'Open map for Map trip' }).click()
  await expect(page.getByRole('heading', { name: 'Map', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Map of trip places' })).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(2)
  await expect(page.getByText('1 idea to plan')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Manage ideas' })).toBeVisible()

  const leaflet = page.locator('.leaflet-container')
  await leaflet.scrollIntoViewIfNeeded()
  const mapBox = await leaflet.boundingBox()
  expect(mapBox).not.toBeNull()
  if (mapBox) {
    const pane = page.locator('.leaflet-map-pane')
    const before = await pane.evaluate((element) => element.style.transform)
    const client = await page.context().newCDPSession(page)
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => {
      await client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x ?? 0, y: y ?? 0 }],
      })
    }
    const startX = mapBox.x + mapBox.width - 60
    const startY = mapBox.y + 120
    await touch('touchStart', startX, startY)
    await page.waitForTimeout(100)
    await touch('touchMove', startX - 30, startY + 20)
    await page.waitForTimeout(100)
    await touch('touchMove', startX - 70, startY + 50)
    await page.waitForTimeout(100)
    await touch('touchEnd')
    await page.waitForTimeout(250)

    const panned = await pane.evaluate((element) => element.style.transform)
    expect(panned).not.toBe(before)

    await page.getByRole('button', { name: 'Fit all places on the map' }).click()
    await expect
      .poll(() => pane.evaluate((element) => element.style.transform))
      .not.toBe(panned)
  }

  await expect(page.getByRole('button', { name: 'Open plan Ramen Alley' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Select Nishiki Market for a day' })).toBeVisible()
  await expect(page.getByText('No pinned place')).toBeVisible()
  await expect(page.getByText('Loose stop')).toBeVisible()

  await page.getByRole('button', { name: 'Open plan Ramen Alley' }).click()
  await expect(page.getByRole('heading', { name: 'Ramen Alley' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /^Day 1/ }).click()
  await expect(
    page.getByRole('button', { name: 'Select Nishiki Market for a day' }),
  ).toHaveCSS('opacity', '0.28')
  await expect(page.getByRole('button', { name: 'Open plan Ramen Alley' })).toHaveCSS('opacity', '1')

  await page.getByRole('button', { name: 'All days' }).click()
  await expect(
    page.getByRole('button', { name: 'Select Nishiki Market for a day' }),
  ).toHaveCSS('opacity', '1')

  await page.getByRole('button', { name: /^Day 1/ }).click()
  await page.getByRole('button', { name: 'Select Nishiki Market for a day' }).click()
  await expect(page.getByText('1 idea selected')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Remove Nishiki Market from selection' }),
  ).toHaveCSS('opacity', '1')

  await page.getByRole('button', { name: 'Clear selected ideas' }).click()
  await expect(page.getByText('1 idea selected')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Select Nishiki Market for a day' }),
  ).toHaveCSS('opacity', '0.28')

  await page.getByRole('button', { name: 'Select Nishiki Market for a day' }).click()
  await page.getByRole('button', { name: 'Add to a day' }).click()
  await expect(page.getByRole('heading', { name: 'Add selected to a day' })).toBeVisible()
  await expect(
    page.getByRole('radio', { name: new RegExp(`^${localWeekday(0)}\\b`) }),
  ).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: /^Add 1 plan to/ }).click()

  await expect(page.getByText(/1 idea added to/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open plan Nishiki Market' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Select Nishiki Market for a day' })).toHaveCount(0)
  await expect(page.getByText('0 ideas to plan')).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(2)
  await expect(page.getByText('Loose stop')).toBeVisible()
})

test('pins plans from pasted coordinates and map links', async ({ page }) => {
  let placeSearches = 0
  await page.route('**/api/places**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/places/resolve') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://www.google.com/maps/place/Nishiki+Market/@35.005,135.7655,17z',
        }),
      })
      return
    }

    placeSearches += 1
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] }),
    })
  })

  const pasteInto = async (label: string, text: string) => {
    await page.getByLabel(label).evaluate((element, value) => {
      const data = new DataTransfer()
      data.setData('text/plain', value)
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, text)
  }

  await onboard(page, 'Paster')
  await createTrip(page, 'Paste trip', localDayKey(0), localDayKey(2))

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Coordinate plan')
  await pasteInto('Address or place', '35.0035, 135.764')
  await expect(page.getByLabel('Address or place')).toHaveValue('35.0035, 135.764')
  await expect(page.getByText('Pinned to the map')).toBeVisible()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Coordinate plan' })).toBeVisible()

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Link plan')
  await pasteInto(
    'Address or place',
    'https://www.google.com/maps/place/Nishiki+Market/@35.005,135.7655,17z',
  )
  await expect(page.getByLabel('Address or place')).toHaveValue('Nishiki Market')
  await expect(page.getByText('Pinned to the map')).toBeVisible()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Link plan' })).toBeVisible()

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Short link plan')
  await pasteInto('Address or place', 'https://maps.app.goo.gl/short-link')
  await expect(page.getByLabel('Address or place')).toHaveValue('Nishiki Market')
  await expect(page.getByText('Pinned to the map')).toBeVisible()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Short link plan' })).toBeVisible()

  await page.getByRole('link', { name: 'Open map for Paste trip' }).click()
  await expect(page.getByRole('heading', { name: 'Map', exact: true })).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(3)
  expect(placeSearches).toBe(0)
})

test('groups ideas on the map for a multi-city trip', async ({ page }) => {
  await page.route('**/api/places**', async (route) => {
    const url = new URL(route.request().url())
    const query = (url.searchParams.get('q') ?? '').toLowerCase()
    const results = query.includes('ramen')
      ? [
          {
            id: 'node-ramen',
            name: 'Ramen Alley',
            address: 'Downtown, Kyoto, Japan',
            latitude: 35.0035,
            longitude: 135.764,
            kind: 'restaurant',
          },
        ]
      : query.includes('market')
        ? [
            {
              id: 'node-market',
              name: 'Nishiki Market',
              address: 'Nakagyo Ward, Kyoto, Japan',
              latitude: 35.005,
              longitude: 135.7655,
              kind: 'marketplace',
            },
          ]
        : []
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results }),
    })
  })
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())

  await onboard(page, 'Multi')
  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Two cities')
  await page.getByLabel('Destination').fill('Kuala Lumpur')
  await page.keyboard.press('Enter')
  await page.getByLabel('Destination').fill('Langkawi')
  await page.keyboard.press('Enter')
  await page.locator('#trip-start').fill(localDayKey(2))
  await page.locator('#trip-end').fill(localDayKey(5))
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Two cities' })).toBeVisible()

  await page.getByRole('link', { name: 'Open ideas for Two cities' }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await page.getByLabel('Idea', { exact: true }).fill('Ramen Alley')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Ramen Alley' }).click()
  await page.getByLabel('Location').selectOption({ label: 'Kuala Lumpur' })
  await page.getByLabel('Address or place').fill('Ramen Alley')
  await page.getByRole('option', { name: /Ramen Alley/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()

  await page.getByRole('button', { name: 'Shopping', exact: true }).click()
  await page.getByLabel('Idea').fill('Nishiki Market')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Nishiki Market' }).click()
  await page.getByLabel('Location').selectOption({ label: 'Kuala Lumpur' })
  await page.getByLabel('Address or place').fill('Nishiki Market')
  await page.getByRole('option', { name: /Nishiki Market/ }).click()
  await page.getByRole('button', { name: 'Save idea' }).click()

  await page.getByRole('button', { name: 'By area' }).click()
  await expect(page.getByRole('region', { name: 'Map of unplanned ideas' })).toBeVisible()
  await expect(page.locator('.jaunt-map-marker')).toHaveCount(2)
  await page.getByRole('button', { name: 'Add Ramen Alley to your selection' }).click()
  await page.getByRole('button', { name: 'Add Nishiki Market to your selection' }).click()
  await page.getByRole('button', { name: 'Add 2 ideas to a day' }).click()

  await page.getByRole('button', { name: /^Add 2 plans to/ }).click()
  await expect(page.getByText(/2 ideas added to/)).toBeVisible()
  await page.getByRole('button', { name: 'Back to trip' }).click()
  await expect(page.getByText('Kuala Lumpur', { exact: true }).first()).toBeVisible()
})

test('opens PDF attachments in the in-app viewer', async ({ page, context }) => {
  await onboard(page, 'PDF')
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('PDF plan')
  await page.locator('input[type="file"]').setInputFiles(path.resolve('tests/fixtures/sample.pdf'))
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await page.getByRole('button', { name: 'View PDF plan' }).click()
  await page.getByRole('button', { name: 'Open sample.pdf' }).click()

  await expect(page.locator('canvas[aria-label="sample.pdf page 1"]')).toBeVisible()
  await expect(page.getByText('This PDF could not be displayed. You can download it instead.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close viewer' }).click()

  await expect
    .poll(async () => {
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      return page.evaluate(() => Boolean(navigator.serviceWorker.controller))
    })
    .toBe(true)

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'View PDF plan' }).click()
  await page.getByRole('button', { name: 'Open sample.pdf' }).click()
  await expect(page.locator('canvas[aria-label="sample.pdf page 1"]')).toBeVisible()
  await context.setOffline(false)
})

test('shows per-city weather, plan weather, and cached weather offline', async ({ page, context }) => {
  await page.route('**/api/geocode**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [] }) })
  })
  await page.route('**/api/places**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [] }) })
  })
  await page.route('**/api/weather**', async (route) => {
    const url = new URL(route.request().url())
    const name = url.searchParams.get('name') ?? 'Destination'
    const start = url.searchParams.get('start') ?? localDayKey(0)
    const days = [0, 1, 2].map((offset) => {
      const date = localDayKey(offset)
      const climate = offset === 2
      return {
        date,
        mode: climate ? 'climate' : 'forecast',
        available: true,
        weatherCode: climate ? 3 : offset === 1 ? 61 : 0,
        tempMax: name === 'Porto' ? 18 - offset : 22 - offset,
        tempMin: name === 'Porto' ? 11 - offset : 14 - offset,
        precipProbability: climate ? 40 : offset === 1 ? 60 : 10,
        precipSum: offset === 1 ? 2 : 0,
        windMax: 14,
        uvMax: climate ? null : 4,
        sunrise: climate ? null : `${date}T07:00`,
        sunset: climate ? null : `${date}T18:00`,
        rainYears: climate ? 2 : undefined,
        climateYears: climate ? 5 : undefined,
      }
    })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        name,
        country: 'Portugal',
        admin1: name === 'Porto' ? 'Porto District' : 'Lisbon District',
        latitude: name === 'Porto' ? 41.15 : 38.72,
        longitude: name === 'Porto' ? -8.61 : -9.14,
        timezone: 'Europe/Lisbon',
        days,
        hourly: [
          {
            time: `${start}T18:00`,
            temp: name === 'Porto' ? 16 : 20,
            weatherCode: 0,
            precipProbability: 5,
            windSpeed: 10,
            isDay: true,
          },
          {
            time: `${start}T19:00`,
            temp: name === 'Porto' ? 15 : 19,
            weatherCode: 0,
            precipProbability: 5,
            windSpeed: 9,
            isDay: true,
          },
        ],
        current: {
          time: `${start}T18:00`,
          temp: name === 'Porto' ? 17 : 21,
          feelsLike: name === 'Porto' ? 16 : 20,
          weatherCode: name === 'Porto' ? 3 : 0,
          windSpeed: 10,
          isDay: true,
        },
        fetchedAt: Date.now(),
        attribution: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
      }),
    })
  })

  await onboard(page, 'Weather')
  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Weather trip')
  const destination = page.getByLabel('Destination')
  await destination.fill('Lisbon')
  await page.keyboard.press('Enter')
  await destination.fill('Porto')
  await page.keyboard.press('Enter')
  await page.locator('#trip-start').fill(localDayKey(0))
  await page.locator('#trip-end').fill(localDayKey(2))
  await page.getByRole('button', { name: 'Create trip' }).click()

  await expect(page.getByRole('heading', { name: 'Weather trip' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open weather details for Lisbon' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open weather details for Porto' })).toBeVisible()
  await expect(page.getByText('Trip average').first()).toBeVisible()
  await expect(page.getByText('Rain likely on 2 of 3 days').first()).toBeVisible()

  await page.getByRole('button', { name: 'Open weather details for Lisbon' }).click()
  await expect(page.getByRole('heading', { name: 'Weather in Lisbon' })).toBeVisible()
  await expect(page.getByText('Next few hours')).toBeVisible()
  await expect(page.getByText('Typical', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).last().click()

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Sunset walk')
  await page.getByLabel('Location', { exact: true }).selectOption({ label: 'Lisbon' })
  await page.getByLabel('Address or place').fill('Miradouro')
  await expect(
    page.getByText('No places found. Keep the text as an address, or paste coordinates or a map link.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await page.getByLabel('Start time', { exact: true }).fill('18:30')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await page.getByRole('button', { name: 'View Sunset walk' }).click()
  await expect(page.getByText(/Forecast · Lisbon/)).toBeVisible()

  await page.getByRole('button', { name: 'Close', exact: true }).last().click()
  const dayWeather = page.getByRole('group', { name: /Weather for/ }).first()
  await expect(dayWeather.getByText('Lisbon')).toBeVisible()
  await expect(dayWeather.getByText('Porto')).toHaveCount(0)

  await page.locator('main').getByRole('button', { name: 'Add a plan', exact: true }).first().click()
  await page.getByLabel('What is it?').fill('Unlocated plan')
  await page.getByLabel('Date', { exact: true }).fill(localDayKey(1))
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(
    page.getByText("Add a location to this day's plans to see the weather."),
  ).toBeVisible()

  await page.goto(`/calendar?date=${localDayKey(0)}`)
  await expect(page.getByText(/72° \/ 57°/)).toBeVisible()

  await page.getByRole('link', { name: 'Today', exact: true }).click()
  await expect(page.getByText(/Lisbon \d+°/)).toBeVisible()
  await expect(page.getByText(/Porto \d+°/)).toBeVisible()

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('link', { name: /Weather trip/ }).click()
  await page.getByRole('link', { name: 'Open packing list for Weather trip' }).click()
  await expect(page.getByText('Weather suggests')).toBeVisible()
  await page.getByRole('button', { name: 'Umbrella', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Umbrella' })).toBeVisible()
  await page.getByRole('link', { name: 'Today', exact: true }).click()
  await expect(page.getByText(/Lisbon \d+°/)).toBeVisible()

  await expect
    .poll(async () => {
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      return page.evaluate(() => Boolean(navigator.serviceWorker.controller))
    })
    .toBe(true)

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/Lisbon \d+°/)).toBeVisible()
  await context.setOffline(false)
})

test('adds another local profile and switches between them', async ({ page }) => {
  await onboard(page, 'Mo')
  await addLoosePlan(page, 'Mo plan')

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Your name').fill('Sam')
  await page.getByRole('button', { name: 'Add profile' }).click()
  await expect(page.getByText('New profile ready.')).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Good .*Sam/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View Mo plan' })).toHaveCount(0)

  await page.goto('/settings')
  await page.getByRole('button', { name: /Mo\s+Tap to switch/ }).click()
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'View Mo plan' })).toBeVisible()
})


test('supports empty times, multi-day day-part plans, and light mode', async ({ page }) => {
  await onboard(page, 'Sunny')

  // Saving with no specific time should be allowed.
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('No-time plan')
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View No-time plan' })).toBeVisible()

  // A plan spanning multiple days with a day-part instead of a clock time.
  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('Away weekend')
  await page.getByRole('button', { name: 'Multi-day' }).click()
  await page.locator('#activity-end-date').fill(localDayKey(1))
  await page.getByRole('button', { name: 'Part of day' }).click()
  await page.getByRole('button', { name: 'Evening' }).click()
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Away weekend' })).toBeVisible()

  await page.getByRole('button', { name: 'View Away weekend' }).click()
  await expect(page.getByText('Evening').first()).toBeVisible()
  await expect(page.getByText(/Day 1 of 2/)).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('link', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Light' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Today' }).click()
  await expect(page.getByRole('button', { name: 'View Away weekend' })).toBeVisible()
})

test('searches trips, plans, places, confirmations, and notes', async ({ page }) => {
  await onboard(page, 'Searcher')

  await page.getByLabel('Add a plan', { exact: true }).click()
  await page.getByLabel('What is it?').fill('Tea ceremony')
  await page.getByLabel('Address or place').fill('Gion')
  await page.getByLabel('Confirmation number').fill('ABC123')
  await page.getByLabel('Notes').fill('Window seat with a garden view')
  await page.getByRole('button', { name: 'Add plan', exact: true }).click()
  await expect(page.getByRole('button', { name: 'View Tea ceremony' })).toBeVisible()

  await page.getByRole('link', { name: 'Trips' }).click()
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Trip name').fill('Kyoto escape')
  await page.getByLabel('Destination').fill('Kyoto')
  await page.keyboard.press('Enter')
  await page.locator('#trip-start').fill(localDayKey(2))
  await page.locator('#trip-end').fill(localDayKey(4))
  await page.getByRole('button', { name: 'Create trip' }).click()
  await expect(page.getByRole('heading', { name: 'Kyoto escape' })).toBeVisible()

  await page.getByRole('link', { name: 'Open packing list for Kyoto escape' }).click()
  await page.getByRole('button', { name: 'Electronics', exact: true }).click()
  await page.getByLabel('Packing item').fill('Pocket wifi')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit Pocket wifi' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to trip' }).click()

  await page.getByRole('link', { name: 'Search everything' }).click()
  const searchbox = page.getByRole('searchbox')
  await expect(searchbox).toBeVisible()

  await searchbox.fill('Kyoto')
  await expect(page.getByRole('link', { name: 'Open trip Kyoto escape' })).toBeVisible()

  await searchbox.fill('Pocket wifi')
  await expect(page.getByRole('link', { name: 'Open packing item Pocket wifi' })).toBeVisible()

  await searchbox.fill('Gion')
  await expect(page.getByRole('button', { name: 'Open plan Tea ceremony' })).toBeVisible()
  await page.getByRole('button', { name: 'Open plan Tea ceremony' }).click()
  await expect(page.getByRole('heading', { name: 'Tea ceremony' })).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  await searchbox.fill('ABC123')
  await expect(page.getByRole('button', { name: 'Open plan Tea ceremony' })).toBeVisible()
  await expect(page.getByText('Confirmation ABC123')).toBeVisible()

  await searchbox.fill('garden')
  await expect(page.getByRole('button', { name: 'Open plan Tea ceremony' })).toBeVisible()
  await expect(page.getByText('Window seat with a garden view')).toBeVisible()

  await searchbox.fill('nothing-like-this')
  await expect(page.getByText('Nothing matched.')).toBeVisible()
})
