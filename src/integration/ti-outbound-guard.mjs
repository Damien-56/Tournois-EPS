const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const fields=(x,required,optional='')=>record(x)&&required.split(' ').filter(Boolean).every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>(required+' '+optional).split(' ').includes(k));
const text=x=>typeof x==='string'&&x.length>0&&x.length<=4096&&x.trim()===x&&!/^(data|blob):/i.test(x);
const name=x=>x===''||text(x);
const time=x=>text(x)&&Number.isFinite(Date.parse(x));
const number=x=>typeof x==='number'&&Number.isFinite(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const status=x=>['present','absent','non-pratiquant'].includes(x);
const bool=x=>typeof x==='boolean';
const opt=(x,k,f)=>x[k]===undefined||f(x[k]);
const all=(x,keys,f=text)=>keys.split(' ').every(k=>f(x[k]));
const rows=(x,f)=>Array.isArray(x)&&x.every(f);
const unique=(x,k)=>new Set(x.map(v=>v[k])).size===x.length;
const match=(m,eventId)=>fields(m,'id playerAId playerBId playedAt','tournamentId refereeId scoreA scoreB round court')&&all(m,'id playerAId playerBId')&&m.playerAId!==m.playerBId&&time(m.playedAt)&&opt(m,'tournamentId',v=>v===eventId)&&opt(m,'refereeId',text)&&opt(m,'round',integer)&&opt(m,'court',integer)&&((m.scoreA===undefined&&m.scoreB===undefined)||number(m.scoreA)&&number(m.scoreB));
const player=x=>fields(x,'studentId name classId','status')&&all(x,'studentId name classId')&&opt(x,'status',status);
const standing=x=>fields(x,'studentId name points matches wins losses rank')&&all(x,'studentId name')&&number(x.points)&&all(x,'matches wins losses rank',integer);
const rosterClass=x=>fields(x,'classId name','active deletedAt schoolYear')&&all(x,'classId name')&&opt(x,'active',bool)&&opt(x,'deletedAt',time)&&opt(x,'schoolYear',text);
const rosterStudent=x=>fields(x,'studentId firstName lastName','classId active deletedAt status')&&text(x.studentId)&&name(x.firstName)&&name(x.lastName)&&(text(x.firstName)||text(x.lastName))&&opt(x,'classId',text)&&opt(x,'active',bool)&&opt(x,'deletedAt',time)&&opt(x,'status',status);
export function validTiPayload(resource,p){
 if(resource==='student-class-roster')return fields(p,'rosterId classes students')&&text(p.rosterId)&&rows(p.classes,rosterClass)&&rows(p.students,rosterStudent)&&unique(p.classes,'classId')&&unique(p.students,'studentId');
 if(resource==='individual-tournament')return fields(p,'eventId activityId players matches','title name classId className date mode standings')&&all(p,'eventId activityId')&&['title','name','classId','className'].every(k=>opt(p,k,text))&&opt(p,'date',time)&&opt(p,'mode',x=>['atp','classic','poule'].includes(x))&&rows(p.players,player)&&unique(p.players,'studentId')&&rows(p.matches,m=>match(m,p.eventId))&&unique(p.matches,'id')&&opt(p,'standings',x=>rows(x,standing)&&unique(x,'studentId'));
 if(resource==='individual-result')return fields(p,'resultId eventId studentId score matchId','studentName classId playedAt sessionDate title activityId opponentStudentId deletedAt deletionReason')&&all(p,'resultId eventId studentId matchId')&&number(p.score)&&['studentName','classId','title','activityId','opponentStudentId'].every(k=>opt(p,k,text))&&['playedAt','sessionDate','deletedAt'].every(k=>opt(p,k,time))&&(p.deletedAt===undefined?p.deletionReason===undefined:p.deletionReason==='cancelled-match');
 if(resource==='attendance')return fields(p,'studentId classId sessionId status changedAt','sessionDate title activityId studentName revision')&&all(p,'studentId classId sessionId')&&status(p.status)&&time(p.changedAt)&&opt(p,'sessionDate',time)&&['title','activityId','studentName'].every(k=>opt(p,k,text))&&opt(p,'revision',integer);
 return false;
}
export function validTiOperationFields(e){
 return fields(e,'schema version eventId type source sourceApp target resource action entityId revision schemaVersion createdAt payload','baseRevision')&&fields(e.source,'app version')&&fields(e.target,'app')&&validTiPayload(e.resource,e.payload);
}
export function assertTiMatchShape(value,eventId){
 // Reject unknown raw keys before constructing any auxiliary snapshots. Preserve existing source data.
 // JSON serialization drops undefined optional fields, but must never hide an actual extra field.
 if(!match(value,eventId))throw Error('Champs de rencontre inattendus : aucun partage EPS. Rapprochement necessaire.');
}
