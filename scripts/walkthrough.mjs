// Clicks through the demo build: sign up → TOTP enrol → recovery codes → shell → settings,
// on a Mac-sized and an iPhone-sized window. Usage: node scripts/walkthrough.mjs <url> <outdir> [scale]
import { createRequire } from 'node:module'
import { TOTP, Secret } from 'otpauth'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const [url = 'http://localhost:5199', out = '.', scale = '1'] = process.argv.slice(2)

const browser = await chromium.launch()
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png`, fullPage: false })

async function signUpAndEnrol(page, prefix) {
  await page.goto(url)
  await page.getByRole('button', { name: 'Create account', exact: true }).first().click()
  await page.getByLabel('Email').fill('paul@example.org')
  await page.getByLabel('Password').fill('correct horse 42 battery')
  await shot(page, `${prefix}-1-signup`)
  await page.locator('form').getByRole('button', { name: 'Create account' }).click()
  const secret = (await page.getByTestId('totp-secret').textContent()).trim()
  await page.waitForTimeout(300)
  await shot(page, `${prefix}-2-enrol`)
  const code = new TOTP({ secret: Secret.fromBase32(secret) }).generate()
  await page.getByLabel('6-digit code').fill(code)
  await page.getByRole('button', { name: 'Verify and turn on' }).click()
  await page.getByText('Save these codes').waitFor()
  await shot(page, `${prefix}-3-codes`)
  await page.getByLabel('I have saved').check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForTimeout(500)
  await shot(page, `${prefix}-4-today`)
  return secret
}

const mac = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: Number(scale) })
const pm = await mac.newPage()
const errors = []
pm.on('pageerror', (e) => errors.push(e.message))
const secret = await signUpAndEnrol(pm, 'mac')
await pm.getByRole('link', { name: /Storage & security/ }).click()
await pm.waitForTimeout(300)
await shot(pm, 'mac-5-settings')
// sign out and back in: challenge screen
await pm.getByRole('button', { name: 'Sign out' }).click()
await pm.getByLabel('Email').fill('paul@example.org')
await pm.getByLabel('Password').fill('correct horse 42 battery')
await pm.locator('form').getByRole('button', { name: 'Sign in' }).click()
await pm.getByText('Enter your code').waitFor()
await shot(pm, 'mac-6-challenge')
await new Promise((r) => setTimeout(r, 31000)) // next TOTP step (codes are single-use)
await pm.getByLabel('6-digit code').fill(new TOTP({ secret: Secret.fromBase32(secret) }).generate())
await pm.getByRole('button', { name: 'Verify', exact: true }).click()
await pm.getByText('Storage & security').first().waitFor()

const phone = await browser.newContext({ ...devices['iPhone 13'] })
const pp = await phone.newPage()
pp.on('pageerror', (e) => errors.push(e.message))
await signUpAndEnrol(pp, 'phone')
await pp.getByRole('button', { name: 'More' }).click()
await pp.waitForTimeout(300)
await shot(pp, 'phone-5-settings')
console.log('page errors:', errors)
await browser.close()
