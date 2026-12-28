import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { teamStore, type Team } from '../src/team.ts'

let dir: string
let dbPath: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'team-'))
  dbPath = join(dir, 'team.sqlite')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function open(demo = false) {
  const db = new DatabaseSync(dbPath)
  return { db, store: teamStore(db, demo) }
}

function fullTeam(base: Team): Team {
  return structuredClone(base)
}

describe('team', () => {
  it('seeds demo defaults and empty production defaults', (t) => {
    const demo = open(true)
    t.after(() => demo.db.close())
    const prodDb = new DatabaseSync(join(dir, 'prod.sqlite'))
    const prod = { db: prodDb, store: teamStore(prodDb, false) }
    t.after(() => prod.db.close())

    const demoTeam = demo.store.get()
    assert.equal(demoTeam.business, 'Clover Foods')
    assert.ok(demoTeam.contacts.every((c) => c.email.endsWith('@example.com')))
    assert.equal(demoTeam.revision, 0)
    assert.equal(demoTeam.intervalMinutes, 15)

    const prodTeam = prod.store.get()
    assert.equal(prodTeam.business, '')
    assert.deepEqual(prodTeam.contacts, [])
    assert.equal(prodTeam.agents.length, 6)
    assert.deepEqual(
      prodTeam.agents.map((a) => a.id),
      ['fulfillment', 'quantity', 'tracking', 'sales', 'stock', 'finance'],
    )
    assert.ok(prodTeam.agents.every((a) => a.enabled))
    assert.ok(prodTeam.agents.every((a) => a.template.includes('{request}')))
  })

  it('persists saves with atomic revision bumps', (t) => {
    const { db, store } = open(false)
    t.after(() => db.close())
    const start = store.get()
    const saved = store.save(fullTeam(start))
    assert.equal(saved.revision, 1)
    assert.equal(store.get().revision, 1)
    const updated = store.save({
      ...store.get(),
      business: 'Acme',
      revision: 1,
    })
    assert.equal(updated.business, 'Acme')
    assert.equal(updated.revision, 2)
  })

  it('rejects stale revisions and invalid payloads', (t) => {
    const { db, store } = open(false)
    t.after(() => db.close())
    const team = store.get()
    assert.throws(() => store.save({ ...team, revision: 1 }), /Stale team revision/)
    assert.throws(() => store.save(null), /Invalid team/)
    assert.throws(
      () =>
        store.save({
          ...team,
          intervalMinutes: 4,
        }),
      /Invalid team/,
    )
    assert.throws(
      () =>
        store.save({
          ...team,
          agents: team.agents.map((a, i) => (i === 0 ? { ...a, template: 'no placeholders' } : a)),
        }),
      /Invalid team/,
    )
  })

  it('enforces fixed agents, roles, and contact linkage', (t) => {
    const { db, store } = open(false)
    t.after(() => db.close())
    let team = store.get()
    team = store.save({
      ...team,
      contacts: [{ name: 'Ops', email: 'ops@example.com', role: 'Warehouse' }],
      agents: team.agents.map((a) =>
        a.id === 'tracking'
          ? { ...a, name: 'Trace', contact: 'ops@example.com' }
          : { ...a, contact: '' },
      ),
    })
    const tracking = team.agents.find((a) => a.id === 'tracking')!
    assert.equal(tracking.name, 'Trace')
    assert.equal(tracking.role, 'Tracking')
    assert.throws(() => {
      store.save({
        ...store.get(),
        agents: team.agents.map((a) => ({ ...a, contact: 'missing@example.com' })),
      })
    }, /Invalid team/)
  })

  it('rejects duplicate contacts and prototype keys', (t) => {
    const { db, store } = open(false)
    t.after(() => db.close())
    const team = store.get()
    assert.throws(
      () =>
        store.save({
          ...team,
          contacts: [
            { name: 'A', email: 'a@example.com', role: 'One' },
            { name: 'B', email: 'a@example.com', role: 'Two' },
          ],
        }),
      /Invalid team/,
    )
    assert.throws(
      () =>
        store.save({
          ...team,
          ['__proto__']: { polluted: true },
        } as Team & { __proto__: unknown }),
      /Invalid team/,
    )
  })

  it('rolls back when persistence fails mid-save', (t) => {
    const { db, store } = open(false)
    t.after(() => db.close())
    const team = store.get()
    store.save({ ...team, business: 'First', revision: 0 })
    db.exec(`CREATE TRIGGER block_team BEFORE INSERT ON team
      BEGIN SELECT RAISE(ABORT, 'team locked'); END`)
    assert.throws(
      () => store.save({ ...store.get(), business: 'Second', revision: 1 }),
      /team locked/,
    )
    assert.equal(store.get().business, 'First')
    assert.equal(store.get().revision, 1)
    db.exec('DROP TRIGGER block_team')
  })

  it('strips source and health from UI payloads', (t) => {
    const { db, store } = open(true)
    t.after(() => db.close())
    const team = store.get()
    const saved = store.save({
      ...team,
      source: { broken: true },
      health: 'ok',
      business: 'North Farm',
    } as Team & { source: unknown; health: string })
    assert.equal(saved.business, 'North Farm')
    assert.equal('source' in saved, false)
    assert.equal('health' in saved, false)
  })
})
