import type { Reply, Sample } from '../jobs/sales.ts'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/'
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
const PAGE_SIZE = 100
const MAX_PAGES = 100

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Malformed Google API response')
  return value as Record<string, unknown>
}

export async function readSamples(
  get: (url: URL) => Promise<unknown>,
  sheetId: string,
): Promise<Sample[]> {
  if (!sheetId) throw new Error('sheetId is required')
  const url = new URL(
    `${SHEETS}${encodeURIComponent(sheetId)}/values/${encodeURIComponent('Samples!A2:H')}`,
  )
  const body = record(await get(url))
  if (!Array.isArray(body.values)) throw new Error('Malformed Sheets values response')
  return body.values.map((raw): Sample => {
    if (!Array.isArray(raw) || raw.length !== 8 || raw.some((v) => typeof v !== 'string'))
      throw new Error('Malformed sample row')
    const [id, buyer, email, delivered, declined, hold, sku, quantity] = raw as string[]
    if (
      !id ||
      !buyer ||
      !email ||
      !sku ||
      !/^\d+$/.test(quantity) ||
      !['TRUE', 'FALSE'].includes(declined.toUpperCase()) ||
      !['TRUE', 'FALSE'].includes(hold.toUpperCase())
    )
      throw new Error('Invalid sample row')
    return {
      id,
      buyer,
      email: email.trim().toLowerCase(),
      delivered,
      declined: declined.toUpperCase() === 'TRUE',
      hold: hold.toUpperCase() === 'TRUE',
      sku,
      quantity: Number(quantity),
    }
  })
}

export async function readReplies(
  get: (url: URL) => Promise<unknown>,
  labelId: string,
): Promise<Reply[]> {
  if (!/^Label_[a-zA-Z0-9_-]+$/.test(labelId))
    throw new Error('An explicit user label ID is required')
  const replies: Reply[] = []
  let pageToken: string | undefined
  const seenTokens = new Set<string>()
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(GMAIL)
    url.searchParams.set('labelIds', labelId)
    url.searchParams.set('maxResults', String(PAGE_SIZE))
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const body = record(await get(url))
    if (body.messages === undefined && body.resultSizeEstimate !== 0)
      throw Error('Missing Gmail results')
    if (body.messages !== undefined && !Array.isArray(body.messages))
      throw new Error('Malformed Gmail list response')
    for (const entry of (body.messages ?? []) as unknown[]) {
      const id = record(entry).id
      if (typeof id !== 'string' || !id) throw new Error('Malformed Gmail message reference')
      const messageUrl = new URL(`${GMAIL}/${encodeURIComponent(id)}`)
      messageUrl.searchParams.set('format', 'metadata')
      messageUrl.searchParams.append('metadataHeaders', 'From')
      const message = record(await get(messageUrl))
      if (!Array.isArray(message.labelIds) || !message.labelIds.includes(labelId))
        throw new Error('Gmail message missing requested label')
      const payload = record(message.payload)
      if (
        !Array.isArray(payload.headers) ||
        typeof message.internalDate !== 'string' ||
        !/^\d+$/.test(message.internalDate)
      )
        throw new Error('Malformed Gmail metadata')
      const from = payload.headers
        .map(record)
        .find((h) => typeof h.name === 'string' && h.name.toLowerCase() === 'from')?.value
      if (typeof from !== 'string' || !from.trim()) throw new Error('Missing From header')
      const match = from.match(/<([^<>\s]+)>\s*$/)
      const email = (match?.[1] ?? from.trim()).toLowerCase()
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Error('Invalid From address')
      replies.push({ email, at: new Date(Number(message.internalDate)).toISOString() })
    }
    if (body.nextPageToken === undefined) return replies
    if (
      typeof body.nextPageToken !== 'string' ||
      !body.nextPageToken ||
      seenTokens.has(body.nextPageToken)
    )
      throw new Error('Malformed Gmail pagination')
    seenTokens.add(body.nextPageToken)
    pageToken = body.nextPageToken
  }
  throw new Error('Gmail pagination limit exceeded')
}

// The inventory sheet is a warehouse export. Require a fresh timestamp per SKU.
export async function readStock(get: (url: URL) => Promise<unknown>, sheetId: string, now: number) {
  const result = record(
    await get(new URL(SHEETS + encodeURIComponent(sheetId) + '/values/Inventory!A2:D')),
  )
  if (!Array.isArray(result.values)) throw Error('Inventory unavailable')
  return result.values.map((row) => {
    if (!Array.isArray(row) || row.length !== 4 || !row.every((x) => typeof x === 'string'))
      throw Error('Invalid inventory row')
    const [sku, available, incoming, asOf] = row
    const age = now - Date.parse(asOf)
    if (!/^\d+$/.test(available) || !/^\d+$/.test(incoming) || !(age >= 0 && age < 86400000))
      throw Error('Invalid inventory snapshot')
    return { sku, available: Number(available), incoming: Number(incoming) }
  })
}
