import {afterEach, expect, it, vi} from "vitest";
import {prepare} from "./ManualEPS";
import {collectIndividualStore} from "./integration/relay";
import {captureSessionAttendance,sessionPresent,setSessionAttendance,assertAttendanceRestore} from "./domain/sessionAttendance";
import type {TournamentStore} from "./domain/types";
function store(name:string):TournamentStore{return {version:1,classes:[{id:'class-test',name:'Classe fictive',createdAt:'2026-12-22T10:00:00Z',students:[{id:'student-test',name,level:3,status:'present',points:0,matches:0,wins:0,losses:0,refereed:0}]}],tournaments:[]}}
function collect(name:string){return collectIndividualStore(store(name))}
const app = "tournois-sport-individuel";
const key = app + ":manual-v2";
afterEach(()=>vi.unstubAllGlobals());
it("préserve les corrections hors ligne, sans mutation après quota",async()=>{
  const values = new Map<string,string>();
  let fail=false;
  vi.stubGlobal("localStorage",{
    getItem:(k:string)=>values.get(k)??null,
    setItem:(k:string,v:string)=>{if(fail)throw Error("quota");values.set(k,v)}
  });
  vi.stubGlobal("navigator",{locks:{request:async(_key:string,_opts:unknown,fn:(lock:unknown)=>unknown)=>fn({})}});
  const stage=(name:string)=>prepare(app,()=>collect(name));
  const count=await stage("Alpha");
  expect(count).toBeGreaterThan(0);
  const previous=values.get(key);
  fail=true;
  await expect(stage("Beta")).rejects.toThrow("quota");
  expect(values.get(key)).toBe(previous);
  fail=false;
  expect(await stage("Beta")).toBeGreaterThan(count);
  const queue=JSON.parse(values.get(key)!).manualRelay.queue;
  const list=queue.filter((e:{resource:string})=>e.resource==="student-class-roster");
  expect(list.map((e:{revision:number})=>e.revision)).toEqual([1,2]);
  expect(new Set(queue.map((e:{eventId:string})=>e.eventId)).size).toBe(queue.length);
  expect([...values.keys()]).toEqual([key]);
});

it('identifiants canoniques, anciennes opérations et historique de présence conservés',async()=>{
 const values=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});vi.stubGlobal('navigator',{locks:{request:async(_key:string,_opts:unknown,fn:(lock:unknown)=>unknown)=>fn({})}});
 const fixture=store('Lab');const group=fixture.classes[0];fixture.tournaments.push({id:'lab-T',classId:group.id,name:'Lab',createdAt:'2026-12-30T00:00:00Z',mode:'classic',sport:'badminton',matchFormat:'normal',pointsWin:3,pointsLoss:1,maxRankDiff:2,courtCount:1,groupSize:4,matches:[],sessionAttendance:captureSessionAttendance(group,"2026-12-30T00:00:00Z")});
 const count=await prepare(app,()=>collectIndividualStore(fixture));const one=JSON.parse(values.get(key)!);expect(count).toBe(3);for(const e of one.manualRelay.queue){expect(e.eventId).toBe('eps-op-v1/'+[e.sourceApp,e.resource,e.entityId,String(e.revision)].map(encodeURIComponent).join('/'));if(e.resource==='attendance')expect(e.payload.revision).toBe(1);}
 await prepare(app,()=>collectIndividualStore(fixture));expect(values.get(key)).toBe(JSON.stringify(one));
 // A legacy UUID queue must not be reissued or rewritten by a new preparation.
 const old=structuredClone(one);const row=old.manualRelay.queue.find((x:{resource:string})=>x.resource==='student-class-roster');const k=JSON.stringify([row.resource,row.entityId]);delete old.latest[k].meta;row.eventId='legacy-uuid-fixture';values.set(key,JSON.stringify(old));
 group.students[0].status='absent';await prepare(app,()=>collectIndividualStore(fixture));const onlyRoster=JSON.parse(values.get(key)!);expect(onlyRoster.manualRelay.queue.filter((x:{resource:string})=>x.resource==='attendance').length).toBe(1);const previousSession=structuredClone(fixture);fixture.tournaments[0]=setSessionAttendance(fixture.tournaments[0],group.students[0].id,'absent','2026-12-30T01:00:00Z');assertAttendanceRestore(fixture,fixture);expect(()=>assertAttendanceRestore(fixture,previousSession)).toThrow('Historique');await prepare(app,()=>collectIndividualStore(fixture));const next=JSON.parse(values.get(key)!);expect(next.manualRelay.queue[0]).toEqual(old.manualRelay.queue[0]);const a=next.manualRelay.queue.filter((x:{resource:string})=>x.resource==='attendance');expect(a.map((x:{revision:number;payload:{revision:number}})=>[x.revision,x.payload.revision])).toEqual([[1,1],[2,2]]);
 const prior=values.get(key);const changed=structuredClone(fixture);changed.classes[0].students[0].name='Changed';await expect(prepare(app,()=>[...collectIndividualStore(changed),...collectIndividualStore(changed)])).rejects.toThrow('ambigu');expect(values.get(key)).toBe(prior);
});
it('la préparation d’une ancienne séance utilise son appel et non celui du jour',()=>{
 const x=store('Lab'),g=x.classes[0]; const t={id:'lab-T',classId:g.id,name:'Lab',createdAt:'2026-12-30T00:00:00Z',mode:'classic' as const,sport:'badminton' as const,matchFormat:'normal' as const,pointsWin:3,pointsLoss:1,maxRankDiff:2,courtCount:1,groupSize:4,matches:[],sessionAttendance:captureSessionAttendance(g,'2026-12-30T00:00:00Z')};
 g.students[0].status='absent';expect(sessionPresent(g,t).map(s=>s.id)).toEqual(['student-test']);
 const second={...g.students[0],id:'student-new',status:'present' as const};g.students.push(second);expect(sessionPresent(g,t).map(s=>s.id)).toEqual(['student-test']);
 const changed=setSessionAttendance(t,'student-test','absent');expect(sessionPresent(g,changed)).toEqual([]);expect(g.students[0].status).toBe('absent');
 expect(sessionPresent(g,setSessionAttendance(changed,'student-new','present')).map(s=>s.id)).toEqual(['student-new']);
 });
 it('un ancien tournoi sans appel ne déduit pas de présence du jour',async()=>{
 const values=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});vi.stubGlobal('navigator',{locks:{request:async(_key:string,_opts:unknown,fn:(lock:unknown)=>unknown)=>fn({})}});
 const x=store('Lab');x.tournaments.push({id:'lab-T',classId:x.classes[0].id,name:'Lab',createdAt:'2026-12-01T00:00:00Z',mode:'classic',sport:'badminton',matchFormat:'normal',pointsWin:3,pointsLoss:1,maxRankDiff:2,courtCount:1,groupSize:4,matches:[]});await prepare(app,()=>collectIndividualStore(x));expect(JSON.parse(values.get(key)!).manualRelay.queue.filter((e:{resource:string})=>e.resource==='attendance')).toHaveLength(0);
 });
