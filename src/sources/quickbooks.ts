/**
 * QuickBooks Online Accounting API v3 — invoice query.
 *
 * Parent supplies transport and auth on every `get` call:
 * - Production host: `https://quickbooks.api.intuit.com`
 * - Sandbox host: `https://sandbox-quickbooks.api.intuit.com`
 * - Path: `GET /v3/company/{realmId}/query?query=...&minorversion=...`
 * - `Authorization`: `Bearer` OAuth 2.0 access token
 * - `Accept`: `application/json` (recommended)
 * - OAuth scope: `com.intuit.quickbooks.accounting`
 *
 * @see https://developer.intuit.com/app/developer/qbo/docs/learn/explore-the-quickbooks-online-api/data-queries
 * @see https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/invoice
 */
export const QBO_PRODUCTION_ORIGIN = 'https://quickbooks.api.intuit.com'
export const QBO_SANDBOX_ORIGIN = 'https://sandbox-quickbooks.api.intuit.com'
export const QBO_ACCOUNTING_SCOPE = 'com.intuit.quickbooks.accounting'

const MINOR_VERSION = 75
const PAGE_SIZE = 1000
const MAX_PAGES = 100

export type Invoice = {
  id: string
  number: string
  buyer: string
  issued: string
  due: string
  total: number
  balance: number
  currency: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed QuickBooks API response')
  return value as Record<string, unknown>
}

function asInvoiceList(value: unknown): unknown[] {
  if (value === undefined) return []
  if (Array.isArray(value)) return value
  return [value]
}

function assertFault(body: unknown): void {
  const root = record(body)
  if (!('Fault' in root)) return
  const fault = record(root.Fault)
  const kind = fault.type
  if (typeof kind !== 'string' || !kind) throw new Error('QuickBooks API fault')
  const errors = fault.Error
  if (errors !== undefined && !Array.isArray(errors)) throw new Error('QuickBooks API fault')
  throw new Error(`QuickBooks API fault: ${kind}`)
}

function usdCents(dollars: unknown): number {
  if (typeof dollars !== 'number' || !Number.isFinite(dollars) || dollars < 0)
    throw new Error('Invalid QuickBooks amount')
  const [whole, fraction = ''] = dollars.toFixed(2).split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
  if (!Number.isSafeInteger(cents) || cents / 100 !== dollars)
    throw new Error('Invalid QuickBooks amount')
  return cents
}

function invoiceCurrency(raw: Record<string, unknown>): string {
  const ref = raw.CurrencyRef
  if (ref === undefined) return 'USD'
  const body = record(ref)
  const value = body.value
  if (value !== 'USD') throw new Error('Unsupported QuickBooks currency')
  return 'USD'
}

function mapInvoice(raw: unknown): Invoice {
  const row = record(raw)
  const id = row.Id
  if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error('Invalid QuickBooks invoice')

  const docNumber = row.DocNumber
  const number =
    typeof docNumber === 'string' && docNumber.trim()
      ? docNumber.trim()
      : typeof docNumber === 'number' && Number.isFinite(docNumber)
        ? String(docNumber)
        : ''
  if (!number) throw Error('Missing QuickBooks invoice number')

  const customer = record(row.CustomerRef)
  const buyer = customer.name
  if (typeof buyer !== 'string' || !buyer.trim()) throw new Error('Invalid QuickBooks invoice')

  const issued = row.TxnDate
  const due = row.DueDate
  if (typeof issued !== 'string' || !DATE.test(issued))
    throw new Error('Invalid QuickBooks invoice')
  if (typeof due !== 'string' || !DATE.test(due)) throw new Error('Invalid QuickBooks invoice')

  const currency = invoiceCurrency(row)
  return {
    id,
    number,
    buyer: buyer.trim(),
    issued,
    due,
    total: usdCents(row.TotalAmt),
    balance: usdCents(row.Balance),
    currency,
  }
}

function queryPath(realmId: string): string {
  return `/v3/company/${encodeURIComponent(realmId)}/query`
}

export async function readInvoices(
  get: (url: URL) => Promise<unknown>,
  realmId: string,
  sandbox = false,
): Promise<Invoice[]> {
  if (!realmId) throw new Error('realmId is required')
  if (!/^\d+$/.test(realmId)) throw new Error('Invalid realmId')

  const origin = sandbox ? QBO_SANDBOX_ORIGIN : QBO_PRODUCTION_ORIGIN
  const invoices: Invoice[] = []
  const seenIds = new Set<string>()
  let startPosition = 1

  for (let page = 0; page < MAX_PAGES; page++) {
    const statement = `SELECT * FROM Invoice STARTPOSITION ${startPosition} MAXRESULTS ${PAGE_SIZE}`
    const url = new URL(queryPath(realmId), origin)
    url.searchParams.set('query', statement)
    url.searchParams.set('minorversion', String(MINOR_VERSION))

    const body = await get(url)
    assertFault(body)
    const root = record(body)
    if (!('QueryResponse' in root)) throw new Error('Malformed QuickBooks API response')
    const queryResponse = record(root.QueryResponse)
    const pageInvoices = asInvoiceList(queryResponse.Invoice)
    if (pageInvoices.length > PAGE_SIZE) throw new Error('Malformed QuickBooks invoice page')

    for (const raw of pageInvoices) {
      const mapped = mapInvoice(raw)
      if (seenIds.has(mapped.id)) throw new Error('Duplicate QuickBooks invoice id')
      seenIds.add(mapped.id)
      invoices.push(mapped)
    }

    if (pageInvoices.length < PAGE_SIZE) return invoices

    const next = startPosition + PAGE_SIZE
    if (!Number.isSafeInteger(next) || next <= startPosition)
      throw new Error('Malformed QuickBooks pagination')
    startPosition = next
  }

  throw new Error('QuickBooks pagination limit exceeded')
}
