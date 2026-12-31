import {EventJournal, TT_PROFILE, sameOperation, validateEnvelope} from './journal-tennis-v1.mjs'
import {EPS_PACKAGE_SCHEMA, decryptExchangePackage, parseExchangePackage, createExchangePackage, encryptExchangePackage} from './paquet-eps-v1.mjs'

export function lab() {
  if (globalThis.location?.origin !== 'https://eps-lab.invalid') throw Error('Recette fictive uniquement')
}
export const MAX_BYTES = 8 * 1024 * 1024
export const MAX_OPERATIONS = 1000
const editors = ['tournois-sport-individuel','tennis-de-table-eps']
const identifier = s => typeof s==='string' && !!s && s.trim()===s && !/[\x00-\x1f\x7f]/.test(s)
function iso(s) {
  if(typeof s!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) || !Number.isFinite(Date.parse(s)))return false
  return new Date(s.slice(0,10)).toISOString().slice(0,10)===s.slice(0,10)
}
function decodedLength(s) {
  if(typeof s!=='string' || s.length%4) return -1
  try {
    const bytes=atob(s)
    return btoa(bytes)===s ? bytes.length : -1
  } catch {return -1}
}
export function tennisOnly(operations) {
  if(!operations.length || operations.length>MAX_OPERATIONS)throw Error('Sélection de 1 à 1 000 opérations requise')
  for(const e of operations){
    if(e?.payload?.profile!==TT_PROFILE || e.target!==undefined ||
       !['individual-tournament','individual-result'].includes(e.resource) ||
       !editors.includes(e.sourceApp) || e.source?.app!==e.sourceApp || !identifier(e.source.version) ||
       !identifier(e.eventId) || !identifier(e.entityId) || !iso(e.createdAt) ||
       (e.id!==undefined && e.id!==e.eventId) || !Number.isSafeInteger(e.revision) ||
       e.revision<1 || e.baseRevision!==e.revision-1 || !validateEnvelope(e).ok)
      throw Error('Opération incompatible avec le profil Tennis')
  }
  return operations
}

export async function readFileText(text,password='') {
  lab()
  if(typeof text!=='string' || text.length>MAX_BYTES || new Blob([text]).size>MAX_BYTES)
    throw Error('Fichier limité à 8 Mio')
  const raw=JSON.parse(text)
  const encrypted=raw?.schema==='eps.interop-encrypted-package'
  if(!encrypted && raw?.schema!==EPS_PACKAGE_SCHEMA)
    return tennisOnly(Array.isArray(raw)?raw:[raw])

  if(raw.version!==1 || !identifier(raw.packageId) || !iso(raw.createdAt) ||
     Object.keys(raw).length!==(encrypted?10:7))throw Error('Métadonnées du paquet EPS invalides')
  if(encrypted){
    // Reject unsupported parameters and oversized inputs before deriving a key.
    if(raw.algorithm!=='AES-GCM' || raw.kdf!=='PBKDF2-SHA-256' || raw.iterations!==310000 ||
       decodedLength(raw.salt)!==16 || decodedLength(raw.iv)!==12 || decodedLength(raw.ciphertext)<16)
      throw Error('Paramètres de chiffrement EPS invalides')
    if(typeof password!=='string' || !password)throw Error('Saisissez le mot de passe puis choisissez le fichier')
  }else if(!Array.isArray(raw.envelopes) || raw.envelopes.length>MAX_OPERATIONS)
    throw Error('Liste invalide ou supérieure à 1 000 opérations')
  const result=encrypted?await decryptExchangePackage(text,password):await parseExchangePackage(text)
  const pkg=result.value
  if(!result.ok || !pkg || pkg.packageId!==raw.packageId || pkg.createdAt!==raw.createdAt ||
     !identifier(pkg.source.version) || !['eps-suite-android',...editors].includes(pkg.source.app))
    throw Error('Paquet EPS invalide, empreinte ou mot de passe incorrect')
  return tennisOnly(pkg.envelopes)
}

// Keep operation order for concurrent corrections. Only reconsider gaps after a parent arrives.
export function planBatch(history, input) {
  lab()
  if (!input.length) throw Error('Paquet vide')
  const journal = new EventJournal(), known = new Map(), pending = new Map(), additions = []
  function visit(e, incoming) {
    if (e?.payload?.profile !== TT_PROFILE || !validateEnvelope(e).ok)
      throw Error('Opération incompatible avec le profil Tennis')
    const prior = known.get(e.eventId)
    if (prior && !sameOperation(prior,e)) throw Error('Identifiant réutilisé avec un contenu différent')
    if (incoming && prior && !pending.has(e.eventId)) return 'duplicate'
    const {status} = journal.append(e)
    known.set(e.eventId,e)
    if (status === 'gap') pending.set(e.eventId,e)
    else pending.delete(e.eventId)
    if (incoming && (!prior || status !== 'gap')) additions.push(e)
    return status
  }
  history.forEach(e=>visit(e,false))
  const statuses = input.map(e=>visit(e,true))
  let size
  do {
    size = pending.size
    for (const e of [...pending.values()]) visit(e,true)
  } while (pending.size < size)
  return {additions,statuses,pending:pending.size}
}

export async function makePackage(envelopes,app,password="") {
  lab()
  if(!editors.includes(app))throw Error('Producteur Tennis inconnu')
  tennisOnly(envelopes)
  const packet = await createExchangePackage(envelopes,{app,version:'recette-fictive'})
  const output=password?await encryptExchangePackage(packet,password):packet;
  if (new Blob([JSON.stringify(output)]).size > MAX_BYTES) throw Error('Sélection trop volumineuse')
  return output
}
