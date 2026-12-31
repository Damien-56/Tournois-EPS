import assert from 'node:assert/strict';import {test} from 'vitest';
test('Cloture et retrait des trois formats : preuve, rejeu, absence de resurrection',async()=>{
 const {fromDraft,incoming,markPool,revised}=await import('./pool-file.js')
 const {tables,atp,appendMeeting,readMeeting,markMeeting}=await import('./meeting-file.js')
 const {EventJournal,validateEnvelope}=await import('../eps-common/journal-tennis-v1.mjs')
 const TT='tennis-de-table-eps',TI='tournois-sport-individuel'
 const id=()=>crypto.randomUUID(),ids=Array.from({length:6},id)
 const games=ids.flatMap((a,i)=>ids.slice(i+1).map(b=>({id:id(),a,b,x:11,y:5})))
 const pool=fromDraft({id:id(),mode:'Poules',rows:ids.map(studentId=>({studentId,pool:1,status:'valid'})),games})
 const md=appendMeeting([],tables(id(),ids.map((studentId,i)=>({studentId,start:1+Math.floor(i/2),end:1+Math.floor(i/2),position:1+i%2}))),TT)
 const t={id:id(),pointsWin:3,pointsLoss:1,maxRankDiff:3,matches:[{id:id(),playerAId:ids[0],playerBId:ids[1],scoreA:11,scoreB:7,playedAt:'2026-01-01T00:00:00.000Z'}]}
 const a=appendMeeting([],atp(t,ids.map(id=>({id}))),TI)
 for(const [log,mark,reader] of [[pool,markPool,incoming],[md,markMeeting,readMeeting],[a,markMeeting,readMeeting]]){
  const closed=mark(log,'closed',TI),deleted=mark(closed,'deleted',TT)
  assert.equal(closed.length,2);assert.equal(deleted.length,3);assert.equal(deleted[2].action,'delete')
  assert.deepEqual(deleted[2].payload.matches,log[0].payload.matches);assert.deepEqual(deleted[2].payload.results,log[0].payload.results)
  const canonical=JSON.stringify(deleted,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
  assert.deepEqual(reader(canonical,log),deleted)
  assert.deepEqual(reader(JSON.stringify(deleted),log),deleted);assert.equal(reader(JSON.stringify(closed),deleted),null)
  assert.equal(mark(deleted,'deleted',TT),deleted);assert.throws(()=>mark(deleted,'closed',TT))
  const again=structuredClone(deleted),last=again[2];again.push({...last,eventId:id(),action:'upsert',revision:4,baseRevision:3,payload:{...last.payload,parentOperation:last.eventId,authorId:id(),status:'draft'}})
  assert.throws(()=>reader(JSON.stringify(again)))
  const tampered=structuredClone(closed);tampered[1].payload.results[Object.keys(tampered[1].payload.results)[0]].rank=99;assert.throws(()=>reader(JSON.stringify(tampered)))
  const journal=new EventJournal();for(const e of deleted){assert(validateEnvelope(e).ok);assert.equal(journal.append(e).status,'applied')}
  assert.equal(journal.append(closed[1]).status,'duplicate')
 }
 const closed=markPool(pool,'closed',TI),changed=structuredClone(games);changed[0].y=6
 assert.equal(revised(closed,games,TT),closed);assert.throws(()=>revised(closed,changed,TT))
 const direct=markPool(pool,'deleted',TT);assert.equal(incoming(JSON.stringify(direct)).at(-1).payload.status,'deleted')
})
