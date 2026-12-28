import type { Snapshot } from '../check.ts'

/**
 * Faire External API v2 — brand orders list.
 *
 * Parent supplies transport and auth on every `get` call:
 * - Host: `https://www.faire.com` (GET `/external-api/v2/orders`)
 * - `X-FAIRE-APP-CREDENTIALS`: Base64-encoded `applicationId:applicationSecret`
 * - `X-FAIRE-OAUTH-ACCESS-TOKEN`: OAuth access token (or brand portal token)
 * - `Accept`: `application/json` (recommended)
 *
 * @see https://developers.faire.com/docs#/paths/orders/get
 */
export const FAIRE_API_ORIGIN = 'https://www.faire.com'
export const FAIRE_ORDERS_PATH = '/external-api/v2/orders'

const PAGE_SIZE = 50
const MAX_PAGES = 100

const ACCEPTED_STATES = new Set([
  'PROCESSING',
  'PRE_TRANSIT',
  'IN_TRANSIT',
  'DELIVERED',
  'BACKORDERED',
])

const SKIP_STATES = new Set(['NEW', 'CANCELED', 'PENDING_RETAILER_CONFIRMATION'])

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed Faire API response')
  return value as Record<string, unknown>
}

const isoTimestamp = (s: unknown) =>
  typeof s === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s))

const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && s === s.trim()

function moneyMinor(price: unknown): number {
  const body = record(price)
  const amount = body.amount_minor
  if (!Number.isSafeInteger(amount) || (amount as number) < 0)
    throw new Error('Invalid Faire price')
  return amount as number
}

function buyerName(address: unknown): string {
  const row = record(address)
  const company = row.company_name
  const name = row.name
  if (text(company)) return company as string
  if (text(name)) return name as string
  throw new Error('Missing Faire retailer name')
}

function lineItems(items: unknown): { sku: string; quantity: number }[] {
  if (!Array.isArray(items) || !items.length) throw new Error('Missing Faire order items')
  const lines: { sku: string; quantity: number }[] = []
  for (const raw of items) {
    const item = record(raw)
    if (item.state === 'CANCELED') continue
    if (!text(item.sku)) throw new Error('Missing Faire line SKU')
    const quantity = item.quantity
    if (!Number.isSafeInteger(quantity) || (quantity as number) <= 0)
      throw new Error('Invalid Faire line quantity')
    lines.push({ sku: item.sku as string, quantity: quantity as number })
  }
  return lines
}

function isSample(lines: { sku: string; quantity: number }[], items: unknown): boolean {
  if (!lines.length) return true
  if (!Array.isArray(items)) throw new Error('Missing Faire order items')
  let wholesale = false
  for (const raw of items) {
    const item = record(raw)
    if (item.state === 'CANCELED') continue
    if (item.price === undefined || item.price === null) throw new Error('Missing Faire line price')
    if (moneyMinor(item.price) > 0) wholesale = true
  }
  return !wholesale
}

function aggregate(
  lines: { sku: string; quantity: number }[],
): Snapshot['orders'][number]['items'] {
  const items: Record<string, number> = {}
  for (const { sku, quantity } of lines) items[sku] = (items[sku] ?? 0) + quantity
  if (!Object.keys(items).length) throw new Error('No active Faire line items')
  return items
}

function mapOrder(raw: unknown): Snapshot['orders'][number] | null {
  const order = record(raw)
  const state = order.state
  if (typeof state !== 'string') throw new Error('Missing Faire order state')
  if (
    order.has_pending_retailer_cancellation_request ||
    order.is_fulfilled_by_faire ||
    SKIP_STATES.has(state)
  )
    return null
  if (!ACCEPTED_STATES.has(state)) throw new Error('Unknown Faire order state')

  const lines = lineItems(order.items)
  if (isSample(lines, order.items)) return null

  const id = order.id
  if (!text(id) || !(id as string).startsWith('bo_')) throw new Error('Missing Faire order id')

  if (!isoTimestamp(order.expected_ship_date))
    throw new Error('Missing Faire expected_ship_date deadline')

  return {
    id: id as string,
    buyer: buyerName(order.address),
    kind: state === 'BACKORDERED' ? 'hold' : 'sale',
    due: order.expected_ship_date as string,
    items: aggregate(lines),
  }
}

export async function readFaire(get: (url: URL) => Promise<unknown>): Promise<Snapshot['orders']> {
  const orders: Snapshot['orders'] = []
  const seenIds = new Set<string>()
  const seenCursors = new Set<string>()
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(FAIRE_ORDERS_PATH, FAIRE_API_ORIGIN)
    url.searchParams.set('limit', String(PAGE_SIZE))
    if (cursor) url.searchParams.set('cursor', cursor)
    url.searchParams.set('states', 'PROCESSING,PRE_TRANSIT,IN_TRANSIT')

    const body = record(await get(url))
    if (!Array.isArray(body.orders)) throw new Error('Missing Faire orders list')

    const nextCursor = body.cursor
    if (nextCursor !== undefined && (typeof nextCursor !== 'string' || !nextCursor))
      throw new Error('Malformed Faire pagination cursor')

    const pageOrders = body.orders as unknown[]
    if (pageOrders.length > PAGE_SIZE) throw new Error('Malformed Faire orders page')

    for (const raw of pageOrders) {
      const mapped = mapOrder(raw)
      if (!mapped) continue
      if (seenIds.has(mapped.id)) throw new Error('Duplicate Faire order id')
      seenIds.add(mapped.id)
      orders.push(mapped)
    }

    if (nextCursor !== undefined || pageOrders.length === PAGE_SIZE) {
      if (typeof nextCursor !== 'string' || !nextCursor)
        throw new Error('Incomplete Faire pagination')
      if (seenCursors.has(nextCursor)) throw new Error('Repeated Faire pagination cursor')
      seenCursors.add(nextCursor)
      cursor = nextCursor
      continue
    }

    return orders
  }

  throw new Error('Faire pagination limit exceeded')
}
