import type { Snapshot } from '../check.ts'

/** Production and sandbox Channel API roots (paths are under `/v1/...`). */
export const KENTRO_CHANNEL_BASE = {
  production: 'https://apis.kentro.live/channel',
  sandbox: 'https://apis.kentro.dev/channel',
} as const

/**
 * Parent attaches auth on every `get` call. Kentro expects:
 * `kentro-key: <key>` and `kentro-secret: <secret>` (or a bearer token from their login flow).
 * Scopes: `channel:read` (or broader) for GET /v1/orders and GET /v1/shipments.
 */
export type KentroConfig = {
  baseUrl: string
  /** Sales channel uuid or 24-hex id, used in `ext:<channelId>:<externalOrderId>` order paths. */
  channelId: string
  pageLimit?: number
  maxPages?: number
}

const KENTRO_ID =
  /^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[0-9a-fA-F]{24})$/
const DEFAULT_PAGE_LIMIT = 50
const DEFAULT_MAX_PAGES = 100

const validText = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && s === s.trim()

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed Kentro API response')
  return value as Record<string, unknown>
}

function apiBody(value: unknown): Record<string, unknown> {
  const body = record(value)
  if (body.error !== undefined) throw new Error('Kentro API error')
  return body
}

function normalizeBase(url: string): string {
  if (!validText(url)) throw new Error('Kentro baseUrl is required')
  return url.replace(/\/+$/, '')
}

function requireConfig(config: KentroConfig | undefined): Required<KentroConfig> {
  if (config === undefined) throw new Error('Kentro config is required')
  const baseUrl = normalizeBase(config.baseUrl)
  if (!validText(config.channelId) || !KENTRO_ID.test(config.channelId))
    throw new Error('Kentro channelId must be a uuid or 24-hex id')
  const pageLimit = config.pageLimit ?? DEFAULT_PAGE_LIMIT
  const maxPages = config.maxPages ?? DEFAULT_MAX_PAGES
  if (
    !Number.isInteger(pageLimit) ||
    pageLimit < 1 ||
    pageLimit > 200 ||
    !Number.isInteger(maxPages) ||
    maxPages < 1
  )
    throw new Error('Invalid Kentro pagination config')
  return { baseUrl, channelId: config.channelId, pageLimit, maxPages }
}

function orderPath(channelId: string, externalOrderId: string): string {
  if (!validText(externalOrderId)) throw new Error('Invalid external order reference')
  return `/v1/orders/${encodeURIComponent(`ext:${channelId}:${externalOrderId}`)}`
}

function shipmentId(row: Record<string, unknown>): string {
  const externalId = row.externalId
  if (typeof externalId === 'string' && validText(externalId)) return externalId
  const id = row.id
  if (typeof id === 'string' && validText(id)) return id
  throw new Error('Shipment missing stable id')
}

function itemsFromLines(lines: unknown): Snapshot['shipments'][number]['items'] {
  if (!Array.isArray(lines) || lines.length === 0) throw new Error('Malformed shipment items')
  const items: Record<string, number> = {}
  for (const line of lines) {
    const row = record(line)
    const sku = row.sku
    if (typeof sku !== 'string' || !validText(sku)) throw new Error('Invalid shipment line sku')
    const quantity = row.quantity
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0)
      throw new Error('Invalid shipment line quantity')
    items[sku] = (items[sku] ?? 0) + quantity
  }
  return items
}

function mapShipment(
  row: Record<string, unknown>,
  externalOrderId: string,
  kentroOrderId: string,
): Snapshot['shipments'][number] {
  if (row.status !== 'shipped') throw new Error('Unexpected non-shipped shipment')
  if (row.orderId !== kentroOrderId) throw new Error('Shipment order mismatch')
  const trackingNumber = row.trackingNumber
  const tracking =
    trackingNumber === null || trackingNumber === undefined
      ? ''
      : typeof trackingNumber === 'string'
        ? trackingNumber
        : (() => {
            throw new Error('Invalid shipment tracking')
          })()
  return {
    id: shipmentId(row),
    order: externalOrderId,
    items: itemsFromLines(row.items),
    tracking,
  }
}

async function resolveKentroOrderId(
  get: (url: URL) => Promise<unknown>,
  baseUrl: string,
  channelId: string,
  externalOrderId: string,
): Promise<string> {
  const url = new URL(baseUrl + orderPath(channelId, externalOrderId))
  const body = apiBody(await get(url))
  if (body.data === undefined) throw new Error('Malformed Kentro order response')
  const orderRecord = record(body.data)
  if (orderRecord.externalId !== externalOrderId)
    throw new Error('Kentro order external reference mismatch')
  const orderId = orderRecord.id
  if (typeof orderId !== 'string' || !KENTRO_ID.test(orderId))
    throw new Error('Malformed Kentro order id')
  const orderChannelId = orderRecord.channelId
  if (orderChannelId !== null && orderChannelId !== undefined && orderChannelId !== channelId)
    throw new Error('Kentro order channel mismatch')
  return orderId
}

async function listShipmentsForOrder(
  get: (url: URL) => Promise<unknown>,
  baseUrl: string,
  kentroOrderId: string,
  externalOrderId: string,
  pageLimit: number,
  maxPages: number,
): Promise<Snapshot['shipments']> {
  const shipments: Snapshot['shipments'] = []
  let cursor: string | undefined
  const seenCursors = new Set<string>()
  for (let page = 0; page < maxPages; page++) {
    const url = new URL(`${baseUrl}/v1/shipments`)
    url.searchParams.set('orderId', kentroOrderId)
    url.searchParams.set('status', 'shipped')
    url.searchParams.set('limit', String(pageLimit))
    if (cursor) url.searchParams.set('cursor', cursor)
    const body = apiBody(await get(url))
    if (!Array.isArray(body.data)) throw new Error('Malformed Kentro shipments list')
    if (body.nextCursor !== null && typeof body.nextCursor !== 'string')
      throw new Error('Malformed Kentro pagination')
    if (
      typeof body.limit !== 'number' ||
      !Number.isInteger(body.limit) ||
      body.limit < 1 ||
      body.limit > 200
    )
      throw new Error('Malformed Kentro shipments list limit')
    for (const entry of body.data) {
      shipments.push(mapShipment(record(entry), externalOrderId, kentroOrderId))
    }
    if (body.nextCursor === null) return shipments
    if (!validText(body.nextCursor) || seenCursors.has(body.nextCursor))
      throw new Error('Malformed Kentro pagination cursor')
    seenCursors.add(body.nextCursor)
    cursor = body.nextCursor
  }
  throw new Error('Kentro shipments pagination limit exceeded')
}

export async function readKentro(
  get: (url: URL) => Promise<unknown>,
  orderIds: Set<string>,
  config?: KentroConfig,
): Promise<Snapshot['shipments']> {
  const { baseUrl, channelId, pageLimit, maxPages } = requireConfig(config)
  if (orderIds.size === 0) return []
  const all: Snapshot['shipments'] = []
  const seenShipmentIds = new Set<string>()
  for (const externalOrderId of orderIds) {
    const kentroOrderId = await resolveKentroOrderId(get, baseUrl, channelId, externalOrderId)
    const rows = await listShipmentsForOrder(
      get,
      baseUrl,
      kentroOrderId,
      externalOrderId,
      pageLimit,
      maxPages,
    )
    for (const row of rows) {
      if (seenShipmentIds.has(row.id)) throw new Error('Duplicate shipment id')
      seenShipmentIds.add(row.id)
      all.push(row)
    }
  }
  return all
}
