// Photographs sword.svg with a real browser and saves src/assets/sword.webp, the picture the page shows.
// Baking it means every browser shows the same sword, and a phone doesn't have to work out thousands of pen strokes.
// Needs playwright-core and ImageMagick ("magick"). Set CHROME to a Chromium program if Playwright has none of its own.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname, temp = mkdtempSync(path.join(tmpdir(), 'sword-')), out = path.join(here, '../src/assets')
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined })
const page = await browser.newPage({ viewport: { width: 1500, height: 222 } })
await page.setContent('<style>body{margin:0}svg{display:block}</style>' + readFileSync(path.join(here, 'sword.svg'), 'utf8'))
await page.screenshot({ path: path.join(temp, 'sword.png'), omitBackground: true })
await browser.close()
mkdirSync(out, { recursive: true })
execFileSync('magick', [path.join(temp, 'sword.png'), '-quality', '86', path.join(out, 'sword.webp')])
rmSync(temp, { recursive: true })
