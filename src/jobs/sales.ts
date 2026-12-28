export type Sample = {
  id: string
  buyer: string
  email: string
  delivered: string
  declined: boolean
  hold: boolean
  sku: string
  quantity: number
}
export type Reply = { email: string; at: string }
import { check } from '../check.ts'

const time = (value: string) => Date.parse(value)

export function sales(samples: Sample[], replies: Reply[], now: number): ReturnType<typeof check> {
  const cases: ReturnType<typeof check>['cases'] = []
  const resolved: string[] = []
  const proof = new Map<string, string[]>()
  const byEmail = new Map<string, Sample[]>()

  for (const sample of samples) {
    const rows = byEmail.get(sample.email) ?? []
    rows.push(sample)
    byEmail.set(sample.email, rows)
  }

  for (const [email, rows] of byEmail) {
    if (rows.some((row) => row.declined)) {
      resolved.push('sales:' + email)
      proof.set(
        'sales:' + email,
        rows.filter((row) => row.declined).map((row) => `Declined sample ${row.id}`),
      )
      continue
    }
    if (rows.some((row) => row.hold || !row.delivered)) continue
    const delivered = rows.sort((a, b) => time(b.delivered) - time(a.delivered))[0]
    if (
      !delivered ||
      !Number.isFinite(time(delivered.delivered)) ||
      now - time(delivered.delivered) < 7 * 86400000
    )
      continue
    const reply = replies.find(
      (item) => item.email === email && time(item.at) > time(delivered.delivered),
    )
    if (reply) {
      resolved.push('sales:' + email)
      proof.set('sales:' + email, [`Reply received ${reply.at}`])
      continue
    }
    const id = 'sales:' + email
    const request = `share your thoughts on the ${delivered.sku} sample`
    cases.push({
      id,
      title: delivered.buyer,
      recipient: email,
      request,
      issue: 'No reply after sample delivery',
      summary: `Sample ${delivered.sku} was delivered at least a week ago and no reply has been recorded.`,
      evidence: [
        `Sample ${delivered.id} · Delivered ${delivered.delivered} · ${delivered.quantity} × ${delivered.sku}`,
      ],
      draft: `Hi ${delivered.buyer}, I wanted to follow up about the ${delivered.sku} sample. What did you think?`,
    })
  }
  return { cases, resolved, proof, checked: cases.length + resolved.length }
}
