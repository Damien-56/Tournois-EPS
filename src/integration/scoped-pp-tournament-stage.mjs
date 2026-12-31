import {validateScopedPpRoster} from './scoped-pp-roster-guard.mjs';
import {scopedRosterDecision} from './scoped-pp-roster-conflicts.mjs';
const APP='tableau-de-bord-eps';
const row=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// No storage access: caller must supply a coherent live state / mappings /
// links / journal snapshot and a pure merge adapter. Never commit partial data.
export function stageScopedTournamentRoster(initial,envelopes,adapter,decisions=[]){
 if(!row(initial)||!row(initial.state)||!Array.isArray(initial.state.classes)||!Array.isArray(envelopes)||!envelopes.length||!['tournois-sport-individuel','tournois-sport-collectif'].includes(adapter.destination))throw Error('Effectifs ou état absents.');
 const candidate=structuredClone(initial),counts={duplicates:0,ignored:0,students:0,classes:0};
 if(!Object.hasOwn(candidate,'journal'))candidate.journal={version:1,revisions:{},owners:{}};
 const j=candidate.journal;
 if(!row(j)||j.version!==1||!row(j.revisions)||!row(j.owners))throw Error('Historique effectifs illisible.');
 const eventIds=new Set();
 for(const e of envelopes){
   validateScopedPpRoster(e,adapter.destination);
   if(eventIds.has(e.eventId))throw Error('Opération répétée dans le paquet.');eventIds.add(e.eventId);
   const p=e.payload,serialized=JSON.stringify(p),prior=j.revisions[e.entityId];
   if(prior){
     if(!row(prior)||!Number.isInteger(prior.revision)||prior.revision<1||typeof prior.payload!=='string'||typeof prior.eventId!=='string')throw Error('Historique effectifs illisible.');
     if(prior.revision===e.revision){if(prior.payload!==serialized||prior.eventId!==e.eventId)throw Error('Conflit de révision.');counts.duplicates++;continue;}
     if(e.revision!==prior.revision+1)throw Error('Révision attendue manquante ou dépassée.');
   }else if(e.revision!==1)throw Error('Première révision manquante.');
   const acceptedClasses=[],acceptedStudents=[],effectiveClasses=new Map();
   for(const c of p.classes){
     const projection=adapter.classInfo(candidate,c.classId), current=projection.value;
     if(!current&&!c.active){counts.ignored++;effectiveClasses.set(c.classId,null);continue;}
     const incoming={name:projection.preserveName&&current?current.name:c.name,active:c.active};
     const accepted=scopedRosterDecision(j.owners,'classe',c.classId,e,current,incoming,decisions);
     effectiveClasses.set(c.classId,accepted?incoming:current);
     if(accepted){acceptedClasses.push(c);if(!exact(current,incoming))counts.classes++;}else counts.ignored++;
     // Do not disable unknown local members implicitly.
     if(accepted&&current?.active&&!c.active&&projection.activeMembers.some(id=>!p.students.some(s=>s.studentId===id&&s.classId===c.classId&&!s.active)))throw Error('Retrait de classe incomplet : des élèves actifs restent à traiter.');
   }
   for(const s of p.students){
     const memberships=adapter.studentInfo(candidate,s.studentId);
     if(memberships.filter(x=>x.active).length>1)throw Error('Élève lié à plusieurs classes actives.');
     const active=memberships.find(x=>x.active),target=memberships.find(x=>x.classId===s.classId);
     if(!s.active&&(!target||!target.active||active?.classId!==s.classId)){counts.ignored++;continue;}
     const current=active??target??null;
     const incoming={classId:s.classId,name:s.active?(s.firstName+' '+s.lastName).trim():current.name,active:s.active};
     if(s.active&&!effectiveClasses.get(s.classId)?.active)throw Error('Classe de destination inactive ou refusée.');
     if(!scopedRosterDecision(j.owners,'élève',s.studentId,e,current,incoming,decisions)){counts.ignored++;continue;}
     acceptedStudents.push(s);if(!exact(current,incoming))counts.students++;
   }
   // The existing merge consumes a partial payload; class decisions are not
   // re-applied for "keep". The actual state is then checked against the
   // accepted projection, and other sport history remains untouched.
   const merged=adapter.merge(candidate,{...p,classes:acceptedClasses,students:acceptedStudents},e.createdAt);
   candidate.state=merged.state;
   if(Object.hasOwn(merged,'mappings'))candidate.mappings=merged.mappings;
   for(const c of acceptedClasses){
     const info=adapter.classInfo(candidate,c.classId), want=effectiveClasses.get(c.classId);
     if(!exact(info.value,want))throw Error('Classe non enregistrée dans le candidat.');
     if(!c.active&&info.activeMembers.length)throw Error('Une classe retirée conserve des élèves actifs.');
   }
   for(const s of acceptedStudents){
     const actual=adapter.studentInfo(candidate,s.studentId), target=actual.find(x=>x.classId===s.classId);
     if(!target||target.active!==s.active||s.active&&(target.name!==(s.firstName+' '+s.lastName).trim()||actual.filter(x=>x.active).length!==1))throw Error('Élève non enregistré dans le candidat.');
   }
   j.revisions[e.entityId]={revision:e.revision,payload:serialized,eventId:e.eventId};
 }
 return {candidate,counts};
}
