export type TournamentMode = "atp" | "classic" | "poule";
export type StudentStatus = "present" | "absent" | "non-pratiquant";
export type Sport = "badminton" | "tennis-table" | "autre";

export interface Student {
  id: string;
  externalId?: string;
  sourceApp?: string;
  name: string;
  gender?: "F" | "G" | "";
  level: number;
  status: StudentStatus;
  points: number;
  matches: number;
  wins: number;
  losses: number;
  refereed: number;
  notes?: string;
  active?: boolean;
}

export interface SchoolClass {
  manualTables?: import("../integration/FileMeeting").Sheet;
  manualTablesArchive?: import("../integration/FileMeeting").Sheet[];
  id: string;
  externalId?: string;
  sourceApp?: string;
  name: string;
  students: Student[];
  createdAt: string;
  exitPin?: string;
  active?: boolean;
}

export interface Match {
  id: string;
  tournamentId: string;
  playerAId: string;
  playerBId: string;
  scoreA: number;
  scoreB: number;
  refereeId?: string;
  playedAt: string;
  round?: number;
  court?: number;
}

export type SessionAttendance = { studentId: string; status: StudentStatus; changedAt: string };

export interface Tournament {
  sessionAttendance?: SessionAttendance[];
  deletedMatches?: {match:Match;deletedAt:string}[];
  manualATP?: import("../integration/meeting-file").LogEntry[];
  poolFile?: { log: import("../integration/pool-file").PoolEvent[]; links: Record<string,string> };
  id: string;
  classId: string;
  name: string;
  sport?: Sport;
  mode: TournamentMode;
  createdAt: string;
  pointsWin: number;
  pointsLoss: number;
  maxRankDiff: number;
  courtCount: number;
  groupSize: number;
  matchFormat: "normal" | "flash";
  targetScore?: number;
  matches: Match[];
}

export interface TournamentStore {
  epsScopedRosterJournalV1?: unknown;
  epsRelayInboxV2?: string;
  version: 1;
  classes: SchoolClass[];
  tournaments: Tournament[];
  selectedClassId?: string;
}
