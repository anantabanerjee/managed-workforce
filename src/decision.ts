import type { Finding } from './check.ts'
export type Decision = { id: string; revision: number; action: string; draft: string }
export type Entry = Finding & {
  revision: number
  status: string
  reason: string
  until: number
  original: string
}

export function decide(row: Entry | undefined, d: Decision, now: number): Entry | undefined {
  if (!row || !row.original || row.revision !== d.revision || row.status === 'completed')
    return undefined
  if (d.action === 'reopen' && row.status === 'waiting') {
    return { ...row, status: 'needs_review', reason: '', until: 0 }
  }
  if (row.status !== 'needs_review') return undefined
  if (d.action === 'approve') {
    if (row.blocked || typeof d.draft !== 'string' || !d.draft.trim() || d.draft.length > 4000)
      return undefined
    row.draft = d.draft.trim()
    row.reason = 'Draft approved. Copy and send it yourself.'
  } else if (d.action === 'defer') {
    row.until = now + 86400000
    row.reason = 'Review again in 24 hours.'
  } else if (d.action === 'flag') row.reason = 'Flagged for correction. Recommendation paused.'
  else return undefined
  return { ...row, status: 'waiting' }
}
