import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { KENTRO_CHANNEL_BASE, readKentro, type KentroConfig } from '../src/sources/kentro.ts'

const BASE = KENTRO_CHANNEL_BASE.production
const CHANNEL = '64f0aabb-ccdd-1122-3344-000100000000'
const KENTRO_ORDER = '6512aa00bb11cc22dd33ee44'

const config: KentroConfig = { baseUrl: BASE, channelId: CHANNEL }

function shipment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ship-kentro-uuid',
    displayId: 'S_1',
    externalId: 'WH-SHIP-9',
    channelId: CHANNEL,
    orderId: KENTRO_ORDER,
    orderNumber: null,
    fulfillmentOrderIds: [],
    customerId: null,
    status: 'shipped',
    type: 'common-carrier',
    carrier: { name: 'UPS', service: null },
    trackingNumber: '1Z999',
    trackingUrl: null,
    estimatedDeliveryDate: null,
    deliveryTimeDays: null,
    deliveryStatus: null,
    deliveredAt: null,
    weight: '1',
    weightUnit: 'lb',
    package: null,
    rate: null,
    insurance: '0',
    shippingCharge: '0',
    currency: 'USD',
    withDdp: false,
    shipFrom: {},
    shipTo: {},
    fromLocationId: null,
    fromWarehouseId: null,
    shipperId: null,
    postageId: null,
    purchaseOrderNumber: null,
    timeSpentOnShipmentSec: null,
    items: [
      {
        id: 'line-1',
        orderLineId: 'ol-1',
        fulfillmentOrderId: 'fo-1',
        fulfillmentOrderLineId: 'fol-1',
        productId: 'p-1',
        productVariantId: 'pv-1',
        compositeProductId: null,
        lotId: null,
        sku: 'chai',
        barcode: null,
        name: 'Chai',
        quantity: 3,
        externalLineId: null,
        unitPrice: '10.00',
        lineItemType: null,
      },
    ],
    metadata: {},
    note: null,
    shippedAt: '2024-06-01T12:00:00.000Z',
    createdAt: '2024-06-01T12:00:00.000Z',
    updatedAt: '2024-06-01T12:00:00.000Z',
    version: '1',
    ...overrides,
  }
}

function order(externalId: string) {
  return {
    data: {
      id: KENTRO_ORDER,
      channelId: CHANNEL,
      externalId,
      version: '1',
    },
  }
}

function listPage(data: unknown[], nextCursor: string | null = null, limit = 50) {
  return { data, nextCursor, limit }
}

describe('readKentro', () => {
  it('maps shipped shipments by external order reference with sku quantities and tracking', async () => {
    const external = 'shop-order-42'
    const get = async (url: URL) => {
      if (url.pathname.includes('/v1/orders/')) {
        assert.ok(url.pathname.includes(encodeURIComponent(`ext:${CHANNEL}:${external}`)))
        return order(external)
      }
      assert.ok(url.pathname.endsWith('/v1/shipments'))
      assert.equal(url.searchParams.get('orderId'), KENTRO_ORDER)
      assert.equal(url.searchParams.get('status'), 'shipped')
      return listPage([shipment()])
    }
    const rows = await readKentro(get, new Set([external]), config)
    assert.deepEqual(rows, [
      { id: 'WH-SHIP-9', order: external, items: { chai: 3 }, tracking: '1Z999' },
    ])
  })

  it('allows missing tracking as an empty string', async () => {
    const external = 'shop-order-43'
    const get = async (url: URL) => {
      if (url.pathname.includes('/v1/orders/')) return order(external)
      return listPage([shipment({ trackingNumber: null })])
    }
    const rows = await readKentro(get, new Set([external]), config)
    assert.equal(rows[0]?.tracking, '')
  })

  it('follows cursor pagination until nextCursor is null', async () => {
    const external = 'shop-order-44'
    let page = 0
    const get = async (url: URL) => {
      if (url.pathname.includes('/v1/orders/')) return order(external)
      if (page === 0) {
        page++
        assert.equal(url.searchParams.has('cursor'), false)
        return listPage([shipment({ externalId: 'WH-SHIP-A' })], 'cursor-2')
      }
      assert.equal(url.searchParams.get('cursor'), 'cursor-2')
      return listPage([shipment({ externalId: 'WH-SHIP-B', items: shipment().items })], null)
    }
    const rows = await readKentro(get, new Set([external]), config)
    assert.deepEqual(
      rows.map((r) => r.id),
      ['WH-SHIP-A', 'WH-SHIP-B'],
    )
  })

  it('returns an empty list when orderIds is empty', async () => {
    const get = async () => {
      throw new Error('get must not run')
    }
    assert.deepEqual(await readKentro(get, new Set(), config), [])
  })

  it('rejects malformed list envelopes and repeating cursors', async () => {
    const external = 'shop-order-45'
    const badList = async () => {
      const get = async (url: URL) => {
        if (url.pathname.includes('/v1/orders/')) return order(external)
        return { data: 'not-array', nextCursor: null, limit: 50 }
      }
      return assert.rejects(() => readKentro(get, new Set([external]), config), /Malformed/)
    }
    await badList()

    const loop = async () => {
      const get = async (url: URL) => {
        if (url.pathname.includes('/v1/orders/')) return order(external)
        return listPage([], 'same-cursor')
      }
      return assert.rejects(
        () => readKentro(get, new Set([external]), { ...config, maxPages: 2 }),
        /cursor/,
      )
    }
    await loop()
  })

  it('rejects API errors, order reference mismatch and canceled shipments', async () => {
    const external = 'shop-order-46'
    await assert.rejects(async () => {
      const get = async () => ({
        error: { code: 'not_found', message: 'missing', requestId: 'r1' },
      })
      return readKentro(get, new Set([external]), config)
    }, /Kentro API error/)

    await assert.rejects(async () => {
      const get = async (url: URL) => {
        if (url.pathname.includes('/v1/orders/')) return order('other-id')
        return listPage([])
      }
      return readKentro(get, new Set([external]), config)
    }, /external reference mismatch/)

    await assert.rejects(async () => {
      const get = async (url: URL) => {
        if (url.pathname.includes('/v1/orders/')) return order(external)
        return listPage([shipment({ status: 'canceled' })])
      }
      return readKentro(get, new Set([external]), config)
    }, /non-shipped/)
  })

  it('rejects duplicate shipment ids across the result', async () => {
    const external = 'shop-order-47'
    const get = async (url: URL) => {
      if (url.pathname.includes('/v1/orders/')) return order(external)
      return listPage([shipment(), shipment()])
    }
    await assert.rejects(
      () => readKentro(get, new Set([external]), config),
      /Duplicate shipment id/,
    )
  })
})
