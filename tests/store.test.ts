import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { check, demo } from '../src/check.ts'
import { openStore } from '../src/store.ts'

const NOW = Date.parse('2024-06-01T12:00:00.000Z')
let dir: string
let dbPath: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'store-'))
  dbPath = join(dir, 'cases.sqlite')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('store', () => {
  it('persists cases across close and reopen', () => {
    const first = openStore(dbPath)
    first.sync(check(demo(NOW), NOW), NOW)
    const revision = first.list().find((e) => e.id === '1847')!.revision
    first.close()
    const second = openStore(dbPath)
    assert.equal(second.list().find((e) => e.id === '1847')!.revision, revision)
    second.close()
  })

  it('rejects decide when revision is stale', () => {
    const store = openStore(dbPath)
    store.sync(check(demo(NOW), NOW), NOW)
    const row = store.list().find((e) => e.id === '1847')!
    assert.equal(
      store.decide({ id: '1847', revision: row.revision + 1, action: 'defer', draft: '' }, NOW),
      false,
    )
    store.close()
  })

  it('returns deferred case to review when evidence changes', () => {
    const snap = demo(NOW)
    const store = openStore(dbPath)
    store.sync(check(snap, NOW), NOW)
    const row = store.list().find((e) => e.id === '1851')!
    assert.ok(store.decide({ id: '1851', revision: row.revision, action: 'defer', draft: '' }, NOW))
    snap.shipments.find((s) => s.id === 'A2')!.items.vanilla = 4
    store.sync(check(snap, NOW), NOW)
    assert.equal(store.list().find((e) => e.id === '1851')!.status, 'needs_review')
    store.close()
  })

  it('returns deferred case to review after defer window expires', () => {
    const store = openStore(dbPath)
    store.sync(check(demo(NOW), NOW), NOW)
    const row = store.list().find((e) => e.id === '1847')!
    assert.ok(store.decide({ id: '1847', revision: row.revision, action: 'defer', draft: '' }, NOW))
    assert.equal(store.list().find((e) => e.id === '1847')!.status, 'waiting')
    const later = NOW + 86400001
    store.sync(check(demo(later), later), later)
    assert.equal(store.list().find((e) => e.id === '1847')!.status, 'needs_review')
    store.close()
  })
})
