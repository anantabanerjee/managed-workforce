import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { stock, type Stock } from '../src/jobs/stock.ts'
import type { Sample } from '../src/jobs/sales.ts'

const sample = (sku: string, quantity: number, extra: Partial<Sample> = {}): Sample => ({
  id: 'sample-1',
  buyer: 'Buyer',
  email: 'buyer@example.com',
  delivered: '',
  declined: false,
  hold: true,
  sku,
  quantity,
  ...extra,
})

describe('stock', () => {
  it('sums held demand and flags short or missing inventory without counting incoming', () => {
    const inventory: Stock[] = [{ sku: 'A', available: 2, incoming: 20 }]
    const result = stock([sample('A', 2), sample('A', 2), sample('B', 1)], inventory)
    assert.deepEqual(
      result.cases.map((row) => row.id),
      ['stock:A', 'stock:B'],
    )
    assert.match(result.cases[0].summary, /only 2 is available/)
    assert.equal(result.cases[1].issue, 'Stock quantity unknown')
    assert.deepEqual(result.resolved, [])
  })

  it('ignores released, delivered and declined demand and resolves only with sufficient confirmed availability', () => {
    const result = stock(
      [
        sample('A', 4),
        sample('A', 99, { hold: false }),
        sample('A', 99, { delivered: '2026-01-01T00:00:00Z' }),
        sample('A', 99, { declined: true }),
      ],
      [{ sku: 'A', available: 4, incoming: 0 }],
    )
    assert.deepEqual(result.cases, [])
    assert.deepEqual(result.resolved, ['stock:A'])
    assert.match(result.proof.get('stock:A')?.[0] ?? '', /available 4/)
  })
})
