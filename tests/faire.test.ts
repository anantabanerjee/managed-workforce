import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FAIRE_API_ORIGIN, FAIRE_ORDERS_PATH, readFaire } from '../src/sources/faire.ts'

const shipAfter = '2024-06-15T00:00:00.000Z'
const address = { company_name: 'North Street Market', name: 'Contact' }

function wholesaleOrder(
  overrides: Record<string, unknown> = {},
  itemOverrides: Record<string, unknown> = {},
) {
  return {
    id: 'bo_acme001',
    state: 'PROCESSING',
    ship_after: '2024-01-01T00:00:00Z',
    expected_ship_date: shipAfter,
    address,
    items: [
      {
        sku: 'chai',
        quantity: 3,
        price: { amount_minor: 1200, currency: 'USD' },
        ...itemOverrides,
      },
    ],
    ...overrides,
  }
}

describe('readFaire', () => {
  it('requests the documented orders endpoint with cursor pagination', async () => {
    const urls: URL[] = []
    const first = Array.from({ length: 50 }, (_, i) =>
      wholesaleOrder({ id: `bo_page1_${i}`, expected_ship_date: shipAfter }),
    )
    const get = async (url: URL) => {
      urls.push(new URL(url))
      if (!url.searchParams.has('cursor')) return { orders: first, cursor: 'cur_2' }
      return { orders: [wholesaleOrder({ id: 'bo_page2_0' })] }
    }

    const orders = await readFaire(get)
    assert.equal(urls.length, 2)
    assert.equal(urls[0].origin + urls[0].pathname, FAIRE_API_ORIGIN + FAIRE_ORDERS_PATH)
    assert.equal(urls[0].searchParams.get('limit'), '50')
    assert.equal(urls[0].searchParams.get('cursor'), null)
    assert.equal(urls[1].searchParams.get('cursor'), 'cur_2')
    assert.equal(orders.length, 51)
    assert.equal(orders[0].id, 'bo_page1_0')
    assert.deepEqual(orders[50], {
      id: 'bo_page2_0',
      buyer: 'North Street Market',
      kind: 'sale',
      due: shipAfter,
      items: { chai: 3 },
    })
  })

  it('maps accepted paid wholesale orders using expected_ship_date and exact ids', async () => {
    const orders = await readFaire(async () => ({
      orders: [
        wholesaleOrder(),
        wholesaleOrder({
          id: 'bo_hold001',
          state: 'BACKORDERED',
          address: { name: 'Juniper Grocers' },
        }),
      ],
    }))
    assert.deepEqual(orders, [
      {
        id: 'bo_acme001',
        buyer: 'North Street Market',
        kind: 'sale',
        due: shipAfter,
        items: { chai: 3 },
      },
      {
        id: 'bo_hold001',
        buyer: 'Juniper Grocers',
        kind: 'hold',
        due: shipAfter,
        items: { chai: 3 },
      },
    ])
  })

  it('aggregates SKU quantities and ignores canceled lines', async () => {
    const orders = await readFaire(async () => ({
      orders: [
        wholesaleOrder({
          items: [
            { sku: 'chai', quantity: 2, price: { amount_minor: 100, currency: 'USD' } },
            {
              sku: 'chai',
              quantity: 1,
              price: { amount_minor: 100, currency: 'USD' },
              state: 'CANCELED',
            },
            { sku: 'cocoa', quantity: 4, price: { amount_minor: 200, currency: 'USD' } },
          ],
        }),
      ],
    }))
    assert.deepEqual(orders[0].items, { chai: 2, cocoa: 4 })
  })

  it('omits cancellations, samples, and unaccepted orders', async () => {
    const orders = await readFaire(async () => ({
      orders: [
        wholesaleOrder({ state: 'CANCELED' }),
        wholesaleOrder({ state: 'NEW' }),
        wholesaleOrder({ state: 'PENDING_RETAILER_CONFIRMATION' }),
        wholesaleOrder({
          id: 'bo_sample',
          items: [{ sku: 'chai', quantity: 1, price: { amount_minor: 0, currency: 'USD' } }],
        }),
        wholesaleOrder({ id: 'bo_kept', state: 'DELIVERED' }),
      ],
    }))
    assert.deepEqual(
      orders.map((o) => o.id),
      ['bo_kept'],
    )
  })

  it('rejects missing expected_ship_date and incomplete pagination', async () => {
    await assert.rejects(
      readFaire(async () => ({ orders: [wholesaleOrder({ expected_ship_date: '2024-06-15' })] })),
      /expected_ship_date/,
    )
    const full = Array.from({ length: 50 }, (_, i) => wholesaleOrder({ id: `bo_full_${i}` }))
    await assert.rejects(
      readFaire(async () => ({ orders: full })),
      /Incomplete Faire pagination/,
    )
    let pages = 0
    const page = () =>
      Array.from({ length: 50 }, (_, i) => wholesaleOrder({ id: `bo_loop_${pages}_${i}` }))
    await assert.rejects(
      readFaire(async () => {
        pages++
        return { orders: page(), cursor: 'stuck' }
      }),
      /Repeated Faire pagination cursor/,
    )
  })

  it('rejects malformed responses and duplicate ids', async () => {
    await assert.rejects(
      readFaire(async () => ({})),
      /Missing Faire orders list/,
    )
    await assert.rejects(
      readFaire(async () => ({ orders: [wholesaleOrder(), wholesaleOrder()] })),
      /Duplicate Faire order id/,
    )
  })
})
