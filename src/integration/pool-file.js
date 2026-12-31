import {verifyHistory,reconcile,exportJSON} from './decisions.js'
// eps.table-tennis-meeting.v1 — poules complètes, brouillon, historique linéaire.
const tennis='tennis-de-table-eps', tournois='tournois-sport-individuel'
const uuid=()=>crypto.randomUUID()
const valid=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)
const assert=(v,msg='Fichier de poule incompatible')=>{if(!v)throw Error(msg)}
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
const equal=(a,b)=>canonical(a)===canonical(b)

function rank(p){
 const ids=Object.keys(p.players), pairs=new Set()
 assert(ids.length>=2&&ids.length<=100&&ids.every(valid))
 const keys=Object.keys(p.pools).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)))
 assert(keys.length>0&&keys.every((k,i)=>k==='p'+(i+1)))
 const membership=new Map(),stats=new Map(ids.map(id=>[id,{wins:0,diff:0}]))
 for(const k of keys){
  const pool=p.pools[k]
  assert(Array.isArray(pool.order)&&pool.order.length>=2&&equal(pool,{order:pool.order,phaseId:'qualif'}))
  for(const id of pool.order){assert(stats.has(id)&&!membership.has(id),'Joueur attribue plusieurs fois');membership.set(id,k)}
 }
 assert(membership.size===ids.length,'Effectif des poules incomplet')
 for(const [id,m] of Object.entries(p.matches)){
   const [a,b]=m.studentIds,[x,y]=m.score
   const pair=[a,b].sort().join(':')
   assert(valid(id)&&a!==b&&stats.has(a)&&stats.has(b)&&!pairs.has(pair),'Paire ou identifiant invalide')
   assert(x!==y&&[x,y].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9999),'Score invalide')
   const poolId=membership.get(a)
   assert(poolId&&poolId===membership.get(b),'Match entre deux poules interdit')
   assert(equal(m,{studentIds:[a,b],score:[x,y],poolId,phaseId:'qualif'}))
   pairs.add(pair)
   stats.get(x>y?a:b).wins++
   stats.get(a).diff+=x-y
   stats.get(b).diff+=y-x
 }
 assert(pairs.size===keys.reduce((total,k)=>{const n=p.pools[k].order.length;return total+n*(n-1)/2},0),'Completer tous les matchs de chaque poule')
 assert(equal(Object.values(p.results).map(r=>r.studentId).sort(),[...ids].sort()))
 for(const [id,r] of Object.entries(p.results)){
   assert(valid(id))
   const row=stats.get(r.studentId)
   const group=membership.get(r.studentId),order=p.pools[group].order
   const offset=keys.slice(0,keys.indexOf(group)).reduce((n,k)=>n+p.pools[k].order.length,0)
   p.results[id]={studentId:r.studentId,matchCount:order.length-1,rank:offset+1+order.map(s=>stats.get(s)).filter(o=>o.wins>row.wins||o.wins===row.wins&&o.diff>row.diff).length}
 }
}
function envelope(p,app,previous){
 rank(p)
 return {schema:'eps.interop-envelope',version:1,type:'event',schemaVersion:'2.0',
 source:{app,version:'poule-manuel-1'},sourceApp:app,resource:'individual-tournament',entityId:p.eventId,
 eventId:uuid(),baseRevision:previous?.revision||0,revision:(previous?.revision||0)+1,
 createdAt:new Date().toISOString(),action:p.status==='deleted'?'delete':'upsert',payload:{...p,authorId:uuid(),parentOperation:previous?.eventId||null}}
}
function template(id,pools,matches,results){
 const ids=Object.keys(pools).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1))).flatMap(k=>pools[k].order)
 return {profile:'eps.table-tennis-meeting.v1',activityId:'tennis-de-table',eventId:id,creator:tennis,
 format:'poules',context:{},status:'draft',coverage:'detailed',players:Object.fromEntries(ids.map(x=>[x,{}])),
 rules:{tieBreak:['wins','pointDifference']},matches,results,pools,phases:{qualif:{order:1}}}
}
export function validate(log){return verifyHistory(log,linear)}
function linear(log){
 assert(Array.isArray(log)&&log.length&&log.length<=500)
 const seen=new Set()
 for(const [i,e] of log.entries()){
  const p=e.payload,prev=log[i-1]
  assert(valid(e.eventId)&&valid(e.entityId)&&valid(p.authorId)&&!seen.has(e.eventId))
  seen.add(e.eventId)
  assert(e.sourceApp===tennis||(i&&e.sourceApp===tournois))
  assert(/^[-a-zA-Z0-9.]{1,48}$/.test(e.source.version)&&Number.isFinite(Date.parse(e.createdAt)))
  const model=template(e.entityId,structuredClone(p.pools),structuredClone(p.matches),structuredClone(p.results))
  assert(['draft','closed','deleted'].includes(p.status)&&(!prev?p.status==='draft':prev.payload.status!=='deleted'),'Etat de rencontre incompatible')
  model.status=p.status
  const ref=envelope(model,e.sourceApp,prev)
  assert(equal(e,{...ref,eventId:e.eventId,createdAt:e.createdAt,source:{...ref.source,version:e.source.version},payload:{...ref.payload,authorId:p.authorId}}),'Révision, classement ou contenu incompatible')
  if(prev){
   const before=structuredClone(prev.payload)
   if(p.status!==before.status){
    assert(p.status==='deleted'||before.status==='draft'&&p.status==='closed','Reouverture non autorisee dans ce lecteur')
    before.status=p.status
   }else{
    assert(p.status==='draft','Rencontre terminale : conserver les scores')
    for(const [id,m] of Object.entries(before.matches))m.score=p.matches[id].score
    rank(before)
   }
   assert(equal({...before,authorId:p.authorId,parentOperation:p.parentOperation},p),'Identifiants modifiés')
  }
 }
 return log.at(-1)
}
export function incoming(text,history=[],actor){
 assert(text.length<8000000)
 const raw=JSON.parse(text),log=Array.isArray(raw)?raw:[raw]
 validate(log)
 return reconcile(history,log,validate,envelope,actor)
}
function withScores(log,scores){
 const last=validate(log),p=structuredClone(last.payload);delete p.resolves
 assert(scores.length===Object.keys(p.matches).length&&new Set(scores.map(x=>x.id)).size===scores.length)
 for(const {id,a,b,x,y} of scores){
  assert(equal(p.matches[id]?.studentIds,[a,b]),'Participants ou match modifiés')
  p.matches[id].score=[x,y]
 }
 return {last,p}
}
export function poolResults(log,scores){const {p}=withScores(log,scores);rank(p);return p.results}
export function revised(log,scores,app=tournois){
 const {last,p}=withScores(log,scores)
 if(equal(p.matches,last.payload.matches))return log
 assert(last.payload.status==='draft','Rencontre fermee ou retiree : conserver les scores')
 return [...log,envelope(p,app,last)]
}
export function fromDraft(d){
 assert(d?.mode==='Poules'&&d.poolEntry!=='ranking'&&d.rows.every(r=>r.status==='valid'&&Number.isSafeInteger(r.pool)&&r.pool>0),'Poules completes et joueurs confirmes requis')
 const ids=d.rows.map(r=>r.studentId)
 const pools=Object.fromEntries([...new Set(d.rows.map(r=>r.pool))].sort((a,b)=>a-b).map((n,i)=>['p'+(i+1),{order:d.rows.filter(r=>r.pool===n).map(r=>r.studentId),phaseId:'qualif'}]))
 const membership=new Map(Object.entries(pools).flatMap(([k,p])=>p.order.map(id=>[id,k])))
 if(d.poolLog){
  assert(equal(pools,d.poolLog[0].payload.pools)&&d.id===d.poolLog[0].entityId,'Composition des poules modifiee')
  return revised(d.poolLog,d.games,tennis)
 }
 const matches=Object.fromEntries(d.games.map(g=>[g.id,{studentIds:[g.a,g.b],poolId:membership.get(g.a),phaseId:'qualif',score:[g.x,g.y]}]))
 assert(Object.keys(matches).length===d.games.length)
 const p=template(d.id,pools,matches,Object.fromEntries(ids.map(studentId=>[uuid(),{studentId}])))
 const log=[envelope(p,tennis)]
 validate(log)
 return log
}
export function markPool(log,status,app=tennis){
 const last=validate(log)
 if(last.payload.status===status)return log
 assert(status==='deleted'&&last.payload.status!=='deleted'||status==='closed'&&last.payload.status==='draft','Etat terminal incompatible')
 const p=structuredClone(last.payload);delete p.resolves;p.status=status
 const next=[...log,envelope(p,app,last)];validate(next);return next
}
export function download(log){
 const e=validate(log)
 exportJSON(log,'poule-r'+e.revision+'.json')
}
