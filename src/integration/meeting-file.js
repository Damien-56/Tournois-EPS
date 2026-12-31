import {verifyHistory,reconcile,exportJSON,playerOrder} from './decisions.js'
// Historique manuel linéaire. Les identifiants distants restent dans les fichiers.
const TI='tournois-sport-individuel',TT='tennis-de-table-eps'
const md='montante-descendante'
const id=()=>crypto.randomUUID()
const valid=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{1,95}$/.test(x)&&!Object.hasOwn(Object.prototype,x)
const check=(v,m='Rencontre incompatible')=>{if(!v)throw Error(m)}
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
const same=(a,b)=>canonical(a)===canonical(b)
const keyed=(ids,f)=>Object.fromEntries(ids.map(k=>[k,f(k)]))
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v
const number=n=>Number.isSafeInteger(n)&&n>=0&&n<=9999
function base(format,eventId,ids){
 check(valid(eventId)&&ids.length>=2&&ids.length<=100&&ids.every(valid)&&new Set(ids).size===ids.length)
 return {profile:'eps.table-tennis-meeting.v1',activityId:'tennis-de-table',format,
 coverage:format==='atp'?'detailed':'summary',creator:format==='atp'?TI:TT,
 context:{},status:'draft',eventId,players:keyed(ids,()=>({})),matches:{},rules:{}}
}
export function tables(eventId,rows){
 const ids=rows.map(r=>r.studentId),p=base(md,eventId,ids)
 check(ids.length===6,'Six joueurs présents sont requis')
 for(const r of rows)check([1,2,3].includes(r.start)&&[1,2,3].includes(r.end)&&[0,1,2].includes(r.position),'Tables 1 à 3, position facultative 1 ou 2')
 for(const field of ['start','end'])for(const n of [1,2,3])check(rows.filter(r=>r[field]===n).length===2,'Deux joueurs par table')
 p.tables=Object.fromEntries(rows.map(r=>[r.studentId,{initial:r.start,final:r.end,position:r.position}]))
 const tied=new Set(rows.filter(r=>!r.position).map(r=>r.end))
 p.results=Object.fromEntries(rows.map(r=>['r-'+r.studentId,{studentId:r.studentId,rank:1+rows.filter(o=>o.end<r.end||(o.end===r.end&&!tied.has(r.end)&&o.position<r.position)).length}]))
 return p
}
export function atp(t,ordered){
 const ids=ordered.map(s=>s.id),p=base('atp',t.id,ids)
 p.rules={pointsWin:t.pointsWin,pointsLoss:t.pointsLoss,maxRankDiff:t.maxRankDiff}
 check(Object.values(p.rules).every(number)&&t.matches.length>0,'Vérifier les règles et les matchs')
 const stats=keyed(ids,()=>({points:0,arbitrages:0,wins:0,losses:0,opponents:{}}))
 for(const m of t.matches){
  const {id:k,playerAId:a,playerBId:b,scoreA:x,scoreB:y,refereeId:r}=m
  check(valid(k)&&!Object.hasOwn(p.matches,k)&&ids.includes(a)&&ids.includes(b)&&a!==b&&number(x)&&number(y)&&x!==y,'Match ou score non valide')
  check(iso(m.playedAt))
  p.matches[k]={studentIds:[a,b],score:[x,y],playedAt:m.playedAt}
  if(r){check(ids.includes(r)&&r!==a&&r!==b);p.matches[k].refereeId=r;stats[r].points++;stats[r].arbitrages++}
  const win=stats[x>y?a:b],loss=stats[x>y?b:a]
  win.points+=t.pointsWin;win.wins++;loss.points+=t.pointsLoss;loss.losses++
  for(const [u,v] of [[a,b],[b,a]])stats[u].opponents[v]=(stats[u].opponents[v]||0)+1
 }
 p.atp={standings:stats}
 p.results=Object.fromEntries(ids.map((k,i)=>{
  const s=stats[k],prev=stats[ids[i-1]]
  check(!prev||prev.points>s.points||prev.points===s.points&&prev.wins>=s.wins,'Classement incompatible')
  return ['r-'+k,{studentId:k,rank:i+1,matchCount:s.wins+s.losses}]
 }))
 return p
}
function reconstruct(p){
 const ids=playerOrder(p)
 if(p.format===md)return tables(p.eventId,ids.map(studentId=>{
  const r=p.tables[studentId]
  return {studentId,start:r.initial,end:r.final,position:r.position}
 }))
 check(p.format==='atp')
 const matches=Object.entries(p.matches).map(([id,m])=>({id,playerAId:m.studentIds[0],playerBId:m.studentIds[1],scoreA:m.score[0],scoreB:m.score[1],refereeId:m.refereeId,playedAt:m.playedAt}))
 return atp({...p.rules,id:p.eventId,matches},ids.map(id=>({id})))
}
function stamp(p,last,sourceApp){
 return {schema:'eps.interop-envelope',version:1,type:'event',schemaVersion:'2.0',source:{app:sourceApp,version:'manuel-1'},sourceApp,
 resource:'individual-tournament',entityId:p.eventId,eventId:id(),baseRevision:last?.revision||0,revision:(last?.revision||0)+1,
 createdAt:new Date().toISOString(),action:p.status==='deleted'?'delete':'upsert',payload:{...structuredClone(p),parentOperation:last?.eventId||null,authorId:id()}}
}
function verify(log){return verifyHistory(log,linear)}
function linear(log){
 check(Array.isArray(log)&&log.length&&log.length<=500)
 const seen=new Set()
 for(const [i,e] of log.entries()){
  const p=e.payload,last=log[i-1]
  check(valid(e.eventId)&&!seen.has(e.eventId)&&valid(p.authorId)&&iso(e.createdAt))
  seen.add(e.eventId)
  check([TI,TT].includes(e.sourceApp)&&(i||e.sourceApp===p.creator))
  check(['draft','closed','deleted'].includes(p.status)&&(!last?p.status==='draft':last.payload.status!=='deleted'),'Etat de rencontre incompatible')
  const model=reconstruct(p);model.status=p.status
  const expected=stamp(model,last,e.sourceApp)
  expected.eventId=e.eventId;expected.payload.authorId=p.authorId;expected.createdAt=e.createdAt
  check(same(expected,e),'Fichier modifié, ordre ou révision incorrects')
  if(last){
   const prev=structuredClone(last.payload)
   if(p.status!==prev.status){
    check(p.status==='deleted'||prev.status==='draft'&&p.status==='closed','Reouverture non autorisee dans ce lecteur');prev.status=p.status
   }else if(p.status!=='draft')throw Error('Rencontre terminale : conserver les scores')
   else if(p.format===md){prev.tables=p.tables;prev.results=p.results}
   else for(const [key,m] of Object.entries(prev.matches)){
    const next=p.matches[key].score
    check((m.score[0]>m.score[1])===(next[0]>next[1]),'Changement de vainqueur à examiner séparément')
    m.score=next
   }
   prev.authorId=p.authorId;prev.parentOperation=p.parentOperation
   check(same(prev,p),'Identités ou règles modifiées')
  }
 }
}
export function readMeeting(text,prior=[],actor){
 check(text.length<8000000)
 const log=JSON.parse(text);verify(log)
 return reconcile(prior,log,verify,(p,app,last)=>stamp(p,last,app),actor)
}
export function appendMeeting(log,p,app){
 const last=structuredClone(log.at(-1))
 if(last)delete last.payload.resolves
 if(last&&same({...p,status:last.payload.status,parentOperation:last.payload.parentOperation,authorId:last.payload.authorId},last.payload))return log
 check(!last||last.payload.status==='draft','Rencontre fermee ou retiree : conserver le bilan')
 const next=[...log,stamp(p,last,app)]
 verify(next)
 return next
}
export function markMeeting(log,status,app=TT){
 const last=verify(log)
 // verifyHistory returns the validated head.
 if(last.payload.status===status)return log
 check(status==='deleted'&&last.payload.status!=='deleted'||status==='closed'&&last.payload.status==='draft','Etat terminal incompatible')
 const p=structuredClone(last.payload);delete p.resolves;p.status=status
 const next=[...log,stamp(p,last,app)];verify(next);return next
}
export function downloadMeeting(log){
 verify(log)
 exportJSON(log,log[0].payload.format+'-r'+log.at(-1).revision+'.json')
}
