import {openTestJournal} from './journal-durable-lab.mjs'
import {MAX_BYTES,MAX_OPERATIONS,lab,makePackage,planBatch,readFileText,tennisOnly} from './meeting-package.mjs'

function describe(db) {
  const {attempts} = JSON.parse(db.exportJSON())
  const history = new Map(), waiting = new Map(), conflicts = new Map()
  for (const {envelope:e,outcome:o} of attempts) {
    if (o.collision || o.status === 'rejected') throw Error('Historique à examiner')
    if (o.status === 'gap') { waiting.set(e.eventId,e.payload.eventId); continue }
    waiting.delete(e.eventId)
    if (o.status === 'conflict') conflicts.set(e.eventId,e)
    if (o.status !== 'applied' && o.status !== 'conflict') continue
    for (const id of e.payload.resolves || []) conflicts.delete(id)
    history.set(e.eventId,e)
  }
  const heads = db.inspect().projection.filter(e=>e.resource==='individual-tournament')
  return {attempts,history,heads,waiting,conflicts}
}

export function mountMeetings(host,{app,save,open,format,local}) {
  lab()
  const scope = 'synthetic-'+app+'-packages'
  const box = document.createElement('section')
  box.className = 'panel'
  box.dataset.meetings = 'lab'
  box.innerHTML = '<h2>Rencontres Tennis · recette</h2><label>Importer des historiques ou un paquet EPS<input type="file" accept=".json" multiple></label><p role="status"></p><div></div><button type="button">Exporter la sélection en un paquet</button>'
  host.replaceChildren(box)
  const input=box.querySelector('input'), message=box.querySelector('p'), list=box.querySelector('div')
  const password=document.createElement('input')
  password.type='password'
  password.autocomplete='off'
  const label=document.createElement('label')
  label.append('Mot de passe du paquet chiffré (facultatif pour un fichier clair)',password)
  box.insertBefore(label,input.parentElement)
  input.addEventListener('cancel',()=>{password.value=''})
  const download=box.querySelector('button')
  const relayActions=document.createElement('div');relayActions.dataset.relayTennis='lab';box.append(relayActions);
  let generation=-1, busy=false
  function render(db,notice='') {
    const {heads,waiting,conflicts,history}=describe(db)
    generation=db.inspect().generation
    const checked=new Set(Array.from(list.querySelectorAll('input:checked'),el=>el.value))
    list.replaceChildren()
    message.textContent=notice+' '+heads.length+' rencontre(s) · '+waiting.size+' opération(s) en attente · '+conflicts.size+' conflit(s). Aucun score appliqué automatiquement.'
    for(const head of heads){
      const p=head.payload,id=head.entityId
      const row=document.createElement('div'),label=document.createElement('label'),tick=document.createElement('input')
      tick.type='checkbox';tick.value=id;tick.checked=checked.has(id)
      const incomplete=[...waiting.values()].includes(id)
      const blocked=[...conflicts.values()].some(e=>e.payload.eventId===id)
      const count=Object.keys(p.matches||{}).length
      label.append(tick, p.format+' · '+Object.keys(p.players||{}).length+' joueurs · '+count+' matchs · r'+head.revision+' · '+id+
        (head.action==='delete'?' · supprimée':p.status==='closed'?' · close':'')+(blocked?' · conflit':''))
      tick.disabled=incomplete
      if(incomplete){tick.checked=false;label.append(' · historique incomplet')}
      row.append(label)
      if(p.status!=='draft' && !blocked && !incomplete){
        const review=document.createElement('button');review.type='button';review.textContent='Verifier l’état terminal'
        review.onclick=()=>run(async()=>{
          const log=[...history.values()].filter(e=>e.resource==='individual-tournament'&&e.entityId===id)
          const details=document.createElement('div');details.setAttribute('role','status')
          details.textContent='Historique '+(p.status==='deleted'?'retire du partage':'cloture')+' : '+log.map(e=>'r'+e.revision+' '+e.payload.status).join(' → ')+'. '+count+' matchs et '+Object.keys(p.results||{}).length+' resultats conserves. Aucune modification locale.'
          row.querySelector('[data-terminal-review]')?.remove()
          details.dataset.terminalReview='true';row.append(details)
        })
        row.append(review)
      }
      if(open && p.format===format && p.status==='draft' && !blocked && !incomplete){
        const button=document.createElement('button')
        button.type='button';button.textContent='Vérifier dans cet écran'
        button.onclick=()=>run(async()=>{
          const log=[...history.values()].filter(e=>e.resource==='individual-tournament' && e.entityId===id)
          await open(new File([JSON.stringify(log)],'rencontre.json',{type:'application/json'}))
        })
        row.append(button)
      }
      list.append(row)
    }
    download.disabled=!list.querySelector('input:enabled')
  }
  async function run(action,initial=false) {
    if(busy)return
    busy=true;input.disabled=true
    let db
    try{
      db=await openTestJournal(scope)
      if(!host.isConnected)return
      if(!initial && generation>=0 && generation!==db.inspect().generation){
        render(db,'Journal modifié. Recommencez votre choix.');return
      }
      await action(db)
    }catch(e){message.textContent='Arrêt · '+e.message}
    finally{db?.close();busy=false;input.disabled=false}
  }
  async function stage(db,incoming) {
    const {attempts}=describe(db)
    const {additions,pending}=planBatch(attempts.map(a=>a.envelope),incoming)
    if(!additions.length)return render(db,'Déjà reçu.')
    if(!host.isConnected || !confirm('Enregistrer dans le journal de recette : '+additions.length+' opération(s), dont '+additions.filter(e=>e.action==='delete').length+' suppression(s). En attente après lecture : '+pending+'. Les classes ne seront pas modifiées.'))return
    await db.append(additions)
    render(db,'Journal enregistré.')
  }
  if(local){
    const add=document.createElement('button')
    add.type='button'
    add.textContent='Ajouter la rencontre enregistrée à la sélection'
    add.onclick=()=>run(async db=>{
      const log=await local()
      if(!log?.length)throw Error('Enregistrez la rencontre par un premier export individuel.')
      await stage(db,log)
      const tick=Array.from(list.querySelectorAll('input')).find(el=>el.value===log[0].entityId)
      if(tick)tick.checked=true
    })
    box.insertBefore(add,message)
  }
  input.onchange=()=>{
    const files=Array.from(input.files)
    const secret=password.value
    password.value=''
    input.value=''
    if(!files.length)return
    run(async db=>{
      if(files.reduce((n,f)=>n+f.size,0)>MAX_BYTES)throw Error('Sélection trop volumineuse')
      const incoming=[]
      for(const f of files){
        const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
        const rows=await readFileText(text,secret)
        if(incoming.length+rows.length>MAX_OPERATIONS)throw Error('Maximum 1 000 opérations par sélection')
        incoming.push(...rows)
      }
      await stage(db,incoming)
    })
  }
  function selectedIds(){return Array.from(list.querySelectorAll('input:checked'),el=>el.value);}
  function relayButton(label,action){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>run(action);relayActions.append(b);
  }
  relayButton("Préparer relais Tennis",async db=>{
    const ids=new Set(selectedIds()),{history,waiting}=describe(db);
    if(!ids.size||[...waiting.values()].some(id=>ids.has(id)))throw Error("Sélection complète requise.");
    const ops=[...history.values()].filter(e=>ids.has(e.payload.eventId));
    const count=await db.prepareRelay(app,ops);render(db,count+" opération(s) de cette application en file. Aucun envoi.");
  });
  relayButton("Déposer relais Tennis",async db=>{
    const batch=db.relayBatch(app,selectedIds());
    if(!batch.manualRelay.queue.length)throw Error("File sélectionnée vide.");
    const {openLabSession}=await import("./transport-v2.mjs");
    const session=openLabSession(app,"write","Déposer "+batch.manualRelay.queue.length+" opération(s) Tennis sélectionnée(s)");
    await session.send(batch,(next)=>db.confirmRelay(app,batch,next));render(db,"Dépôt confirmé ; application métier non vérifiée.");
  });
  relayButton("Recevoir relais Tennis",async db=>{
    const {openLabSession}=await import("./transport-v2.mjs");
    const session=openLabSession(app,"read","Recevoir les rencontres Tennis dans le journal de recette",db.transportPort(app));
    const cursor=await session.receive(app+":tennis-profile:cursor",["individual-tournament","individual-result"],e=>{try{tennisOnly([e]);return true;}catch{return false;}},async e=>{
      const {attempts}=describe(db),{additions}=planBatch(attempts.map(a=>a.envelope),[e]);
      if(additions.length)await db.append(additions);
    });
    render(db,"Réception durable. Curseur "+cursor+". Aucun score appliqué automatiquement.");
  });
  download.onclick=()=>{const secret=password.value;password.value="";return run(async db=>{
    const selected=new Set(Array.from(list.querySelectorAll('input:checked'),el=>el.value))
    if(!selected.size)throw Error('Sélectionnez les rencontres à exporter')
    const {history,waiting}=describe(db)
    if([...waiting.values()].some(id=>selected.has(id)))throw Error('Historique incomplet')
    const ops=[...history.values()].filter(e=>selected.has(e.payload.eventId))
    const packet=await makePackage(ops,app,secret)
    if(!host.isConnected)return
    save(packet,'rencontres-tennis.json')
    message.textContent='Paquet préparé · '+selected.size+' rencontre(s) · '+ops.length+' opération(s). Réception non confirmée.'
  })}
  run(db=>render(db),true)
  return ()=>box.remove()
}
