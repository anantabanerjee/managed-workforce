/** node scripts/smoke.ts [baseUrl] — default http://127.0.0.1:4317 */
import assert from 'node:assert/strict'
const DEFAULT = 'http://127.0.0.1:4317',
  HEALTH = new Set(['ok', 'incomplete']),
  STATUS = new Set(['needs_review', 'waiting', 'completed'])
const raw = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? DEFAULT
let base: string
try {
  const u = new URL(raw)
  assert.equal(u.protocol, 'http:')
  base = u.origin
} catch {
  console.error(`Invalid base URL: ${raw}`)
  process.exit(2)
}
const get = (path: string) =>
  fetch(`${base}${path}`).catch((e) => {
    throw new Error(`GET ${base}${path}: ${e instanceof Error ? e.message : e}`)
  })
const needStr = (o: Record<string, unknown>, k: string) => {
  assert.equal(typeof o[k], 'string', k)
  assert.ok((o[k] as string).length, `${k} non-empty`)
}
;(async () => {
  const root = await get('/'),
    html = await root.text()
  assert.equal(root.status, 200)
  assert.match(root.headers.get('content-type') ?? '', /text\/html/i)
  assert.match(html, /<html\b/i)
  assert.match(html, /\bToday\b/i)
  const api = await get('/api/today')
  assert.equal(api.status, 200)
  assert.match(api.headers.get('content-type') ?? '', /application\/json/i)
  const j = (await api.json()) as Record<string, unknown>
  needStr(j, 'business')
  needStr(j, 'employee')
  assert.ok(
    HEALTH.has(j.health as string) &&
      Number.isInteger(j.checked) &&
      (j.checked as number) >= 0 &&
      Array.isArray(j.cases),
  )
  for (const c of j.cases as Record<string, unknown>[]) {
    for (const k of ['id', 'title', 'draft'] as const) needStr(c, k)
    assert.ok(
      Number.isInteger(c.revision) && (c.revision as number) >= 0 && STATUS.has(c.status as string),
    )
    assert.ok(
      Array.isArray(c.evidence) && (c.evidence as unknown[]).every((e) => typeof e === 'string'),
    )
  }
  console.log(`smoke ok · ${base} · checked=${j.checked} · cases=${(j.cases as unknown[]).length}`)
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
