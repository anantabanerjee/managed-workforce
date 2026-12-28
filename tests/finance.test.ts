import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { finance } from '../src/jobs/finance.ts'

type Invoice = {
  id: string
  number: string
  buyer: string
  issued: string
  due: string
  total: number
  balance: number
  currency: string
}

type Deposit = { id: string; date: string; amount: number; currency: string; memo: string }

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'INV-1042',
  buyer: 'Acme',
  issued: '2024-01-01',
  due: '2024-01-31',
  total: 12500,
  balance: 12500,
  currency: 'USD',
  ...overrides,
})
const deposit = (overrides: Partial<Deposit> = {}): Deposit => ({
  id: 'dep-1',
  date: '2024-02-01',
  amount: 12500,
  currency: 'USD',
  memo: 'INV-1042',
  ...overrides,
})

describe('finance', () => {
  it('resolves a zero balance with proof', () => {
    const result = finance([invoice({ balance: 0 })], [], '2024-02-01')
    assert.deepEqual(result.resolved, ['finance:inv-1'])
    assert.match(result.proof.get('finance:inv-1')?.join(' ') ?? '', /balance/i)
    assert.equal(
      result.cases.some((c) => c.id === 'finance:inv-1'),
      false,
    )
  })

  it('keeps an exact invoice reference and amount in review with an empty draft', () => {
    const result = finance([invoice()], [deposit()], '2024-02-01')
    const row = result.cases.find((c) => c.id === 'finance:inv-1')
    assert.ok(row)
    assert.equal(row.request, '')
  })

  it('drafts an overdue unmatched full balance', () => {
    const result = finance([invoice()], [], '2024-02-01')
    const row = result.cases.find((c) => c.id === 'finance:inv-1')
    assert.ok(row)
    assert.ok(row.request)
  })

  it('does not draft from amount alone or for a partial balance', () => {
    const amountOnly = finance([invoice()], [deposit({ memo: 'February payment' })], '2024-02-01')
    assert.equal(amountOnly.cases.find((c) => c.id === 'finance:inv-1')?.request, '')
    const partial = finance([invoice({ balance: 5000 })], [], '2024-02-01')
    assert.equal(partial.cases.find((c) => c.id === 'finance:inv-1')?.request, '')
  })

  it('rejects declined, malformed, and duplicate records', () => {
    const declined = { ...invoice(), declined: true }
    assert.throws(() => finance([declined], [], '2024-02-01'))
    assert.throws(() => finance([invoice({ due: '2024-02-30' })], [], '2024-02-01'))
    assert.throws(() => finance([invoice(), invoice()], [], '2024-02-01'), /duplicate/i)
    assert.throws(() => finance([invoice()], [deposit(), deposit()], '2024-02-01'), /duplicate/i)
  })
})
