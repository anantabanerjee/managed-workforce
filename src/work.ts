import { check, type Snapshot } from './check.ts'
import { sales, type Sample, type Reply } from './jobs/sales.ts'
import { stock, type Stock } from './jobs/stock.ts'
import { finance } from './jobs/finance.ts'
import type { Invoice } from './sources/quickbooks.ts'
import type { Deposit } from './sources/brex.ts'
import type { Team } from './team.ts'

export type Inputs = Snapshot & {
  samples?: Sample[]
  replies?: Reply[]
  inventory?: Stock[]
  invoices?: Invoice[]
  deposits?: Deposit[]
}
export function examples(now: number) {
  const sample = {
    id: 'S-24',
    buyer: 'Avery',
    email: 'avery@example.com',
    sku: 'chai',
    quantity: 4,
    delivered: new Date(now - 9 * 86400000).toISOString().slice(0, 10) + 'T00:00:00Z',
    hold: false,
    declined: false,
  }
  return {
    invoices: [
      {
        id: 'D1',
        number: '4082',
        buyer: 'Cedar Market',
        issued: '2025-01-01',
        due: '2025-01-15',
        total: 24600,
        balance: 24600,
        currency: 'USD',
      },
      {
        id: 'D2',
        number: '4103',
        buyer: 'Orchard Pantry',
        issued: '2025-01-02',
        due: '2025-01-16',
        total: 18000,
        balance: 18000,
        currency: 'USD',
      },
    ],
    deposits: [
      {
        id: 'demo-28',
        date: '2025-01-12',
        amount: 24600,
        currency: 'USD',
        memo: 'Cedar Market INV 4082',
      },
    ],
    samples: [
      sample,
      {
        ...sample,
        id: 'S-25',
        email: 'jordan@example.com',
        buyer: 'Jordan',
        sku: 'cocoa',
        delivered: '',
        hold: true,
      },
    ],
    replies: [],
    inventory: [{ sku: 'cocoa', available: 1, incoming: 8 }],
  }
}
function validate(data: Inputs) {
  const ids = new Set<string>()
  for (const s of data.samples ?? []) {
    if (
      !s.id ||
      ids.has(s.id) ||
      !s.buyer ||
      !s.sku ||
      !/^\S+@\S+\.\S+$/.test(s.email) ||
      !Number.isSafeInteger(s.quantity) ||
      s.quantity < 1 ||
      typeof s.declined !== 'boolean' ||
      typeof s.hold !== 'boolean' ||
      (s.delivered !== '' && !Number.isFinite(Date.parse(s.delivered)))
    )
      throw Error('Invalid sample')
    ids.add(s.id)
    s.email = s.email.toLowerCase()
  }
  for (const r of data.replies ?? []) {
    if (!r.email || !Number.isFinite(Date.parse(r.at))) throw Error('Invalid reply')
    r.email = r.email.toLowerCase()
  }
  const skus = new Set<string>()
  for (const item of data.inventory ?? []) {
    if (
      !item.sku ||
      skus.has(item.sku) ||
      ![item.available, item.incoming].every((n) => Number.isSafeInteger(n) && n >= 0)
    )
      throw Error('Invalid inventory')
    skus.add(item.sku)
  }
}
export function review(data: Inputs, team: Team, now: number) {
  validate(data)
  const result = check(data, now)
  if (data.orders.some((o) => /^(stock|sales|finance):/.test(o.id)))
    throw Error('Reserved identifier')
  const extra = []
  if (data.invoices !== undefined || data.deposits !== undefined) {
    if (!Array.isArray(data.invoices) || !Array.isArray(data.deposits))
      throw Error('Both finance feeds required')
    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: process.env.BUSINESS_TIMEZONE || 'America/New_York',
    }).format(now)
    extra.push(finance(data.invoices, data.deposits, today))
  }
  if (data.samples && data.replies) extra.push(sales(data.samples, data.replies, now))
  if (data.samples && data.inventory) extra.push(stock(data.samples, data.inventory))
  for (const job of extra) {
    result.cases.push(...job.cases)
    result.resolved.push(...job.resolved)
    job.proof.forEach((lines, id) => result.proof.set(id, lines))
    result.checked += job.checked
  }
  return personalize(result, team)
}
export function personalize(result: ReturnType<typeof check>, team: Team) {
  result.cases = result.cases.filter((row) => {
    const id = row.id.startsWith('finance:')
      ? 'finance'
      : row.id.startsWith('sales:')
        ? 'sales'
        : row.id.startsWith('stock:')
          ? 'stock'
          : row.issue === 'No shipment found'
            ? 'fulfillment'
            : row.issue === 'Quantities differ'
              ? 'quantity'
              : 'tracking'
    const agent = team.agents.find((a) => a.id === id)
    if (!agent?.enabled) return false
    row.agent = agent.name
    if (row.blocked) {
      row.draft = ''
      return true
    }
    if (id !== 'finance') row.recipient = row.recipient || agent.contact
    const reference =
      row.reference || (id === 'sales' ? row.title : id === 'stock' ? row.id.slice(6) : row.id)
    row.draft = agent.template.replace(/\{order\}|\{request\}/g, (key) =>
      key === '{order}' ? reference : row.request || row.issue,
    )
    if (team.signature) row.draft += '\n\n' + team.signature
    for (const [key, note] of [
      ['Brand voice', team.voice],
      ['Guidance', team.rules],
      ['Instructions', agent.instructions],
      ['Remember', agent.memory],
    ]) {
      if (note) row.evidence.push(key + ' · ' + note)
    }
    return true
  })
  return result
}
