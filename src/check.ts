import { readFileSync } from 'node:fs'

type Items = Record<string, number>
type Order = {
  id: string
  buyer: string
  kind: 'sale' | 'sample' | 'hold' | 'cancelled'
  due: string
  items: Items
}
type Shipment = { id: string; order: string; items: Items; tracking: string }
export type Snapshot = {
  captured: string
  complete: boolean
  orders: Order[]
  shipments: Shipment[]
}
export type Finding = {
  blocked?: boolean
  reference?: string
  request?: string
  agent?: string
  recipient?: string
  id: string
  title: string
  summary: string
  evidence: string[]
  draft: string
  issue: string
}

export function demo(now: number, tracked = false): Snapshot {
  const data = JSON.parse(readFileSync(new URL('../fixtures/demo.json', import.meta.url), 'utf8'))
  for (const order of data.orders) order.due = new Date(now - 86400000).toISOString()
  if (tracked) data.shipments[0].tracking = 'DEMO-11'
  return { ...data, captured: new Date(now).toISOString(), complete: true }
}

const validText = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && s === s.trim()
function validate(rows: (Order | Shipment)[]) {
  const ids = new Set<string>()
  for (const row of rows) {
    if (
      !validText(row.id) ||
      ids.has(row.id) ||
      !row.items ||
      typeof row.items !== 'object' ||
      Array.isArray(row.items) ||
      !Object.keys(row.items).length ||
      Object.entries(row.items).some(
        ([sku, n]) => !validText(sku) || !Number.isSafeInteger(n) || n <= 0,
      )
    )
      throw Error('Invalid or duplicate record')
    ids.add(row.id)
  }
}
const timestamp = (s: string) =>
  typeof s === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) : NaN

// Only close a case when its own order appears with positive matching evidence.
export function check(data: Snapshot, now: number) {
  const age = now - timestamp(data.captured)
  if (
    data.complete !== true ||
    !(age >= 0 && age < 86400000) ||
    !Array.isArray(data.orders) ||
    !Array.isArray(data.shipments)
  )
    throw Error('Missing, incomplete or stale records')
  validate(data.orders)
  validate(data.shipments)
  const ids = new Set(data.orders.map((o) => o.id))
  const byOrder = new Map<string, Shipment[]>()
  for (const row of data.shipments) {
    if (!ids.has(row.order)) throw Error('Unknown order reference')
    if (!validText(row.order) || typeof row.tracking !== 'string') throw Error('Invalid shipment')
    const rows = byOrder.get(row.order) ?? []
    rows.push(row)
    byOrder.set(row.order, rows)
  }
  const cases: Finding[] = [],
    resolved: string[] = []
  const proof = new Map<string, string[]>()
  for (const order of data.orders) {
    const { id, buyer, kind, items } = order
    if (
      !validText(buyer) ||
      !['sale', 'sample', 'hold', 'cancelled'].includes(kind) ||
      !Number.isFinite(timestamp(order.due))
    )
      throw Error('Invalid order')
    if (kind !== 'sale' || timestamp(order.due) > now) continue
    const rows = byOrder.get(id) ?? []
    const totals = new Map<string, number>()
    for (const row of rows)
      for (const [sku, n] of Object.entries(row.items)) totals.set(sku, (totals.get(sku) ?? 0) + n)
    const mismatch =
      totals.size !== Object.keys(items).length ||
      Object.entries(items).some(([k, n]) => totals.get(k) !== n)
    const problem = !rows.length
      ? [
          'No shipment found',
          'The shipping deadline passed without a matching warehouse record.',
          'confirm whether this order has shipped',
        ]
      : mismatch
        ? [
            'Quantities differ',
            'The warehouse and order quantities do not match.',
            'verify the quantities shipped before taking further action',
          ]
        : rows.some((r) => !r.tracking.trim())
          ? [
              'Tracking is missing',
              'The warehouse recorded the shipment without a tracking number.',
              'share the carrier and tracking number',
            ]
          : null
    if (!problem) {
      resolved.push(id)
      proof.set(
        id,
        rows.map((r) => 'Shipment ' + r.id + ' · Tracking ' + r.tracking),
      )
      continue
    }
    const describe = (items: Items) =>
      Object.keys(items)
        .sort()
        .map((k) => items[k] + ' × ' + k)
        .join(', ')
    cases.push({
      id,
      title: buyer,
      issue: problem[0],
      request: problem[2],
      summary: problem[1],
      evidence: [
        'Order #' + id + ' · ' + describe(items),
        ...rows
          .map(
            (r) =>
              'Shipment ' +
              r.id +
              ' · ' +
              describe(r.items) +
              ' · ' +
              (r.tracking || 'No tracking'),
          )
          .sort(),
      ],
      draft: 'Hi, could you please ' + problem[2] + ' for order #' + id + '? Thank you!',
    })
  }
  return { cases, resolved, proof, checked: cases.length + resolved.length }
}
