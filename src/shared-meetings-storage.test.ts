import {afterEach,expect,it,vi} from 'vitest';
import {saveStore,serializeStore,compareStoreRaw,STORAGE_KEY} from './storage';
import {atp,tables,appendMeeting,markMeeting} from './integration/meeting-file.js';
import type {TournamentStore} from './domain/types';
const app='tournois-sport-individuel',tt='tennis-de-table-eps',date='2026-12-30T12:00:00.000Z';
function fixture():TournamentStore{
 const students=Array.from({length:6},(_,i)=>({id:'student-'+i,name:'LAB '+i,level:3,status:'present' as const,points:0,matches:0,wins:0,losses:0,refereed:0,notes:'Témoin '+i}));
 const t={id:'match-event',classId:'class-lab',name:'Lab ATP',createdAt:date,mode:'atp' as const,sport:'tennis-table' as const,matchFormat:'normal' as const,pointsWin:3,pointsLoss:1,maxRankDiff:3,courtCount:3,groupSize:3,matches:[{id:'match-lab',tournamentId:'match-event',playerAId:students[0].id,playerBId:students[1].id,scoreA:11,scoreB:6,playedAt:date,court:2}]};
 const log=appendMeeting([],atp(t,students),app);
 const rows=students.map((s,i)=>({studentId:'remote-'+i,start:1+Math.floor(i/2),end:1+Math.floor(i/2),position:1+i%2}));
 const sheet={links:Object.fromEntries(rows.map((r,i)=>[r.studentId,students[i].id])),log:appendMeeting([],tables('md-lab',rows),tt)};
 return {version:1,classes:[{id:'class-lab',name:'LAB',createdAt:date,students,manualTables:sheet}],tournaments:[{...t,manualATP:log}]};
}
function storage(x:TournamentStore){const raw=serializeStore(x),v=new Map([[STORAGE_KEY,raw]]);vi.stubGlobal('localStorage',{getItem:(k:string)=>v.get(k)??null,setItem:(k:string,s:string)=>v.set(k,s)});vi.stubGlobal('navigator',{locks:{request:async(_k:string,fn:()=>unknown)=>fn()}});return v;}
afterEach(()=>vi.unstubAllGlobals());
it('ATP terminal protège scores, terrain, ancienne sauvegarde et journal',async()=>{
 const x=fixture(),v=storage(x),t=x.tournaments[0],y=structuredClone(x);
 y.tournaments[0].manualATP=markMeeting(t.manualATP!,'closed',app);
 const raw=v.get(STORAGE_KEY)!;expect(await compareStoreRaw(raw,serializeStore(y))).toBe(true);
 const saved=v.get(STORAGE_KEY)!;
 for(const change of [(z:TournamentStore)=>{z.tournaments[0].matches[0].scoreB=8},(z:TournamentStore)=>{z.tournaments[0].matches[0].court=1},(z:TournamentStore)=>{delete z.tournaments[0].manualATP},(z:TournamentStore)=>{z.tournaments[0].manualATP=t.manualATP}]){
  const z=structuredClone(y);change(z);expect(()=>saveStore(z)).toThrow();expect(v.get(STORAGE_KEY)).toBe(saved);
 }
 await expect(compareStoreRaw(saved,serializeStore(x),{backup:true})).rejects.toThrow();
 expect(v.get(STORAGE_KEY)).toBe(saved);expect(v.size).toBe(1);
});
it('MD terminal ne perd pas les liens ou la séance lors d’une restauration',async()=>{
 const x=fixture(),v=storage(x),y=structuredClone(x);
 y.classes[0].manualTables!.log=markMeeting(x.classes[0].manualTables!.log,'deleted',app);
 saveStore(y);const saved=v.get(STORAGE_KEY)!;
 const rename=structuredClone(y);rename.classes[0].students[0].status='absent';rename.classes[0].students[0].active=false;
 saveStore(rename);expect(JSON.parse(v.get(STORAGE_KEY)!).classes[0].manualTables).toEqual(y.classes[0].manualTables);
 const before=v.get(STORAGE_KEY)!;const swap=structuredClone(rename);
 [swap.classes[0].manualTables!.links['remote-0'],swap.classes[0].manualTables!.links['remote-1']]=[swap.classes[0].manualTables!.links['remote-1'],swap.classes[0].manualTables!.links['remote-0']];
 expect(()=>saveStore(swap)).toThrow();expect(()=>saveStore(x)).toThrow();expect(v.get(STORAGE_KEY)).toBe(before);
 expect(saved).not.toBe(before);
 const multi=structuredClone(rename);const old=multi.classes[0].manualTables!;const next=fixture().classes[0].manualTables!;const p=next.log[0].payload;next.log=appendMeeting([],tables('md-lab-2',Object.entries(p.tables).map(([studentId,t])=>({studentId,start:t.initial,end:t.final,position:t.position}))),tt);multi.classes[0].manualTables=next;multi.classes[0].manualTablesArchive=[old];saveStore(multi);
 const both=v.get(STORAGE_KEY)!;const drop=structuredClone(multi);drop.classes[0].manualTablesArchive=[];expect(()=>saveStore(drop)).toThrow();expect(v.get(STORAGE_KEY)).toBe(both);
 const duplicate=structuredClone(multi);duplicate.classes[0].manualTablesArchive!.push(next);expect(()=>serializeStore(duplicate)).toThrow();
});
