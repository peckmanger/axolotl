// Renders the Gill line icon (signal on black) to PNG sizes with the preinstalled Playwright.
// Usage: node scripts/icon.mjs
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { writeFileSync } from 'node:fs'

const mark = (fg, eye) => `
 <g fill="none" stroke="${fg}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round">
 <path d="M31 52 C31 37 69 37 69 52 C69 63 60 69 50 69 C40 69 31 63 31 52 Z"/><path d="M44 59 Q50 63 56 59"/>
 <path d="M32 45 L19 34"/><path d="M31 51 L15 50"/><path d="M33 57 L19 65"/><path d="M68 45 L81 34"/><path d="M69 51 L85 50"/><path d="M67 57 L81 65"/></g>
 <g fill="${fg}"><circle cx="18" cy="33" r="3.2"/><circle cx="14" cy="50" r="3.2"/><circle cx="18" cy="66" r="3.2"/><circle cx="82" cy="33" r="3.2"/><circle cx="86" cy="50" r="3.2"/><circle cx="82" cy="66" r="3.2"/></g>
 <g fill="${eye}"><circle cx="41" cy="51" r="3"/><circle cx="59" cy="51" r="3"/></g>`

const svg = (rx, scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${rx}" fill="#0B0B0B"/>` +
  `<g transform="translate(50 50) scale(${scale}) translate(-50 -50)">${mark('#FF5000', '#FF5000')}</g></svg>`

writeFileSync('public/favicon.svg', svg(22))
writeFileSync('src/shell/mark.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${mark('currentColor', '#FF5000')}</svg>`)

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, s] of [['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-maskable-512', 512, 0.78], ['apple-touch-icon', 180, 1]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(0, s)}`)
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: false })
}
await browser.close()
