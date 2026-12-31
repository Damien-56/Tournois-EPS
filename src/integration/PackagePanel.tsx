import {useEffect,useRef} from 'react'
import {exportJSON} from './decisions.js'
import {mountMeetings} from '../eps-common/package-panel.mjs'

export function PackagePanel({format,open,local}:{format?:string;local?:()=>unknown[]|undefined;open?:(file:File)=>Promise<void>}) {
 const ref=useRef<HTMLDivElement>(null), callback=useRef(open)
 const saved=useRef(local)
 saved.current=local
 callback.current=open
 useEffect(()=>{
   if(ref.current)return mountMeetings(ref.current,{
     app:'tournois-sport-individuel',save:exportJSON,format,
     local:local?()=>saved.current?.():undefined,
     open:open?async file=>{await callback.current?.(file)}:undefined
   })
 },[format,!!open,!!local])
 if(location.origin!=='https://eps-lab.invalid')return null
 return <details><summary>Paquet de rencontres {format}</summary><div ref={ref}/></details>
}
