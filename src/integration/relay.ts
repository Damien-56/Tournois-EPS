import {assertTiMatchShape} from "./ti-outbound-guard.mjs";
import type { Match, SchoolClass, Student, Tournament, TournamentStore } from "../domain/types";
import {
  createAttendanceEnvelope,
  createIndividualResultEnvelope,
  createIndividualTournamentEnvelope,
  createStudentClassRosterEnvelope,
  type AttendancePayload,
  type EpsInteropEnvelope,
  type StudentClassRosterPayload,
} from "./epsInterop";
import { isValidMatchResult } from "../domain/matches";
import {poolResults} from './pool-file.js';
import { recalculateClassStats,getClassPerformance } from "../domain/stats";

import { readJson, writeJson } from "../ManualEPS";
const ROSTER_SNAPSHOT_KEY = "tournois-sport-individuel-relay-roster-snapshot-v2";
const ROSTER_TOMBSTONES_KEY = "tournois-sport-individuel-relay-roster-tombstones-v2";
const ATTENDANCE_INBOX_KEY = "tournois-sport-individuel-relay-attendance-inbox-v2";

function studentPayload(student: Student, classId: string, status?: Student["status"]): Record<string, unknown> {
  return { studentId: student.id, name: student.name, classId, ...(status===undefined?{}:{status}) };
}

function splitStudentName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts.shift() ?? name.trim(), lastName: parts.join(" ") };
}

function studentClassRosterPayload(store: TournamentStore): StudentClassRosterPayload {
  type RosterClass = StudentClassRosterPayload["classes"][number];
  type RosterStudent = StudentClassRosterPayload["students"][number];
  const previous = readJson<{ classes: RosterClass[]; students: RosterStudent[] }>(ROSTER_SNAPSHOT_KEY, { classes: [], students: [] });
  const tombstones = readJson<{ classes: RosterClass[]; students: RosterStudent[] }>(ROSTER_TOMBSTONES_KEY, { classes: [], students: [] });
  const classes = store.classes.map((schoolClass): RosterClass => ({
    classId: schoolClass.id,
    name: schoolClass.name,
    active: schoolClass.active !== false,
  }));
  const memberships = store.classes.flatMap((schoolClass): RosterStudent[] => schoolClass.students.map((student) => ({
    studentId: student.id,
    ...splitStudentName(student.name),
    classId: schoolClass.id,
    active: student.active !== false && schoolClass.active !== false,
  })));
  const members = new Map<string, RosterStudent>();
  for (const membership of memberships) {
    const prior = members.get(membership.studentId);
    if (prior?.active && membership.active) throw Error("Deux classes actives pour une même identité EPS.");
    if (!prior || membership.active) members.set(membership.studentId, membership);
  }
  const students = [...members.values()];
  const currentClassIds = new Set(classes.map((item) => item.classId));
  const currentStudentIds = new Set(students.map((item) => item.studentId));
  const deletedAt = new Date().toISOString();
  for (const item of previous.classes) if (!currentClassIds.has(item.classId) && !tombstones.classes.some((value) => value.classId === item.classId)) tombstones.classes.push({ ...item, active: false, deletedAt });
  for (const item of previous.students) if (!currentStudentIds.has(item.studentId) && !tombstones.students.some((value) => value.studentId === item.studentId)) tombstones.students.push({ ...item, active: false, deletedAt });
  tombstones.classes = tombstones.classes.filter((item) => !currentClassIds.has(item.classId));
  tombstones.students = tombstones.students.filter((item) => !currentStudentIds.has(item.studentId));
  writeJson(ROSTER_SNAPSHOT_KEY, { classes, students });
  writeJson(ROSTER_TOMBSTONES_KEY, tombstones);
  return {
    rosterId: `tournois-sport-individuel:${store.version}`,
    classes: [...classes, ...tombstones.classes],
    students: [...students, ...tombstones.students],
  };
}

function studentClassRosterEnvelope(store: TournamentStore): EpsInteropEnvelope<StudentClassRosterPayload> {
  const payload = studentClassRosterPayload(store);
  return createStudentClassRosterEnvelope({ eventId: payload.rosterId, entityId: payload.rosterId, payload });
}

function tournamentPayload(store: TournamentStore, tournament: Tournament): Record<string, unknown> | null {
  const schoolClass = store.classes.find((item) => item.id === tournament.classId);
  if (!schoolClass || !schoolClass.students.length) return null;
  const members=new Set([...(tournament.sessionAttendance??[]).map(a=>a.studentId),...tournament.matches.flatMap(m=>[m.playerAId,m.playerBId,...(m.refereeId?[m.refereeId]:[])])]);
  const sessionStudents=schoolClass.students.filter(s=>members.has(s.id));
  const players = sessionStudents.map((student) => studentPayload(student, schoolClass.id,tournament.sessionAttendance?.find(a=>a.studentId===student.id)?.status));
  const sharedRanks=new Map<string,number>();
  if(tournament.poolFile){const pool=tournament.poolFile,reverse=new Map(Object.entries(pool.links).map(([remote,local])=>[local,remote]));const results=poolResults(pool.log,tournament.matches.map(m=>({id:m.id,a:reverse.get(m.playerAId),b:reverse.get(m.playerBId),x:m.scoreA,y:m.scoreB})));for(const row of Object.values(results))sharedRanks.set(pool.links[row.studentId],row.rank);}
  return {
    eventId: tournament.id,
    activityId: tournament.sport ?? "sport-individuel",
    title: tournament.name,
    name: tournament.name,
    classId: schoolClass.id,
    className: schoolClass.name,
    date: tournament.createdAt,
    mode: tournament.mode,
    players,
    matches: tournament.matches.map((match) => isValidMatchResult(match)
      ? match
      : { ...match, scoreA: undefined, scoreB: undefined }),
    standings: getClassPerformance(recalculateClassStats({...schoolClass,students:sessionStudents},[tournament])).map((student) => ({
      studentId: student.id,
      name: student.name,
      points: student.points,
      matches: student.matches,
      wins: student.wins,
      losses: student.losses,
      rank: sharedRanks.get(student.id)??student.rank,
    })),
  };
}

export function mergeStudentClassRoster(store: TournamentStore, payload: StudentClassRosterPayload, sourceApp: string, createdAt = new Date().toISOString()): TournamentStore {
  if (!sourceApp || sourceApp.includes(":")) throw Error("Source EPS non reconnue.");
  if (new Set(payload.classes.map(c=>c.classId)).size!==payload.classes.length ||
      new Set(payload.students.map(s=>s.studentId)).size!==payload.students.length)
    throw Error("Identités en double dans les effectifs.");
  const classes = store.classes.map((schoolClass) => ({ ...schoolClass, students: schoolClass.students.map((student) => ({ ...student })) }));
  const source = sourceApp;
  const classByExternalId = new Map<string, SchoolClass>();
  const tupleId=(kind:string,...parts:string[])=>`interop-v2-${kind}/${encodeURIComponent(JSON.stringify(parts))}`;
  for (const item of classes) {
    if (item.sourceApp === source && item.externalId) {
      if(classByExternalId.has(item.externalId)) throw Error("Deux classes locales pour une identité EPS.");
      classByExternalId.set(item.externalId, item);
    }
  }
  for (const item of payload.classes) {
    const existing = classByExternalId.get(item.classId);
    if (item.active === false || item.deletedAt) {
      if (existing) existing.active = false;
      continue;
    }
    if (existing) {
      existing.name = item.name;
      existing.active = true;
      continue;
    }
    const id=tupleId("class",source,item.classId);
    if(classes.some(c=>c.id===id)) throw Error("Identité de classe locale déjà occupée.");
    const created: SchoolClass = { id, externalId: item.classId, sourceApp: source, name: item.name, createdAt, students: [], active: true };
    classes.push(created);
    classByExternalId.set(item.classId, created);
  }
  const identityRows = new Map<string,Array<{schoolClass:SchoolClass;student:Student}>>();
  for (const schoolClass of classes) for (const student of schoolClass.students)
    if (student.sourceApp === source && student.externalId) {
      const rows=identityRows.get(student.externalId)??[];
      rows.push({schoolClass,student});
      identityRows.set(student.externalId,rows);
    }
  for (const item of payload.students) {
    const targetClass = item.classId ? classByExternalId.get(item.classId) : undefined;
    const rows=identityRows.get(item.studentId)??[];
    if (new Set(rows.map(r=>r.student.id)).size>1 ||
        rows.filter(r=>r.student.active!==false && r.schoolClass.active!==false).length>1)
      throw Error("Fiches locales ambiguës pour un élève EPS.");
    if (item.active === false || item.deletedAt) {
      if(item.classId && !targetClass) continue; // never deactivate another class
      for(const row of rows) if(!item.classId || row.schoolClass.id===targetClass?.id) row.student.active=false;
      continue;
    }
    if(!targetClass || targetClass.active===false) continue;
    const name = `${item.firstName} ${item.lastName}`.trim();
    const local=rows.find(r=>r.schoolClass.id===targetClass.id);
    // Keep old class membership, score and match references. A new class gets
    // a separate membership object sharing the proven student's stable ID.
    for(const row of rows) if(row.schoolClass.id!==targetClass.id) row.student.active=false;
    if(local) {
      local.student.name=name;local.student.active=true;
      if(item.status)local.student.status=item.status;
      continue;
    }
    const id=rows[0]?.student.id??tupleId("student",source,item.studentId);
    if(classes.some(c=>c.students.some(s=>s.id===id && (s.sourceApp!==source||s.externalId!==item.studentId))))
      throw Error("Identité élève locale déjà occupée.");
    const student:Student={ id, externalId:item.studentId, sourceApp:source, name, level:3,
      status:item.status??"present",points:0,matches:0,wins:0,losses:0,refereed:0,active:true };
    targetClass.students.push(student);
  }
  return { ...store, classes };
}

export function mergeIncomingAttendance(store: TournamentStore, payload: AttendancePayload, sourceApp: string): TournamentStore {
  const targetClass = store.classes.find(c=>c.sourceApp===sourceApp && c.externalId===payload.classId && c.active!==false);
  const student = targetClass?.students.find(candidate=>candidate.sourceApp===sourceApp &&
    candidate.externalId===payload.studentId && candidate.active!==false);
  const incomingStatus = String(payload.status);
  const status = incomingStatus === "present"
    ? "present"
    : incomingStatus === "absent"
      ? "absent"
      : incomingStatus === "dispensed" || incomingStatus === "non-pratiquant" || incomingStatus === "inapte"
        ? "non-pratiquant"
        : null;
  if (!student || !status) {
    const inbox = readJson<Array<{ sourceApp: string; payload: AttendancePayload }>>(ATTENDANCE_INBOX_KEY, []);
    if (!inbox.some((entry) => entry.sourceApp === sourceApp && entry.payload.sessionId === payload.sessionId && entry.payload.studentId === payload.studentId && entry.payload.revision === payload.revision)) {
      inbox.push({ sourceApp, payload });
      writeJson(ATTENDANCE_INBOX_KEY, inbox);
    }
    return store;
  }
  return {
    ...store,
    classes: store.classes.map((schoolClass) => ({
      ...schoolClass,
      students: schoolClass.students.map((candidate) => schoolClass.id === targetClass?.id && candidate.id === student.id ? { ...candidate, status } : candidate),
    })),
  };
}

export function withdrawnTennisMeetings(store:TournamentStore){return store.tournaments.filter(t=>t.poolFile?.log.at(-1)?.payload.status==='deleted'||t.manualATP?.at(-1)?.payload.status==='deleted').map(t=>({id:t.id,name:t.name}));}
export function collectIndividualStore(store: TournamentStore, held:readonly string[]=[]): unknown[] {
  const events:unknown[] = [];
  const withdrawn=withdrawnTennisMeetings(store).map(t=>t.id);
  if(new Set(held).size!==held.length||withdrawn.length!==held.length||withdrawn.some(id=>!held.includes(id)))throw Error('Partage Tennis retiré : confirmer le périmètre des autres rencontres, ou rapprocher l’historique PP.');
  const skip=new Set(held);
  for(const t of store.tournaments)if(!skip.has(t.id)){ for(const m of t.matches)assertTiMatchShape(m,t.id); for(const c of t.deletedMatches??[])assertTiMatchShape(c.match,t.id); }
  if (store.classes.length) events.push(studentClassRosterEnvelope(store));
  for (const tournament of store.tournaments) {
    if(skip.has(tournament.id))continue;
    const payload = tournamentPayload(store, tournament);
    if (!payload) continue;
    events.push(createIndividualTournamentEnvelope({
      eventId: tournament.id,
      entityId: tournament.id,
      payload: payload as never,
    }));

    const schoolClass = store.classes.find((item) => item.id === tournament.classId);
    if (!schoolClass) continue;
    for (const match of tournament.matches) {
      if (!isValidMatchResult(match)) continue;
      for (const [studentId, score] of [[match.playerAId, match.scoreA], [match.playerBId, match.scoreB]] as const) {
        const student = schoolClass.students.find((item) => item.id === studentId);
        if (!student || !Number.isFinite(score)) continue;
        events.push(createIndividualResultEnvelope({
          eventId: tournament.id,
          entityId: `${match.id}:${student.id}`,
          payload: {
            resultId: `${match.id}:${student.id}`,
            eventId: tournament.id,
            studentId: student.id,
            studentName: student.name,
            classId: schoolClass.id,
            score,
            matchId: match.id,
            playedAt: match.playedAt,
            sessionDate:tournament.createdAt, title:tournament.name,activityId:tournament.sport??"sport-individuel",
            opponentStudentId: student.id === match.playerAId ? match.playerBId : match.playerAId,
          },
        }));
      }
    }
    for(const cancelled of tournament.deletedMatches??[]){const match=cancelled.match;for(const studentId of [match.playerAId,match.playerBId]){
      const student=schoolClass.students.find(s=>s.id===studentId);if(!student)throw Error("Identité historique du match annulé absente.");
      const entityId=`${match.id}:${studentId}`;
      events.push({...createIndividualResultEnvelope({entityId,payload:{resultId:entityId,eventId:tournament.id,studentId,studentName:student.name,classId:schoolClass.id,score:studentId===match.playerAId?match.scoreA:match.scoreB,matchId:match.id,playedAt:match.playedAt,opponentStudentId:studentId===match.playerAId?match.playerBId:match.playerAId}}),action:"delete",payload:{resultId:entityId,eventId:tournament.id,studentId,classId:schoolClass.id,matchId:match.id,deletedAt:cancelled.deletedAt,deletionReason:"cancelled-match"}});
    }}
    for (const attendance of tournament.sessionAttendance??[]) {
      const student=schoolClass.students.find(s=>s.id===attendance.studentId);
      if(!student)throw Error("Identité d’appel absente de la classe historique.");
      events.push(createAttendanceEnvelope({
        eventId: `${tournament.id}:attendance:${student.id}`,
        entityId: `attendance:${tournament.id}:${schoolClass.id}:${student.id}`,
        revision: 1,
        payload: {
          studentId: student.id,
          classId: schoolClass.id,
          sessionId: tournament.id,
          status: attendance.status,
          changedAt: attendance.changedAt,
          sessionDate:tournament.createdAt,title:tournament.name,activityId:tournament.sport??"sport-individuel",studentName:student.name,
        },
      }));
    }
  }
  return events;
}
