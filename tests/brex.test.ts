import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BREX_API_ORIGIN, BREX_CASH_TRANSACTIONS_PATH, readDeposits } from '../src/sources/brex.ts'

const ACCOUNT = 'cash_acct_01'
const SINCE = '2024-06-01'

function cashTxn(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ctxn_in_1',
    description: 'ACH from Acme',
    amount: { amount: 50_000, currency: 'USD' },
    initiated_at_date: '2024-06-02',
    posted_at_date: '2024-06-03',
    type: 'PAYMENT',
    ...overrides,
  }
}

describe('readDeposits', () => {
  it('requests the documented cash transactions endpoint with scope-oriented query params', async () => {
    const urls: URL[] = []
    const first = Array.from({ length: 1000 }, (_, i) =>
      cashTxn({ id: `ctxn_page1_${i}`, posted_at_date: '2024-06-05' }),
    )
    const get = async (url: URL) => {
      urls.push(new URL(url))
      if (!url.searchParams.has('cursor')) return { items: first, next_cursor: 'cur_2' }
      return {
        items: [cashTxn({ id: 'ctxn_page2_0', amount: { amount: 100, currency: 'USD' } })],
      }
    }

    const deposits = await readDeposits(get, ACCOUNT, SINCE)
    assert.equal(urls.length, 2)
    assert.equal(
      urls[0].origin + urls[0].pathname,
      `${BREX_API_ORIGIN}${BREX_CASH_TRANSACTIONS_PATH}/${ACCOUNT}`,
    )
    assert.equal(urls[0].searchParams.get('limit'), '1000')
    assert.equal(urls[0].searchParams.get('posted_at_start'), `${SINCE}T00:00:00.000Z`)
    assert.equal(urls[0].searchParams.get('cursor'), null)
    assert.equal(urls[1].searchParams.get('cursor'), 'cur_2')
    assert.equal(deposits.length, 1001)
    assert.deepEqual(deposits[1000], {
      id: 'ctxn_page2_0',
      date: '2024-06-03',
      amount: 100,
      currency: 'USD',
      memo: 'ACH from Acme',
    })
  })

  it('maps positive USD inbound cash and skips outbound debits', async () => {
    const deposits = await readDeposits(
      async () => ({
        items: [
          cashTxn(),
          cashTxn({
            id: 'ctxn_out_1',
            amount: { amount: -25_00, currency: 'USD' },
            description: 'Vendor payment',
          }),
          cashTxn({
            id: 'ctxn_div_1',
            type: 'DIVIDEND',
            amount: { amount: 12_34, currency: 'USD' },
            posted_at_date: '2024-06-10',
            description: 'Dividend',
          }),
        ],
      }),
      ACCOUNT,
      SINCE,
    )
    assert.deepEqual(deposits, [
      {
        id: 'ctxn_in_1',
        date: '2024-06-03',
        amount: 50_000,
        currency: 'USD',
        memo: 'ACH from Acme',
      },
      {
        id: 'ctxn_div_1',
        date: '2024-06-10',
        amount: 12_34,
        currency: 'USD',
        memo: 'Dividend',
      },
    ])
  })

  it('treats since as inclusive on posted_at_date and rejects missing amounts', async () => {
    await assert.rejects(
      readDeposits(async () => ({ items: [cashTxn({ amount: undefined })] }), ACCOUNT, SINCE),
      /amount/,
    )
    const deposits = await readDeposits(
      async () => ({
        items: [
          cashTxn({ id: 'ctxn_on_since', posted_at_date: SINCE }),
          cashTxn({ id: 'ctxn_before', posted_at_date: '2024-05-31' }),
        ],
      }),
      ACCOUNT,
      SINCE,
    )
    assert.deepEqual(
      deposits.map((d) => d.id),
      ['ctxn_on_since'],
    )
  })

  it('rejects bad since, malformed payloads, duplicates, and pagination faults', async () => {
    await assert.rejects(
      readDeposits(async () => ({ items: [] }), '', SINCE),
      /accountId/,
    )
    await assert.rejects(
      readDeposits(async () => ({ items: [] }), ACCOUNT, '2024-02-30'),
      /since/,
    )
    await assert.rejects(
      readDeposits(async () => ({}), ACCOUNT, SINCE),
      /Missing Brex cash transactions list/,
    )
    await assert.rejects(
      readDeposits(async () => ({ items: [cashTxn(), cashTxn()] }), ACCOUNT, SINCE),
      /Duplicate Brex transaction id/,
    )
    await assert.rejects(
      readDeposits(
        async () => ({
          items: [cashTxn({ amount: { amount: 100, currency: 'EUR' } })],
        }),
        ACCOUNT,
        SINCE,
      ),
      /Unsupported Brex deposit currency/,
    )

    const full = Array.from({ length: 1000 }, (_, i) =>
      cashTxn({ id: `ctxn_full_${i}`, posted_at_date: '2024-06-15' }),
    )
    await assert.rejects(
      readDeposits(async () => ({ items: full }), ACCOUNT, SINCE),
      /Incomplete Brex pagination/,
    )

    let pages = 0
    await assert.rejects(
      readDeposits(
        async () => {
          pages++
          return {
            items: [cashTxn({ id: `ctxn_loop_${pages}`, posted_at_date: '2024-06-15' })],
            next_cursor: 'stuck',
          }
        },
        ACCOUNT,
        SINCE,
      ),
      /Repeated Brex pagination cursor/,
    )
  })
})
