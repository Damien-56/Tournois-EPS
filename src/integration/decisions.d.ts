export function verifyNames(ids:string[], links:Record<string,string>, students:{id:string;name:string}[]):void

export function playerOrder(p:{format:string;players:Record<string,object>;results?:Record<string,{rank:number}>}):string[]
export function exportJSON(value:unknown,name:string):void
