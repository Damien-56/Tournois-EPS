import type { SchoolClass, Student } from './types';
// Filtered views are never a replacement for the complete class. Only
// modify one active membership; otherwise keep inactive history untouched.
export function editActiveMembership(group:SchoolClass,id:string,change:Partial<Pick<Student,'name'|'gender'|'level'|'active'>>):SchoolClass{
 const targets=group.students.filter(s=>s.id===id);
 if(targets.length!==1||targets[0].active===false)throw Error('Élève modifié ou retiré. Rechargez la classe.');
 return {...group,students:group.students.map(s=>s.id===id?{...s,...change}:s)};
}
// An inactive former member may be retained in their original match during
// a correction, but may not be selected opportunistically for a new match.
export function correctionOptions(students:Student[], previousId?:string){
 return students.filter(s=>s.active!==false||s.id===previousId);
}
export function membershipPairAllowed(a:Student,b:Student,previous?:{playerAId:string;playerBId:string}){
 return (a.active!==false&&b.active!==false)||!!previous&&a.id===previous.playerAId&&b.id===previous.playerBId;
}
