import { teamStore } from './team.ts'
import { DatabaseSync } from 'node:sqlite'
import type { check } from './check.ts'

import { decide as transition, type Entry, type Decision } from './decision.ts'
export function openStore(path: string, demo = false) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS history(revision INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER, id TEXT, event TEXT, detail TEXT);`)
  const select = db.prepare('SELECT body FROM cases WHERE id=?')
  const put = db.prepare('INSERT OR REPLACE INTO cases VALUES(?,?)')
  const log = db.prepare('INSERT INTO history(at,id,event,detail) VALUES(?,?,?,?)')
  function get(id: string): Entry | undefined {
    const row = select.get(id)
    return row && JSON.parse(String(row.body))
  }
  function save(entry: Entry, event: string, now: number) {
    entry.revision = Number(log.run(now, entry.id, event, entry.draft).lastInsertRowid)
    put.run(entry.id, JSON.stringify(entry))
  }
  function transaction<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return {
    team: teamStore(db, demo),
    sync(result: ReturnType<typeof check>, now: number) {
      transaction(() => {
        const active = new Set(result.cases.map((c) => c.id))
        for (const record of db
          .prepare("SELECT body FROM cases WHERE json_extract(body,'$.status') != 'completed'")
          .all()) {
          const entry: Entry = JSON.parse(String(record.body))
          if (
            !active.has(entry.id) &&
            !result.proof.has(entry.id) &&
            entry.reason !== 'Outside the current check.'
          ) {
            save(
              {
                ...entry,
                status: 'waiting',
                reason: 'Outside the current check.',
                until: 0,
                original: '',
              },
              'unverified',
              now,
            )
          }
        }
        for (const finding of result.cases) {
          const old = get(finding.id)
          const original = JSON.stringify(finding)
          if (
            old?.original === original &&
            old.status !== 'completed' &&
            (!old.until || old.until > now)
          )
            continue
          save(
            { ...finding, original, revision: 0, status: 'needs_review', reason: '', until: 0 },
            'review',
            now,
          )
        }
        for (const id of result.resolved) {
          const old = get(id)
          if (old && old.status !== 'completed')
            save(
              {
                ...old,
                evidence: result.proof.get(id)!,
                status: 'completed',
                reason: id.startsWith('finance:')
                  ? 'QuickBooks now shows a zero balance.'
                  : id.startsWith('stock:')
                    ? 'Available stock covers held requests.'
                    : id.startsWith('sales:')
                      ? 'No follow-up needed.'
                      : 'Quantities match and tracking is on file.',
                until: 0,
              },
              'resolved',
              now,
            )
        }
      })
    },
    decide(d: Decision, now: number) {
      return transaction(() => {
        const row = typeof d?.id === 'string' ? get(d.id) : undefined
        const next = transition(row, d, now)
        if (!next) return false
        save(next, d.action, now)
        return true
      })
    },
    list: () =>
      db
        .prepare('SELECT body FROM cases ORDER BY rowid')
        .all()
        .map((r) => {
          const { original, ...entry }: Entry = JSON.parse(String(r.body))
          return { ...entry, paused: !original }
        }),
    reset: () => transaction(() => db.exec('DELETE FROM cases; DELETE FROM history')),
    close: () => db.close(),
  }
}
