import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { get } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { demo } from '../src/check.ts'

const dir = mkdtempSync(join(tmpdir(), 'review-'))
const file = join(dir, 'orders.json')
const port = String(40000 + (process.pid % 20000))
const base = 'http://127.0.0.1:' + port
const restore = () => writeFileSync(file, JSON.stringify(demo(Date.now())))
restore()
const child = spawn(process.execPath, ['src/server.ts'], {
  env: { ...process.env, PORT: port, DATA_DIR: dir, ORDER_SNAPSHOT: file },
})
before(async () => {
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('Server exited')
    }),
  ])
})
after(async () => {
  if (child.exitCode === null) {
    child.kill()
    await once(child, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
})
function post(body: string, origin = base, type = 'application/json', path = '/api/decision') {
  return fetch(base + path, { method: 'POST', headers: { origin, 'content-type': type }, body })
}
test('rejects foreign host and cross-origin decisions', async () => {
  const req = get(base, { headers: { host: 'example.org' } })
  const [res] = await once(req, 'response')
  res.resume()
  assert.equal(res.statusCode, 403)
  assert.equal((await post('{}', 'https://example.org')).status, 403)
})
test('rejects malformed requests', async () => {
  assert.equal((await post('{')).status, 400)
  assert.equal((await post('{}', base, 'text/plain')).status, 403)
})
test('approves a draft only once', async () => {
  const { cases } = await (await fetch(base + '/api/today')).json()
  const row = cases[0]
  const body = JSON.stringify({ ...row, action: 'approve', draft: 'Please confirm tracking.' })
  const result = await (await post(body)).json()
  assert.equal(result.cases.find((c: { id: string }) => c.id === row.id).status, 'waiting')
  assert.equal((await post(body)).status, 409)
})
test('missing feed blocks decisions until recovery', async () => {
  const check = () => post('{}', base, 'application/json', '/api/check')
  const { cases } = await (await check()).json()
  const body = JSON.stringify({
    ...cases.find((c: { status: string }) => c.status === 'needs_review'),
    action: 'defer',
  })
  rmSync(file)
  const res = await check()
  assert.equal(res.status, 503)
  assert.equal((await res.json()).checked, 0)
  assert.equal((await post(body)).status, 409)
  restore()
  assert.equal((await post(body)).status, 200)
})
