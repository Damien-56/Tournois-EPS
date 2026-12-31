const APP='tableau-de-bord-eps';
const active=x=>x.active!==false;
const members=(c,id)=>c.students.filter(s=>s.id===id);
const projection=(c,externalId,s)=>({classId:externalId,name:s.name,active:active(s)});
const classValue=c=>c?{name:c.name,active:active(c)}:null;
function validateRows(state){
 if(new Set(state.classes.map(c=>c.id)).size!==state.classes.length||state.classes.some(c=>!Array.isArray(c.students)||new Set(c.students.map(s=>s.id)).size!==c.students.length))throw Error('Identités locales ambiguës.');
}
export function individualRosterAdapter(merge){
 return {
 destination:'tournois-sport-individuel',
 classInfo(candidate,externalId){
   validateRows(candidate.state);
   const found=candidate.state.classes.filter(c=>c.sourceApp===APP&&c.externalId===externalId);
   if(found.length>1)throw Error('Identité de classe ambiguë.');
   const c=found[0];
   return {value:classValue(c),activeMembers:c?c.students.filter(active).map(s=>s.sourceApp===APP?s.externalId:null):[]};
 },
 studentInfo(candidate,id){
   validateRows(candidate.state);
   const rows=[];
   for(const c of candidate.state.classes)for(const s of c.students)if(s.sourceApp===APP&&s.externalId===id){
     if(c.sourceApp!==APP||!c.externalId)throw Error('Rattachement local sans preuve.');
     rows.push(projection(c,c.externalId,s));
   }
   if(new Set(rows.map(r=>r.classId)).size!==rows.length)throw Error('Identité élève ambiguë.');
   return rows;
 },
 merge(candidate,payload,createdAt){return {state:merge(candidate.state,payload,APP,createdAt)};}
 };
}
function exactExternalId(localId){
 if(typeof localId!=='string'||!localId.startsWith('interop-v2-class/'))return null;
 try{const [source,id,...rest]=JSON.parse(decodeURIComponent(localId.slice('interop-v2-class/'.length)));return source===APP&&typeof id==='string'&&!rest.length?'interop-v2-class/'+encodeURIComponent(JSON.stringify([source,id]))===localId?id:null:null;}catch{return null;}
}
function collectiveLinks(candidate){
 if(!candidate.mappings||typeof candidate.mappings!=='object'||Array.isArray(candidate.mappings)||!Array.isArray(candidate.links))throw Error('Correspondances collectives absentes.');
 if(Object.values(candidate.mappings).some(id=>!Number.isSafeInteger(id)||id<1)||new Set(Object.values(candidate.mappings)).size!==Object.values(candidate.mappings).length)throw Error('Correspondances élèves ambiguës.');
 const externalByLocal=new Map();
 for(const c of candidate.state.classes){
   const links=candidate.links.filter(l=>l.sourceApp===APP&&l.localId===c.id);
   if(links.length>1)throw Error('Classe liée plusieurs fois.');
   const exact=exactExternalId(c.id), linked=links[0]?.externalId;
   if(exact&&linked&&exact!==linked)throw Error('Lien de classe incohérent.');
   if(exact||linked)externalByLocal.set(c.id,exact??linked);
 }
 if(new Set(externalByLocal.values()).size!==externalByLocal.size)throw Error('Deux classes pour la même identité.');
 return externalByLocal;
}
export function collectiveRosterAdapter(merge,resolve){
 return {
 destination:'tournois-sport-collectif',
 classInfo(candidate,externalId){
   validateRows(candidate.state);
   const externalByLocal=collectiveLinks(candidate), info=resolve(candidate.state,APP,externalId,candidate.links);
   const c=candidate.state.classes.find(c=>c.id===info.localId);
   const keys=new Map(Object.entries(candidate.mappings).filter(([k])=>k.startsWith(APP+':')).map(([k,id])=>[id,k.slice(APP.length+1)]));
   return {value:classValue(c),preserveName:!info.exact,activeMembers:c?c.students.filter(active).map(s=>keys.get(s.id)??null):[]};
 },
 studentInfo(candidate,id){
   validateRows(candidate.state);
   const externalByLocal=collectiveLinks(candidate), n=candidate.mappings[APP+':'+id];
   if(n===undefined)return [];
   const rows=[];
   for(const c of candidate.state.classes)for(const s of members(c,n)){
     const external=externalByLocal.get(c.id);
     if(!external)throw Error('Élève lié à une classe locale sans preuve.');
     rows.push(projection(c,external,s));
   }
   return rows;
 },
 merge(candidate,payload){return merge(candidate.state,payload,APP,candidate.mappings,candidate.links);}
 };
}
