import {readInbox} from './integration/relay-inbox.mjs';
import {validate as validatePool} from './integration/pool-file.js';
import {readMeeting,appendMeeting,atp} from './integration/meeting-file.js';
import {playerOrder} from './integration/decisions.js';
import type { TournamentStore } from "./domain/types";

export const STORAGE_KEY = "tournois-eps.local.v1";

const emptyStore = (): TournamentStore => ({ version: 1, classes: [], tournaments: [] });

function check(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error("Sauvegarde Tournois EPS invalide (" + field + ").");
}

function uniqueIds(items: { id: string }[], field: string) {
  check(Array.isArray(items), field);
  const ids = new Set<string>();
  for (const item of items) {
    check(typeof item?.id === "string" && item.id.trim() && !ids.has(item.id), field);
    ids.add(item.id);
  }
  return ids;
}

const date = (s: string) => typeof s === "string" && Number.isFinite(Date.parse(s));

function validate(store: TournamentStore) {
  check(store?.version === 1, "version");
  if(store.epsRelayInboxV2!==undefined){check(typeof store.epsRelayInboxV2==='string','journal EPS');readInbox(store.epsRelayInboxV2);}
  const classes = uniqueIds(store.classes, "classes");
  check(store.selectedClassId === undefined || classes.has(store.selectedClassId), "classe sélectionnée");
  const rosters = new Map<string, Set<string>>();
  for (const group of store.classes) {
    check(typeof group.name === "string" && date(group.createdAt), "classe");
    const roster=uniqueIds(group.students,"élèves");
    rosters.set(group.id,roster);
    check(group.manualTablesArchive===undefined||Array.isArray(group.manualTablesArchive),"archives des tables");
    const tableIds=new Set<string>();
    for(const sheet of [group.manualTables,...(group.manualTablesArchive||[])].filter(s=>s!==undefined)){
      const {links,log}=sheet;
      check(readMeeting(JSON.stringify(log)),"historique tables");
      const head=log.at(-1)!;
      check(!tableIds.has(head.entityId),"rencontre tables en double");tableIds.add(head.entityId);
      const ids=Object.keys(head.payload.players);
      check(head.payload.format==='montante-descendante'&&ids.length===6&&Object.keys(links).length===6&&new Set(Object.values(links)).size===6&&ids.every(id=>roster.has(links[id])),"liens des tables");
    }
    for (const student of group.students) {
      check(typeof student.name === "string" && ["present", "absent", "non-pratiquant"].includes(student.status) &&
        [student.level, student.points, student.matches, student.wins, student.losses, student.refereed].every(Number.isFinite), "élève");
    }
  }
  uniqueIds(store.tournaments, "tournois");
  for (const t of store.tournaments) {
    const players = rosters.get(t.classId);
    check(players, "classe du tournoi");
    check(typeof t.name === "string" && date(t.createdAt) && ["classic", "atp", "poule"].includes(t.mode) &&
      ["normal", "flash"].includes(t.matchFormat) && [t.pointsWin, t.pointsLoss, t.maxRankDiff, t.courtCount, t.groupSize].every(Number.isFinite),
      "paramètres du tournoi");
    if(t.sessionAttendance!==undefined){
      check(Array.isArray(t.sessionAttendance),"appel de séance");
      const ids=new Set<string>();
      for(const row of t.sessionAttendance){check(typeof row?.studentId==="string"&&players.has(row.studentId)&&!ids.has(row.studentId)&&["present","absent","non-pratiquant"].includes(row.status)&&date(row.changedAt),"appel de séance");ids.add(row.studentId);}
    }
    const matchIds=uniqueIds(t.matches, "matchs");
    if(t.manualATP){
      const log=t.manualATP;check(readMeeting(JSON.stringify(log)),"historique ATP");
      const head=log.at(-1)!;const ids=playerOrder(head.payload);
      check(head.entityId===t.id&&head.payload.format==='atp'&&t.mode==='atp'&&t.sport==='tennis-table'&&ids.every(id=>players.has(id)),"liens ATP");
      // A pending same-winner score correction is allowed only on a draft.
      // appendMeeting verifies participant/referee/time/rules invariants and rejects terminal divergence.
      appendMeeting(log,atp(t,ids.map(id=>({id}))),"tournois-sport-individuel");
    }
    if(t.poolFile){
      const head=validatePool(t.poolFile.log),links=t.poolFile.links;
      const ids=Object.values(head.payload.pools).flatMap(p=>p.order);
      check(head.entityId===t.id&&Object.keys(links).length===ids.length&&new Set(Object.values(links)).size===ids.length&&ids.every(id=>players.has(links[id])),"liens des poules");
      check(Object.keys(head.payload.matches).length===t.matches.length&&t.matches.every(m=>{const r=head.payload.matches[m.id];return !!r&&links[r.studentIds[0]]===m.playerAId&&links[r.studentIds[1]]===m.playerBId&&[m.scoreA,m.scoreB].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9999)&&m.scoreA!==m.scoreB&&(head.payload.status==='draft'||r.score[0]===m.scoreA&&r.score[1]===m.scoreB)}),"matchs des poules");
    }
    if(t.deletedMatches!==undefined){check(Array.isArray(t.deletedMatches),"matchs annulés");const deletedIds=new Set<string>();for(const row of t.deletedMatches){const m=row?.match;check(m&&typeof m.id==="string"&&!matchIds.has(m.id)&&!deletedIds.has(m.id)&&m.tournamentId===t.id&&players.has(m.playerAId)&&players.has(m.playerBId)&&m.playerAId!==m.playerBId&&date(m.playedAt)&&date(row.deletedAt)&&[m.scoreA,m.scoreB].every(n=>Number.isFinite(n)&&n>=0),"match annulé");deletedIds.add(m.id);}}
    for (const match of t.matches) {
      check(match.tournamentId === t.id && players.has(match.playerAId) && players.has(match.playerBId) &&
        match.playerAId !== match.playerBId && (match.refereeId === undefined || players.has(match.refereeId)), "participants du match");
      check(date(match.playedAt) && [match.scoreA, match.scoreB].every(n => Number.isFinite(n) && n >= 0), "résultat");
    }
  }
  return store;
}

const sharedCanonical=(v:unknown)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
export function protectSharedPools(previous:TournamentStore,next:TournamentStore,restore=false){
  for(const old of previous.tournaments){
    const a=old.poolFile;if(!a)continue;
    const found=next.tournaments.find(t=>t.id===old.id),b=found?.poolFile;
    check(found&&found.classId===old.classId&&b&&b.log.length>=a.log.length&&a.log.every((e,i)=>sharedCanonical(e)===sharedCanonical(b.log[i]))&&sharedCanonical(a.links)===sharedCanonical(b.links),"historique partage des poules a conserver");
    if(restore){
      if(a.log.length===b.log.length)check(JSON.stringify(old.matches)===JSON.stringify(found.matches),"restauration divergente des scores des poules");
      else {
        const scoresMatch=(t:typeof old)=>t.matches.every(m=>{const s=t.poolFile!.log.at(-1)!.payload.matches[m.id]?.score;return s?.[0]===m.scoreA&&s?.[1]===m.scoreB});
        check(scoresMatch(old)&&scoresMatch(found),"correction locale non exportee : rapprochement des poules requis");
      }
    }
  }
}

export function protectSharedMeetings(previous:TournamentStore,next:TournamentStore,restore=false){
  const prefix=(a:unknown[],b:unknown[])=>b.length>=a.length&&a.every((e,i)=>sharedCanonical(e)===sharedCanonical(b[i]));
  for(const old of previous.classes){
    const nextClass=next.classes.find(c=>c.id===old.id);
    const sheets=[nextClass?.manualTables,...(nextClass?.manualTablesArchive||[])];
    for(const a of [old.manualTables,...(old.manualTablesArchive||[])]){
      if(!a)continue;
      const b=sheets.find(s=>s?.log[0].entityId===a.log[0].entityId);
      check(b&&prefix(a.log,b.log)&&sharedCanonical(a.links)===sharedCanonical(b.links),"historique des tables à conserver");
    }
  }
  for(const old of previous.tournaments){
    const a=old.manualATP;if(!a)continue;
    const found=next.tournaments.find(t=>t.id===old.id),b=found?.manualATP;
    check(found&&found.classId===old.classId&&b&&prefix(a,b),"historique ATP à conserver");
    const scores=(t:typeof old)=>t.matches.every(m=>{const s=t.manualATP!.at(-1)!.payload.matches[m.id]?.score;return s?.[0]===m.scoreA&&s?.[1]===m.scoreB});
    if(a.at(-1)?.payload.status!=='draft')check(sharedCanonical(old.matches)===sharedCanonical(found.matches),"rencontre ATP terminale : conserver les données locales");
    if(restore){
      if(a.length===b.length)check(sharedCanonical(old.matches)===sharedCanonical(found.matches),"restauration divergente des scores ATP");
      else check(scores(old)&&scores(found),"correction locale non exportée : rapprochement ATP requis");
    }
  }
}

function parse(raw: string): TournamentStore {
  let parsed: TournamentStore;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("Sauvegarde Tournois EPS invalide (JSON illisible)."); }
  return validate(parsed);
}

export function loadStore(): TournamentStore {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === null ? emptyStore() : parse(raw);
}

function write(store: TournamentStore) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(validate(store))); }
  catch (error) {
    if (error instanceof DOMException) throw new Error("Écriture refusée. Vérifiez le stockage local.");
    throw error;
  }
}

export function saveStore(store: TournamentStore) {
  const previous=loadStore(); // Never overwrite unreadable bytes, even from an already open tab.
  protectSharedPools(previous,store);protectSharedMeetings(previous,store);
  write(store);
}

export function recoverStore(original: string, next: TournamentStore) {
  validate(next);
  check(localStorage.getItem(STORAGE_KEY) === original, "stockage modifié, rechargez la page");
  const key = STORAGE_KEY + ".before-recovery." + Date.now();
  check(localStorage.getItem(key) === null, "copie de récupération déjà présente");
  localStorage.setItem(key, original);
  check(localStorage.getItem(key) === original, "copie de récupération");
  write(next);
}

export function exportStore(store: TournamentStore) {
  downloadRaw(JSON.stringify(store, null, 2));
}

export function downloadRaw(raw: string) {
  const blob = new Blob([raw], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tournois-eps-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function importStore(file: File): Promise<TournamentStore> {
  return parse(await file.text());
}

// A single atomic read/CAS across tabs; no fallback to unprotected writes.
export function loadStoreSnapshot(): { store: TournamentStore; raw: string|null } {
  const raw=localStorage.getItem(STORAGE_KEY);
  return {store:raw===null?emptyStore():parse(raw),raw};
}
export function serializeStore(store:TournamentStore):string{return JSON.stringify(validate(store))}
export async function compareStoreRaw(expected:string|null, raw:string, options:{guard?:()=>boolean;backup?:boolean}={}):Promise<boolean>{
  if(!navigator.locks)throw Error("Verrou de sauvegarde indisponible. Aucun enregistrement.");
  const candidate=parse(raw);
  return navigator.locks.request(STORAGE_KEY+":write",()=>{
     if(localStorage.getItem(STORAGE_KEY)!==expected||options.guard&&!options.guard())return false;
     if(expected!==null){const previous=parse(expected);protectSharedPools(previous,candidate,!!options.backup);protectSharedMeetings(previous,candidate,!!options.backup);}
     if(options.backup&&expected!==null){
       const key=STORAGE_KEY+".before-restore."+crypto.randomUUID();
       localStorage.setItem(key,expected);
       if(localStorage.getItem(key)!==expected)throw Error("Copie de restauration non confirmée.");
     }
     localStorage.setItem(STORAGE_KEY,raw);
     return localStorage.getItem(STORAGE_KEY)===raw;
  });
}
export async function recoverStoreLocked(original:string,next:TournamentStore){
 if(!navigator.locks)throw Error("Verrou indisponible. Récupération suspendue.");
 return navigator.locks.request(STORAGE_KEY+":write",()=>recoverStore(original,next));
}