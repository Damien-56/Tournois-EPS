import { EventJournal, TT_PROFILE, validateEnvelope, sameOperation } from './journal-tennis-v1.mjs'

const schema = 'eps-lab.tennis-attempts.v1'
function check(value, message = 'Invalid lab journal') {
  if (!value) throw new Error(message)
}

function engine() {
  const journal = new EventJournal(), identities = new Map(), entities = new Map()
  function apply(e) {
    const previous = identities.get(e?.eventId)
    if (previous && !sameOperation(previous,e))
      return {status:'conflict', reason:'operation ID reused', collision:true}
    if (e?.payload?.profile !== TT_PROFILE || !validateEnvelope(e).ok)
      return {status:'rejected', reason:'invalid Tennis envelope'}
    // Reserve the original even for a gap. Retry the identical operation through the journal.
    identities.set(e.eventId,e)
    const {status,reason} = journal.append(structuredClone(e))
    entities.set(JSON.stringify([e.resource,e.entityId]),[e.resource,e.entityId])
    return reason ? {status,reason} : {status}
  }
  function projection() {
    return Array.from(entities.values(), ([resource,id])=>journal.getCurrent(resource,id))
      .filter(Boolean) // Includes terminal meeting tombstones, never stale result projections.
  }
  return {apply,projection}
}

const editors=['tennis-de-table-eps','tournois-sport-individuel'];
const relayKey=app=>app+':tennis-profile:cursor';
const allowed=(app,k)=>k===relayKey(app)||k===relayKey(app)+':v2'||k.startsWith(relayKey(app)+':quarantine:')&&/^[1-9][0-9]*$/.test(k.slice((relayKey(app)+':quarantine:').length));
function relayState(snapshot,scope,app){
  if(snapshot.relay===undefined)return {app,entries:{},outbox:[],queue:[]};
  const r=snapshot.relay;
  check(editors.includes(r.app)&&scope==='synthetic-'+r.app+'-packages'&&r.app===app&&r.entries&&typeof r.entries==='object'&&!Array.isArray(r.entries)&&Array.isArray(r.outbox)&&Array.isArray(r.queue),'Invalid relay journal');
  check(Object.entries(r.entries).every(([k,v])=>allowed(app,k)&&typeof v==='string'),'Invalid relay checkpoint');
  const originals=new Map(snapshot.attempts.filter(x=>['applied','conflict','duplicate'].includes(x.outcome.status)).map(x=>[x.envelope.eventId,x.envelope])),byId=new Map();
  for(const row of r.outbox){
    const e=row?.envelope;
    check(e?.sourceApp===app&&typeof row.confirmed==='boolean'&&!byId.has(e.eventId)&&originals.has(e.eventId)&&sameOperation(originals.get(e.eventId),e),'Invalid original operation');
    byId.set(e.eventId,row);
  }
  const queued=new Set();
  for(const e of r.queue){
    const row=byId.get(e.eventId);
    check(row&&!row.confirmed&&!queued.has(e.eventId)&&sameOperation(row.envelope,e),'Invalid send queue');
    queued.add(e.eventId);
  }
  return structuredClone(r);
}
function replay(snapshot,scope) {
  check(snapshot?.schema === schema && snapshot.scope === scope &&
    Array.isArray(snapshot.attempts) && Number.isSafeInteger(snapshot.generation) && snapshot.generation >= snapshot.attempts.length && (snapshot.relay!==undefined || snapshot.generation===snapshot.attempts.length))
  if(snapshot.relay!==undefined)relayState(snapshot,scope,snapshot.relay.app);
  const model = engine()
  for (const {envelope,outcome} of snapshot.attempts)
    check(sameOperation(model.apply(envelope),outcome),'Inconsistent journal replay')
  return model
}

function transact(db,scope,expected,next) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction('history',next?'readwrite':'readonly',{durability:'strict'})
    const store = tx.objectStore('history')
    let failure, snapshot
    tx.oncomplete = ()=>resolve(snapshot)
    tx.onabort = ()=>reject(failure || tx.error || Error('Journal write aborted'))
    const request = store.get(scope)
    request.onsuccess = ()=>{
      try {
        snapshot = request.result === undefined
          ? {schema,scope,generation:0,attempts:[]} : request.result
        if (!next) return
        check(snapshot.generation === expected.generation && sameOperation(snapshot,expected),
          'Generation conflict: reopen and review')
        store.put(next,scope)
        snapshot = next
      } catch (error) { failure = error; tx.abort() }
    }
  })
}

export async function openTestJournal(scope) {
  check(globalThis.location?.origin === 'https://eps-lab.invalid' &&
    typeof scope === 'string' && /^synthetic-[a-z0-9-]{1,48}$/.test(scope),'Synthetic scope required')
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open(schema,1)
    req.onupgradeneeded = ()=>req.result.createObjectStore('history')
    req.onsuccess = ()=>resolve(req.result)
    req.onerror = ()=>reject(req.error)
  })
  db.onversionchange = ()=>db.close()
  let snapshot
  try {
    snapshot = await transact(db,scope)
    replay(snapshot,scope)
  } catch (error) { db.close(); throw error }

  async function append(envelopes) {
    check(Array.isArray(envelopes) && envelopes.length,'Empty batch')
    const original = structuredClone(envelopes)
    // Input is parsed JSON. Reject values that could be lost by JSON backup.
    check(sameOperation(original,JSON.parse(JSON.stringify(original))),'JSON envelopes required')
    const prior = snapshot, model = replay(prior,scope)
    const rows = original.map(envelope=>({envelope,outcome:model.apply(envelope)}))
    const attempts = prior.attempts.concat(rows)
    const next = {...prior,generation:prior.generation+rows.length,attempts}
    snapshot = await transact(db,scope,prior,next)
    return {journalCommitted:true,businessApplied:false,generation:next.generation,
      outcomes:structuredClone(rows.map(row=>row.outcome)),projection:model.projection()}
  }

  function forApp(app){check(editors.includes(app)&&scope==='synthetic-'+app+'-packages','Catalogue Tennis de recette distinct requis.');return relayState(snapshot,scope,app);}
  async function saveRelay(r){
    const prior=snapshot,next={...prior,relay:r,generation:prior.generation+1};
    replay(next,scope);snapshot=await transact(db,scope,prior,next);
    return structuredClone(r);
  }
  function relayBatch(app,ids){
    const r=forApp(app),selected=new Set(ids);
    return {manualRelay:{queue:r.queue.filter(e=>selected.has(e.payload.eventId))}};
  }
  async function prepareRelay(app,operations){
    const r=forApp(app),selected=operations.filter(e=>e.sourceApp===app);
    check(selected.length,'Aucune opération émise par cette application.');
    const known=new Map(r.outbox.map(x=>[x.envelope.eventId,x])),queued=new Set(r.queue.map(e=>e.eventId));
    for(const e of selected){
      const row=known.get(e.eventId);
      if(row)check(sameOperation(row.envelope,e),'Original divergent');
      else{const x={envelope:structuredClone(e),confirmed:false};r.outbox.push(x);known.set(e.eventId,x);}
      if(!known.get(e.eventId).confirmed&&!queued.has(e.eventId)){r.queue.push(structuredClone(e));queued.add(e.eventId);}
    }
    await saveRelay(r);return r.queue.filter(e=>selected.some(o=>o.eventId===e.eventId)).length;
  }
  async function confirmRelay(app,before,after){
    const r=forApp(app),ids=new Set(before.manualRelay.queue.map(e=>e.eventId)),remaining=new Set(after.manualRelay.queue.map(e=>e.eventId));
    check(before.manualRelay.queue.every(e=>r.queue.some(x=>x.eventId===e.eventId&&sameOperation(x,e)))&&after.manualRelay.queue.every(e=>ids.has(e.eventId)&&before.manualRelay.queue.some(x=>sameOperation(x,e))),'File modifiée');
    const accepted=new Set([...ids].filter(id=>!remaining.has(id)));
    r.queue=r.queue.filter(e=>!accepted.has(e.eventId));
    r.outbox=r.outbox.map(row=>accepted.has(row.envelope.eventId)?{...row,confirmed:true}:row);
    await saveRelay(r);
  }
  function transportPort(app){
    return {async getItem(k){check(allowed(app,k),'Unknown checkpoint');const r=forApp(app);return Object.hasOwn(r.entries,k)?r.entries[k]:null;},
      async setItem(k,v){check(allowed(app,k)&&typeof v==='string','Invalid checkpoint');const r=forApp(app);if(r.entries[k]===v)return;
        if(Object.hasOwn(r.entries,k)){
          check(k===relayKey(app)+':v2','Old checkpoint changed');
          const a=JSON.parse(r.entries[k]),b=JSON.parse(v);
          check(a.appId===b.appId&&a.channel===b.channel&&a.subscription===b.subscription&&Number.isSafeInteger(b.cursor)&&b.cursor>=a.cursor,'Checkpoint rollback');
        }
        r.entries[k]=v;await saveRelay(r);
      }};
  }
  return {
    append,prepareRelay,relayBatch,confirmRelay,transportPort,
    retryGap(index) {
      const row = snapshot.attempts[index]
      check(row?.outcome.status === 'gap','Expected a gap attempt')
      return append([row.envelope])
    },
    inspect:()=>({generation:snapshot.generation,projection:replay(snapshot,scope).projection(),
      outcomes:structuredClone(snapshot.attempts.map(row=>row.outcome)),businessApplied:false}),
    exportJSON:()=>JSON.stringify(snapshot),
    close:()=>db.close()
  }
}

