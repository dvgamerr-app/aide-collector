import { launchBrowser } from '../../../browser'
import { mapSfContent, SF_ORIGIN } from './sf-map'

const API = 'https://onl.sfcinema.com/ticket/data/content'
const CLEARANCE_MS = 20000
const NAVIGATION_MS = 45000

// Cloudflare serves its interactive challenge page instead of the site until the browser is cleared.
const CHALLENGE_TITLE = /just a moment|attention required|ผู้เยี่ยมชม/i

export class CinemaChallengeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CinemaChallengeError'
  }
}

/** sfcinema.com and its JSON API sit behind Cloudflare; a stealth browser clears it, then the API is read in-page. */
const readContent = (page, locale) =>
  page.evaluate(
    async ({ locale: lang, url }) => {
      const response = await fetch(`${url}?locale=${lang}&type=all&is_short=false&channel=WEB`)
      return { body: response.ok ? await response.json() : null, status: response.status }
    },
    { locale, url: API },
  )

const waitForClearance = async (page) => {
  const deadline = Date.now() + CLEARANCE_MS
  while (CHALLENGE_TITLE.test(await page.title())) {
    if (Date.now() > deadline) throw new CinemaChallengeError('sf listing blocked: Cloudflare challenge not cleared')
    await page.waitForTimeout(1000)
  }
}

export const collectSf = async () => {
  const browser = await launchBrowser(NAVIGATION_MS)
  try {
    const context = await browser.newContext({ locale: 'th-TH', timezoneId: 'Asia/Bangkok' })
    const page = await context.newPage()
    page.setDefaultTimeout(NAVIGATION_MS)

    const response = await page.goto(`${SF_ORIGIN}/`, { waitUntil: 'domcontentloaded' })
    await waitForClearance(page)
    if (response && response.status() >= 400 && response.status() !== 403) throw new Error(`sf home failed: HTTP ${response.status()}`)

    const [english, thai] = await Promise.all([readContent(page, 'en'), readContent(page, 'th')])
    for (const result of [english, thai]) {
      if (result.status === 403) throw new CinemaChallengeError('sf listing blocked: HTTP 403')
      if (!result.body) throw new Error(`sf content failed: HTTP ${result.status}`)
    }

    return mapSfContent(english.body, thai.body)
  } finally {
    await browser.close().catch(() => {})
  }
}
