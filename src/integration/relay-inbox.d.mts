import type {TournamentStore} from '../domain/types';
export interface RelayEnvelope { schema:string;type:string;schemaVersion:string;version:number;sourceApp:string;source:{app:string;version:string};target:{app:string};createdAt:string;resource:string;entityId:string;revision:number;baseRevision?:number;eventId:string;action:string;payload:Record<string,unknown> }
export interface Receipt {envelope:RelayEnvelope;status:'pending'|'applied';context?:{projectId:string;kind:'roster'|'attendance';duplicate:boolean}}
export interface Inbox {version:1;receipts:Receipt[];transport?:{version:1;legacyWitness:[string,string][];entries:Record<string,string>}}
export interface RelayPort {getItem(key:string):string|null;setItem(key:string,value:string):Promise<void>}
export function validateInboxEnvelope(e:unknown):RelayEnvelope;
export function readInbox(raw:string|null):Inbox;
export function stageInbox(raw:string|null,envelope:unknown):Inbox;
export function pendingInboxReceipt(raw:string|null,id:string):Receipt;
export function markInboxApplied(raw:string|null,id:string,context:NonNullable<Receipt['context']>):Inbox;
export function createRelayPort(writer:{relayInbox():string|null;storedProject():TournamentStore;settle():Promise<unknown>;write(project:TournamentStore,opts:{relayInbox:string;expectedInbox:string|null;guard:()=>boolean}):Promise<unknown>},legacy:Storage):RelayPort;
export function attendanceCandidate(store:TournamentStore,receipt:Receipt):{candidate:TournamentStore;duplicate:boolean;studentName:string;className:string;classId:string;sessionId:string;status:string};