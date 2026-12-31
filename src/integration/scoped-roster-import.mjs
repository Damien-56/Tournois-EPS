import {createExchangePackage,parseExchangePackage,decryptExchangePackage} from '../eps-common/paquet-eps-v1.mjs';
import {validateScopedPpRoster} from './scoped-pp-roster-guard.mjs';
import {stageScopedTournamentRoster} from './scoped-pp-tournament-stage.mjs';
import {individualRosterAdapter} from './scoped-pp-tournament-adapters.mjs';
const APP='tournois-sport-individuel',MAX=8*1024*1024;
function size(s){if(typeof s!=='string')throw Error('Encodage manquant.');const bytes=atob(s);if(btoa(bytes)!==s)throw Error('Base64 non canonique.');return bytes.length}
export async function readScopedRosterFile(file,password){
 if(file.size>MAX)throw Error('Fichier limité à 8 Mio.');
 const raw=await file.text(),outer=JSON.parse(raw),encrypted=outer?.schema==='eps.interop-encrypted-package';
 if(!encrypted&&outer?.schema!=='eps.interop-package')throw Error('Paquet EPS v1 attendu.');
 if(outer.version!==1||!outer.packageId||!Number.isFinite(Date.parse(outer.createdAt)))throw Error('Métadonnées invalides.');
 if(encrypted&&(!password||outer.algorithm!=='AES-GCM'||outer.kdf!=='PBKDF2-SHA-256'||outer.iterations!==310000||size(outer.salt)!==16||size(outer.iv)!==12||size(outer.ciphertext)<16))throw Error('Mot de passe ou chiffrement invalide.');
 const {ok,value}=encrypted?await decryptExchangePackage(raw,password):await parseExchangePackage(raw);
 if(!ok||value.packageId!==outer.packageId||value.createdAt!==outer.createdAt||!value.envelopes.length||value.envelopes.length>1000)throw Error('Paquet ou mot de passe invalide.');
 for(const e of value.envelopes)validateScopedPpRoster(e,APP);
 return value.envelopes;
}
export function reviewScopedRoster(store,envelopes,merge,decisions=[]){
 const initial={state:store};
 if(Object.hasOwn(store,'epsScopedRosterJournalV1'))initial.journal=store.epsScopedRosterJournalV1;
 const result=stageScopedTournamentRoster(initial,envelopes,individualRosterAdapter(merge),decisions);
 return {candidate:{...result.candidate.state,epsScopedRosterJournalV1:result.candidate.journal},counts:result.counts};
}
