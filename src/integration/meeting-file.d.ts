import type {Tournament} from '../domain/types'
export type Row={studentId:string;start:number;end:number;position:number}
export type LogEntry={entityId:string;createdAt:string;revision:number;payload:{status:'draft'|'closed'|'deleted';format:string;players:Record<string,object>;tables:Record<string,{initial:number;final:number;position:number}>;results:Record<string,{rank:number}>;matches:Record<string,{score:[number,number];studentIds:[string,string]}>}}
export function tables(id:string,rows:Row[]):LogEntry['payload']
export function atp(t:Tournament,ordered:{id:string}[]):LogEntry['payload']
export function readMeeting(text:string,log?:LogEntry[],actor?:string):LogEntry[]|null
export function appendMeeting(log:LogEntry[],payload:LogEntry['payload'],app:string):LogEntry[]
export function markMeeting(log:LogEntry[],status:'closed'|'deleted',app?:string):LogEntry[]
export function downloadMeeting(log:LogEntry[]):void
