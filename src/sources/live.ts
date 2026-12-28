import { reader } from './http.ts'
import { readFaire, FAIRE_API_ORIGIN } from './faire.ts'
import { readKentro, KENTRO_CHANNEL_BASE } from './kentro.ts'
import { readSamples, readReplies, readStock } from './google.ts'
import type { Inputs } from '../work.ts'

export async function live(
  env: NodeJS.ProcessEnv,
  transport: typeof fetch = fetch,
): Promise<Inputs> {
  const deadline = AbortSignal.timeout(90000)
  const request: typeof fetch = (url, init) => {
    deadline.throwIfAborted()
    const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline
    return transport(url, { ...init, signal })
  }
  const need = (key: string) => {
    const value = env[key]?.trim()
    if (!value) throw Error('Missing ' + key)
    return value
  }
  const baseUrl =
    env.KENTRO_SANDBOX === '1' ? KENTRO_CHANNEL_BASE.sandbox : KENTRO_CHANNEL_BASE.production
  const channelId = need('KENTRO_CHANNEL_ID')
  const warehouse = reader(
    new URL(baseUrl).origin,
    { 'kentro-key': need('KENTRO_KEY'), 'kentro-secret': need('KENTRO_SECRET') },
    request,
  )
  const faire = reader(
    FAIRE_API_ORIGIN,
    {
      'X-FAIRE-APP-CREDENTIALS': need('FAIRE_APP_CREDENTIALS'),
      'X-FAIRE-OAUTH-ACCESS-TOKEN': need('FAIRE_ACCESS_TOKEN'),
      Accept: 'application/json',
    },
    request,
  )
  const captured = new Date().toISOString()
  const orders = await readFaire(faire)
  const ids = new Set(
    orders
      .filter((o) => o.kind === 'sale' && Date.parse(o.due) <= Date.parse(captured))
      .map((o) => o.id),
  )
  const shipments = await readKentro(warehouse, ids, { baseUrl, channelId })
  const data: Inputs = { captured, complete: true, orders, shipments }
  if (env.SAMPLE_SHEET_ID || env.GMAIL_LABEL_ID || env.INVENTORY_SHEET === '1') {
    async function token() {
      if (!env.GOOGLE_REFRESH_TOKEN) return need('GOOGLE_ACCESS_TOKEN')
      const body = new URLSearchParams({
        client_id: need('GOOGLE_CLIENT_ID'),
        client_secret: need('GOOGLE_CLIENT_SECRET'),
        refresh_token: need('GOOGLE_REFRESH_TOKEN'),
        grant_type: 'refresh_token',
      })
      const response = await request('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) throw Error('Google authorization failed')
      const data = await response.json()
      if (typeof data?.access_token !== 'string' || !data.access_token)
        throw Error('Google authorization failed')
      return data.access_token
    }
    const auth = { Authorization: 'Bearer ' + (await token()) }
    const sheet = reader('https://sheets.googleapis.com', auth, request)
    const gmail = reader('https://gmail.googleapis.com', auth, request)
    const id = need('SAMPLE_SHEET_ID')
    data.samples = await readSamples(sheet, id)
    if (env.GMAIL_LABEL_ID) data.replies = await readReplies(gmail, env.GMAIL_LABEL_ID)
    if (env.INVENTORY_SHEET === '1') data.inventory = await readStock(sheet, id, Date.now())
    if (!data.inventory && !data.replies) throw Error('Choose a sample workflow')
  }
  return data
}
