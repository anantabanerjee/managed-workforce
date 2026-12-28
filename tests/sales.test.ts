import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sales, type Reply, type Sample } from '../src/jobs/sales.ts'

const NOW = Date.parse('2024-06-10T12:00:00.000Z')
const sample = (overrides: Partial<Sample> = {}): Sample => ({
  id: 's1',
  buyer: 'A Buyer',
  email: 'buyer@example.com',
  delivered: '2024-06-01T12:00:00.000Z',
  declined: false,
  hold: false,
  sku: 'widget',
  quantity: 2,
  ...overrides,
})

describe('sales', () => {
  it('creates a follow up case seven days after the latest delivery', () => {
    const result = sales(
      [sample(), sample({ id: 's2', delivered: '2024-06-02T12:00:00.000Z' })],
      [],
      NOW,
    )
    assert.equal(result.cases.length, 1)
    assert.equal(result.cases[0].id, 'sales:buyer@example.com')
    assert.equal(result.cases[0].recipient, 'buyer@example.com')
    assert.ok(result.cases[0].request)
    assert.equal(result.checked, 1)
  })

  it('skips held samples and waits until seven days', () => {
    assert.equal(sales([sample({ hold: true })], [], NOW).checked, 0)
    assert.equal(sales([sample({ delivered: '2024-06-04T12:00:00.000Z' })], [], NOW).checked, 0)
  })

  it('resolves only replies received after delivery', () => {
    const replies: Reply[] = [{ email: 'buyer@example.com', at: '2024-06-01T11:00:00.000Z' }]
    assert.equal(sales([sample()], replies, NOW).cases.length, 1)
    replies.push({ email: 'buyer@example.com', at: '2024-06-03T12:00:00.000Z' })
    const result = sales([sample()], replies, NOW)
    assert.deepEqual(result.resolved, ['sales:buyer@example.com'])
    assert.match(result.proof.get('sales:buyer@example.com')?.[0] ?? '', /Reply received/)
  })

  it('resolves declines with proof', () => {
    const result = sales([sample({ declined: true })], [], NOW)
    assert.deepEqual(result.resolved, ['sales:buyer@example.com'])
    assert.match(result.proof.get('sales:buyer@example.com')?.[0] ?? '', /Declined sample s1/)
  })
})
