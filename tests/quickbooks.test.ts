import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  QBO_ACCOUNTING_SCOPE,
  QBO_PRODUCTION_ORIGIN,
  QBO_SANDBOX_ORIGIN,
  readInvoices,
} from '../src/sources/quickbooks.ts'

function qboInvoice(overrides: Record<string, unknown> = {}) {
  return {
    Id: '42',
    DocNumber: '1037',
    TxnDate: '2024-06-01',
    DueDate: '2024-07-01',
    TotalAmt: 362.07,
    Balance: 362.07,
    CustomerRef: { value: '1', name: 'North Street Market' },
    ...overrides,
  }
}

describe('readInvoices', () => {
  it('queries production with pagination and maps USD invoice fields', async () => {
    const urls: URL[] = []
    const first = Array.from({ length: 1000 }, (_, i) =>
      qboInvoice({
        Id: String(i + 1),
        DocNumber: String(1000 + i),
        TotalAmt: 10.5,
        Balance: i === 999 ? 0 : 10.5,
      }),
    )
    const get = async (url: URL) => {
      urls.push(new URL(url))
      const start = Number(url.searchParams.get('query')?.match(/STARTPOSITION (\d+)/)?.[1])
      if (start === 1) {
        return { QueryResponse: { Invoice: first, startPosition: 1, maxResults: 1000 } }
      }
      return {
        QueryResponse: {
          Invoice: [
            qboInvoice({
              Id: '1001',
              DocNumber: '2000',
              TotalAmt: 19.99,
              Balance: 0,
            }),
          ],
          startPosition: 1001,
          maxResults: 1000,
        },
      }
    }

    const invoices = await readInvoices(get, '123456789012345')
    assert.equal(urls.length, 2)
    assert.equal(urls[0].origin, QBO_PRODUCTION_ORIGIN)
    assert.equal(urls[0].pathname, '/v3/company/123456789012345/query')
    assert.match(urls[0].searchParams.get('query') ?? '', /STARTPOSITION 1 MAXRESULTS 1000/)
    assert.match(urls[1].searchParams.get('query') ?? '', /STARTPOSITION 1001 MAXRESULTS 1000/)
    assert.equal(urls[0].searchParams.get('minorversion'), '75')
    assert.equal(invoices.length, 1001)
    assert.deepEqual(invoices[0], {
      id: '1',
      number: '1000',
      buyer: 'North Street Market',
      issued: '2024-06-01',
      due: '2024-07-01',
      total: 1050,
      balance: 1050,
      currency: 'USD',
    })
    assert.deepEqual(invoices[999], {
      id: '1000',
      number: '1999',
      buyer: 'North Street Market',
      issued: '2024-06-01',
      due: '2024-07-01',
      total: 1050,
      balance: 0,
      currency: 'USD',
    })
    assert.equal(invoices[1000].total, 1999)
    assert.equal(invoices[1000].balance, 0)
  })

  it('uses the sandbox host when requested', async () => {
    const url = await new Promise<URL>((resolve) => {
      void readInvoices(
        async (u) => {
          resolve(u)
          return { QueryResponse: { Invoice: [] } }
        },
        '9',
        true,
      )
    })
    assert.equal(url.origin, QBO_SANDBOX_ORIGIN)
  })

  it('documents the accounting OAuth scope constant', () => {
    assert.equal(QBO_ACCOUNTING_SCOPE, 'com.intuit.quickbooks.accounting')
  })

  it('rejects invalid realmId values', async () => {
    await assert.rejects(
      readInvoices(async () => ({}), ''),
      /realmId is required/,
    )
    await assert.rejects(
      readInvoices(async () => ({}), 'abc'),
      /Invalid realmId/,
    )
  })

  it('surfaces Intuit Fault envelopes', async () => {
    await assert.rejects(
      readInvoices(
        async () => ({
          Fault: {
            type: 'ValidationFault',
            Error: [{ Message: 'Bad query', Detail: 'Syntax error', code: '4000', element: '' }],
          },
          time: '2024-01-01T00:00:00.000-08:00',
        }),
        '1',
      ),
      /QuickBooks API fault: ValidationFault/,
    )
  })

  it('rejects duplicate invoice ids across pages', async () => {
    await assert.rejects(
      readInvoices(async (url) => {
        const start = Number(url.searchParams.get('query')?.match(/STARTPOSITION (\d+)/)?.[1])
        if (start === 1) {
          return {
            QueryResponse: {
              Invoice: Array.from({ length: 1000 }, () => qboInvoice({ Id: '7' })),
            },
          }
        }
        return { QueryResponse: { Invoice: [] } }
      }, '1'),
      /Duplicate QuickBooks invoice id/,
    )
  })

  it('rejects non-USD currency and ignores address or email fields', async () => {
    await assert.rejects(
      readInvoices(
        async () => ({
          QueryResponse: {
            Invoice: [
              {
                ...qboInvoice(),
                CurrencyRef: { value: 'EUR', name: 'Euro' },
                BillAddr: { Line1: '123 Main', City: 'Town' },
                BillEmail: { Address: 'secret@example.com' },
              },
            ],
          },
        }),
        '1',
      ),
      /Unsupported QuickBooks currency/,
    )
  })

  it('stops paginating after the hard page limit', async () => {
    let calls = 0
    await assert.rejects(
      readInvoices(async () => {
        calls++
        return {
          QueryResponse: {
            Invoice: Array.from({ length: 1000 }, (_, i) =>
              qboInvoice({ Id: String(calls * 1000 + i) }),
            ),
          },
        }
      }, '1'),
      /QuickBooks pagination limit exceeded/,
    )
    assert.equal(calls, 100)
  })
})
