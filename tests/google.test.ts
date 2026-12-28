import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readReplies, readSamples } from '../src/sources/google.ts'

describe('Google source', () => {
  it('maps rows from the Samples sheet', async () => {
    let requested: URL | undefined
    const samples = await readSamples(async (url) => {
      requested = url
      return {
        values: [
          ['s1', 'A Buyer', 'buyer@example.com', '2024-06-01', 'false', 'TRUE', 'widget', '2'],
        ],
      }
    }, 'sheet/id')

    assert.equal(requested?.pathname, '/v4/spreadsheets/sheet%2Fid/values/Samples!A2%3AH')
    assert.deepEqual(samples, [
      {
        id: 's1',
        buyer: 'A Buyer',
        email: 'buyer@example.com',
        delivered: '2024-06-01',
        declined: false,
        hold: true,
        sku: 'widget',
        quantity: 2,
      },
    ])
  })

  it('paginates a user Gmail label and fetches metadata only', async () => {
    const urls: URL[] = []
    const get = async (url: URL): Promise<unknown> => {
      urls.push(url)
      if (url.pathname.endsWith('/messages')) {
        if (url.searchParams.has('pageToken')) return { messages: [{ id: 'm2' }] }
        return { messages: [{ id: 'm1' }], nextPageToken: 'next' }
      }
      const id = url.pathname.split('/').at(-1)
      return {
        labelIds: ['Label_123'],
        internalDate: id === 'm1' ? '1717243200000' : '1717329600000',
        payload: { headers: [{ name: 'From', value: 'Buyer <BUYER@example.com>' }] },
      }
    }

    const replies = await readReplies(get, 'Label_123')
    const lists = urls.filter((url) => url.pathname.endsWith('/messages'))
    const details = urls.filter((url) => !url.pathname.endsWith('/messages'))
    assert.deepEqual(replies, [
      { email: 'buyer@example.com', at: '2024-06-01T12:00:00.000Z' },
      { email: 'buyer@example.com', at: '2024-06-02T12:00:00.000Z' },
    ])
    assert.equal(lists.length, 2)
    assert.equal(lists[0].searchParams.get('labelIds'), 'Label_123')
    assert.equal(lists[0].searchParams.get('maxResults'), '100')
    assert.equal(lists[1].searchParams.get('pageToken'), 'next')
    assert.equal(details.length, 2)
    for (const detail of details) {
      assert.equal(detail.searchParams.get('format'), 'metadata')
      assert.deepEqual(detail.searchParams.getAll('metadataHeaders'), ['From'])
    }
  })

  it('rejects a system Gmail label', async () => {
    await assert.rejects(
      readReplies(async () => ({ messages: [] }), 'INBOX'),
      /explicit user label ID/,
    )
  })

  it('rejects an invalid sample row', async () => {
    await assert.rejects(
      readSamples(
        async () => ({
          values: [['s1', 'Buyer', 'buyer@example.com', 'date', 'maybe', 'FALSE', 'sku', '2']],
        }),
        'sheet',
      ),
      /Invalid sample row/,
    )
  })

  it('rejects a repeated Gmail page token', async () => {
    let calls = 0
    await assert.rejects(
      readReplies(async () => {
        calls++
        return { messages: [], nextPageToken: 'repeat' }
      }, 'Label_123'),
      /Malformed Gmail pagination/,
    )
    assert.equal(calls, 2)
  })
})
