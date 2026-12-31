// Two sibling corrections share a revision. A separate decision follows both.
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
const same=(a,b)=>canonical(a)===canonical(b)
const check=(v,m='Historique de corrections incompatible')=>{if(!v)throw Error(m)}
function plain(event){
 const e=structuredClone(event)
 delete e.payload.resolves
 return e
}
function values(event){
 const {authorId,parentOperation,resolves,...data}=event.payload
 return data
}
export function verifyHistory(events,linear){
 check(Array.isArray(events)&&events.length>0&&events.length<=500)
 const visited=new Set(),line=[]
 let sibling=null
 for(const event of events){
  check(!visited.has(event.eventId));visited.add(event.eventId)
  const last=line.at(-1)
  if(sibling){
   check(same(event.payload.resolves,[sibling.eventId]))
   check(same(values(event),values(last))||same(values(event),values(sibling)))
   sibling=null
  }else{
   check(!Object.hasOwn(event.payload,'resolves'))
   if(last&&event.revision===last.revision){
    check(line.length>1&&event.payload.parentOperation===last.payload.parentOperation&&event.payload.status==='draft'&&last.payload.status==='draft','Branches terminales a examiner')
    linear([...line.slice(0,-1),event])
    sibling=event
    continue
   }
  }
  line.push(plain(event))
 }
 check(!sibling)
 linear(line)
 return events.at(-1)
}
export function playerOrder(p){
 const ids=Object.keys(p.players||{});
 if(p.format==='poules')return Object.entries(p.pools||{}).sort(([a],[b])=>Number(a.slice(1))-Number(b.slice(1))).flatMap(([,pool])=>pool.order);
 if(p.format==='atp')return ids.sort((a,b)=>(p.results['r-'+a]?.rank??Infinity)-(p.results['r-'+b]?.rank??Infinity)||a.localeCompare(b));
 return ids.sort();
}
function describe(a,b){
 const ids=playerOrder(a)
 const differences=[]
 if(a.tables){
  for(const [i,id] of ids.entries()){
   const row=r=>[r.initial,r.final,r.position||'–'].join('/')
   if(!same(a.tables[id],b.tables[id]))differences.push('J'+(i+1)+' : '+row(a.tables[id])+' ou '+row(b.tables[id]))
  }
 }else{
  for(const [key,m] of Object.entries(a.matches)){
   const other=b.matches[key]
   check(other&&same(other.studentIds,m.studentIds))
   if(!same(m.score,other.score))differences.push(m.studentIds.map(x=>'J'+(ids.indexOf(x)+1)).join('/')+' : '+m.score.join('-')+' ou '+other.score.join('-'))
  }
 }
 check(differences.length<=10,'Plus de dix écarts : examen manuel requis')
 return differences.join('\n')||'Résultats identiques, opérations distinctes'
}
export function reconcile(local,remote,verify,make,actor){
 if(!local.length)return remote
 verify(local)
 const byId=new Map(local.map(e=>[e.eventId,e]))
 for(const e of remote)if(byId.has(e.eventId))check(same(byId.get(e.eventId),e),'Collision de révision')
 if(remote.every(e=>byId.has(e.eventId)))return null
 if(local.every(e=>remote.some(r=>r.eventId===e.eventId)))return remote
 const a=local.at(-1),b=remote.at(-1)
 check(actor&&a.revision>1&&a.revision===b.revision&&a.payload.parentOperation===b.payload.parentOperation&&
   !a.payload.resolves&&!b.payload.resolves&&same(local.slice(0,-1),remote.slice(0,-1)),
   'Conflit de révisions — conserver les deux fichiers pour examen')
 check(a.payload.status==='draft'&&b.payload.status==='draft','Conflit de cloture : conserver les deux historiques pour examen')
 const diff=describe(a.payload,b.payload)
 const answer=prompt('Conflit à la révision '+a.revision+' — choisir une version complète.\n1 = locale, 2 = fichier. Annuler pour ne rien modifier.\n'+diff)
 check(answer==='1'||answer==='2','Annulé — historique inchangé')
 const selected=answer==='1'?a:b
 const decision=make(structuredClone(values(selected)),actor,a)
 decision.payload.resolves=[b.eventId]
 const merged=[...local,b,decision]
 verify(merged)
 return merged
}

// Independent second check for ambiguous local display names.
export function verifyNames(remoteIds,links,students){
 const normalize=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim()
 const selected=new Set(remoteIds.map(id=>links[id]))
 const ambiguous=students.filter(p=>selected.has(p.id)&&students.some(q=>p.id!==q.id&&normalize(p.name)===normalize(q.name)))
 for(const p of ambiguous){
  const index=remoteIds.findIndex(id=>links[id]===p.id)
  const input=prompt('Homonyme — '+p.name+' · '+p.id.slice(-6)+' : saisir son numéro de joueur vérifié dans la liste de départ. Annuler en cas de doute.')
  check(index>=0&&input===String(index+1),'Attribution non confirmée — aucun enregistrement')
 }
}

// Use a fresh user action even when the export follows asynchronous storage.
let documentPort
const internal=typeof location!=='undefined'&&location.origin==='https://eps-recette.invalid'
if(internal)window.addEventListener('message',event=>{
 if(event.data==='eps-document-port'&&event.ports.length===1&&!documentPort)
  documentPort=event.ports[0]
})
export function exportJSON(log,name){
 const json=JSON.stringify(log)
 if(internal){
  if(!documentPort)throw Error('Sélecteur local indisponible, rouvrir la rencontre')
  if(new Blob([json]).size>8000000)throw Error('Fichier trop volumineux')
  documentPort.postMessage(json)
  return
 }
 function standard(){
  const a=document.createElement('a')
  a.download=name
  a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 if(!/Android/i.test(navigator.userAgent)||!navigator.share||!navigator.canShare)return standard()
 const payload={text:json}
 if(new Blob([json]).size>48000||!navigator.canShare(payload))return standard()
 const dialog=document.createElement('dialog')
 const message=document.createElement('p')
 message.textContent='Partage en texte JSON. Pour enregistrer sur cet appareil, choisissez EPS Partage Test puis le stockage interne. Ne sélectionnez aucun destinataire externe.'
 dialog.append(message)
 const close=()=>dialog.close()
 const button=(label,fn)=>{
  const b=document.createElement('button')
  b.type='button';b.textContent=label;b.onclick=fn;dialog.append(b)
  return b
 }
 const share=button('Partager le JSON',async()=>{
  share.disabled=true
  try{await navigator.share(payload);close()}
  catch(e){
   message.textContent=e.name==='AbortError'?'Partage annulé.':'Partage indisponible. Le fichier reste à enregistrer.'
  }finally{share.disabled=false}
 })
 button('Télécharger',()=>{standard();close()})
 button('Annuler',close)
 dialog.onclose=()=>dialog.remove()
 document.body.append(dialog)
 dialog.showModal()
}
