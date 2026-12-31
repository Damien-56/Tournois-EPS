export type StoreWriteOptions={guard?:()=>boolean;backup?:boolean};
export function createLocalStoreWriter(initial:string|null,port:{read:()=>string|null;commit:(expected:string|null,raw:string,options:StoreWriteOptions)=>Promise<boolean>}):{write:(raw:string,options?:StoreWriteOptions)=>Promise<void>;settle:()=>Promise<void>;isBlocked:()=>boolean;suspend:()=>void};
