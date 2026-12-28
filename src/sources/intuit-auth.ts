import {
  openSync,
  closeSync,
  readFileSync,
  lstatSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'

// One token file per company. Never reuse the old refresh token after rotation.
const cache = new Map<string, { token: string; expires: number }>()
export async function quickbooksToken(env: NodeJS.ProcessEnv, request: typeof fetch = fetch) {
  const path = env.QBO_REFRESH_TOKEN_FILE
  if (!path && env.QBO_ACCESS_TOKEN) return env.QBO_ACCESS_TOKEN
  if (!path || !isAbsolute(path) || !env.QBO_CLIENT_ID || !env.QBO_CLIENT_SECRET)
    throw Error('QuickBooks authorization required')
  const hit = cache.get(path)
  if (hit && hit.expires > Date.now()) return hit.token
  const stat = lstatSync(path)
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw Error('QuickBooks token file must be private')
  const lock = path + '.lock'
  const fd = openSync(lock, 'wx', 0o600)
  const temp = path + '.' + randomUUID()
  try {
    const refresh = readFileSync(path, 'utf8').trim()
    if (!refresh) throw Error('Empty refresh token')
    const client = Buffer.from(env.QBO_CLIENT_ID + ':' + env.QBO_CLIENT_SECRET).toString('base64')
    const response = await request('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Basic ' + client, Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }),
    })
    if (!response.ok) throw Error('QuickBooks renewal failed')
    const data = await response.json()
    if (
      typeof data.refresh_token !== 'string' ||
      !data.refresh_token.trim() ||
      typeof data.access_token !== 'string' ||
      !data.access_token
    )
      throw Error('Invalid renewal response')
    writeFileSync(temp, data.refresh_token, { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
    if (Number.isFinite(data.expires_in))
      cache.set(path, {
        token: data.access_token,
        expires: Date.now() + 1000 * (Math.min(3600, data.expires_in) - 90),
      })
    return data.access_token as string
  } finally {
    closeSync(fd)
    unlinkSync(lock)
    rmSync(temp, { force: true })
  }
}
