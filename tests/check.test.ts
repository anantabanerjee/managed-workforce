import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { check, demo, type Snapshot } from '../src/check.ts'

const NOW = Date.parse('2024-06-01T12:00:00.000Z')

function clone(s: Snapshot): Snapshot {
  return structuredClone(s)
}

describe('check', () => {
  it('resolves orders fulfilled across split shipments', () => {
    const { resolved, cases } = check(demo(NOW), NOW)
    assert.ok(resolved.includes('1853'))
    assert.ok(!cases.some((c) => c.id === '1853'))
  })

  it('flags missing warehouse evidence for due sale orders', () => {
    const { cases } = check(demo(NOW), NOW)
    const row = cases.find((c) => c.id === '1847')
    assert.ok(row)
    assert.equal(row.issue, 'No shipment found')
    assert.ok(row.evidence.some((e) => e.startsWith('Order #1847')))
    assert.equal(row.evidence.length, 1)
  })

  it('rejects stale captures and duplicate record ids', () => {
    const base = demo(NOW)
    const stale = clone(base)
    stale.captured = new Date(NOW - 86400000 * 2).toISOString()
    assert.throws(() => check(stale, NOW), /stale records/)

    const dup = clone(base)
    dup.orders.push({ ...dup.orders[0] })
    assert.throws(() => check(dup, NOW), /duplicate record/)
  })

  it('skips hold, sample, and not-yet-due sale orders', () => {
    const data = clone(demo(NOW))
    data.orders.push({
      id: '9001',
      buyer: 'Vault Hold Co',
      kind: 'hold',
      due: new Date(NOW - 3600000).toISOString(),
      items: { gear: 1 },
    })
    data.orders.push({
      id: '9002',
      buyer: 'Future Buyer',
      kind: 'sale',
      due: new Date(NOW + 3600000).toISOString(),
      items: { gear: 1 },
    })
    const { cases, resolved } = check(data, NOW)
    assert.ok(!cases.some((c) => c.id === '9001' || c.id === '9002'))
    assert.ok(!resolved.includes('9001'))
    assert.ok(!resolved.includes('9002'))
    assert.ok(!cases.some((c) => c.id === '1856'))
  })

  it('clears missing-tracking cases when tracking is present', () => {
    const missing = check(demo(NOW), NOW)
    const issue = missing.cases.find((c) => c.id === '1842')
    assert.ok(issue)
    assert.equal(issue.issue, 'Tracking is missing')
    assert.ok(issue.evidence.some((e) => e.includes('No tracking')))

    const tracked = check(demo(NOW, true), NOW)
    assert.ok(tracked.resolved.includes('1842'))
    assert.ok(!tracked.cases.some((c) => c.id === '1842'))
  })
})
