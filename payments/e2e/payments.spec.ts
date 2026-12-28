/// <reference lib="dom" />
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const compose = (...args: string[]) => execFileSync('docker', ['compose', ...args], { stdio: 'ignore' })

async function pay(page: Page, amount: string) {
  await page.getByLabel('Amount (€)').fill(amount)
  await page.getByRole('button', { name: 'Pay', exact: true }).click()
}
const lastPayment = (page: Page) => page.getByRole('listitem').first()

test('a payment is decided by the ledger, and its trail shows each step', async ({ page }) => {
  await page.goto('/')
  await pay(page, '0.01')
  await expect(page.getByRole('status')).toHaveText('€0.01 requested.')
  await expect(lastPayment(page)).toContainText('€0.01')
  await expect(lastPayment(page)).toContainText('Completed', { timeout: 20_000 })
  await expect(page.getByText('The ledger adds up to zero')).toBeVisible()

  await lastPayment(page).getByRole('link').click()
  await expect(page.getByText('after the request')).toHaveCount(4)
})

test('refuses a payment above the balance, and an amount that is not valid', async ({ page }) => {
  await page.goto('/')
  await pay(page, '10000')
  await expect(lastPayment(page)).toContainText('Refused: not enough money', { timeout: 20_000 })

  await pay(page, '1.005')
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Enter an amount')
})

test('accepts payments while the ledger is down, and decides them when it is back', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  compose('stop', 'ledger')
  try {
    await expect(page.getByText('The ledger is down')).toBeVisible()
    await pay(page, '0.02')
    await expect(lastPayment(page)).toContainText('€0.02')
    await expect(lastPayment(page)).toContainText('Waiting')
  } finally {
    compose('start', 'ledger')
  }
  await expect(lastPayment(page)).toContainText('Completed', { timeout: 30_000 })
})

test('the API accepts a retry and refuses a key used for something else', async ({ request }) => {
  const send = (key: string, amount_cents: number) =>
    request.post('/api/payments', { headers: { 'Idempotency-Key': key }, data: { from: 'ana', to: 'bruno', amount_cents } })
  const key = randomUUID()
  const first = await send(key, 1)
  const again = await send(key, 1)

  expect([first.status(), again.status()]).toEqual([202, 200])
  expect((await again.json()).id).toBe((await first.json()).id)
  expect((await send(key, 2)).status()).toBe(409)
  expect((await send('no-uuid', 1)).status()).toBe(400)
  expect((await send(randomUUID(), -1)).status()).toBe(422)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`is accessible and fits a small phone, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 320, height: 640 })
    const check = async (title: string) => {
      // Next.js sends the title after the content.
      await expect(page).toHaveTitle(title)
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    }
    await page.goto('/')
    await check('Payment Trail')
    await lastPayment(page).getByRole('link').click()
    await check('Payment · Payment Trail')
  })
}
