import assert from 'node:assert/strict'
import {test} from 'vitest'
import {fromDraft,incoming,revised} from './pool-file.js'

test('Poule complète, correction, rejeu et révisions incompatibles',()=>{
 const id=()=>crypto.randomUUID()
 const rows=Array.from({length:7},()=>({studentId:id(),status:'valid',pool:1}))
 const games=rows.flatMap((a,i)=>rows.slice(i+1).map(b=>({id:id(),a:a.studentId,b:b.studentId,x:11,y:4})))
 const draft={id:id(),mode:'Poules',rows,games}
 const first=fromDraft(draft)
 const edits=structuredClone(games)
 edits[0].y=9
 const next=revised(first,edits)
 assert.deepEqual(next[0],first[0])
 assert.equal(next.length,2)
 assert.deepEqual(incoming(JSON.stringify(next),first),next)
 assert.equal(incoming(JSON.stringify(first),next),null)
 assert.equal(incoming(JSON.stringify(next),next),null)
 const stale=structuredClone(next)
 stale[1].eventId=id()
 assert.throws(()=>incoming(JSON.stringify(stale),next))
 assert.throws(()=>incoming(JSON.stringify(next.slice(1))))
 const invalid=structuredClone(next)
 Object.values(invalid[1].payload.results)[0].rank=99
 assert.throws(()=>incoming(JSON.stringify(invalid)))
 assert.throws(()=>fromDraft({...draft,games:games.slice(1)}))
 assert.throws(()=>revised(first,[...edits.slice(1),edits[1]]))
 assert.throws(()=>revised(first,edits.map(m=>({...m,b:m.a}))))
 assert.equal(Object.keys(next[1].payload.matches).length,21)
})

test('Trois poules 6, 7 et 8: 64 matchs, classements et corrections stables',async()=>{
 const {fromDraft,incoming,revised}=await import('./pool-file.js')
 const id=()=>crypto.randomUUID()
 const groups=[6,7,8].map((n,i)=>Array.from({length:n},()=>({studentId:id(),status:'valid',pool:i+1})))
 const rows=groups.flat(),games=groups.flatMap(group=>group.flatMap((a,i)=>group.slice(i+1).map(b=>({id:id(),a:a.studentId,b:b.studentId,x:11,y:4}))))
 const draft={id:id(),mode:'Poules',rows,games}
 const first=fromDraft(draft)
 const p=first[0].payload
 assert.equal(games.length,64)
 assert.deepEqual(Object.values(p.pools).map(x=>x.order.length),[6,7,8])
 const results=Object.values(p.results)
 let offset=0
 for(const group of groups){const rs=results.filter(r=>group.some(s=>s.studentId===r.studentId));assert.equal(rs.length,group.length);assert(rs.every(r=>r.matchCount===group.length-1));assert.deepEqual(rs.map(r=>r.rank).sort((a,b)=>a-b),group.map((_,i)=>offset+i+1));offset+=group.length}
 const changed=structuredClone(games);changed[16].y=8
 const next=revised(first,changed,'tournois-sport-individuel')
 assert.deepEqual(next[0],first[0]);assert.equal(next.length,2)
 assert.equal(incoming(JSON.stringify(first),next),null)
 assert.deepEqual(incoming(JSON.stringify(next),first),next)
 assert.throws(()=>fromDraft({...draft,games:games.slice(1)}))
 assert.throws(()=>fromDraft({...draft,games:[...games,{id:id(),a:groups[0][0].studentId,b:groups[1][0].studentId,x:11,y:2}]}))
 const moved=structuredClone(draft);moved.poolLog=first;moved.rows[0].pool=2;assert.throws(()=>fromDraft(moved))
 const forged=structuredClone(next);forged[1].payload.pools.p2.order[0]=forged[1].payload.pools.p1.order[0];assert.throws(()=>incoming(JSON.stringify(forged)))
})

test('Restauration : protéger la composition et les corrections locales d’une poule',async()=>{
 const {protectSharedPools}=await import('../storage.ts')
 const id=()=>crypto.randomUUID(),rows=Array.from({length:3},()=>({studentId:id(),pool:1,status:'valid'}))
 const games=rows.flatMap((a,i)=>rows.slice(i+1).map(b=>({id:id(),a:a.studentId,b:b.studentId,x:11,y:4})))
 const event=id(),links=Object.fromEntries(rows.map(r=>[r.studentId,'local-'+r.studentId]))
 const first=fromDraft({id:event,mode:'Poules',rows,games}),matches=games.map(g=>({id:g.id,playerAId:links[g.a],playerBId:links[g.b],scoreA:g.x,scoreB:g.y}))
 const current={tournaments:[{id:event,classId:'LAB',poolFile:{log:first,links},matches}]}
 assert.throws(()=>protectSharedPools(current,{tournaments:[]},true))
 const edits=structuredClone(games);edits[0].y=8
 const newer=structuredClone(current);newer.tournaments[0].poolFile.log=revised(first,edits);newer.tournaments[0].matches[0].scoreB=8
 assert.doesNotThrow(()=>protectSharedPools(current,newer,true))
 assert.throws(()=>protectSharedPools(newer,current,true))
 const unsent=structuredClone(current);unsent.tournaments[0].matches[0].scoreB=6
 assert.doesNotThrow(()=>protectSharedPools(current,unsent))
 assert.throws(()=>protectSharedPools(unsent,newer,true))
 assert.throws(()=>protectSharedPools(current,unsent,true))
 const changedLinks=structuredClone(current);changedLinks.tournaments[0].poolFile.links[rows[0].studentId]='autre'
 assert.throws(()=>protectSharedPools(current,changedLinks))
})

test('Le bilan TI destiné à PP conserve le classement Tennis par poules, sans les autres élèves',async()=>{
 const {collectIndividualStore}=await import('./relay.ts')
 const {vi}=await import('vitest')
 const data=new Map();vi.stubGlobal('localStorage',{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)})
 try{
  const id=()=>crypto.randomUUID(),groups=[3,4].map((n,i)=>Array.from({length:n},()=>({studentId:id(),pool:i+1,status:'valid'}))),rows=groups.flat()
  const games=groups.flatMap(g=>g.flatMap((a,i)=>g.slice(i+1).map(b=>({id:id(),a:a.studentId,b:b.studentId,x:11,y:5}))))
  const event=id(),log=fromDraft({id:event,mode:'Poules',rows,games}),links=Object.fromEntries(rows.map(r=>[r.studentId,'local-'+r.studentId]))
  const ts='2026-01-01T00:00:00Z',students=[...Object.values(links),'extra'].map((id,i)=>({id,name:'LAB '+i,level:3,status:'present',points:0,matches:0,wins:0,losses:0,refereed:0}))
  const store={version:1,classes:[{id:'LAB',name:'LAB',createdAt:ts,students}],tournaments:[{id:event,classId:'LAB',name:'LAB',sport:'tennis-table',mode:'poule',createdAt:ts,pointsWin:3,pointsLoss:1,courtCount:1,groupSize:4,matchFormat:'normal',maxRankDiff:3,poolFile:{log,links},matches:games.map(g=>({id:g.id,tournamentId:event,playerAId:links[g.a],playerBId:links[g.b],scoreA:g.x,scoreB:g.y,playedAt:ts}))}]}
  const out=collectIndividualStore(store).find(e=>e.resource==='individual-tournament').payload
  assert.equal(out.players.length,7);assert(!out.players.some(p=>p.studentId==='extra'))
  const expected=Object.fromEntries(Object.values(log[0].payload.results).map(r=>[links[r.studentId],r.rank]))
  assert.deepEqual(Object.fromEntries(out.standings.map(r=>[r.studentId,r.rank])),expected)
 }finally{vi.unstubAllGlobals()}
})
