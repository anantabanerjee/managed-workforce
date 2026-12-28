import { DatabaseSync } from 'node:sqlite'

export type Team = {
  revision: number
  business: string
  voice: string
  signature: string
  rules: string
  contacts: Array<{ name: string; email: string; role: string }>
  agents: Array<{
    id: string
    name: string
    role: string
    enabled: boolean
    instructions: string
    memory: string
    contact: string
    template: string
  }>
  intervalMinutes: number
}

const AGENT_IDS = ['fulfillment', 'quantity', 'tracking', 'sales', 'stock', 'finance'] as const
const AGENT_ROLES: Record<(typeof AGENT_IDS)[number], string> = {
  fulfillment: 'Missing shipments',
  quantity: 'Quantity mismatches',
  tracking: 'Tracking',
  sales: 'Sample follow-ups',
  stock: 'Inventory checks',
  finance: 'Receivables',
}
const DEFAULT_TEMPLATE = 'Hi, could you please {request} for order #{order}? Thank you!'
const DEFAULT_NAMES: Record<(typeof AGENT_IDS)[number], string> = {
  fulfillment: 'Fulfillment',
  quantity: 'Quantity',
  tracking: 'Tracking',
  sales: 'Sample follow-ups',
  stock: 'Inventory checks',
  finance: 'Receivables',
}

const LIMIT = {
  business: 200,
  text: 4000,
  label: 200,
  email: 254,
  template: 2000,
  contacts: 50,
}

const DEMO_CONTACTS: Team['contacts'] = [
  { name: 'River Warehouse', email: 'warehouse@example.com', role: 'Fulfillment' },
  { name: 'Mara Chen', email: 'owner@example.com', role: 'Owner' },
]

const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function transaction<T>(db: DatabaseSync, fn: () => T) {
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasUnsafeKeys(value: Record<string, unknown>) {
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key)) throw Error('Invalid team')
  }
}

function boundedString(value: unknown, max: number, allowEmpty = true) {
  if (typeof value !== 'string') throw Error('Invalid team')
  if (!allowEmpty && !value.trim()) throw Error('Invalid team')
  if (value.length > max) throw Error('Invalid team')
  return value
}

function emailOk(email: string) {
  return (
    email.length <= LIMIT.email &&
    email === email.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )
}

function templateOk(template: string) {
  return (
    template.length <= LIMIT.template &&
    template.includes('{request}') &&
    template.includes('{order}')
  )
}

function defaultAgents(): Team['agents'] {
  return AGENT_IDS.map((id) => ({
    id,
    name: DEFAULT_NAMES[id],
    role: AGENT_ROLES[id],
    enabled: true,
    instructions: '',
    memory: '',
    contact: '',
    template:
      id === 'finance'
        ? 'Hi, could you please {request} for invoice #{order}? Thank you!'
        : id === 'sales'
          ? 'Hi {order}, could you please {request}? Thank you!'
          : id === 'stock'
            ? 'Hi, could you please {request}? Reference: {order}. Thank you!'
            : DEFAULT_TEMPLATE,
  }))
}

function defaultTeam(demo: boolean): Team {
  return {
    revision: 0,
    business: demo ? 'Clover Foods' : '',
    voice: '',
    signature: '',
    rules: '',
    contacts: demo ? structuredClone(DEMO_CONTACTS) : [],
    agents: defaultAgents(),
    intervalMinutes: 15,
  }
}

function parseContacts(raw: unknown): Team['contacts'] {
  if (!Array.isArray(raw)) throw Error('Invalid team')
  if (raw.length > LIMIT.contacts) throw Error('Invalid team')
  const emails = new Set<string>()
  const contacts: Team['contacts'] = []
  for (const row of raw) {
    if (!isPlainObject(row)) throw Error('Invalid team')
    hasUnsafeKeys(row)
    const name = boundedString(row.name, LIMIT.label, false)
    const email = boundedString(row.email, LIMIT.email, false)
    const role = boundedString(row.role, LIMIT.label, false)
    if (!emailOk(email)) throw Error('Invalid team')
    const key = email.toLowerCase()
    if (emails.has(key)) throw Error('Invalid team')
    emails.add(key)
    contacts.push({ name, email, role })
  }
  return contacts
}

function parseAgents(raw: unknown, contacts: Team['contacts']): Team['agents'] {
  if (!Array.isArray(raw)) throw Error('Invalid team')
  const byId = new Map<string, Record<string, unknown>>()
  for (const row of raw) {
    if (!isPlainObject(row)) throw Error('Invalid team')
    hasUnsafeKeys(row)
    const id = boundedString(row.id, LIMIT.label, false)
    if (!AGENT_IDS.includes(id as (typeof AGENT_IDS)[number])) throw Error('Invalid team')
    if (byId.has(id)) throw Error('Invalid team')
    byId.set(id, row)
  }
  if (byId.size !== AGENT_IDS.length) throw Error('Invalid team')
  const emails = new Set(contacts.map((c) => c.email.toLowerCase()))
  const names = new Set<string>()
  return AGENT_IDS.map((id) => {
    const row = byId.get(id)!
    const name = boundedString(row.name, LIMIT.label, false)
    if (names.has(name.trim().toLowerCase())) throw Error('Invalid team')
    names.add(name.trim().toLowerCase())
    const enabled = row.enabled
    if (typeof enabled !== 'boolean') throw Error('Invalid team')
    const instructions = boundedString(row.instructions ?? '', LIMIT.text)
    const memory = boundedString(row.memory ?? '', LIMIT.text)
    const contact = boundedString(row.contact ?? '', LIMIT.email)
    if (contact !== '' && !emails.has(contact.toLowerCase())) throw Error('Invalid team')
    const template = boundedString(row.template ?? DEFAULT_TEMPLATE, LIMIT.template, false)
    if (!templateOk(template)) throw Error('Invalid team')
    return {
      id,
      name,
      role: AGENT_ROLES[id],
      enabled,
      instructions,
      memory,
      contact,
      template,
    }
  })
}

function parseTeam(input: Record<string, unknown>, demo: boolean): Team {
  hasUnsafeKeys(input)
  const business = boundedString(input.business ?? '', LIMIT.business)
  const voice = boundedString(input.voice ?? '', LIMIT.text)
  const signature = boundedString(input.signature ?? '', 500)
  const rules = boundedString(input.rules ?? '', LIMIT.text)
  const contacts = parseContacts(input.contacts ?? [])
  const agents = parseAgents(input.agents, contacts)
  let intervalMinutes = input.intervalMinutes
  if (intervalMinutes === undefined) intervalMinutes = 15
  if (
    typeof intervalMinutes !== 'number' ||
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < 5 ||
    intervalMinutes > 1440
  )
    throw Error('Invalid team')
  return {
    revision: 0,
    business: demo && business === '' ? 'Clover Foods' : business,
    voice,
    signature,
    rules,
    contacts,
    agents,
    intervalMinutes,
  }
}

export function teamStore(db: DatabaseSync, demo: boolean) {
  db.exec(`CREATE TABLE IF NOT EXISTS team(
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL,
    body TEXT NOT NULL
  )`)
  const select = db.prepare('SELECT revision, body FROM team WHERE id=1')
  const put = db.prepare('INSERT OR REPLACE INTO team VALUES (1, ?, ?)')

  function read(): Team | undefined {
    const row = select.get() as { revision: number; body: string } | undefined
    if (!row) return undefined
    const saved = JSON.parse(row.body) as Team
    if (!saved.agents.some((a) => a.id === 'finance'))
      saved.agents.push(defaultAgents().find((a) => a.id === 'finance')!)
    return { ...saved, revision: Number(row.revision) }
  }

  function get(): Team {
    return read() ?? defaultTeam(demo)
  }

  function save(input: unknown): Team {
    return transaction(db, () => {
      const current = read() ?? defaultTeam(demo)
      if (!isPlainObject(input)) throw Error('Invalid team')
      hasUnsafeKeys(input)
      const { source: _s, health: _h, ...rest } = input as Record<string, unknown>
      const revision = rest.revision
      if (
        typeof revision !== 'number' ||
        !Number.isInteger(revision) ||
        revision !== current.revision
      )
        throw Error('Stale team revision')
      const team = parseTeam(rest, demo)
      const nextRevision = current.revision + 1
      const saved: Team = { ...team, revision: nextRevision }
      put.run(nextRevision, JSON.stringify(saved))
      return saved
    })
  }

  return { get, save }
}
