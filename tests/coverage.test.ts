import test from 'node:test'
import assert from 'node:assert/strict'
import { check, demo } from '../src/check.ts'
import { openStore } from '../src/store.ts'

test('missing source rows suspend old decisions until evidence returns', (t) => {
  const db = openStore(':memory:')
  t.after(() => db.close())
  const now = Date.now()
  const data = demo(now)
  db.sync(check(data, now), now)
  const first = db.list().find((c) => c.id === '1842')!
  data.orders = data.orders.filter((o) => o.id !== first.id)
  assert.throws(() => check(data, now), /Unknown order/)
  data.shipments = data.shipments.filter((r) => r.order !== first.id)
  db.sync(check(data, now), now)
  const paused = db.list().find((c) => c.id === first.id)!
  assert.equal(paused.status, 'waiting')
  assert.equal(paused.paused, true)
  assert.equal(db.decide({ ...first, action: 'approve' }, now), false)
  assert.equal(db.decide({ ...paused, action: 'reopen' }, now), false)
  db.sync(check(demo(now, true), now), now)
  const closed = db.list().find((c) => c.id === first.id)!
  assert.equal(closed.status, 'completed')
  assert.match(closed.evidence.join(' '), /DEMO-11/)
})
