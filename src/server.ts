import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { review, examples } from './work.ts'
import { financeInputs } from './sources/finance.ts'
import { live } from './sources/live.ts'
import { suggest } from './drafting.ts'
import { demo } from './check.ts'
import { openStore } from './store.ts'

const port = Number(process.env.PORT || 4317)
const host = '127.0.0.1:' + port
const file = process.env.ORDER_SNAPSHOT
const dir = process.env.DATA_DIR || '.data'
mkdirSync(dir, { recursive: true, mode: 0o700 })
const connected = process.env.ORDER_SOURCE === 'live'
if ((process.env.ORDER_SOURCE && !connected) || (connected && file))
  throw Error('Select either live connections or a snapshot')
const money = process.env.FINANCE_SOURCE === 'live'
if ((process.env.FINANCE_SOURCE && !money) || (money && file))
  throw Error('Choose a snapshot or live finance')
const isDemo = !connected && !file && !money
const db = openStore(
  dir +
    (money
      ? connected
        ? '/combined.sqlite'
        : '/finance.sqlite'
      : connected
        ? '/connected.sqlite'
        : file
          ? '/orders.sqlite'
          : '/demo.sqlite'),
  isDemo,
)
const model = process.env.OLLAMA_MODEL
const orderSource = connected
  ? 'Faire + Kentro' +
    (process.env.SAMPLE_SHEET_ID ? ' + Sheets' : '') +
    (process.env.GMAIL_LABEL_ID ? ' + Gmail' : '')
  : file
    ? 'Local snapshot'
    : 'Fictional demo'
const source = money ? (connected ? orderSource + ' + ' : '') + 'QuickBooks + Brex' : orderSource
let checkedAt: string | null = null,
  checked = 0,
  health = 'incomplete',
  lastAttempt = 0
let pending: Promise<void> | undefined
let coverage = ''
function run(action?: string) {
  if (pending) return pending
  pending = refresh(action).finally(() => {
    pending = undefined
  })
  return pending
}
async function refresh(action?: string) {
  lastAttempt = Date.now()
  try {
    const inputs = connected
      ? await live(process.env)
      : money
        ? {
            orders: [],
            shipments: [],
            complete: true,
            captured: new Date(lastAttempt).toISOString(),
          }
        : file
          ? JSON.parse(readFileSync(file, 'utf8'))
          : {
              ...demo(
                lastAttempt,
                action === 'tracking' ||
                  db.list().some((c) => c.id === '1842' && c.status === 'completed'),
              ),
              ...examples(lastAttempt),
            }
    if (
      isDemo &&
      (action === 'settle' ||
        db.list().some((c) => c.id === 'finance:D1' && c.status === 'completed'))
    )
      inputs.invoices[0].balance = 0
    if (money) Object.assign(inputs, await financeInputs(process.env))
    const team = db.team.get()
    const now = Date.now()
    const result = review(inputs, team, now)
    db.sync(result, now)
    const paused = team.agents.filter((a) => !a.enabled).map((a) => a.role)
    const missing = []
    if (!inputs.invoices) missing.push('receivables')
    if (money && !connected) missing.push('orders')
    if (!inputs.samples || !inputs.replies) missing.push('sample replies')
    if (!inputs.samples || !inputs.inventory) missing.push('inventory')
    coverage = [
      paused.length ? 'Paused: ' + paused.join(', ') : '',
      missing.length ? 'Not connected: ' + missing.join(', ') : '',
    ]
      .filter(Boolean)
      .join(' · ')
    checkedAt = new Date(now).toISOString()
    checked = result.checked
    health = 'ok'
  } catch (error) {
    health = 'incomplete'
    checked = 0
    checkedAt = null
    console.error(
      'Check failed:',
      money
        ? 'Check QuickBooks and Brex access or input data.'
        : error instanceof Error && !file
          ? error.message
          : 'Invalid snapshot',
    )
  }
}
function profile() {
  return { ...db.team.get(), source, health }
}
function today() {
  return {
    business: db.team.get().business || 'My business',
    employee: 'Marnie',
    demo: isDemo,
    checkedAt,
    checked,
    health,
    coverage,
    ai: !!model,
    cases: db.list(),
  }
}
if (process.argv.includes('--check')) {
  await run()
  console.log(JSON.stringify(today(), null, 2))
  db.close()
  process.exit(health === 'ok' ? 0 : 1)
}

const assets = new Map([
  ['/', 'text/html'],
  ['/team', 'text/html'],
  ['/team.js', 'text/javascript'],
  ['/team.css', 'text/css'],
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
      if (url === '/api/team') return reply(200, profile())
      if (url === '/api/today') return reply(200, today())
      const type = assets.get(url)
      if (type) {
        const data = readFileSync(
          new URL(
            '../public' + (url === '/' ? '/index.html' : url === '/team' ? '/team.html' : url),
            import.meta.url,
          ),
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
        if (raw.length > (url === '/api/team' ? 150000 : 20000))
          return reply(413, { error: 'Draft too long.' })
      }
      const data = JSON.parse(raw)
      if (url === '/api/team') {
        try {
          db.team.save(data)
        } catch (error) {
          return reply(409, {
            error:
              error instanceof Error && error.message === 'Stale team revision'
                ? 'Settings changed. Reload before saving.'
                : 'Check contact emails, required fields and templates.',
          })
        }
        await run()
        return reply(200, profile())
      }
      if (url === '/api/suggest' && model) {
        const item = db
          .list()
          .find(
            (c) => c.id === data.id && c.revision === data.revision && c.status === 'needs_review',
          )
        if (!item || item.id.startsWith('finance:') || health !== 'ok')
          return reply(409, { error: 'Review the latest evidence.' })
        try {
          return reply(200, { draft: await suggest(item, db.team.get(), model) })
        } catch {
          return reply(503, {
            error: 'Local writing assistant unavailable. Your draft is unchanged.',
          })
        }
      }
      if (url === '/api/decision') {
        await run()
        if (health !== 'ok' || !db.decide(data, Date.now()))
          return reply(409, { error: 'Review the latest records before deciding.' })
      } else if (url === '/api/check') {
        await run()
        if (health !== 'ok') return reply(503, today())
      } else if (
        isDemo &&
        url === '/api/demo' &&
        ['reset', 'tracking', 'settle'].includes(data?.action)
      ) {
        if (data.action === 'reset') db.reset()
        await run(data.action)
      } else return reply(404, { error: 'Unknown action' })
      return reply(200, today())
    }
    reply(404, { error: 'Not found' })
  } catch (error) {
    reply(error instanceof SyntaxError ? 400 : 500, { error: 'Could not complete this request.' })
  }
}).listen(port, '127.0.0.1', () => console.log('Open http://' + host))
void run()
setInterval(() => {
  if (Date.now() - lastAttempt >= (health === 'ok' ? db.team.get().intervalMinutes : 1) * 60000)
    void run()
}, 15000).unref()
