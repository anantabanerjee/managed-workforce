const TIMEOUT_MS = 10_000

function allowedOrigin(origin: string): string {
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new Error('invalid_origin')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('invalid_origin')
  }
  return parsed.origin
}

function statusLabel(status: number): string {
  if (status === 401) return 'http_unauthorized'
  if (status === 403) return 'http_forbidden'
  if (status >= 400 && status < 500) return 'http_client_error'
  return 'http_server_error'
}

function transientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

export function reader(
  origin: string,
  headers: Record<string, string>,
  request: typeof fetch = fetch,
): (url: URL) => Promise<unknown> {
  const allowed = allowedOrigin(origin)

  return async (url: URL): Promise<unknown> => {
    if (url.origin !== allowed) throw new Error('wrong_origin')

    for (let tries = 0; tries < 2; tries++) {
      try {
        const response = await request(url, {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!response.ok) {
          const label = statusLabel(response.status)
          if (tries === 0 && transientStatus(response.status)) continue
          throw new Error(label)
        }
        try {
          return await response.json()
        } catch {
          throw new Error('invalid_json')
        }
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message === 'invalid_json' ||
            error.message === 'http_unauthorized' ||
            error.message === 'http_forbidden' ||
            error.message === 'http_client_error' ||
            error.message === 'http_server_error' ||
            error.message === 'redirect')
        ) {
          throw error
        }
        if (error instanceof TypeError && /redirect/i.test(String(error.message))) {
          throw new Error('redirect')
        }
        const timedOut =
          (error instanceof Error && error.name === 'TimeoutError') ||
          (error instanceof Error && error.name === 'AbortError')
        if (tries === 0) continue
        throw new Error(timedOut ? 'timeout' : 'network_error')
      }
    }
    throw new Error('network_error')
  }
}
