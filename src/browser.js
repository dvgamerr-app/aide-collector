import { chromium } from 'playwright-core'

/** Apostate persona flags; stock Chrome/Chromium ignores them, so a plain CHROME_PATH still works. */
export const fingerprintArgs = () => [
  `--fingerprint=${Bun.env.BROWSER_FINGERPRINT || 'aide-collector'}`,
  `--fingerprint-platform=${Bun.env.BROWSER_PLATFORM || 'windows'}`,
]

const executablePath = () =>
  Bun.env.CHROME_PATH ||
  (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/local/bin/apostate-chrome')

/** Shared launcher for collectors that need a real browser (ONT session, SF Cinema Cloudflare clearance). */
export const launchBrowser = (timeout) =>
  chromium.launch({
    // /dev/shm is tiny in a container, which makes Chromium hang instead of failing; the crash reporter is a
    // helper process nobody reads and the one that shows up as a zombie.
    args: ['--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-breakpad', ...fingerprintArgs()],
    executablePath: executablePath(),
    handleSIGINT: false,
    handleSIGTERM: false,
    headless: true,
    timeout,
  })
