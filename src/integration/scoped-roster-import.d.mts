import type {TournamentStore} from '../domain/types';
import type {mergeStudentClassRoster} from './relay';
export interface RosterDecision {witness:unknown;choice:'keep'|'accept'}
export function readScopedRosterFile(file:File,password:string):Promise<unknown[]>;
export function reviewScopedRoster(store:TournamentStore,envelopes:unknown[],merge:typeof mergeStudentClassRoster,decisions?:RosterDecision[]):{candidate:TournamentStore;counts:{duplicates:number;ignored:number;students:number;classes:number}};
