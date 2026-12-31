export interface PoolEvent {
 entityId:string
 eventId:string
 createdAt:string
 revision:number
 payload:{status:'draft'|'closed'|'deleted';pools:Record<string,{order:string[],phaseId:string}>,matches:Record<string,{studentIds:[string,string],score:[number,number]}>}
}
export function validate(log:PoolEvent[]):PoolEvent
export function incoming(text:string,history?:PoolEvent[],actor?:string):PoolEvent[]|null
export function poolResults(log:PoolEvent[],scores:{id:string,a:string|undefined,b:string|undefined,x:number,y:number}[]):Record<string,{studentId:string,rank:number,matchCount:number}>
export function revised(log:PoolEvent[],scores:{id:string,a:string|undefined,b:string|undefined,x:number,y:number}[]):PoolEvent[]
export function markPool(log:PoolEvent[],status:'closed'|'deleted',app?:string):PoolEvent[]
export function download(log:PoolEvent[]):void
