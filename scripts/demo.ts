// Bundle fictional results and the same decision logic for an offline browser walkthrough.
import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { check, demo } from '../src/check.ts'
import { openStore } from '../src/store.ts'
const now = Date.now()
const db = openStore(':memory:')
const result = check(demo(now), now)
db.sync(result, now)
const initial = db.list().map((c) => ({ ...c, original: 'demo' }))
db.sync(check(demo(now, true), now), now)
const tracked = db.list().find((c) => c.id === '1842')
db.close()
const read = (name: string) => readFileSync(name, 'utf8')
const rules = stripTypeScriptTypes(read('src/decision.ts')).replace(
  'export function decide',
  'function decide',
)
const offline = `
const initial=${JSON.stringify(initial)}
const tracked=${JSON.stringify(tracked)}
let cases=structuredClone(initial)
try {cases=JSON.parse(localStorage.getItem('marnie-demo-v1')) || cases} catch {}
async function offlineRequest(url, options){
  const now=Date.now()
  const body=JSON.parse(options.body||'{}')
  if(body.action==='reset') cases=structuredClone(initial)
  else if(body.action==='tracking') cases=cases.map(c=>c.id===tracked.id?tracked:c)
  else if(url==='/api/decision'){
    const index=cases.findIndex(c=>c.id===body.id)
    const next=decide(cases[index],body,now)
    if(!next) throw Error('Please review the latest details.')
    cases[index]={...next,revision:next.revision+1}
  }
  cases=cases.map(c=>c.until && c.until<=now?{...c,status:'needs_review',until:0,reason:'',revision:c.revision+1}:c)
  try {localStorage.setItem('marnie-demo-v1',JSON.stringify(cases))} catch {}
  return {ok:true,json:async()=>({business:'Clover Foods',employee:'Marnie',demo:true,health:'ok',
    checkedAt:new Date(now).toISOString(),checked:${result.checked},cases})}
}`
const app = read('public/app.js')
  .replace('await fetch(', 'await offlineRequest(')
  .replace('Checking automatically', 'Offline demo')
const html = read('public/index.html')
  .replace(
    '<link rel="stylesheet" href="/style.css" />',
    () => '<style>' + read('public/style.css') + '</style>',
  )
  .replace('<script src="/app.js" defer></script>', '')
  .replace('</body>', () => '<script>' + rules + '\n' + offline + '\n' + app + '</script></body>')
writeFileSync(process.argv[2] || 'Marnie.html', html)
