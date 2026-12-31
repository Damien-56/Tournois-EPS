// Canonical PP roster v2. This only checks the format/route; it authenticates
// neither sender nor teacher. The application still requires local approval,
// revision checking and durable commit of the complete staged changes.
const app='tableau-de-bord-eps',resource='student-class-roster';
const targets=new Set(['crossscan','tournois-sport-individuel','tournois-sport-collectif','course-orientation']);
const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&!/[\x00-\x1f\x7f-\x9f]/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const unique=xs=>new Set(xs).size===xs.length;
export function validateScopedPpRoster(e, destination) {
 if(!targets.has(destination)||!exact(e,['schema','version','type','source','sourceApp','target','resource','action','eventId','entityId','revision','schemaVersion','createdAt','payload'])||
 e.schema!=='eps.interop-envelope'||e.version!==1||e.type!=='event'||e.schemaVersion!=='2.0'||e.sourceApp!==app||
 !exact(e.source,['app','version'])||e.source.app!==app||!text(e.source.version)||!exact(e.target,['app'])||e.target.app!==destination||
 e.resource!==resource||e.action!=='upsert'||!Number.isInteger(e.revision)||e.revision<1||e.revision>2147483647||
 !text(e.createdAt)||!Number.isFinite(Date.parse(e.createdAt))||!text(e.entityId)||!e.entityId.startsWith('pp-roster-v2/'))throw Error('Effectifs PP : enveloppe ou destinataire invalide.');
 const p=e.payload;
 if(!exact(p,['rosterId','yearLabel','classes','students'])||p.rosterId!==e.entityId||!text(p.yearLabel)||!Array.isArray(p.classes)||!p.classes.length||!Array.isArray(p.students))
 throw Error('Effectifs PP : périmètre invalide.');
 const ids=p.classes.map(c=>c?.classId);
 if(!unique(ids)||!ids.every(text)||JSON.stringify(ids)!==JSON.stringify([...ids].sort())||
 e.entityId!=='pp-roster-v2/'+encodeURIComponent(JSON.stringify([destination,p.yearLabel,...ids]))||
 e.eventId!=='eps-op-v1/'+[app,resource,e.entityId,String(e.revision)].map(encodeURIComponent).join('/'))
 throw Error('Effectifs PP : identité ou révision incohérente.');
 const classes=new Map();
 for(const c of p.classes){
   if(!exact(c,['classId','name','schoolYear','active'])||!text(c.name)||c.schoolYear!==p.yearLabel||typeof c.active!=='boolean')throw Error('Effectifs PP : classe hors périmètre.');
   classes.set(c.classId,c);
 }
 const members=new Set();
 for(const s of p.students){
   if(!exact(s,['studentId','firstName','lastName','classId','active'])||!text(s.studentId)||!text(s.firstName)||!text(s.lastName)||!classes.has(s.classId)||typeof s.active!=='boolean'||(s.active&&!classes.get(s.classId).active)||members.has(s.studentId))
     throw Error('Effectifs PP : élève invalide, doublon ou classe hors périmètre.');
   members.add(s.studentId);
 }
 return true;
}
