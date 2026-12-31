import {validTiPayload,validTiOperationFields} from "./integration/ti-outbound-guard.mjs";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { openLabSession } from "./transport-v2.mjs";
import {validateInboxEnvelope,type RelayEnvelope,type RelayPort} from './integration/relay-inbox.mjs';

type Envelope = RelayEnvelope;
type Entry = { revision:number; content:string; meta?:Omit<Envelope,'payload'> };
type Batch = {
  version: 2; manualRelay: {queue: Envelope[]};
  latest: Record<string,Entry>; aux: Record<string,unknown>; heldMeetings?:string[];
};
type Options = {
  app: string; scope?: string; collect: (held?:readonly string[]) => unknown[]; withdrawn?:{id:string;name:string}[];
  stage?: (envelope:RelayEnvelope) => void|Promise<void>; port?: RelayPort; current?:()=>boolean;
};

function check(ok: unknown, message = "Données EPS invalides. Rapprochement requis."): asserts ok {
  if (!ok) throw Error(message);
}
function put(key:string, data:unknown, prior:string|null) {
  const value = JSON.stringify(data);
  check(localStorage.getItem(key) === prior, "État modifié. Rechargez.");
  localStorage.setItem(key,value);
  check(localStorage.getItem(key) === value, "Enregistrement non confirmé.");
}

// Only synchronous envelope construction can modify these auxiliary snapshots.
let draft: Batch | undefined;
export function readJson<T>(key:string, fallback:T):T {
  if (draft) return (draft.aux[key] ?? fallback) as T;
  const raw = localStorage.getItem(key);
  return raw === null ? fallback : JSON.parse(raw);
}
export function writeJson(key:string, value:unknown) {
  if (draft) draft.aux[key] = value;
  else put(key,value,localStorage.getItem(key));
}
function valid(e:unknown) {try{validateInboxEnvelope(e);return true;}catch{return false;}}
const producer='tournois-sport-individuel';
const resources=new Set(['student-class-roster','individual-tournament','individual-result','attendance']);
const text=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=4096;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const canonical=(e:Envelope,revision:number)=>'eps-op-v1/'+[e.sourceApp,e.resource,e.entityId,String(revision)].map(encodeURIComponent).join('/');
const problem='Historique EPS illisible ou incomplet. Aucun reset. Rapprochement nécessaire.';
function content(p:Envelope['payload'],resource:string){if(resource!=='attendance')return JSON.stringify(p);const {revision:_,...value}=p;return JSON.stringify(value);}
// Do not reinterpret a historical composite ID as another match or attendance.
function identity(p:Envelope['payload'],resource:string){return JSON.stringify(resource==='attendance'?[p.sessionId,p.classId,p.studentId]:resource==='individual-result'?[p.eventId,p.matchId,p.studentId,p.classId]:resource==='individual-tournament'?[p.eventId]:[p.rosterId]);}
function validatePayload(resource:string,id:string,p:Envelope['payload'],revision:number,legacy:boolean){
 check(record(p)&&text(id)&&validTiPayload(resource,p),problem);
 if(resource==='student-class-roster')check(p.rosterId===id&&Array.isArray(p.classes)&&Array.isArray(p.students),problem);
 else if(resource==='individual-tournament')check(p.eventId===id&&text(p.activityId)&&Array.isArray(p.players)&&Array.isArray(p.matches),problem);
 else if(resource==='individual-result')check(p.resultId===id&&text(p.eventId)&&text(p.matchId)&&text(p.studentId)&&typeof p.score==='number'&&Number.isFinite(p.score),problem);
 else if(resource==='attendance')check(text(p.sessionId)&&text(p.classId)&&text(p.studentId)&&['present','absent','non-pratiquant'].includes(String(p.status))&&Number.isFinite(Date.parse(String(p.changedAt)))&&(p.revision===revision||legacy&&p.revision===undefined)&&id==='attendance:'+p.sessionId+':'+p.classId+':'+p.studentId,problem);
 else throw Error(problem);
}
function validateOperation(e:Envelope,legacy:boolean){
 check(e?.schema==='eps.interop-envelope'&&e.version===1&&e.type==='event'&&e.schemaVersion==='2.0'&&e.sourceApp===producer&&e.source?.app===producer&&text(e.source.version)&&e.target?.app==='tableau-de-bord-eps'&&resources.has(e.resource)&&(e.action==='upsert'||e.action==='delete'&&e.resource==='individual-result'&&!legacy&&e.revision>1&&e.baseRevision===e.revision-1&&e.payload.deletionReason==='cancelled-match'&&Number.isFinite(Date.parse(String(e.payload.deletedAt))))&&text(e.eventId)&&text(e.entityId)&&Number.isSafeInteger(e.revision)&&e.revision>0&&Number.isFinite(Date.parse(e.createdAt)),problem);
 check(validTiOperationFields(e),problem); validatePayload(e.resource,e.entityId,e.payload,e.revision,legacy);
 if(e.action==='upsert')check(e.payload.deletedAt===undefined||e.resource!=='individual-result',problem);
 if(e.eventId.startsWith('eps-op-v1/')||!legacy)check(e.eventId===canonical(e,e.revision),problem);
}
function meetingId(resource:string,p:Envelope['payload']):unknown{return resource==='attendance'?p.sessionId:resource==='individual-result'||resource==='individual-tournament'?p.eventId:undefined;}
function isHeld(e:Envelope,held:readonly string[]){const id=meetingId(e.resource,e.payload);return typeof id==='string'&&held.includes(id);}
function holdScope(batch:Batch,requested:readonly string[]){
 check(new Set(requested).size===requested.length&&requested.every(text),problem);
 check((batch.heldMeetings??[]).every(id=>requested.includes(id)),'Rencontre retirée absente de la sauvegarde actuelle. Rapprochement nécessaire.');
 if(requested.length)batch.heldMeetings=[...new Set([...(batch.heldMeetings??[]),...requested])];
 return batch.heldMeetings??[];
}
function history(raw:string|null):Batch{
 if(raw===null)return{version:2,manualRelay:{queue:[]},latest:{},aux:{}};
 try{const b:Batch=JSON.parse(raw);check(b.version===2&&record(b.latest)&&record(b.aux)&&Array.isArray(b.manualRelay.queue),problem);const seen=new Set<string>();
  check(b.heldMeetings===undefined||Array.isArray(b.heldMeetings)&&b.heldMeetings.every(text)&&new Set(b.heldMeetings).size===b.heldMeetings.length,problem);
  for(const [id,last]of Object.entries(b.latest)){
   const parts=JSON.parse(id);check(Array.isArray(parts)&&parts.length===2&&JSON.stringify(parts)===id&&resources.has(parts[0])&&text(parts[1])&&Number.isSafeInteger(last.revision)&&last.revision>0&&typeof last.content==='string',problem);const p=JSON.parse(last.content);check(JSON.stringify(p)===last.content,problem);validatePayload(parts[0],parts[1],p,last.revision,!last.meta);
   if(last.meta){check(last.meta.resource===parts[0]&&last.meta.entityId===parts[1]&&last.meta.revision===last.revision,problem);validateOperation({...last.meta,payload:p},false);}
  }
  for(const e of b.manualRelay.queue){validateOperation(e,!e.eventId.startsWith('eps-op-v1/'));check(!seen.has(e.eventId),problem);seen.add(e.eventId);const last=b.latest[JSON.stringify([e.resource,e.entityId])];check(last&&last.revision>=e.revision,problem);if(last.revision===e.revision)check(last.content===JSON.stringify(e.payload)&&(!last.meta||last.meta.eventId===e.eventId),problem);}
  return b;
 }catch{throw Error(problem)}
}
async function commit(key:string,batch:Batch,prior:string|null,current:()=>boolean){
 check(navigator.locks?.request,'Verrou Web indisponible. Écriture refusée.');history(JSON.stringify(batch));
 await navigator.locks.request(key,{mode:'exclusive',ifAvailable:true},lock=>{check(lock&&current(),'État ou historique modifié. Rechargez.');check(localStorage.getItem(key)===prior,'Historique modifié. Rechargez.');if(JSON.stringify(batch)!==prior)put(key,batch,prior);});
}
export function planOperations(app:string,collect:Options['collect'],current=()=>true,requested:readonly string[]=[]){
 check(app===producer&&!draft&&current(),'État modifié.');const key=app+':manual-v2',prior=localStorage.getItem(key),batch=history(prior),seen=new Set<string>();const held=holdScope(batch,requested);draft=batch;
 try{for(const item of collect(held)){
  const e:Envelope=JSON.parse(JSON.stringify(item)),id=JSON.stringify([e.resource,e.entityId]);check(e.sourceApp===app&&e.source.app===app&&resources.has(e.resource)&&!seen.has(id),'Identité d’opération ambiguë.');check(!isHeld(e,held),'Rencontre retirée dans le périmètre de préparation.');seen.add(id);
  const last=batch.latest[id],prev=last&&JSON.parse(last.content);
  if(e.action==='delete'){
   check(e.resource==='individual-result'&&e.payload.deletionReason==='cancelled-match'&&Number.isFinite(Date.parse(String(e.payload.deletedAt))),problem);
   if(!last)continue;
   check(prev&&identity(prev,e.resource)===identity(e.payload,e.resource)&&last.meta,problem);
   if(last.meta.action==='delete'){check(prev.deletedAt===e.payload.deletedAt,problem);continue;}
   check(last.meta.action==='upsert',problem);
   e.payload={...prev,deletedAt:e.payload.deletedAt,deletionReason:'cancelled-match'};
   e.baseRevision=last.revision;
  }else if(last?.meta?.action==='delete')throw Error('Match annulé déjà transmis : restauration ou réutilisation interdite sans rapprochement.');
  else if(prev){check(identity(prev,e.resource)===identity(e.payload,e.resource),'Collision historique d’identité. Rapprochement nécessaire.');if(content(prev,e.resource)===content(e.payload,e.resource))continue;}
  const revision=(last?.revision??0)+1;check(Number.isSafeInteger(revision)&&revision>0,problem);
  const payload=e.resource==='attendance'?{...e.payload,revision}:e.payload;
  const {payload:discarded,...fields}=e;const meta={...fields,eventId:canonical(e,revision),revision};const op={...meta,payload};validateOperation(op,false);
  batch.latest[id]={revision,content:JSON.stringify(payload),meta};batch.manualRelay.queue.push(op);
 }
 for(const [id,last]of Object.entries(batch.latest)){if(JSON.parse(id)[0]==='individual-result'&&last.meta?.action!=='delete'&&!seen.has(id)&&!held.includes(String(meetingId('individual-result',JSON.parse(last.content)))))throw Error("Résultat historique absent sans annulation explicite. Rapprochement nécessaire.");}
 }finally{draft=undefined;}
 const heldCount=batch.manualRelay.queue.filter(e=>isHeld(e,held)).length;
 return {count:batch.manualRelay.queue.length-heldCount,heldCount,save:()=>commit(key,batch,prior,current)};
}
export async function prepare(app:string,collect:Options['collect'],current=()=>true,held:readonly string[]=[]){const plan=planOperations(app,collect,current,held);await plan.save();return plan.count;}
export async function exchange({app,stage,port,current=()=>true,withdrawn=[]}:Options, mode:"read"|"write") {
  const root = app + ":manual-v2";
  if(mode==="read")check(stage&&port,"Réception durable indisponible.");
  const session = openLabSession(app,mode,mode === "write" ? "Déposer la file v2" : "Recevoir dans cette copie",port);
  if (mode === "write") {
    const raw=localStorage.getItem(root),batch=history(raw),held=holdScope(batch,withdrawn.map(r=>r.id));
    check(current(),"État modifié.");
    // Freeze the complete original queue; a restricted transmission may remove
    // only accepted eligible operations, never the retained withdrawn history.
    const all=batch.manualRelay.queue;
    const eligible=all.filter(e=>!isHeld(e,held)),heldCount=all.length-eligible.length;
    if(JSON.stringify(batch)!==raw&&held.length)await commit(root,batch,raw,current);
    const prior=held.length?JSON.stringify(batch):raw;
    if(!eligible.length){
      if(heldCount)return "Aucun dépôt : "+heldCount+" opération(s) de rencontres retirées conservées pour rapprochement.";
      throw Error("File v2 vide.");
    }
    const selected={...batch,manualRelay:{queue:eligible}};
    check(current()&&localStorage.getItem(root)===prior,"État ou historique modifié. Rechargez.");
    await session.send(selected,(next:Batch,witness:string)=>{
      check(witness===JSON.stringify(selected),"Périmètre de dépôt modifié.");
      const remain=new Set(next.manualRelay.queue.map(e=>e.eventId));
      const merged={...batch,manualRelay:{queue:all.filter(e=>isHeld(e,held)||remain.has(e.eventId))}};
      return commit(root,merged,prior,current);
    });
    return "Dépôt confirmé. Réception métier non vérifiée."+ (heldCount?" "+heldCount+" opération(s) retirées conservées, non envoyées.":"");
  }
  const cursor = await session.receive(root + ":cursor",["student-class-roster","attendance"],valid,async(e:RelayEnvelope)=>{
    check(stage); await stage(validateInboxEnvelope(e));
  });
  return "Réception enregistrée en boîte locale. Curseur " + cursor;
}

export function ManualEPS(props:Options) {
  const latest = useRef(props);
  const active = useRef(false);
  useLayoutEffect(()=>{
    latest.current = props;
    active.current = true;
    return ()=>{ active.current = false; };
  });
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  if (location.origin !== "https://eps-lab.invalid") return null;
  async function run(action:"prepare"|"read"|"write") {
    setBusy(true);
    try {
      const withdrawn=props.withdrawn??[];
      if(action!=="read"&&withdrawn.length&&!confirm('Continuer uniquement pour les autres rencontres ? Les rencontres retirées restent en attente de rapprochement PP :\n'+withdrawn.map(r=>r.name+' · '+r.id).join('\n')+'\nAucun résultat retiré envoyé ni aucune note supprimée.')){setMessage('Action annulée. Historique inchangé.');return;}
      setMessage(action === "prepare" ? "File v2 en attente : " + await prepare(props.app,props.collect,props.current,withdrawn.map(r=>r.id))+(withdrawn.length?' · Rencontres retirées exclues, historique conservé.':'')
        : await exchange({...props,stage:(envelope)=>{
          check(active.current && latest.current.app === props.app && latest.current.scope === props.scope,
            "Écran ou tournoi modifié. Reprenez la réception.");
          check(latest.current.stage);return latest.current.stage(envelope);
        }},action));
    } catch (error) { setMessage("Arrêt · " + (error instanceof Error ? error.message : "Échec EPS")); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy}><legend>Recette EPS locale</legend>
    {!!props.withdrawn?.length&&<div role="status" aria-label="Rencontres retirées"><p>Rencontres retirées : rapprochement PP requis. Le dépôt des autres rencontres reste possible après confirmation. Aucune note n’est supprimée.</p><ul>{props.withdrawn.map(r=><li key={r.id}>{r.name} · {r.id}</li>)}</ul></div>}
    <button type="button" onClick={()=>run("prepare")}>Préparer</button>
    <button type="button" onClick={()=>run("write")}>Déposer</button>
    <button type="button" onClick={()=>run("read")}>Recevoir</button>
    <output data-eps-v2="">{message}</output>
  </fieldset>;
}
