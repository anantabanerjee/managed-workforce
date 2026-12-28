import type { Sample } from './sales.ts'
import { check } from '../check.ts'

export type Stock = { sku: string; available: number; incoming: number }

export function stock(samples: Sample[], inventory: Stock[]): ReturnType<typeof check> {
  const demand = new Map<string, number>()
  for (const sample of samples) {
    if (!sample.hold || sample.delivered || sample.declined) continue
    demand.set(sample.sku, (demand.get(sample.sku) ?? 0) + sample.quantity)
  }

  const bySku = new Map(inventory.map((item) => [item.sku, item]))
  const cases: ReturnType<typeof check>['cases'] = []
  const resolved: string[] = []
  const proof = new Map<string, string[]>()
  for (const [sku, quantity] of demand) {
    const id = `stock:${sku}`
    const item = bySku.get(sku)
    if (item && item.available >= quantity) {
      resolved.push(id)
      proof.set(id, [
        `Confirmed available ${item.available} × ${sku} covers demand ${quantity} × ${sku}`,
      ])
      continue
    }
    const request = `confirm available stock for ${sku}`
    cases.push({
      id,
      title: `Stock check: ${sku}`,
      issue: item ? 'Insufficient available stock' : 'Stock quantity unknown',
      summary: item
        ? `${quantity} × ${sku} is held, but only ${item.available} is available. Incoming stock is informational and does not cover current demand.`
        : `${quantity} × ${sku} is held, but no available quantity is recorded. Incoming stock does not establish current availability.`,
      evidence: [
        `Held demand: ${quantity} × ${sku}`,
        item ? `Recorded available: ${item.available} × ${sku}` : `No inventory record for ${sku}`,
        ...(item ? [`Incoming: ${item.incoming} × ${sku} (informational)`] : []),
      ],
      request,
      draft: `Hi warehouse team, could you please confirm the available quantity of ${sku}? We have ${quantity} units of held demand. Please do not release stock; thank you.`,
    })
  }
  return { cases, resolved, proof, checked: cases.length + resolved.length }
}
