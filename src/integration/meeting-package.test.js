import {test} from 'vitest'
import assert from 'node:assert/strict'

test('Paquet 6/7/8 : intégrité, correction, reprise et rejeu',async()=>{
 const {fromDraft,revised}=await import('./pool-file.js')
 const {makePackage,planBatch,readFileText}=await import('../eps-common/meeting-package.mjs')
 const previous=globalThis.location
 const app='tournois-sport-individuel',uid=()=>crypto.randomUUID()
 const histories=[6,7,8].map(count=>{
  const rows=Array.from({length:count},()=>({studentId:uid(),status:'valid',pool:1}))
  const games=rows.flatMap((a,i)=>rows.slice(i+1).map(b=>({id:uid(),a:a.studentId,b:b.studentId,x:11,y:4})))
  const first=fromDraft({mode:'Poules',rows,games,id:uid()})
  const edits=structuredClone(games)
  edits[0].y=8
  return revised(first,edits)
 })
 try{
  globalThis.location={origin:'https://offline.invalid'}
  await assert.rejects(makePackage(histories.flat(),app))
  globalThis.location={origin:'https://eps-lab.invalid'}
  const packet=await makePackage(histories.flat(),app)
  const ops=await readFileText(JSON.stringify(packet))
  assert.deepEqual(ops,histories.flat())
  assert.deepEqual(histories.map(h=>Object.keys(h[1].payload.matches).length),[15,21,28])
  assert.equal(planBatch([],ops).additions.length,6)
  assert.equal(planBatch(ops,ops).additions.length,0)
  const gap=planBatch([],[ops[1]])
  assert.equal(gap.pending,1)
  const fixed=planBatch(gap.additions,[ops[0]])
  assert.equal(fixed.pending,0)
  assert.deepEqual(fixed.additions,ops.slice(0,2))
  const changed=structuredClone(ops[1])
  changed.createdAt='2024-01-01T00:00:00.000Z'
  assert.throws(()=>planBatch(ops,[changed]),/Identifiant/)
  packet.envelopes[5].createdAt=changed.createdAt
  await assert.rejects(readFileText(JSON.stringify(packet)))
 }finally{
  if(previous===undefined)delete globalThis.location
  else globalThis.location=previous
 }
})
