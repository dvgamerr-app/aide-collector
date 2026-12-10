import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { chromium } from 'playwright-core'

import { OntSession, validHosts } from './client'

const originalTimeout = Bun.env.ONT_REQUEST_TIMEOUT

beforeEach(() => {
  Bun.env.ONT_REQUEST_TIMEOUT = '1'
})

afterEach(() => {
  if (originalTimeout === undefined) delete Bun.env.ONT_REQUEST_TIMEOUT
  else Bun.env.ONT_REQUEST_TIMEOUT = originalTimeout
})

describe('OntSession.close', () => {
  test('gives up on a browser that never closes and still clears the session', async () => {
    const session = new OntSession()
    session.browser = { close: () => new Promise(() => {}) }
    session.page = {}
    const started = performance.now()
    await session.close()
    expect(performance.now() - started).toBeLessThan(2500)
    expect(session.browser).toBeNull()
    expect(session.page).toBeNull()
  })

  test('does not throw when closing fails, so the original ONT error is kept', async () => {
    const session = new OntSession()
    session.browser = {
      close: async () => {
        throw new Error('browser already gone')
      },
    }
    await expect(session.close()).resolves.toBeUndefined()
    expect(session.browser).toBeNull()
  })

  test('is a no-op without a browser', async () => {
    await expect(new OntSession().close()).resolves.toBeUndefined()
  })
})

describe('OntSession.open', () => {
  test('launches Chromium without the crash reporter or Breakpad helper', async () => {
    const originalPass = Bun.env.ONT_PASS
    Bun.env.ONT_PASS = 'test'
    // Stop right after launch; only the launch options matter here.
    const launch = spyOn(chromium, 'launch').mockRejectedValue(new Error('launch stubbed'))
    try {
      await expect(new OntSession().open()).rejects.toThrow('launch stubbed')
      expect(launch).toHaveBeenCalledTimes(1)
      expect(launch.mock.calls[0][0].args).toEqual(
        expect.arrayContaining([
          '--disable-crash-reporter',
          '--disable-breakpad',
          '--fingerprint=aide-collector',
          '--fingerprint-platform=windows',
        ]),
      )
    } finally {
      launch.mockRestore()
      if (originalPass === undefined) delete Bun.env.ONT_PASS
      else Bun.env.ONT_PASS = originalPass
    }
  })
})

describe('OntSession.read session age', () => {
  const hosts = [{ Active: '1', MACAddress: 'aa:bb:cc:dd:ee:01' }]
  const fresh = () => {
    const session = new OntSession()
    session.openedAt = performance.now()
    session.page = { evaluate: async () => ({ data: hosts }) }
    return session
  }

  test('reuses a session younger than the maximum age', async () => {
    const session = fresh()
    const page = session.page
    await expect(session.read()).resolves.toHaveLength(1)
    expect(session.page).toBe(page)
  })

  test('closes a session older than the maximum age and logs in again before reading', async () => {
    const session = fresh()
    session.openedAt = performance.now() - 241000
    const calls = []
    session.close = async () => {
      calls.push('close')
      session.page = null
    }
    session.open = async () => {
      calls.push('open')
      session.openedAt = performance.now()
      session.page = { evaluate: async () => ({ data: hosts }) }
    }
    await expect(session.read()).resolves.toHaveLength(1)
    expect(calls).toEqual(['close', 'open'])
  })
})

describe('OntSession.read diagnostics', () => {
  test('logs response metadata without credentials, payload values or URL query and closes the failed session', async () => {
    const warnings = []
    const session = new OntSession()
    const now = spyOn(performance, 'now').mockReturnValue(500000)
    // The simulated session is 499s old; keep it reusable so only the response handling is under test.
    Bun.env.ONT_SESSION_MAX_AGE = '86400'
    session.openedAt = 1000
    session.page = {
      evaluate: async () => {
        session.responseStatus = 200
        return { code: 401, data: null, message: 'secret message', password: 'secret password', sessionToken: 'secret token' }
      },
      url: () => 'http://admin:secret@10.203.1.1/login_ais.html?token=secret#secret',
    }
    let closed = false
    session.browser = {
      close: async () => {
        closed = true
      },
    }
    try {
      await expect(session.read({ warn: (details) => warnings.push(details) })).rejects.toThrow('data is null')
      expect(warnings).toEqual([
        {
          data_type: 'null',
          http_status: 200,
          page_url: 'http://10.203.1.1/login_ais.html',
          response_code: 401,
          response_keys: ['code', 'data', 'message'],
          response_type: 'object',
          session_age_ms: 499000,
        },
      ])
      expect(JSON.stringify(warnings)).not.toContain('secret')
      expect(closed).toBe(true)
      expect(session.page).toBeNull()
      expect(session.openedAt).toBeNull()
    } finally {
      delete Bun.env.ONT_SESSION_MAX_AGE
      now.mockRestore()
    }
  })

  test.each([undefined, 'secret response', { code: 'secret code', data: 'secret hosts' }])(
    'rejects malformed results without logging their raw values (%j)',
    async (result) => {
      const warnings = []
      const session = new OntSession()
      session.responseStatus = 401
      session.page = { evaluate: async () => result, url: () => 'http://10.203.1.1/main.html' }
      await expect(session.read({ warn: (details) => warnings.push(details) })).rejects.toThrow('Invalid ONT host response')
      expect(warnings).toHaveLength(1)
      expect(warnings[0].http_status).toBeNull()
      expect(warnings[0].session_age_ms).toBeNull()
      expect(warnings[0].response_code).toBeUndefined()
      expect(JSON.stringify(warnings)).not.toContain('secret')
    },
  )

  test('keeps a valid empty snapshot and session without a diagnostic warning', async () => {
    const session = new OntSession()
    const warn = () => {
      throw new Error('unexpected diagnostic')
    }
    const page = { evaluate: async () => ({ data: [] }) }
    session.page = page
    expect(await session.read({ warn })).toEqual([])
    expect(session.page).toBe(page)
  })
})

describe('validHosts', () => {
  test('keeps well-formed hosts, drops the rest and dedupes by MAC address', () => {
    const warnings = []
    const logger = { warn: (details) => warnings.push(details) }
    const hosts = validHosts(
      [
        { Active: '1', MACAddress: 'aa:bb:cc:dd:ee:01' },
        { Active: 1, MACAddress: 'AA:BB:CC:DD:EE:01' },
        { Active: '0', MACAddress: 'aa:bb:cc:dd:ee:02' },
        { Active: '1', MACAddress: 'aabbccddee03' },
        { Active: 'x', MACAddress: 'aa:bb:cc:dd:ee:04' },
        null,
      ],
      logger,
    )
    expect(hosts.map((host) => host.MACAddress)).toEqual(['AA:BB:CC:DD:EE:01', 'aa:bb:cc:dd:ee:02'])
    expect(warnings[0].rejected.map((row) => row.reason)).toEqual(['bad MACAddress', 'bad Active', 'not an object'])
  })

  test('fails when every host is rejected', () => {
    expect(() => validHosts([{ Active: '1', MACAddress: 'nope' }])).toThrow('all 1 hosts rejected')
  })
})
