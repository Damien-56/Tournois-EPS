// Keep the full persisted document as the compare witness. All mutations in a
// new app page use this same Web Locks key before publishing their revision.
export function createLocalStoreWriter(initial,port){
 let witness=initial, blocked=false, queue=Promise.resolve();
 const lost=()=>Error('Stockage modifié ou enregistrement non confirmé. Téléchargez votre sauvegarde avant de recharger.');
 function write(raw,{guard,backup=false}={}){
  const job=queue.then(async()=>{
   if(blocked)throw lost();
   if(guard&&!guard())throw Error('Aperçu périmé. Aucun enregistrement.');
   try{
    if(await port.commit(witness,raw,{guard,backup})!==true)throw lost();
    if(port.read()!==raw)throw lost();
    witness=raw;
   }catch(error){blocked=true;throw error}
  });
  queue=job.catch(()=>{});
  return job;
 }
 return {write,settle:()=>queue,isBlocked:()=>blocked,suspend:()=>{blocked=true}};
}
