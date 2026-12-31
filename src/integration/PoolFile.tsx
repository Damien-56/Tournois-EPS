import {PackagePanel} from './PackagePanel'
import {verifyNames} from './decisions.js'
import {useState} from 'react'
import {incoming,revised,download,markPool,type PoolEvent} from './pool-file.js'

import {recalculateClassStats} from '../domain/stats'
import type {TournamentStore,Tournament,SchoolClass} from '../domain/types'

type Props={store:TournamentStore;team:SchoolClass;current?:Tournament;apply:(store:TournamentStore,id:string)=>Promise<void>}
function scores(t:Tournament){
 const reverse=new Map(Object.entries(t.poolFile!.links).map(([remote,id])=>[id,remote]))
 return t.matches.map(m=>({id:m.id,a:reverse.get(m.playerAId),b:reverse.get(m.playerBId),x:m.scoreA,y:m.scoreB}))
}
export function PoolFile({store,team,current,apply}:Props){
 const [pending,setPending]=useState<PoolEvent[]>()
 const [links,setLinks]=useState<Record<string,string>>({})
 const [message,setMessage]=useState('')
 const students=team.students.filter(s=>s.active!==false&&s.status==='present')
 const fail=(e:unknown)=>setMessage(e instanceof Error?e.message:'Échec de l’échange')
 async function persist(t:Tournament){
   const tournaments=[t,...store.tournaments.filter(x=>x.id!==t.id)]
   const next={...store,tournaments,classes:store.classes.map(c=>c.id===team.id?recalculateClassStats(team,tournaments):c)}

   await apply(next,t.id)
 }
 async function exportFile(t:Tournament){
  try{
   const pool=t.poolFile!
   const log=revised(pool.log,scores(t))
   if(log!==pool.log)await persist({...t,poolFile:{...pool,log}})
   download(log)
   setMessage('Fichier préparé. Réception non confirmée.')
  }catch(e){fail(e)}
 }
 async function markCurrent(t:Tournament,status:'closed'|'deleted'){
  try{
   const pool=t.poolFile!,head=pool.log.at(-1)!;
   if(!confirm((status==='closed'?'Cloturer':'Retirer')+' le partage de cette rencontre ? Scores et historique locaux conserves. Aucun envoi automatique.'))return;
   const updated=revised(pool.log,scores(t)),log=markPool(updated,status,'tournois-sport-individuel');
   if(log!==pool.log)await persist({...t,poolFile:{...pool,log}});
   setMessage('Etat de partage enregistre. Exportez cet historique pour le transmettre.');
  }catch(e){fail(e)}
 }
 async function preview(file:File){
  setPending(undefined);setLinks({});setMessage('')
  try{
   if(file.size>8000000)throw Error('Fichier trop volumineux')
   const text=await file.text()
   const draft=incoming(text)!
   const id=draft[0].entityId
   const existing=store.tournaments.find(t=>t.id===id)
   if(existing&&(!existing.poolFile||existing.classId!==team.id))throw Error('Rencontre déjà attribuée')
   const pool=existing?.poolFile
   if(draft.at(-1)!.payload.status!=='draft'&&!existing)throw Error('Rencontre terminale sans historique local : revue seule, aucun tournoi cree.')
   const log=incoming(text,pool?.log,'tournois-sport-individuel')
   if(!log)return setMessage('Déjà reçu')
   if(pool&&existing&&revised(pool.log,scores(existing))!==pool.log)throw Error('Conflit avec une correction locale')
   if(pool)setLinks(pool.links)
   setPending(log)
  }catch(e){fail(e)}
 }
 const head=pending?.at(-1)
 const poolOrders=head?Object.entries(head.payload.pools).sort(([a],[b])=>Number(a.slice(1))-Number(b.slice(1))).map(([,pool])=>pool.order):[]
 const order=poolOrders.flat()
 const existing=store.tournaments.find(t=>t.id===head?.entityId)
 async function accept(){
  if(!pending||!head)return
  try{
   const eligible=existing?team.students:students
   if(order.some(id=>!eligible.some(s=>s.id===links[id]))||new Set(order.map(id=>links[id])).size!==order.length)throw Error('En attente - confirmer chaque joueur sans doublon')
   if(existing&&(!existing.poolFile||incoming(JSON.stringify(pending),existing.poolFile.log)===null||revised(existing.poolFile.log,scores(existing))!==existing.poolFile.log))throw Error('Rencontre modifiée')
   if(!existing)verifyNames(order,links,students)
   const roster=poolOrders.flatMap((group,i)=>['Poule '+(i+1),...group.map(id=>{const s=eligible.find(p=>p.id===links[id])!;return (order.indexOf(id)+1)+' · '+s.name+' · '+s.id.slice(-6)})])
   const terminal=head.payload.status!=='draft'
   if(terminal&&(!existing||existing.matches.some(m=>{const s=head.payload.matches[m.id]?.score;return !s||s[0]!==m.scoreA||s[1]!==m.scoreB})))throw Error('Etat terminal avec scores divergents : rapprochement explicite requis. Aucun score modifie.')
   if(!confirm((terminal?'Enregistrer uniquement le nouvel etat de partage ? Scores conserves.\n':'Enregistrer '+Object.keys(head.payload.matches).length+' matchs avec ces correspondances ?\n')+roster.join('\n')))return
   const id=head.entityId
   const matches=existing?terminal?existing.matches:existing.matches.map(m=>({...m,scoreA:head.payload.matches[m.id].score[0],scoreB:head.payload.matches[m.id].score[1]})):Object.entries(head.payload.matches).map(([key,m])=>({
     id:key,tournamentId:id,playerAId:links[m.studentIds[0]],playerBId:links[m.studentIds[1]],
     scoreA:m.score[0],scoreB:m.score[1],playedAt:pending[0].createdAt
   }))
   const t:Tournament=existing||{id,classId:team.id,name:'Tennis de table · Poule',sport:'tennis-table',mode:'poule',createdAt:pending[0].createdAt,pointsWin:3,pointsLoss:1,maxRankDiff:3,courtCount:1,groupSize:Math.max(...poolOrders.map(p=>p.length)),matchFormat:'normal',targetScore:11,matches:[]}
   await persist({...t,matches,poolFile:{log:pending,links}})
   setPending(undefined)
  }catch(e){fail(e)}
 }
 if(current&&!current.poolFile)return null
 return <section className="panel" aria-label="Poule par fichier">
    {current?<PackagePanel format="poules" local={()=>{
     const pool=current.poolFile!
     if(revised(pool.log,scores(current))!==pool.log)throw Error('Exporter la poule corrigée avant de la regrouper.')
     return pool.log
   }}/>:<PackagePanel format="poules" open={preview}/>}
 {current?<><p>Partage : {current.poolFile!.log.at(-1)!.payload.status==='deleted'?'retire':current.poolFile!.log.at(-1)!.payload.status==='closed'?'cloture':'ouvert'}. Scores locaux conserves.</p><button onClick={()=>exportFile(current)}>Exporter la poule corrigée</button>{current.poolFile!.log.at(-1)!.payload.status==='draft'&&<button onClick={()=>markCurrent(current,'closed')}>Cloturer le partage</button>}{current.poolFile!.log.at(-1)!.payload.status!=='deleted'&&<button onClick={()=>markCurrent(current,'deleted')}>Retirer du partage</button>}</>:<>
 <label>Importer une poule Tennis<input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void preview(f)}}/></label>
 {head&&<fieldset><legend>Révision {head.revision} · {poolOrders.length} poule(s) · {Object.keys(head.payload.matches).length} matchs · {head.payload.status}</legend>
 <p>Vérifier chaque numéro dans Tennis. Aucun rapprochement par nom.</p>
 {order.map((id,i)=><label key={id}>Poule {poolOrders.findIndex(p=>p.includes(id))+1} · Joueur {i+1}<select disabled={!!existing} value={links[id]||''} onChange={e=>setLinks({...links,[id]:e.target.value})}>
 <option value="">À confirmer</option>{(existing?team.students:students).map(s=><option value={s.id} key={s.id}>{s.name} · {s.id.slice(-6)}</option>)}</select></label>)}
 <button onClick={accept}>Confirmer la poule</button><button onClick={()=>{setPending(undefined);setMessage('Annulé')}}>Annuler</button></fieldset>}</>}
 <p role="status">{message}</p></section>
}
