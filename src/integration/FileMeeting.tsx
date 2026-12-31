import {PackagePanel} from './PackagePanel'
import {verifyNames,playerOrder} from './decisions.js'
import {useState} from 'react'
import type {SchoolClass,Tournament,TournamentStore} from '../domain/types'
import {getClassPerformance,recalculateClassStats} from '../domain/stats'
import {sessionPresent} from '../domain/sessionAttendance'

import {atp,tables,appendMeeting,readMeeting,markMeeting,downloadMeeting,type LogEntry,type Row} from './meeting-file.js'

const app='tournois-sport-individuel'
type Links=Record<string,string>
export type Sheet={links:Links;log:LogEntry[]}
type Props={store:TournamentStore;team:SchoolClass;current?:Tournament;update:(store:TournamentStore)=>Promise<void>}
function tableRows(log:LogEntry[]):Row[]{
 return Object.entries(log.at(-1)!.payload.tables).map(([studentId,t])=>({studentId,start:t.initial,end:t.final,position:t.position}))
}
function order(team:SchoolClass,t:Tournament){
 const old=t.manualATP?.at(-1)?.payload
 if(old)return playerOrder(old).map(id=>{const s=team.students.find(x=>x.id===id);if(!s)throw Error('Identité historique absente');return s})
 const selected=sessionPresent(team,t)
 return getClassPerformance(recalculateClassStats({...team,students:selected},[t]))
}
const canonical=(v:unknown)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
function sports(p:LogEntry['payload']){
 const copy={...p} as Record<string,unknown>
 for(const k of ['status','parentOperation','authorId','resolves'])delete copy[k]
 return canonical(copy)
}
export function FileMeeting({store,team,current,update}:Props){
 const [msg,setMsg]=useState('')
 const [preview,setPreview]=useState<LogEntry[]>()
 const [links,setLinks]=useState<Links>({})
 const [rows,setRows]=useState<Row[]>()
 const [newSheet,setNewSheet]=useState(false)
 const archive=team.manualTablesArchive||[]
 const sheet=newSheet?undefined:team.manualTables
 const players=team.students.filter(p=>p.active!==false&&p.status==='present')
 const ids=preview?playerOrder(preview[0].payload):[]
 const active=sheet?rows||tableRows(sheet.log):[]
 const history=current?.manualATP||(!current?sheet?.log:undefined)
 const status=history?.at(-1)?.payload.status
 const terminal=status!==undefined&&status!=='draft'
 const names=sheet?team.students:players
 function error(e:unknown){setMsg(e instanceof Error?e.message:'Échec de la lecture')}
 async function persist(next:TournamentStore){
  await update(next)
 }
 function checkTeam(data:Sheet){
  const selected=Object.values(data.links)
  if(new Set(selected).size!==6||selected.some(id=>!team.students.some(p=>p.id===id))||(!sheet&&(players.length!==6||players.some(p=>!selected.includes(p.id)))))throw Error('Vérifier les présences et les correspondances')
 }
 async function saveSheet(data:Sheet){
  checkTeam(data)
  await persist({...store,classes:store.classes.map(c=>c.id===team.id?{...c,manualTables:data,manualTablesArchive:newSheet&&c.manualTables?[...(c.manualTablesArchive||[]),c.manualTables]:c.manualTablesArchive}:c)})
  setRows(undefined);setNewSheet(false)
 }
 async function saveATP(t:Tournament,log:LogEntry[]){
  const tournaments=store.tournaments.map(x=>x.id===t.id?{...t,manualATP:log}:x)
  await persist({...store,tournaments,classes:store.classes.map(c=>c.id===team.id?recalculateClassStats(c,tournaments):c)})
 }
 function project(t:Tournament){
  if(t.sport!=='tennis-table')throw Error('Vérifier le sport')
  return appendMeeting(t.manualATP||[],atp(t,order(team,t)),app)
 }
 async function send(){
  try{
   if(current){
    const log=project(current)
    if(log!==current.manualATP)await saveATP(current,log)
    downloadMeeting(log)
   }else if(sheet){
    checkTeam(sheet)
    if(rows)throw Error('Enregistrer les tables avant export')
    downloadMeeting(sheet.log)
   }
   setMsg('Fichier préparé')
  }catch(e){error(e)}
 }
 async function receive(file:File){
  setPreview(undefined);setLinks({})
  try{
   if(file.size>8000000||rows)throw Error('Vérifier le fichier et les corrections locales')
   const old=current?.manualATP||(current?undefined:sheet?.log)
   const log=readMeeting(await file.text(),old,app)
   if(!log)return setMsg('Déjà reçu')
   const head=log.at(-1)!
   if(head.payload.status!=='draft'&&(!old||sports(old.at(-1)!.payload)!==sports(head.payload)))throw Error('État terminal reçu sans preuve locale identique : examiner le journal.')
   if(current){
    if(!old||head.payload.format!=='atp'||head.entityId!==current.id||project(current)!==old)throw Error('Tournoi différent ou correction locale')
   }else{
    if(!sheet&&[team.manualTables,...archive].some(s=>s?.log[0].entityId===head.entityId))throw Error('Rencontre déjà conservée : sélectionner son historique avant réception.')
    if(head.payload.format!=='montante-descendante'||(!sheet&&players.length!==6))throw Error('Six joueurs présents requis pour les tables')
    if(sheet)setLinks(sheet.links)
   }
   setPreview(log);setMsg('Révision '+head.revision+' à confirmer')
  }catch(e){error(e)}
 }
 async function accept(){
  if(!preview)return
  try{
   const p=preview.at(-1)!.payload
   if(p.status!=='draft'){
    if(!history||sports(history.at(-1)!.payload)!==sports(p)||!readMeeting(JSON.stringify(preview),history,app)||rows||(current&&project(current)!==history))throw Error('Historique ou bilan local modifié')
    if(!confirm((p.status==='closed'?'Clôturer':'Retirer du partage')+' cette rencontre ? Les scores locaux sont conservés.'))return
    if(current)await saveATP(current,preview);else if(sheet)await saveSheet({...sheet,log:preview})
    setPreview(undefined);setMsg('État terminal enregistré, données conservées');return
   }
   if(current){
    if(!current.manualATP||project(current)!==current.manualATP||!readMeeting(JSON.stringify(preview),current.manualATP))throw Error('Historique modifié')
    const matches=current.matches.map(m=>({...m,scoreA:p.matches[m.id].score[0],scoreB:p.matches[m.id].score[1]}))
    if(!confirm('Appliquer les scores de la révision '+preview.at(-1)!.revision+' ?'))return
    await saveATP({...current,matches},preview)
   }else{
    if(rows||!readMeeting(JSON.stringify(preview),sheet?.log))throw Error('Saisie en cours ou historique modifié')
    if(ids.some(id=>!names.some(s=>s.id===links[id]))||new Set(ids.map(id=>links[id])).size!==ids.length)throw Error('En attente — confirmer chaque joueur sans doublon')
    if(!sheet)verifyNames(ids,links,players)
    if(!confirm(ids.map((k,i)=>(i+1)+' · '+names.find(s=>s.id===links[k])!.name+' · rang '+p.results['r-'+k].rank).join('\n')))return
    await saveSheet({links,log:preview})
   }
   setPreview(undefined);setMsg('Bilan enregistré')
  }catch(e){error(e)}
 }
 async function selectSheet(eventId:string){
  try{
   if(rows||preview)throw Error('Enregistrer ou annuler la saisie avant de changer de rencontre.')
   if(eventId==='new'){setNewSheet(true);setMsg('Nouvelle rencontre : importer son fichier. La précédente reste conservée.');return}
   if(eventId===team.manualTables?.log[0].entityId){setNewSheet(false);return}
   const chosen=archive.find(s=>s.log[0].entityId===eventId)
   if(!chosen)throw Error('Rencontre introuvable')
   await persist({...store,classes:store.classes.map(c=>c.id===team.id?{...c,manualTables:chosen,manualTablesArchive:[...archive.filter(s=>s!==chosen),...(c.manualTables?[c.manualTables]:[])]}:c)})
   setNewSheet(false);setMsg('Historique sélectionné')
  }catch(e){error(e)}
 }
 async function finish(next:'closed'|'deleted'){
  try{
   if(!history||rows||preview||(current&&project(current)!==history))throw Error('Enregistrer et vérifier le bilan avant de changer son état.')
   if(!confirm((next==='closed'?'Clôturer':'Retirer du partage')+' cette rencontre ? Les scores locaux sont conservés.'))return
   const log=markMeeting(history,next,app)
   if(current)await saveATP(current,log);else if(sheet)await saveSheet({...sheet,log})
   setMsg('État enregistré, données conservées')
  }catch(e){error(e)}
 }
 if(current&&(current.mode!=='atp'||current.sport!=='tennis-table'))return null
 return <section className="panel" aria-label="Échange de bilan">
    {(!current||current.manualATP)&&<PackagePanel format={current?"atp":"montante-descendante"} open={receive} local={current||sheet?()=>{
    if(rows || (current && project(current)!==current.manualATP))throw Error('Enregistrer les corrections avant de les regrouper.')
    return current?current.manualATP:sheet?.log
  }:undefined}/>}
 <h2>{current?'ATP':'Montante-descendante'} · fichier</h2>
 {!current&&team.manualTables&&<label>Rencontre conservée<select value={newSheet?'new':team.manualTables.log[0].entityId} onChange={e=>void selectSheet(e.target.value)}><option value="new">Nouvelle rencontre</option>{[team.manualTables,...archive].map(s=><option key={s.log[0].entityId} value={s.log[0].entityId}>{new Date(s.log[0].createdAt).toLocaleString('fr-FR')} · {s.log[0].entityId.slice(-8)} · {s.log.at(-1)!.payload.status}</option>)}</select></label>}
 {current&&<ol>{order(team,current).map(p=><li key={p.id}>{p.name} · {p.id.slice(-6)}</li>)}</ol>}
 {(!current||current.manualATP)&&<label>Recevoir le bilan<input type="file" accept=".json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void receive(file)}}/></label>}
 {preview&&<fieldset>
 {!current&&ids.map((key,i)=><label key={key}>Joueur {i+1} · {key.slice(-6)}<select disabled={!!sheet} value={links[key]||''} onChange={e=>setLinks({...links,[key]:e.target.value})}>
 <option value="">À confirmer</option>{names.map(s=><option key={s.id} value={s.id}>{s.name} · {s.id.slice(-6)}</option>)}</select></label>)}
 <button onClick={accept}>Confirmer le bilan</button><button onClick={()=>setPreview(undefined)}>Annuler la réception</button></fieldset>}
 {!current&&sheet&&<>
 {active.map((r,i)=><fieldset key={r.studentId}><legend>{team.students.find(p=>p.id===sheet.links[r.studentId])?.name} · rang enregistré {sheet.log.at(-1)!.payload.results['r-'+r.studentId].rank}</legend>
 {(['start','end','position'] as const).map(k=><label key={k}>{k==='start'?'Départ':k==='end'?'Arrivée':'Position facultative'}<input disabled={terminal} type="number" min="1" max={k==='position'?2:3} value={r[k]||''} onChange={e=>setRows(active.map((a,j)=>i===j?{...a,[k]:Number(e.target.value)}:a))}/></label>)}</fieldset>)}
 <button disabled={terminal} onClick={async()=>{try{await saveSheet({...sheet,log:appendMeeting(sheet.log,tables(sheet.log[0].entityId,active),app)});setMsg('Tables enregistrées')}catch(e){error(e)}}}>Enregistrer les tables</button></>}
 {(current||sheet)&&<button onClick={send}>Exporter le bilan</button>}
 {history&&<p>État partagé : {status}</p>}
 {status==='draft'&&<button onClick={()=>void finish('closed')}>Clôturer la rencontre</button>}
 {history&&status!=='deleted'&&<button onClick={()=>void finish('deleted')}>Retirer la rencontre du partage</button>}
 <p role="status">{msg}</p></section>
}
