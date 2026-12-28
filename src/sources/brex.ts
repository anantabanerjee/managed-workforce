/**
 * Brex Transactions API — list cash account transactions.
 *
 * Parent supplies transport and auth on every `get` call:
 * - Host: `https://api.brex.com`
 * - GET `/v2/transactions/cash/{accountId}`
 * - OAuth2 scope: `transactions.cash.readonly`
 *
 * Cash amounts are signed from the account holder's view: inbound credits are
 * positive, outbound debits are negative. Only positive USD amounts with a
 * posted date are returned as deposits.
 *
 * @see https://developer.brex.com/openapi/transactions_api/transactions/listcashtransactions
 */
export const BREX_API_ORIGIN = 'https://api.brex.com'
export const BREX_CASH_TRANSACTIONS_PATH = '/v2/transactions/cash'

const PAGE_SIZE = 1000
const MAX_PAGES = 100

export type Deposit = {
  id: string
  date: string
  amount: number
  currency: string
  memo: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed Brex API response')
  return value as Record<string, unknown>
}

function calendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const probe = new Date(Date.UTC(y, m - 1, d))
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
}

function text(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0 && s === s.trim()
}

function postedAtStart(since: string): string {
  return `${since}T00:00:00.000Z`
}

function mapInbound(raw: unknown, since: string): Deposit | null {
  const row = record(raw)
  const money = row.amount
  if (money === undefined || money === null) throw Error('Missing Brex amount')
  const amountBody = record(money)
  const signed = amountBody.amount
  if (signed === undefined || signed === null) throw Error('Missing Brex amount')
  if (typeof signed !== 'number' || !Number.isFinite(signed)) throw new Error('Invalid Brex amount')
  if (signed <= 0) return null

  const cents = Math.trunc(signed)
  if (!Number.isSafeInteger(cents) || cents !== signed)
    throw new Error('Invalid Brex deposit amount')

  const currencyRaw = amountBody.currency
  const currency = currencyRaw
  if (typeof currency !== 'string' || currency !== 'USD')
    throw new Error('Unsupported Brex deposit currency')

  const id = row.id
  if (!text(id)) throw new Error('Missing Brex transaction id')

  const posted = row.posted_at_date
  if (typeof posted !== 'string' || !calendarDate(posted))
    throw new Error('Missing Brex posted_at_date')
  if (posted < since) return null

  const description = row.description
  if (typeof description !== 'string') throw new Error('Missing Brex transaction description')

  return {
    id,
    date: posted,
    amount: cents,
    currency: 'USD',
    memo: description,
  }
}

export async function readDeposits(
  get: (url: URL) => Promise<unknown>,
  accountId: string,
  since: string,
): Promise<Deposit[]> {
  if (!text(accountId)) throw new Error('accountId is required')
  if (!calendarDate(since)) throw new Error('since must be a valid YYYY-MM-DD date')

  const deposits: Deposit[] = []
  const seenIds = new Set<string>()
  const seenCursors = new Set<string>()
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(
      `${BREX_CASH_TRANSACTIONS_PATH}/${encodeURIComponent(accountId)}`,
      BREX_API_ORIGIN,
    )
    url.searchParams.set('limit', String(PAGE_SIZE))
    url.searchParams.set('posted_at_start', postedAtStart(since))
    if (cursor) url.searchParams.set('cursor', cursor)

    const body = record(await get(url))
    if (!Array.isArray(body.items)) throw new Error('Missing Brex cash transactions list')

    const nextCursor = body.next_cursor
    if (
      nextCursor !== undefined &&
      nextCursor !== null &&
      (typeof nextCursor !== 'string' || !nextCursor)
    )
      throw new Error('Malformed Brex pagination cursor')

    const pageItems = body.items as unknown[]
    if (pageItems.length > PAGE_SIZE) throw new Error('Malformed Brex transactions page')

    for (const raw of pageItems) {
      const mapped = mapInbound(raw, since)
      if (!mapped) continue
      if (seenIds.has(mapped.id)) throw new Error('Duplicate Brex transaction id')
      seenIds.add(mapped.id)
      deposits.push(mapped)
    }

    if (typeof nextCursor === 'string' && nextCursor) {
      if (seenCursors.has(nextCursor)) throw new Error('Repeated Brex pagination cursor')
      seenCursors.add(nextCursor)
      cursor = nextCursor
      continue
    }

    if (pageItems.length === PAGE_SIZE) throw new Error('Incomplete Brex pagination')

    return deposits
  }

  throw new Error('Brex pagination limit exceeded')
}
