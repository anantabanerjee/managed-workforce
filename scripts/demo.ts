// Build a self-contained walkthrough. Only fictional inputs enter this file.
import { readFileSync, writeFileSync } from 'node:fs'
import { demo } from '../src/check.ts'
import { examples, review, personalize } from '../src/work.ts'
import { decide } from '../src/decision.ts'
import { openStore } from '../src/store.ts'

const now = Date.now()
const db = openStore(':memory:', true)
const team = { ...db.team.get(), source: 'Offline demo · fictional records', health: 'ok' }
const inputs = { ...demo(now), ...examples(now) }
const result = review(inputs, team, now)
db.sync(result, now)
db.sync(review({ ...inputs, ...demo(now, true) }, team, now), now)
const tracked = db.list().find((c) => c.id === '1842')
inputs.invoices[0].balance = 0
db.sync(review(inputs, team, now), now)
const settled = db.list().find((c) => c.id === 'finance:D1')
db.close()
const read = (name: string) => readFileSync('public/' + name, 'utf8')
const body = (name: string) => read(name).split('<body>')[1].split('</body>')[0]
const client = (name: string) => read(name).replaceAll('await fetch(', 'await offlineRequest(')
const initial = JSON.stringify({ team, cases: [], tracked: false })
const runtime = `
${decide.toString()}
${personalize.toString()}
const key='marnie-v15'
let demoState=JSON.parse(localStorage.getItem(key)||'null')||${initial}
const settled=${JSON.stringify(settled)}
const tracked=${JSON.stringify(tracked)}
const base=${JSON.stringify(result.cases)}
function sync(){
 const current=personalize({cases:structuredClone(base)},demoState.team).cases
 demoState.cases=current.map(c=>{
   if(c.id===settled.id&&demoState.settled)return settled
   if(c.id===tracked.id&&demoState.tracked)return tracked
   const old=demoState.cases.find(row=>row.id===c.id)
   const original=JSON.stringify(c)
   if(old?.original===original&&(!old.until||old.until>Date.now()))return old
   return {...c,original,status:'needs_review',revision:(old?.revision||0)+1,reason:'',until:0}
 })
}
async function offlineRequest(url,options={}){
 const body=JSON.parse(options.body||'{}')
 if(url==='/api/team'&&options.method==='POST'){
   demoState.team={...body,revision:body.revision+1}
 }else if(body.action==='reset'){demoState.cases=[];demoState.tracked=false;demoState.settled=false}
 else if(body.action==='settle')demoState.settled=true
 else if(body.action==='tracking')demoState.tracked=true
 else if(url==='/api/decision'){
   const i=demoState.cases.findIndex(c=>c.id===body.id)
   const next=decide(demoState.cases[i],body,Date.now())
   if(!next)throw Error('Please review the latest details.')
   demoState.cases[i]={...next,revision:next.revision+1}
 }
 sync()
 localStorage.setItem(key,JSON.stringify(demoState))
 return {ok:true,json:async()=>url==='/api/team'?demoState.team:{business:demoState.team.business,employee:'Marnie',demo:true,health:'ok',
 checkedAt:new Date().toISOString(),checked:${result.checked},cases:demoState.cases}}
}
const editor=location.hash==='#team'
window.addEventListener('hashchange',()=>location.reload())
document.querySelector('style').textContent=editor?${JSON.stringify(read('team.css'))}:${JSON.stringify(read('style.css'))}
document.body.innerHTML=editor?${JSON.stringify(body('team.html').replace('href="/"', 'href="#today"'))}:${JSON.stringify(body('index.html').replace('href="/team"', 'href="#team"'))}
if(editor){
 ${client('team.js')}
}else{
 ${client('app.js').replace('Checking automatically', 'Offline demo')}
}
`
writeFileSync(
  process.argv[2] || 'Marnie.html',
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Today · Marnie demo</title><style></style><body><script>' +
    runtime +
    '</script></body></html>',
)
