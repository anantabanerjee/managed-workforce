import test from 'node:test'
import assert from 'node:assert/strict'
import { live } from '../src/sources/live.ts'
import { review } from '../src/work.ts'
import { openStore } from '../src/store.ts'

const env = {
  KENTRO_CHANNEL_ID: '1234567890abcdef12345678',
  KENTRO_KEY: 'key',
  KENTRO_SECRET: 'secret',
  FAIRE_ACCESS_TOKEN: 'faire',
  FAIRE_APP_CREDENTIALS: 'app',
  GOOGLE_ACCESS_TOKEN: 'google',
  SAMPLE_SHEET_ID: 'samples',
  GMAIL_LABEL_ID: 'Label_42',
  INVENTORY_SHEET: '1',
}
test('four providers feed one review list and retire decisions on verified changes', async (t) => {
  const db = openStore(':memory:')
  t.after(() => db.close())
  let arrived = false
  const mock: typeof fetch = async (url, init) => {
    const u = new URL(String(url)),
      headers = new Headers(init?.headers)
    assert.equal(init?.method, 'GET')
    if (u.host === 'www.faire.com') {
      assert.equal(headers.get('x-faire-oauth-access-token'), 'faire')
      return Response.json({
        orders: [
          {
            id: 'bo_42',
            address: { company_name: 'Retailer' },
            state: 'PROCESSING',
            expected_ship_date: '2025-01-01T00:00:00Z',
            items: [{ sku: 'A', quantity: 2, price: { amount_minor: 200 } }],
          },
        ],
      })
    }
    if (u.host === 'apis.kentro.live') {
      assert.equal(headers.get('kentro-secret'), 'secret')
      if (u.pathname.includes('/orders/'))
        return Response.json({
          data: {
            id: env.KENTRO_CHANNEL_ID,
            externalId: 'bo_42',
            channelId: env.KENTRO_CHANNEL_ID,
          },
        })
      return Response.json({
        data: [1, 2].map((n) => ({
          id: 'shipment' + n,
          status: 'shipped',
          orderId: env.KENTRO_CHANNEL_ID,
          trackingNumber: arrived ? 'T' + n : null,
          items: [{ sku: 'A', quantity: 1 }],
        })),
        limit: 50,
        nextCursor: null,
      })
    }
    assert.equal(headers.get('Authorization'), 'Bearer google')
    if (u.host === 'sheets.googleapis.com')
      return Response.json({
        values: u.pathname.includes('Inventory')
          ? [['A', arrived ? '4' : '1', '10', new Date().toISOString()]]
          : [
              ['1', 'Avery', 'avery@example.com', '2024-01-01', 'FALSE', 'FALSE', 'A', '2'],
              ['2', 'Sam', 'sam@example.com', '', 'FALSE', 'TRUE', 'A', '4'],
            ],
      })
    assert.equal(u.host, 'gmail.googleapis.com')
    return Response.json(
      u.pathname.endsWith('/messages')
        ? { messages: arrived ? [{ id: 'm1' }] : [] }
        : {
            labelIds: ['Label_42'],
            internalDate: String(Date.now()),
            payload: { headers: [{ name: 'From', value: 'avery@example.com' }] },
          },
    )
  }
  const sync = async () => {
    const data = await live(env, mock)
    db.sync(review(data, db.team.get(), Date.now()), Date.now())
  }
  await sync()
  await sync()
  assert.deepEqual(
    db
      .list()
      .map((c) => c.id)
      .sort(),
    ['bo_42', 'sales:avery@example.com', 'stock:A'],
  )
  arrived = true
  await sync()
  assert.equal(db.list().filter((c) => c.status === 'completed').length, 3)
})

test('refreshes access only at Google and fails closed on missing authorization', async () => {
  const calls: string[] = []
  const mock: typeof fetch = async (url, init) => {
    calls.push(String(url))
    if (String(url).startsWith('https://www.faire.com/')) return Response.json({ orders: [] })
    assert.equal(String(url), 'https://oauth2.googleapis.com/token')
    assert.equal(init?.method, 'POST')
    assert.equal(init?.redirect, 'error')
    return Response.json({ error: 'invalid_grant' }, { status: 400 })
  }
  await assert.rejects(
    live(
      {
        ...env,
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 'secret',
        GOOGLE_REFRESH_TOKEN: 'token',
      },
      mock,
    ),
    /Google authorization failed/,
  )
  assert.equal(calls.length, 2)
})
