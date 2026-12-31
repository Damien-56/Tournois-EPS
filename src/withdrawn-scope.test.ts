import {afterEach,expect,it,vi} from 'vitest';
import {planOperations,prepare} from './ManualEPS';
import {collectIndividualStore,withdrawnTennisMeetings} from './integration/relay';
import {atp,appendMeeting,markMeeting} from './integration/meeting-file.js';
import type {TournamentStore,Tournament} from './domain/types';
const app='tournois-sport-individuel',key=app+':manual-v2',date='2026-12-30T00:00:00.000Z';
function fixture():TournamentStore{
 const students=['LAB-A','LAB-B'].map(id=>({id,name:id,level:3,status:'present' as const,points:0,matches:0,wins:0,losses:0,refereed:0}));
 const common={classId:'LAB-C',createdAt:date,matchFormat:'normal' as const,pointsWin:3,pointsLoss:1,maxRankDiff:3,courtCount:1,groupSize:4,sessionAttendance:students.map(s=>({studentId:s.id,status:'present' as const,changedAt:date}))};
 const a:Tournament={...common,id:'LAB-TT',name:'LAB withdrawn',mode:'atp',sport:'tennis-table',matches:[{id:'LAB-M1',tournamentId:'LAB-TT',playerAId:students[0].id,playerBId:students[1].id,scoreA:11,scoreB:6,playedAt:date}]};
 a.manualATP=appendMeeting([],atp(a,students),app);
 const b:Tournament={...common,id:'LAB-BAD',name:'LAB other',mode:'classic',sport:'badminton',matches:[{id:'LAB-M2',tournamentId:'LAB-BAD',playerAId:students[0].id,playerBId:students[1].id,scoreA:11,scoreB:8,playedAt:date}]};
 return {version:1,classes:[{id:'LAB-C',name:'LAB',createdAt:date,students}],tournaments:[a,b]};
}
afterEach(()=>vi.unstubAllGlobals());
it('retient définitivement le journal d’une rencontre retirée et protège les autres résultats',async()=>{
 const values=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});vi.stubGlobal('navigator',{locks:{request:async(_k:string,_opts:unknown,fn:(x:unknown)=>unknown)=>fn({})}});
 const original=fixture(),retired=structuredClone(original);
 await prepare(app,held=>collectIndividualStore(original,held));const before=values.get(key)!;const old=JSON.parse(before);
 retired.tournaments[0].manualATP=markMeeting(retired.tournaments[0].manualATP!,'deleted',app);
 expect(withdrawnTennisMeetings(retired)).toEqual([{id:'LAB-TT',name:'LAB withdrawn'}]);
 expect(()=>collectIndividualStore(retired)).toThrow('périmètre');
 await expect(prepare(app,held=>collectIndividualStore(retired,held),()=>true,['LAB-TT','LAB-BAD'])).rejects.toThrow('périmètre');
 expect(values.get(key)).toBe(before);
 const plan=planOperations(app,held=>collectIndividualStore(retired,held),()=>true,['LAB-TT']);expect(plan.count).toBe(6);expect(plan.heldCount).toBe(5);await plan.save();
 const after=values.get(key)!;expect(JSON.parse(after).heldMeetings).toEqual(['LAB-TT']);expect(JSON.parse(after).manualRelay.queue).toEqual(old.manualRelay.queue);expect(JSON.parse(after).latest).toEqual(old.latest);
 await expect(prepare(app,held=>collectIndividualStore(original,held))).rejects.toThrow('absente');
 await expect(prepare(app,()=>collectIndividualStore(original),()=>true,['LAB-TT'])).rejects.toThrow('Rencontre retirée');expect(values.get(key)).toBe(after);
 const missing=structuredClone(retired);missing.tournaments[1].matches=[];
 await expect(prepare(app,held=>collectIndividualStore(missing,held),()=>true,['LAB-TT'])).rejects.toThrow('Résultat historique absent');expect(values.get(key)).toBe(after);
});
