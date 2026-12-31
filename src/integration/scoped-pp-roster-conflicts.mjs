// Revisions are scoped to a class selection, not globally ordered. A later
// revision of scope A cannot prove that it is newer than scope B. Never use
// createdAt (an untrusted device clock) to resolve this ambiguity.
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const key=(kind,id)=>JSON.stringify([kind,id]);
export function scopedRosterDecision(owners,kind,id,envelope,current,incoming,decisions=[]){
  if(!record(owners)||!Array.isArray(decisions))throw Error('Correspondances effectifs invalides.');
  const k=key(kind,id), prior=owners[k];
  if(prior!==undefined&&(!record(prior)||typeof prior.scope!=='string'||typeof prior.operation!=='string'||typeof prior.value!=='string'))throw Error('Provenance effectifs illisible.');
  const currentValue=current===null?null:JSON.stringify(current), incomingValue=JSON.stringify(incoming);
  const witness={kind,id,operation:envelope.eventId,priorScope:prior?.scope??null,priorOperation:prior?.operation??null,current:currentValue,incoming:incomingValue};
  const changed=currentValue!==null&&currentValue!==incomingValue;
  // Also catch local edits made outside this import journal.
  const requiresChoice=changed&&(!prior||prior.scope!==envelope.entityId||prior.value!==currentValue);
  if(requiresChoice){
    const choices=decisions.filter(x=>record(x)&&JSON.stringify(x.witness)===JSON.stringify(witness));
    if(choices.length!==1||!['keep','accept'].includes(choices[0].choice)){
      const error=Error('Effectif ambigu : une confirmation explicite est requise pour '+kind+'.');
      error.rosterConflict=witness;throw error;
    }
    if(choices[0].choice==='keep')return false;
  }
  // An equal overlapping snapshot must not steal ownership from the scope
  // that actually established the current value.
  if(!prior||changed||currentValue===null)
    owners[k]={scope:envelope.entityId,operation:envelope.eventId,value:incomingValue};
  return true;
}
