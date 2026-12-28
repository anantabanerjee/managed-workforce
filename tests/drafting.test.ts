import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { suggest } from '../src/drafting.ts'
import type { Finding } from '../src/check.ts'
import type { Team } from '../src/team.ts'

const team: Team = {
  revision: 0,
  business: 'Shop',
  voice: 'Warm',
  signature: 'Thanks',
  rules: 'Be clear',
  contacts: [{ name: 'Private', email: 'private@example.com', role: 'Owner' }],
  agents: [
    {
      id: 'fulfillment',
      name: 'Ops',
      role: 'Shipments',
      enabled: true,
      instructions: 'Ask politely',
      memory: 'Use concise language',
      contact: 'private@example.com',
      template: '',
    },
  ],
  intervalMinutes: 15,
}
const finding: Finding = {
  id: 'O-1',
  title: 'Avery',
  summary: 'Late',
  issue: 'Missing',
  request: 'check shipment',
  agent: 'Ops',
  recipient: 'private@example.com',
  draft: '',
  evidence: ['Order O-1'],
}

describe('suggest', () => {
  it('posts local nonstreaming chat content, excludes contacts, and returns only the draft', async () => {
    let sent: RequestInit | undefined
    const result = await suggest(finding, team, 'local-model', async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat')
      sent = init
      return Response.json({ message: { content: '  Hello there.  ' } })
    })
    assert.equal(result, 'Hello there.')
    assert.equal(sent?.redirect, 'error')
    const body = JSON.parse(String(sent?.body))
    assert.equal(body.stream, false)
    assert.equal(body.tools, undefined)
    assert.equal(body.messages[0].role, 'system')
    assert.deepEqual(JSON.parse(body.messages[1].content), { memory: team.agents[0].memory })
    assert.deepEqual(JSON.parse(body.messages[2].content).finding.evidence, finding.evidence)
    assert.equal(JSON.stringify(body).includes('private@example.com'), false)
  })

  it('rejects empty and oversized model responses', async () => {
    for (const content of ['  ', 'x'.repeat(4001)]) {
      await assert.rejects(
        suggest(finding, team, 'm', async () => Response.json({ message: { content } })),
        /Invalid draft response/,
      )
    }
  })
})
