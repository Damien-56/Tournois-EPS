import {validateScopedPpRoster} from './scoped-pp-roster-guard.mjs';
export const INBOX='crossscan_relay_inbox_v2';
const app='tournois-sport-individuel';
const cursorKeys=['tournois-sport-individuel:manual-v2:cursor'];
const transportKey=k=>cursorKeys.some(base=>k===base||k===base+':v2'||k.startsWith(base+':quarantine:')&&/^[1-9][0-9]*$/.test(k.slice((base+':quarantine:').length)));
const sources=new Set(['tableau-de-bord-eps','gestion-sns','tournois-sport-individuel','tournois-sport-collectif','tennis-de-table-eps','intervalle-eps','course-orientation','acrosport-eps']);
const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=4096;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const tuple=e=>JSON.stringify([e.sourceApp,e.resource,e.entityId]);
export function validateInboxEnvelope(e){
 if(!e||e.schema!=='eps.interop-envelope'||e.version!==1||e.type!=='event'||e.schemaVersion!=='2.0'||e.action!=='upsert'||
    !sources.has(e.sourceApp)||e.source?.app!==e.sourceApp||!text(e.source.version)||e.target?.app!==app||
    !text(e.eventId)||!text(e.entityId)||!Number.isSafeInteger(e.revision)||e.revision<1||!Number.isFinite(Date.parse(e.createdAt))||
    !e.payload||typeof e.payload!=='object'||Array.isArray(e.payload))throw Error('Enveloppe relais incompatible.');
 if(e.eventId.startsWith('eps-op-v1/')&&e.eventId!=='eps-op-v1/'+[e.sourceApp,e.resource,e.entityId,String(e.revision)].map(encodeURIComponent).join('/'))throw Error('Opération non canonique.');
 const p=e.payload;
 if(e.resource==='student-class-roster'){
    if(e.sourceApp==='tableau-de-bord-eps'&&e.entityId.startsWith('pp-roster-v2/'))validateScopedPpRoster(e,app);
    else if(p.rosterId!==e.entityId||!Array.isArray(p.classes)||!Array.isArray(p.students)||
        !p.classes.every(c=>c&&text(c.classId)&&text(c.name))||
        new Set(p.classes.map(c=>c.classId)).size!==p.classes.length||
        !p.students.every(s=>s&&text(s.studentId)&&typeof s.firstName==='string'&&typeof s.lastName==='string')||
        new Set(p.students.map(s=>s.studentId)).size!==p.students.length)throw Error('Effectifs relais invalides.');
 }else if(e.resource==='attendance'){
   if(!text(p.studentId)||!text(p.sessionId)||!text(p.classId)||!['present','absent','late','excused','non-pratiquant','inapt','exempt','dispensed'].includes(p.status)||
      p.revision!==e.revision||!Number.isFinite(Date.parse(p.changedAt))||
      e.entityId!=='attendance:'+p.sessionId+':'+p.classId+':'+p.studentId)throw Error('Présence relais incompatible.');
 }else throw Error('Ressource interdite.');
 return e;
}
export function readInbox(raw){
 const value=raw===null?{version:1,receipts:[]}:JSON.parse(raw);
 if(!value||value.version!==1||!Array.isArray(value.receipts))throw Error('Boîte relais illisible.');
  if(value.transport!==undefined){const t=value.transport;
  if(!t||t.version!==1||!Array.isArray(t.legacyWitness)||!t.entries||typeof t.entries!=='object'||Array.isArray(t.entries)||
    t.legacyWitness.some(x=>!Array.isArray(x)||x.length!==2||!transportKey(x[0])||typeof x[1]!=='string')||
    new Set(t.legacyWitness.map(x=>x[0])).size!==t.legacyWitness.length||Object.entries(t.entries).some(([k,v])=>!transportKey(k)||typeof v!=='string'))throw Error('Invalid transport checkpoint.');
 }
 const ids=new Set(),latest=new Map(),unapplied=new Set();
 for(const r of value.receipts){
   const e=validateInboxEnvelope(r?.envelope),key=tuple(e);
   if(ids.has(e.eventId)||e.revision!==(latest.get(key)??0)+1||!['pending','applied'].includes(r.status))throw Error('Historique de réception incohérent.');
   if(r.status==='pending'){
     if(Object.hasOwn(r,'context'))throw Error('Pending receipt has an application context.');
     unapplied.add(key);
   }else{
     const c=r.context;
     if(unapplied.has(key)||!c||!text(c.projectId)||
       (e.resource==='attendance'?(c.kind!=='attendance'||typeof c.duplicate!=='boolean'):(c.kind!=='roster'||typeof c.duplicate!=='boolean')))
       throw Error('Application history is inconsistent.');
   }
   ids.add(e.eventId);latest.set(key,e.revision);
 }
 return structuredClone(value);
}
export function stageInbox(raw,envelope){
 const e=validateInboxEnvelope(envelope),out=readInbox(raw);
 const found=out.receipts.find(r=>r.envelope.eventId===e.eventId);
 if(found){if(!equal(found.envelope,e))throw Error('Opération relais divergente.');return out;}
 const previous=out.receipts.filter(r=>tuple(r.envelope)===tuple(e));const prior=previous[previous.length-1];
 if(e.revision!==(prior?.envelope.revision??0)+1)throw Error('Révision manquante ou obsolète.');
 out.receipts.push({envelope:structuredClone(e),status:'pending'});
 return out;
}
export function pendingInboxReceipt(raw,id){
 const value=readInbox(raw),r=value.receipts.find(r=>r.envelope.eventId===id);
 if(!r||r.status!=='pending')throw Error('Réception en attente introuvable.');
 if(value.receipts.some(x=>tuple(x.envelope)===tuple(r.envelope)&&x.envelope.revision<r.envelope.revision&&x.status!=='applied'))throw Error('Traitez les révisions antérieures.');
 return r;
}
export function markInboxApplied(raw,id,context){
 const r=pendingInboxReceipt(raw,id),out=readInbox(raw),i=out.receipts.findIndex(x=>x.envelope.eventId===id);
 out.receipts[i]={...r,status:'applied',context:structuredClone(context)};
 readInbox(JSON.stringify(out));
 return out;
}
// The old localStorage cursor may be ahead of the previously saved project.
// Never reset or silently migrate a non-zero checkpoint or quarantined entry.
function legacySnapshot(storage){const records=[];for(let i=0;i<storage.length;i++){
 const key=storage.key(i);if(typeof key==='string'&&transportKey(key)){const value=storage.getItem(key);if(typeof value!=='string')throw Error('Legacy checkpoint changed.');records.push([key,value]);}
 }return records.sort((a,b)=>a[0].localeCompare(b[0]));}
function zeroLegacy(records){return records.every(([key,raw])=>{
 if(cursorKeys.includes(key))return raw==='0';
 if(!key.endsWith(':v2'))return false;
 try{const c=JSON.parse(raw);return c?.appId===app&&c.channel===key.slice(0,-3)&&c.cursor===0&&typeof c.subscription==='string'&&/^[a-f0-9]{64}$/.test(c.subscription)}catch{return false;}
 });}
export function createRelayPort(writer,legacy){
 function current(){const raw=writer.relayInbox(),inbox=readInbox(raw),observed=legacySnapshot(legacy);
  if(inbox.transport){if(!equal(inbox.transport.legacyWitness,observed))throw Error('Legacy checkpoint changed. Reconciliation required.');}
  else{if(!zeroLegacy(observed))throw Error('Historical checkpoint or quarantine requires explicit reconciliation. No reset.');inbox.transport={version:1,legacyWitness:observed,entries:Object.fromEntries(observed)};}
  return {raw,inbox,observed};}
 return {getItem(key){if(!transportKey(key))throw Error('Unknown transport key.');const {inbox}=current();return Object.hasOwn(inbox.transport.entries,key)?inbox.transport.entries[key]:null;},
 async setItem(key,value){if(!transportKey(key)||typeof value!=='string')throw Error('Invalid transport write.');await writer.settle();const {raw,inbox,observed}=current();inbox.transport.entries[key]=value;const next=JSON.stringify(inbox);readInbox(next);
  await writer.write(writer.storedProject(),{relayInbox:next,expectedInbox:raw,guard:()=>equal(legacySnapshot(legacy),observed)});
  if(writer.relayInbox()!==next||!equal(legacySnapshot(legacy),observed))throw Error('Transport checkpoint not confirmed.');
 }};
}
// Attendance is a reference to a class's current call, never a match result.
// A teacher explicitly confirms it against the exact mapped active membership.
export function attendanceCandidate(store,receipt){
 const e=validateInboxEnvelope(receipt.envelope),p=e.payload;
 if(e.resource!=='attendance'||receipt.status!=='pending')throw Error('Pending attendance required.');
 const classes=store.classes.filter(c=>c.sourceApp===e.sourceApp&&c.externalId===p.classId&&c.active!==false);
 if(classes.length!==1)throw Error('Class association must be reviewed first.');
 const members=classes[0].students.filter(s=>s.sourceApp===e.sourceApp&&s.externalId===p.studentId&&s.active!==false);
 if(members.length!==1)throw Error('Student association must be reviewed first.');
 const mapped=({present:'present',absent:'absent','non-pratiquant':'non-pratiquant',inapt:'non-pratiquant',exempt:'non-pratiquant',dispensed:'non-pratiquant'})[p.status];
 if(!mapped)throw Error('Attendance status requires manual reconciliation.');
 const candidate=structuredClone(store),group=candidate.classes.find(c=>c.id===classes[0].id),student=group.students.find(s=>s.id===members[0].id);
 const duplicate=student.status===mapped;student.status=mapped;
 return {candidate,duplicate,studentName:student.name,className:group.name,classId:group.id,sessionId:p.sessionId,status:mapped};
}