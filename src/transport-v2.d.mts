export function openLabSession(app:string,mode:"read"|"write",direction:string,port?:{getItem(key:string):string|null|Promise<string|null>;setItem(key:string,value:string):void|Promise<void>}):{
  send<T>(batch:T,commit:(next:T,prior:string)=>void|Promise<void>):Promise<void>;
  receive<T>(key:string,resources:string[],validate:(event:T)=>boolean,apply:(event:T)=>void|Promise<void>):Promise<number>;
};
