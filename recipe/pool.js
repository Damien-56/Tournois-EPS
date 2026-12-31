import { EventJournal, sameOperation } from 'central/journal.ts';
import { validateEnvelope } from 'central/validate.ts';
import { exportInteropJson } from 'central/exchange.ts';
import { TT_PROFILE } from 'central/table-tennis.ts';

const resource='individual-tournament';
const uuid=()=>crypto.randomUUID();
function requireValue(ok,why){if(!ok)throw Error(why)}
function validScore(s){return Array.isArray(s)&&s.length===2&&s[0]!==s[1]&&s.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=9999)}
function calculate(p){
  const ids=Object.keys(p.players), pairs=new Set();
  const stats=new Map(ids.map(id=>[id,{wins:0,diff:0,count:0}]));
  requireValue(ids.length>=2 && ids.length<=100,'Effectif invalide');
  for(const m of Object.values(p.matches)){
    const [a,b]=m.studentIds,key=JSON.stringify([a,b].sort());
    requireValue(!pairs.has(key)&&validScore(m.score),'Doublon ou score invalide');
    pairs.add(key);
    const [x,y]=m.score;
    stats.get(x>y?a:b).wins++;
    stats.get(a).diff+=x-y;stats.get(b).diff+=y-x;
    stats.get(a).count++;stats.get(b).count++;
  }
  requireValue(pairs.size===ids.length*(ids.length-1)/2,'Une seule poule complète est requise');
  requireValue(new Set(Object.values(p.results).map(x=>x.studentId)).size===ids.length&&Object.keys(p.results).length===ids.length,'Résultats incomplets');
  for(const result of Object.values(p.results)){
    const row=stats.get(result.studentId);
    result.matchCount=row.count;
    result.rank=1+[...stats.values()].filter(o=>o.wins>row.wins||o.wins===row.wins&&o.diff>row.diff).length;
  }
}
function validate(e){
  requireValue(e?.resource===resource&&e.payload?.profile===TT_PROFILE&&e.payload.format==='poules'&&e.payload.coverage==='detailed','Profil refusé · poule détaillée uniquement');
  const check=validateEnvelope(e);requireValue(check.ok,check.errors.join(', '));
  const p=structuredClone(e.payload);
  requireValue(Object.keys(p.pools||{}).length===1&&Object.values(p.matches).every(m=>Object.hasOwn(p.pools,m.poolId)),'Une seule poule requise');
  requireValue(JSON.stringify(p.rules?.tieBreak)===JSON.stringify(['wins','pointDifference']),'Règle de classement non prise en charge');
  calculate(p);
  for(const [id,x] of Object.entries(p.results))requireValue(x.rank===e.payload.results[id].rank&&x.matchCount===e.payload.results[id].matchCount,'Classement incohérent');
}
function sameRoster(parent,e){
  const keys=x=>JSON.stringify(Object.keys(x).sort());
  for(const field of ['players','matches','results'])requireValue(keys(parent[field])===keys(e[field]),'Identifiants modifiés');
  for(const [id,m] of Object.entries(parent.matches))requireValue(JSON.stringify(m.studentIds)===JSON.stringify(e.matches[id].studentIds),'Joueurs du match modifiés');
  for(const [id,r] of Object.entries(parent.results))requireValue(r.studentId===e.results[id].studentId,'Résultat réattribué');
}
// File exchange has no relay sequence. Keep the accepted local head until an explicit
// resolution arrives. Rebuild in that resolution's parent order on the other device.
function replay(log){
  const journal=new EventJournal(),pending=[],branches=[],ordered=[],byId=new Map(log.map(e=>[e.eventId,e]));
  const list=[...log].sort((a,b)=>a.revision-b.revision);
  for(const e of list){
    const ids=e.payload.resolves;
    if(!ids?.length)continue;
    const idx=list.findIndex(x=>x.eventId===e.payload.parentOperation);
    const earlier=list.findIndex(x=>ids.includes(x.eventId)&&x.revision===e.baseRevision);
    if(earlier>=0&&idx>earlier)list.splice(earlier,0,...list.splice(idx,1));
  }
  for(const e of list){
    const parent=byId.get(e.payload.parentOperation);
    if(parent)sameRoster(parent.payload,e.payload);
    if(e.payload.resolves?.some(id=>!byId.has(id))){pending.push(e);continue}
    const result=journal.append(e);
    requireValue(result.status!=='stale','Rencontre supprimée · opération tardive refusée');
    if(result.status==='gap'){pending.push(e);continue}
    if(result.status==='conflict'){
      requireValue(result.reason==='concurrent branch','Révision incompatible · '+result.reason);
      branches.push(e);
    }else if(result.applied&&e.payload.resolves)branches.length=0;
    ordered.push(e);
  }
  return {head:log.length&&journal.getCurrent(resource,log[0].entityId),branches,pending,ordered};
}
export function mount(app,adapter){
  const key='eps.poules.recette.v1.'+app;
  const read=()=>JSON.parse(localStorage.getItem(key)||'{"events":[],"sent":[],"local":[]}');
  const author=localStorage.getItem(key+'.author')||uuid();
  localStorage.setItem(key+'.author',author);
  const host=document.createElement('details');host.id='eps-poules';document.body.prepend(host);
  host.innerHTML='<summary>Recette · Poule partagée</summary><p>Fichiers locaux · aucun envoi automatique. Les sauvegardes restent séparées.</p><div id="p7-actions"></div><p role="status" id="p7-status"></p><div id="p7-view"></div>';
  const view=host.querySelector('#p7-view'),actions=host.querySelector('#p7-actions'),status=host.querySelector('#p7-status');
  const say=s=>status.textContent=s;
  function element(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
  function button(parent,label,fn){const b=element(parent,'button',label);b.type='button';b.onclick=async()=>{try{await fn()}catch(err){say('Rejeté · '+err.message)}};return b}
  let selected;
  function stateFor(s,id){return replay(s.events.filter(e=>e.entityId===id))}
  function state(s){return stateFor(s,selected)}
  function save(s){localStorage.setItem(key,JSON.stringify(s));draw()}
  function merge(s,batch,local){
    requireValue(batch.length&&batch.every(e=>e.entityId===batch[0].entityId),'Un fichier par rencontre');
    let added=0;
    for(const e of batch){
      validate(e);
      const old=s.events.find(x=>x.eventId===e.eventId);
      if(old){requireValue(sameOperation(old,e),'Collision d’opération');continue}
      const deleted=s.events.some(x=>x.entityId===e.entityId&&x.action==='delete');
      if(deleted)requireValue(stateFor(s,e.entityId).head?.action!=='delete','Suppression terminale · opération tardive refusée');
      s.events.push(e);added++;
      if(local)s.local.push(e.eventId);
    }
    const id=batch[0].entityId,projected=replay(s.events.filter(e=>e.entityId===id));
    if(projected.head)adapter.inspect(projected.head);
    selected=id;save(s);
    say(projected.pending.length?'En attente · révision manquante':projected.branches.length?'Conflit · choisir une version':!added?'Déjà reçu · aucun doublon':local?'En attente · export nécessaire':projected.head?.action==='delete'?'Suppression appliquée · historique conservé':'Reçu et appliqué');
  }
  function stamp(old,payload){
    return {schema:'eps.interop-envelope',version:1,type:'event',schemaVersion:'2.0',
      source:{app,version:'recette-poules-1'},sourceApp:app,resource,entityId:payload.eventId,eventId:uuid(),
      baseRevision:old?.revision||0,revision:(old?.revision||0)+1,createdAt:new Date().toISOString(),
      action:payload.status==='deleted'?'delete':'upsert',payload:{...payload,authorId:author,parentOperation:old?.eventId||null}};
  }
  function change(head,edit,resolve=false){
    const s=read(),now=state(s);
    requireValue(now.head?.eventId===head.eventId&&!now.pending.length&&(!now.branches.length||resolve),'État modifié · actualiser');
    const p=structuredClone(head.payload);delete p.resolves;
    edit(p);calculate(p);
    if(resolve)p.resolves=now.branches.map(x=>x.eventId);
    merge(s,[stamp(head,p)],true);
  }
  const file=element(actions,'input','');file.type='file';file.accept='.json';file.setAttribute('aria-label','Importer une rencontre');
  file.onchange=async()=>{try{
    const f=file.files[0];if(!f)return;
    requireValue(f.size<8000000,'Fichier trop grand');
    const data=JSON.parse(await f.text());
    merge(read(),Array.isArray(data)?data:[data],false);
  }catch(err){say('Rejeté · '+err.message)}finally{file.value=''}};
  if(adapter.capture)button(actions,'Partager la poule locale',async()=>{
    const {id,rows,games,closed}=await adapter.capture(),s=read();
    requireValue(!s.events.some(e=>e.entityId===id),'Rencontre déjà partagée · utiliser les corrections dans ce panneau');
    const ids=rows.filter(r=>r.status==='valid').map(r=>r.studentId);
    const p={profile:TT_PROFILE,activityId:'tennis-de-table',eventId:id,creator:app,format:'poules',context:{},status:closed?'closed':'draft',coverage:'detailed',
      players:Object.fromEntries(ids.map(x=>[x,{}])),rules:{tieBreak:['wins','pointDifference']},
      matches:Object.fromEntries(games.map(g=>[g.id,{studentIds:[g.a,g.b],poolId:'p1',phaseId:'qualif',score:[g.x,g.y]}])),
      results:Object.fromEntries(ids.map(studentId=>[uuid(),{studentId}])),pools:{p1:{order:ids,phaseId:'qualif'}},phases:{qualif:{order:1}}};
    calculate(p);merge(s,[stamp(null,p)],true);
  });
  function download(items){
    const s=read(),a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([items.length===1?exportInteropJson(items[0]):'['+items.map(x=>exportInteropJson(x)).join(',')+']'],{type:'application/json'}));
    a.download='poule-r'+items.at(-1).revision+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    s.sent=[...new Set([...s.sent,...items.map(e=>e.eventId)])];save(s);say('Export demandé · en attente de réception, aucun accusé');
  }

  function draw(){
    const s=read(),ids=[...new Set(s.events.map(e=>e.entityId))];view.replaceChildren();
    if(!ids.length)return;
    if(!ids.includes(selected))selected=ids.at(-1);
    const choose=element(view,'select','');choose.setAttribute('aria-label','Rencontre partagée');
    for(const id of ids)element(choose,'option',id).value=id;
    choose.value=selected;choose.onchange=()=>{selected=choose.value;draw();say('')};
    const {head,branches,pending,ordered}=state(s);
    if(pending.length)element(view,'p','En attente · révision manquante pour '+pending.map(e=>'r'+e.revision).join(', '));
    if(!head)return;
    const p=head.payload;
    const info=element(view,'p','Révision '+head.revision+' · '+({draft:'Brouillon',closed:'Clôturée',deleted:'Supprimée'})[p.status]+' · '+Object.keys(p.players).length+' joueurs · '+Object.keys(p.matches).length+' matchs');
    info.id='p7-info';info.dataset.operation=head.eventId;
    element(view,'p',s.local.includes(head.eventId)?(s.deposited?.includes(head.eventId)?'Déposé dans un fichier · réception non confirmée':s.sent.includes(head.eventId)?'Export demandé · réception non confirmée':'En attente · export nécessaire'):'Reçu et appliqué');
    button(view,'Exporter la révision',()=>download([head]));
    button(view,'Exporter avec historique',()=>download(ordered));
    if(window.showSaveFilePicker)button(view,'Déposer le fichier',async()=>{
      const handle=await showSaveFilePicker({suggestedName:'poule.json'});
      const stream=await handle.createWritable();await stream.write(exportInteropJson(head));await stream.close();
      const next=read();next.deposited=[...new Set([...(next.deposited||[]),head.eventId])];save(next);say('Déposé dans un fichier · réception non confirmée');
    });
    if(p.status==='deleted'||pending.length)return;
    const idsP=Object.keys(p.players),label=id=>'J'+(idsP.indexOf(id)+1);
    const native=adapter.inspect(head);
    if(native)element(view,'p','Tournois · '+native.matches.length+' matchs · 1 poule');
    element(view,'p',Object.values(p.results).map(x=>label(x.studentId)+' : rang '+x.rank).join(' • '));
    if(branches.length){
      element(view,'h3','Conflit · choisir un instantané complet');
      for(const candidate of [head,...branches]){
        const changes=Object.entries(candidate.payload.matches).filter(([id,m])=>[head,...branches].some(x=>String(x.payload.matches[id].score)!==String(m.score)));
        element(view,'p',candidate.sourceApp+' · '+candidate.createdAt+' · '+changes.map(([,m])=>m.studentIds.map(label).join('/')+' '+m.score.join('–')).join(' · ')+' · '+candidate.payload.status);
        button(view,'Retenir '+candidate.sourceApp,()=>change(head,x=>Object.assign(x,structuredClone(candidate.payload)),true));
      }
      return;
    }
    if(adapter.apply)button(view,'Reporter dans le brouillon TT',async()=>{await adapter.apply(head);say('Scores reportés · aucune évaluation créée')});
    for(const [id,m] of Object.entries(p.matches)){
      const row=element(view,'div',m.studentIds.map(label).join(' / ')+' ');row.dataset.match=id;
      const localMatch=native?.matches.find(g=>g.id===id);
      const scores=(localMatch?[localMatch.scoreA,localMatch.scoreB]:m.score).map((val,i)=>{const input=element(row,'input','');input.type='number';input.min='0';input.max='9999';input.value=val;input.setAttribute('aria-label','Score '+label(m.studentIds[i]));return input});
      button(row,'Corriger',()=>change(head,x=>{x.matches[id].score=scores.map(el=>el.valueAsNumber)}));
    }
    if(p.status==='draft')button(view,'Clôturer la rencontre',()=>change(head,x=>x.status='closed'));
    else button(view,'Réouvrir en brouillon',()=>change(head,x=>x.status='draft'));
    button(view,'Supprimer la rencontre',()=>{if(confirm('Suppression terminale de la rencontre partagée ?'))change(head,x=>x.status='deleted')});
  }
  window.addEventListener('storage',e=>{if(e.key===key)draw()});draw();
}

