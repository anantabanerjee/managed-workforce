import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { quickbooksToken } from '../src/sources/intuit-auth.ts'
import { financeInputs } from '../src/sources/finance.ts'
import { review } from '../src/work.ts'
import { openStore } from '../src/store.ts'

test('approval expires on deposit, stays blocked until books close, no writes', async (t) => {
  const db = openStore(':memory:')
  t.after(() => db.close())
  const env = {
    QBO_REALM_ID: '123',
    QBO_ACCESS_TOKEN: 'books',
    BREX_ACCOUNT_ID: 'cash',
    BREX_TOKEN: 'bank',
  }
  let paid = false,
    closed = false
  const mock: typeof fetch = async (url, init) => {
    const u = new URL(String(url))
    assert.equal(init?.method, 'GET')
    const h = new Headers(init.headers)
    if (u.host === 'quickbooks.api.intuit.com') {
      assert.equal(h.get('authorization'), 'Bearer books')
      return Response.json({
        QueryResponse: {
          Invoice: [
            {
              Id: '42',
              DocNumber: 'A42',
              CustomerRef: { name: 'Avery' },
              TxnDate: '2025-01-01',
              DueDate: '2025-01-15',
              Balance: closed ? 0 : 50.25,
              TotalAmt: 50.25,
              CurrencyRef: { value: 'USD' },
            },
          ],
        },
      })
    }
    assert.equal(u.host, 'api.brex.com')
    assert.equal(h.get('authorization'), 'Bearer bank')
    return Response.json({
      items: paid
        ? [
            {
              id: 'dep1',
              posted_at_date: '2025-01-17',
              description: 'Avery A42',
              amount: { amount: 5025, currency: 'USD' },
            },
          ]
        : [],
    })
  }
  const now = Date.parse('2025-02-01T17:00:00Z')
  async function sync() {
    const data = {
      captured: new Date(now).toISOString(),
      complete: true,
      orders: [],
      shipments: [],
      ...(await financeInputs(env, mock)),
    }
    db.sync(review(data, db.team.get(), now), now)
    return db.list()[0]
  }
  const original = await sync()
  assert.match(original.draft, /A42/)
  assert.equal(db.decide({ ...original, action: 'approve' }, now), true)
  paid = true
  const held = await sync()
  assert.equal(held.status, 'needs_review')
  assert.equal(held.draft, '')
  assert.equal(db.decide({ ...original, action: 'approve' }, now), false)
  assert.equal(db.decide({ ...held, action: 'approve', draft: 'override' }, now), false)
  closed = true
  assert.equal((await sync()).status, 'completed')
})
test('a failed renewal preserves the original token and a successful rotation survives restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'renew-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const path = join(dir, 'refresh')
  writeFileSync(path, 'old', { mode: 0o600 })
  const env = { QBO_CLIENT_ID: 'app', QBO_CLIENT_SECRET: 'client', QBO_REFRESH_TOKEN_FILE: path }
  await assert.rejects(quickbooksToken(env, async () => Response.json({}, { status: 401 })))
  assert.equal(readFileSync(path, 'utf8'), 'old')
  const access = await quickbooksToken(env, async (url, init) => {
    assert.equal(String(url), 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer')
    assert.equal(init?.redirect, 'error')
    assert.equal(new URLSearchParams(String(init?.body)).get('refresh_token'), 'old')
    return Response.json({ access_token: 'access', refresh_token: 'new', expires_in: 3600 })
  })
  assert.equal(access, 'access')
  assert.equal(readFileSync(path, 'utf8'), 'new')
  assert.equal(statSync(path).mode & 0o777, 0o600)
})
