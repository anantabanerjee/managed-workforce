import type { Invoice } from '../sources/quickbooks.ts'
import type { Deposit } from '../sources/brex.ts'
import type { check } from '../check.ts'

const dollars = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const text = (s: unknown) => typeof s === 'string' && !!s.trim() && s === s.trim()
function date(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  )
}
function unique(rows: Array<Invoice | Deposit>) {
  const ids = new Set<string>()
  for (const row of rows) {
    if (!text(row.id) || row.currency !== 'USD' || 'declined' in row)
      throw Error('Invalid finance record')
    if (ids.has(row.id)) throw Error('Duplicate finance record')
    ids.add(row.id)
  }
}
function words(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Deposits are clues, never proof that a QuickBooks balance is settled.
export function finance(
  invoices: Invoice[],
  deposits: Deposit[],
  today: string,
): ReturnType<typeof check> {
  if (!date(today)) throw Error('Invalid review date')
  unique(invoices)
  unique(deposits)
  const result: ReturnType<typeof check> = {
    cases: [],
    resolved: [],
    proof: new Map(),
    checked: invoices.length,
  }
  const payments = deposits
    .map((d) => {
      if (
        !date(d.date) ||
        !Number.isSafeInteger(d.amount) ||
        d.amount <= 0 ||
        typeof d.memo !== 'string'
      )
        throw Error('Invalid deposit')
      return { ...d, normalized: ' ' + words(d.memo) + ' ' }
    })
    .sort((a, b) => a.id.localeCompare(b.id))
  const numbers = new Set<string>()
  for (const inv of invoices) {
    const { number, buyer, issued, due, total, balance } = inv
    if (
      !text(number) ||
      !text(buyer) ||
      !date(issued) ||
      !date(due) ||
      issued > due ||
      !Number.isSafeInteger(total) ||
      !Number.isSafeInteger(balance) ||
      balance < 0 ||
      balance > total
    )
      throw Error('Invalid invoice')
    if (numbers.has(number)) throw Error('Duplicate invoice number')
    numbers.add(number)
    const id = 'finance:' + inv.id
    if (!balance) {
      result.resolved.push(id)
      result.proof.set(id, ['QuickBooks · Invoice ' + number + ' · Zero balance'])
      continue
    }
    if (due >= today) continue
    const clues = payments.filter(
      (d) =>
        d.date >= issued &&
        d.date <= today &&
        (d.amount === balance ||
          d.amount === total ||
          d.normalized.includes(' ' + words(number) + ' ') ||
          d.normalized.includes(' ' + words(buyer) + ' ')),
    )
    const partial = balance !== total
    const blocked = partial || !!clues.length
    const request = blocked
      ? ''
      : 'confirm the payment status of the ' + dollars(balance) + ' balance due ' + due
    result.cases.push({
      id,
      title: buyer + ' · Invoice ' + number,
      reference: number,
      blocked,
      issue: clues.length ? 'Possible payment' : partial ? 'Partial balance' : 'Overdue invoice',
      summary: blocked
        ? 'Check the payment history before contacting the buyer. The reminder is on hold.'
        : 'No matching deposit found. Check other payment channels before sending.',
      evidence: [
        'QuickBooks · ' + dollars(balance) + ' open of ' + dollars(total) + ' · Due ' + due,
        ...clues.map(
          (d) => 'Brex · ' + d.date + ' · ' + dollars(d.amount) + ' · Reference ' + d.id,
        ),
      ],
      request,
      draft: blocked
        ? ''
        : 'Hi, could you please ' + request + ' for invoice ' + number + '? Thank you!',
    })
  }
  return result
}
