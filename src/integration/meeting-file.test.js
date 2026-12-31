import {test} from 'vitest'
import assert from 'node:assert/strict'
const makeRows=()=>Array.from({length:6},(_,i)=>({studentId:'joueur-'+i,start:1+Math.floor(i/2),end:[2,3,1,1,2,3][i],position:[1,0,2,1,2,1][i]}))
const ti='tournois-sport-individuel',tt='tennis-de-table-eps'
test('Tables : ex aequo, branche concurrente, chaîne incomplète et rejeu',async()=>{
 const {tables,readMeeting,appendMeeting}=await import('./meeting-file.js')
 const rows=makeRows(),p=tables('rencontre-1',rows)
 assert.deepEqual(Object.values(p.results).map(r=>r.rank),[3,5,2,1,4,5])
 const first=appendMeeting([],p,tt)
 rows[1].position=2
 const next=appendMeeting(first,tables('rencontre-1',rows),ti)
 const other=appendMeeting(first,tables('rencontre-1',rows),tt)
 assert.equal(readMeeting(JSON.stringify(next),next),null)
 assert.throws(()=>readMeeting(JSON.stringify(next.slice(1))))
 assert.throws(()=>readMeeting(JSON.stringify(next),other))
 const invalid=structuredClone(next);invalid[1].payload.results['r-joueur-0'].rank=99
 assert.throws(()=>readMeeting(JSON.stringify(invalid)))
 assert.throws(()=>tables('rencontre-1',rows.slice(1)))
})
test('ATP : identité, score, arbitrage et refus de changer le vainqueur',async()=>{
 const {atp,readMeeting,appendMeeting}=await import('./meeting-file.js')
 const ordered=[{id:'alpha'},{id:'beta'},{id:'gamma'}]
 const t={id:'rencontre-2',pointsWin:3,pointsLoss:1,maxRankDiff:3,matches:[{id:'match-1',playerAId:'alpha',playerBId:'beta',refereeId:'gamma',scoreA:11,scoreB:6,playedAt:new Date().toISOString()}]}
 const p=atp(t,ordered),first=appendMeeting([],p,ti)
 assert.equal(p.atp.standings.gamma.arbitrages,1)
 p.matches['match-1'].score=[11,9]
 const second=appendMeeting(first,p,tt)
 assert.equal(second[1].payload.parentOperation,first[0].eventId)
 assert.deepEqual(readMeeting(JSON.stringify(second),first),second)
 p.matches['match-1'].score=[8,11]
 assert.throws(()=>appendMeeting(second,p,tt))
 assert.equal(first[0].payload.matches['match-1'].score[1],6)
})
