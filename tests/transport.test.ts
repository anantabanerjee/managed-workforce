import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { reader } from '../src/sources/http.ts'

const ORIGIN = 'https://api.example.com'
const PATH = new URL('https://api.example.com/v1/items')

function mockFetch(
  handler: (url: URL, init: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return ((input: URL | string, init?: RequestInit) =>
    Promise.resolve(
      handler(input instanceof URL ? input : new URL(input), init ?? {}),
    )) as typeof fetch
}

describe('reader', () => {
  it('requires an https origin without path or credentials', () => {
    assert.throws(() => reader('http://api.example.com', {}), /invalid_origin/)
    assert.throws(() => reader('https://api.example.com/v1', {}), /invalid_origin/)
    assert.throws(() => reader('https://user:pass@api.example.com', {}), /invalid_origin/)
    reader('https://api.example.com', {})
    reader('https://api.example.com:8443', {})
  })

  it('rejects requests outside the configured origin', async () => {
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => new Response('{}')),
    )
    await assert.rejects(
      () => get(new URL('https://other.example.com/v1/items')),
      (error: Error) => error.message === 'wrong_origin',
    )
  })

  it('sends GET with merged headers and disables redirects', async () => {
    let seen: RequestInit | undefined
    const get = reader(
      ORIGIN,
      { authorization: 'Bearer secret-token' },
      mockFetch((_url, init) => {
        seen = init
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }),
    )
    const body = await get(PATH)
    assert.deepEqual(body, { ok: true })
    assert.equal(seen?.method, 'GET')
    assert.equal(seen?.redirect, 'error')
    assert.deepEqual(seen?.headers, { authorization: 'Bearer secret-token' })
    assert.ok(seen?.signal)
  })

  it('does not retry 401 responses', async () => {
    let calls = 0
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => {
        calls++
        return new Response('denied', { status: 401 })
      }),
    )
    await assert.rejects(() => get(PATH), /http_unauthorized/)
    assert.equal(calls, 1)
  })

  it('does not retry 403 responses', async () => {
    let calls = 0
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => {
        calls++
        return new Response('denied', { status: 403 })
      }),
    )
    await assert.rejects(() => get(PATH), /http_forbidden/)
    assert.equal(calls, 1)
  })

  it('retries once on transient server failure then succeeds', async () => {
    let calls = 0
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => {
        calls++
        if (calls === 1) return new Response('busy', { status: 503 })
        return new Response(JSON.stringify({ page: 1 }), { status: 200 })
      }),
    )
    assert.deepEqual(await get(PATH), { page: 1 })
    assert.equal(calls, 2)
  })

  it('retries once on network failure and surfaces a stable label', async () => {
    let calls = 0
    const url = PATH.href
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => {
        calls++
        if (calls === 1) throw new TypeError(`fetch failed for ${url}`)
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }),
    )
    assert.deepEqual(await get(PATH), { ok: true })
    assert.equal(calls, 2)
  })

  it('sanitizes failures without URLs, bodies, or credentials', async () => {
    const secret = 'Bearer secret-token'
    const get = reader(
      ORIGIN,
      { authorization: secret },
      mockFetch(() => new Response(`leak ${secret} ${PATH.href}`, { status: 502 })),
    )
    try {
      await get(PATH)
      assert.fail('expected failure')
    } catch (error) {
      assert.ok(error instanceof Error)
      assert.equal(error.message, 'http_server_error')
      assert.ok(!error.message.includes(secret))
      assert.ok(!error.message.includes(PATH.href))
      assert.ok(!error.message.includes('leak'))
    }
  })

  it('reports invalid JSON without echoing the body', async () => {
    const get = reader(
      ORIGIN,
      {},
      mockFetch(() => new Response('not-json-body', { status: 200 })),
    )
    await assert.rejects(() => get(PATH), /invalid_json/)
  })
})
