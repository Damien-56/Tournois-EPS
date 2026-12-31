// EPS transport v2. Identical portable module for both pilot applications.
// The adapter supplies authenticated HTTP status separately from the parsed body.
function requireValid(ok, message = 'Réponse EPS v2 invalide.') {
  if (!ok) throw Error(message);
}
const positive = n => Number.isSafeInteger(n) && n > 0;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const copy = value => JSON.parse(JSON.stringify(value));
function canonical(x) {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (x && typeof x === 'object') return '{' + Object.keys(x).sort()
    .map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}';
  return JSON.stringify(x);
}
async function hash(value) {
  const bytes = new TextEncoder().encode(canonical(value));
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), x => x.toString(16).padStart(2, '0')).join('');
}
export function semantic(e) {
  const p = copy(e.payload);
  if (e.resource === 'student-class-roster') {
    for (const [k,id] of [['classes','classId'],['students','studentId']]) {
      if (Array.isArray(p[k]) && p[k].every(v => v && typeof v[id] === 'string') &&
          new Set(p[k].map(v => v[id])).size === p[k].length)
        p[k].sort((a,b) => a[id] === b[id] ? 0 : a[id] < b[id] ? -1 : 1);
    }
  }
  return hash([e.source.app,e.resource,e.action,e.entityId,e.target ?? null,e.revision,e.baseRevision ?? null,p]);
}
export async function confirmed(items, appId, {status,body}) {
  requireValid([200,201,409].includes(status) && body?.transportVersion === 2 && body.status === status &&
    Array.isArray(body.results) && body.results.length === items.length && items.length > 0,
    'Dépôt non confirmé. File conservée.');
  const accepted = new Set();
  for (const [index,e] of items.entries()) {
    const r = body.results[index];
    requireValid(r?.index === index && e.sourceApp === appId && e.source?.app === appId &&
      positive(e.revision) && r.revision === e.revision &&
      ['eventId','sourceApp','entityId','resource'].every(k => typeof e[k] === 'string' && e[k] && e[k] === r[k]) &&
      r.operation === await semantic(e) && r.approval === await hash(e));
    if (['stored','duplicate'].includes(r.status)) {
      requireValid(positive(r.sequence) && !('decision' in r));
      accepted.add(index);
    } else {
      requireValid(['review','quarantine','conflict','invalid','retry'].includes(r.status) && !('sequence' in r));
    }
  }
  const expected = accepted.size < items.length ? 409 : body.results.some(r => r.status === 'stored') ? 201 : 200;
  requireValid(status === expected);
  return accepted;
}

export function validatePage({status,body:p}, appId, subscription, after) {
  requireValid(status === 200 && p?.status === status && p.transportVersion === 2 &&
    p.appId === appId && digest(subscription) && p.subscription === subscription && p.after === after &&
    Array.isArray(p.entries) && Number.isSafeInteger(after) && after >= 0 &&
    Number.isSafeInteger(p.examinedThrough) && p.examinedThrough >= after &&
    p.examinedThrough - after <= 500, 'Page ou abonnement incompatible. Rapprochement requis.');
  let cursor = after;
  for (const item of p.entries) {
    if (item?.type === 'delivery') {
      requireValid(item.sequence === cursor + 1 && positive(item.sequence) && item.envelope &&
        !('from' in item) && !('to' in item));
      cursor = item.sequence;
    } else {
      requireValid(item?.type === 'skip' && item.from === cursor + 1 && positive(item.to) &&
        item.to >= item.from && ['quarantine','not-destined'].includes(item.reason) &&
        Object.keys(item).every(k => ['type','from','to','reason'].includes(k)));
      cursor = item.to;
    }
  }
  requireValid(cursor === p.examinedThrough, 'Couverture incomplète.');
  return p.entries;
}

export function openLabSession(appId, mode, direction, port=localStorage) {
  // No server URL, registration or network fallback. Only the synthetic origin has an adapter.
  const adapter = location.origin === 'https://eps-lab.invalid' && window.epsLabV2;
  requireValid(adapter && window.confirm(direction + ' (simulation locale uniquement) ?'), 'Relais fermé ou action annulée.');
  const session = adapter.open(appId, mode);
  const subscription = session?.subscription;
  const deadline = Date.now() + 60000;
  function guard() {
    requireValid(session && session.appId === appId && session.mode === mode && session.active === true &&
      adapter === window.epsLabV2 && subscription === session.subscription && Date.now() < deadline,
      'Autorisation absente ou expirée.');
  }
  guard();
  return {
    async send(state, commit) {
      guard();
      requireValid(mode === 'write');
      const prior = JSON.stringify(state);
      const items = copy(state.manualRelay.queue);
      const response = await session.deposit(copy(items));
      const accepted = await confirmed(items, appId, response);
      guard();
      if (accepted.size) {
        const next = copy(state);
        next.manualRelay.queue = items.filter((_, i) => !accepted.has(i));
        await commit(next, prior);
      }
      requireValid(accepted.size === items.length,
        'Dépôts confirmés : ' + accepted.size + '. En attente : ' + (items.length - accepted.size) + '.');
    },
    async receive(key, resources, validate, apply) {
      guard();
      requireValid(mode === 'read' && digest(subscription));
      const checkpoint = key + ':v2';
      let raw = await port.getItem(checkpoint);
      const saved = raw === null ? null : JSON.parse(raw);
      const legacy = await port.getItem(key) ?? '0';
      const after = saved ? saved.cursor : Number(legacy);
      requireValid(Number.isSafeInteger(after) && after >= 0 && (raw === null ?
        String(after) === legacy && session.starts?.[key] === after :
        saved?.appId === appId && saved.subscription === subscription && saved.channel === key),
        'Abonnement ou point de départ à rapprocher.');
      const response = await session.page({appId, subscription, after});
      const entries = validatePage(response, appId, subscription, after);
      async function persist(cursor) {
        guard();
        requireValid(await port.getItem(checkpoint) === raw, 'Curseur modifié. Rechargez la page.');
        const next = JSON.stringify({appId, subscription, channel:key, cursor});
        await port.setItem(checkpoint,next);
        raw = next;
      }
      guard();
      if (raw === null) await persist(after);
      let cursor = after;
      for (const record of entries) {
        guard();
        const end = record.type === 'skip' ? record.to : record.sequence;
        for (let n = cursor + 1; n <= end; n++) {
          requireValid(await port.getItem(key + ':quarantine:' + n) === null, 'Quarantaine locale à résoudre.');
        }
        if (record.type === 'delivery') {
          const e = record.envelope;
          if (!validate(e)) {
            await port.setItem(key + ':quarantine:' + end, JSON.stringify(record));
            throw Error('Enveloppe ' + end + ' en quarantaine. Réception suspendue.');
          }
          if (e.sourceApp !== appId && resources.includes(e.resource)) {
            if (e.resource === 'attendance' && e.payload.revision === undefined)
              await apply({...e, payload:{...e.payload, revision:e.revision}});
            else await apply(e);
          }
        }
        await persist(end);
        cursor = end;
      }
      return cursor;
    }
  };
}
