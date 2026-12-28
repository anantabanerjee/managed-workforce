import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { check, demo } from './check.ts'
import { openStore } from './store.ts'

const port = Number(process.env.PORT || 4317)
const host = '127.0.0.1:' + port
const file = process.env.ORDER_SNAPSHOT
const dir = process.env.DATA_DIR || '.data'
mkdirSync(dir, { recursive: true, mode: 0o700 })
const db = openStore(dir + (file ? '/orders.sqlite' : '/demo.sqlite'))
const tracking = () => !file && db.list().some((c) => c.id === '1842' && c.status === 'completed')
let checkedAt: string | null = null,
  checked = 0,
  health = 'incomplete'
function run(tracked = tracking()) {
  const now = Date.now()
  try {
    const data = file ? JSON.parse(readFileSync(file, 'utf8')) : demo(now, tracked)
    const result = check(data, now)
    db.sync(result, now)
    checkedAt = new Date(now).toISOString()
    checked = result.checked
    health = 'ok'
  } catch (error) {
    health = 'incomplete'
    checked = 0
    checkedAt = null
    console.error('Check failed:', error instanceof Error ? error.message : 'Invalid input')
  }
}
function today() {
  return {
    business: file ? 'Order review' : 'Clover Foods',
    employee: 'Marnie',
    demo: !file,
    checkedAt,
    checked,
    health,
    cases: db.list(),
  }
}
run()
if (process.argv.includes('--check')) {
  console.log(JSON.stringify(today(), null, 2))
  db.close()
  process.exit(health === 'ok' ? 0 : 1)
}

const assets = new Map([
  ['/', 'text/html'],
  ['/style.css', 'text/css'],
  ['/app.js', 'text/javascript'],
])
createServer(async (req, res) => {
  const url = req.url || '/'
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  function reply(code: number, value: unknown) {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  try {
    if (req.headers.host !== host) return reply(403, { error: 'Local access only' })
    if (req.method === 'GET') {
      if (url === '/api/today') return reply(200, today())
      const type = assets.get(url)
      if (type) {
        const data = readFileSync(
          new URL('../public' + (url === '/' ? '/index.html' : url), import.meta.url),
        )
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        return res.end(data)
      }
    }
    if (req.method === 'POST') {
      if (
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return reply(403, { error: 'Refresh this page and try again.' })
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 20000) return reply(413, { error: 'Draft too long.' })
      }
      const data = JSON.parse(raw)
      if (url === '/api/decision') {
        run()
        if (health !== 'ok' || !db.decide(data, Date.now()))
          return reply(409, { error: 'Review the latest records before deciding.' })
      } else if (url === '/api/check') {
        run()
        if (health !== 'ok') return reply(503, today())
      } else if (!file && url === '/api/demo' && ['reset', 'tracking'].includes(data?.action)) {
        if (data.action === 'reset') db.reset()
        run(data.action === 'tracking')
      } else return reply(404, { error: 'Unknown action' })
      return reply(200, today())
    }
    reply(404, { error: 'Not found' })
  } catch (error) {
    reply(error instanceof SyntaxError ? 400 : 500, { error: 'Could not complete this request.' })
  }
}).listen(port, '127.0.0.1', () => console.log('Open http://' + host))
setInterval(() => run(), 60000).unref()
