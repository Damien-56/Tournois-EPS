import type {SchoolClass,StudentStatus,Tournament,TournamentStore,SessionAttendance} from './types';
export function captureSessionAttendance(group:SchoolClass,changedAt=new Date().toISOString()):SessionAttendance[]{return group.students.filter(s=>s.active!==false&&group.active!==false).map(s=>({studentId:s.id,status:s.status,changedAt}));}
export function sessionPresent(group:SchoolClass,t:Tournament){
 const saved=t.sessionAttendance;
 return group.students.filter(s=>s.active!==false&&(saved===undefined?s.status==='present':saved.some(a=>a.studentId===s.id&&a.status==='present')));
}
export function setSessionAttendance(t:Tournament,studentId:string,status:StudentStatus,changedAt=new Date().toISOString()):Tournament{
 const entries=t.sessionAttendance??[],previous=entries.find(x=>x.studentId===studentId);
 if(previous?.status===status)return t;
 const row={studentId,status,changedAt};return {...t,sessionAttendance:previous?entries.map(x=>x.studentId===studentId?row:x):[...entries,row]};
}
export function assertAttendanceRestore(previous:TournamentStore,next:TournamentStore){
 for(const t of previous.tournaments){if(t.deletedMatches?.length){const found=next.tournaments.find(x=>x.id===t.id);if(!found||found.classId!==t.classId||JSON.stringify(found.deletedMatches)!==JSON.stringify(t.deletedMatches))throw Error("Historique des matchs annulés différent. Rapprochement explicite nécessaire.");}if(!t.sessionAttendance?.length)continue;const found=next.tournaments.find(x=>x.id===t.id);if(!found||found.classId!==t.classId||JSON.stringify(found.sessionAttendance)!==JSON.stringify(t.sessionAttendance))throw Error('Historique des présences par séance différent. Rapprochement explicite nécessaire.');}
}

export function cancelTournamentMatch(t:Tournament,matchId:string,deletedAt=new Date().toISOString()):Tournament{
 const match=t.matches.find(m=>m.id===matchId);if(!match||t.deletedMatches?.some(x=>x.match.id===matchId))throw Error("Match absent ou déjà annulé.");
 return {...t,matches:t.matches.filter(m=>m.id!==matchId),deletedMatches:[...(t.deletedMatches??[]),{match:{...match},deletedAt}]};
}
