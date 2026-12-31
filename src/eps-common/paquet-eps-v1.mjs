// D:/DevData/EPS-Audit-CI-20261222/relais-contrat-v2-labo/src/interop/table-tennis.ts
var TT_PROFILE = "eps.table-tennis-meeting.v1";
var TT_CAPABILITY = "recipe:" + TT_PROFILE;
var TT_EDITORS = ["tennis-de-table-eps", "tournois-sport-individuel"];
var TT_RESOURCES = ["individual-tournament", "individual-result"];
function object(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function tagged(payload) {
  return object(payload) && typeof payload.profile === "string" && payload.profile.startsWith("eps.table-tennis-meeting.");
}
var id = (v) => typeof v === "string" && !!v.trim();
var natural = (v) => Number.isSafeInteger(v) && Number(v) >= 0;
function profileErrors(e) {
  const p = e.payload;
  if (!tagged(p) || !object(p)) {
    if (e.sourceApp === TT_EDITORS[0] || object(e.source) && e.source.app === TT_EDITORS[0])
      return ["tennis-de-table-eps requires the registered meeting profile"];
    return [];
  }
  const errors = [];
  if (p.profile !== TT_PROFILE || p.activityId !== "tennis-de-table" || e.schemaVersion !== "2.0" || !TT_RESOURCES.includes(String(e.resource))) errors.push("unsupported table tennis profile");
  if (!object(e.source) || e.source.app !== e.sourceApp || !TT_EDITORS.includes(String(e.sourceApp)) || e.target !== void 0 || e.type !== "event") errors.push("invalid shared operation source, type or target");
  if (!natural(e.baseRevision) || !Number.isSafeInteger(e.revision) || e.revision !== Number(e.baseRevision) + 1 || (e.baseRevision === 0 ? p.parentOperation !== null : !id(p.parentOperation))) errors.push("invalid parent revision or operation");
  if (!id(p.authorId) || !TT_EDITORS.includes(String(p.creator)) || e.revision === 1 && e.sourceApp !== p.creator || !id(p.eventId) || e.eventId === p.eventId || e.eventId === e.entityId) errors.push("invalid provenance or identity");
  if (!["atp", "poules", "montante-descendante"].includes(String(p.format)) || !["draft", "closed", "deleted"].includes(String(p.status)) || e.action !== (p.status === "deleted" ? "delete" : "upsert")) errors.push("invalid format, lifecycle or action");
  if (!["summary", "partial", "detailed"].includes(String(p.coverage))) errors.push("invalid detail coverage");
  if (p.resolves !== void 0 && (!Array.isArray(p.resolves) || !p.resolves.every(id) || new Set(p.resolves).size !== p.resolves.length)) errors.push("invalid resolution references");
  for (const field of ["atp", "pools", "phases", "tables", "rotations"]) {
    if (field in p && !object(p[field])) errors.push("invalid sport details: " + field);
  }
  if (!object(p.context) || !Object.values(p.context).every(id)) errors.push("invalid context identifiers");
  if (e.resource === "individual-tournament") {
    if (e.entityId !== p.eventId || !object(p.rules) || !object(p.players) || !object(p.matches) || !object(p.results)) return [...errors, "invalid tournament state"];
    for (const [key, player] of Object.entries(p.players)) {
      if (!id(key) || !object(player)) errors.push("invalid player");
    }
    for (const [key, match] of Object.entries(p.matches)) {
      if (!id(key) || !object(match) || !Array.isArray(match.studentIds) || match.studentIds.length !== 2 || new Set(match.studentIds).size !== 2 || !match.studentIds.every((s) => id(s) && Object.hasOwn(p.players, s))) errors.push("invalid match participants");
    }
    if (p.coverage === "summary" && Object.keys(p.matches).length) errors.push("summary contains matches");
    for (const [key, result] of Object.entries(p.results)) {
      if (!id(key) || !object(result) || !id(result.studentId) || !Object.hasOwn(p.players, String(result.studentId)) || !validMeasures(result)) errors.push("invalid result");
    }
  } else if (p.resultId !== e.entityId || !id(p.resultId) || !id(p.studentId) || !id(p.meetingOperation) || !TT_EDITORS.includes(String(p.meetingOperationSource)) || !natural(p.meetingRevision) || p.meetingRevision === 0 || !validMeasures(p)) errors.push("invalid result projection");
  return errors;
}
function validMeasures(row) {
  return (row.score === void 0 || Number.isFinite(row.score)) && (row.rank === void 0 || natural(row.rank) && Number(row.rank) > 0) && (row.matchCount === void 0 || natural(row.matchCount));
}

// D:/DevData/EPS-Audit-CI-20261222/relais-contrat-v2-labo/src/interop/types.ts
var EPS_INTEROP_SCHEMA = "eps.interop-envelope";
var EPS_INTEROP_VERSION = 1;
var APPLICATION_IDS = [
  "eps-suite-relay",
  "tableau-de-bord-eps",
  "gestion-sns",
  "course-orientation",
  "crossscan",
  "tournois-sport-collectif",
  "tournois-sport-individuel",
  "intervalle-eps",
  "tennis-de-table-eps",
  "acrosport-eps"
];
var RESOURCE_NAMES = [
  "student-class-roster",
  "sns-roster",
  "sns-session",
  "eps-context",
  "attendance",
  "cross-event",
  "cross-result",
  "orientation-course",
  "orientation-result",
  "individual-tournament",
  "individual-result",
  "team-tournament",
  "team-result",
  "interval-session",
  "interval-participation",
  "acro-catalog",
  "acro-session",
  "acro-evaluation",
  "student-sheet",
  "class-sheet"
];

// D:/DevData/EPS-Audit-CI-20261222/relais-contrat-v2-labo/src/interop/validate.ts
var ENVELOPE_TYPES = /* @__PURE__ */ new Set(["data", "event", "request", "response"]);
var ENVELOPE_ACTIONS = /* @__PURE__ */ new Set(["export", "upsert", "delete", "get", "import", "open"]);
var RESOURCE_SET = new Set(RESOURCE_NAMES);
var APPLICATION_SET = new Set(APPLICATION_IDS);
function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function isIsoDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
function validateEnvelope(input) {
  const errors = [];
  const warnings = [];
  if (!isRecord(input)) return { ok: false, errors: ["envelope must be an object"], warnings };
  if (input.schema !== EPS_INTEROP_SCHEMA) errors.push("schema must be eps.interop-envelope");
  if (input.version !== EPS_INTEROP_VERSION) errors.push("unsupported major envelope version");
  if (typeof input.eventId !== "string" || !input.eventId) errors.push("eventId is required");
  if (typeof input.id === "string" && input.id !== input.eventId) errors.push("id must equal eventId when present");
  if (typeof input.type !== "string" || !ENVELOPE_TYPES.has(input.type)) errors.push("invalid type");
  if (!isRecord(input.source) || typeof input.source.app !== "string" || typeof input.source.version !== "string") {
    errors.push("source.app and source.version are required");
  } else if (!APPLICATION_SET.has(input.source.app)) {
    warnings.push(`unknown application id: ${input.source.app}`);
  }
  if (typeof input.sourceApp !== "string" || !input.sourceApp) errors.push("sourceApp is required");
  if (typeof input.resource !== "string" || !RESOURCE_SET.has(input.resource)) errors.push("unknown resource");
  if (typeof input.action !== "string" || !ENVELOPE_ACTIONS.has(input.action)) errors.push("invalid action");
  if (typeof input.entityId !== "string" || !input.entityId) errors.push("entityId is required");
  if (!Number.isInteger(input.revision) || Number(input.revision) < 1) errors.push("revision must be a positive integer");
  if (input.baseRevision !== void 0 && (!Number.isInteger(input.baseRevision) || Number(input.baseRevision) < 0)) errors.push("baseRevision must be a non-negative integer");
  if (typeof input.schemaVersion !== "string" || !/^\d+(?:\.\d+){0,2}$/.test(input.schemaVersion)) errors.push("invalid schemaVersion");
  if (!isIsoDate(input.createdAt)) errors.push("createdAt must be an ISO date");
  if (!("payload" in input)) errors.push("payload is required");
  if (input.action === "get" || input.action === "import" || input.action === "open") {
    warnings.push(`${input.action} is a legacy boundary action; new publishers should emit export, upsert or delete`);
  }
  errors.push(...profileErrors(input));
  if (errors.length) return { ok: false, errors, warnings };
  return { ok: true, value: input, errors, warnings };
}

// D:/DevData/EPS-Audit-CI-20261222/relais-contrat-v2-labo/src/interop/transports.ts
var EPS_PACKAGE_SCHEMA = "eps.interop-package";
var EPS_PACKAGE_VERSION = 1;
var EPS_ENCRYPTED_PACKAGE_SCHEMA = "eps.interop-encrypted-package";
function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
function jsonBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value));
}
async function sha256(value) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", jsonBytes(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function packageWithoutFingerprint(input) {
  return input;
}
function newId(prefix) {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}
function validateEnvelopes(envelopes) {
  if (!Array.isArray(envelopes) || envelopes.length === 0) return ["envelopes must be a non-empty array"];
  const errors = [];
  const keys = /* @__PURE__ */ new Set();
  envelopes.forEach((candidate, index) => {
    const validation = validateEnvelope(candidate);
    if (!validation.ok) errors.push(`envelopes[${index}]: ${validation.errors.join("; ")}`);
    const envelope = candidate;
    if (envelope.source?.app && envelope.eventId && typeof envelope.revision === "number") {
      const key = `${envelope.source.app}:${envelope.eventId}:${envelope.revision}`;
      if (keys.has(key)) errors.push(`envelopes[${index}]: duplicate ${key}`);
      keys.add(key);
    }
  });
  return errors;
}
async function createExchangePackage(envelopes, source, packageId = newId("eps-package")) {
  const errors = validateEnvelopes(envelopes);
  if (errors.length) throw new Error(`Cannot create exchange package: ${errors.join("; ")}`);
  const base = packageWithoutFingerprint({
    schema: EPS_PACKAGE_SCHEMA,
    version: EPS_PACKAGE_VERSION,
    packageId,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    source,
    envelopes: structuredClone(envelopes)
  });
  return { ...base, fingerprint: await sha256(base) };
}
function serializeExchangePackage(value, pretty = true) {
  return JSON.stringify(value, null, pretty ? 2 : 0);
}
async function parseExchangePackage(json) {
  let value;
  try {
    value = JSON.parse(json);
  } catch (error) {
    return { ok: false, errors: [`invalid JSON: ${error instanceof Error ? error.message : "parse failed"}`], warnings: [] };
  }
  if (!value || typeof value !== "object") return { ok: false, errors: ["exchange package must be an object"], warnings: [] };
  const candidate = value;
  const errors = [
    candidate.schema !== EPS_PACKAGE_SCHEMA ? `schema must be ${EPS_PACKAGE_SCHEMA}` : "",
    candidate.version !== EPS_PACKAGE_VERSION ? "unsupported exchange package version" : "",
    typeof candidate.packageId !== "string" || !candidate.packageId ? "packageId is required" : "",
    typeof candidate.createdAt !== "string" ? "createdAt is required" : "",
    !candidate.source || typeof candidate.source.app !== "string" ? "source.app is required" : "",
    !candidate.source || typeof candidate.source.version !== "string" ? "source.version is required" : "",
    typeof candidate.fingerprint !== "string" ? "fingerprint is required" : "",
    ...validateEnvelopes(candidate.envelopes)
  ].filter(Boolean);
  if (errors.length) return { ok: false, errors, warnings: [] };
  const base = {
    schema: candidate.schema,
    version: candidate.version,
    packageId: candidate.packageId,
    createdAt: candidate.createdAt,
    source: candidate.source,
    envelopes: candidate.envelopes
  };
  if (await sha256(base) !== candidate.fingerprint) {
    return { ok: false, errors: ["exchange package fingerprint mismatch"], warnings: [] };
  }
  return { ok: true, value: { ...base, fingerprint: candidate.fingerprint }, errors: [], warnings: [] };
}
async function deriveKey(passphrase, salt, iterations) {
  const material = await globalThis.crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return globalThis.crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function encryptExchangePackage(packageValue, passphrase) {
  if (!passphrase) throw new Error("passphrase is required");
  const iterations = 31e4;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const ciphertext = await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, jsonBytes(packageValue));
  return {
    schema: EPS_ENCRYPTED_PACKAGE_SCHEMA,
    version: EPS_PACKAGE_VERSION,
    packageId: packageValue.packageId,
    createdAt: packageValue.createdAt,
    algorithm: "AES-GCM",
    kdf: "PBKDF2-SHA-256",
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext))
  };
}
async function decryptExchangePackage(json, passphrase) {
  let wrapper;
  try {
    wrapper = JSON.parse(json);
  } catch (error) {
    return { ok: false, errors: [`invalid JSON: ${error instanceof Error ? error.message : "parse failed"}`], warnings: [] };
  }
  if (wrapper.schema !== EPS_ENCRYPTED_PACKAGE_SCHEMA || wrapper.version !== EPS_PACKAGE_VERSION) {
    return { ok: false, errors: ["unsupported encrypted exchange package"], warnings: [] };
  }
  try {
    const key = await deriveKey(passphrase, base64ToBytes(wrapper.salt), wrapper.iterations);
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(wrapper.iv) },
      key,
      base64ToBytes(wrapper.ciphertext)
    );
    return parseExchangePackage(new TextDecoder().decode(plain));
  } catch {
    return { ok: false, errors: ["unable to decrypt exchange package: wrong passphrase or corrupted file"], warnings: [] };
  }
}
export {
  EPS_PACKAGE_SCHEMA,
  EPS_PACKAGE_VERSION,
  createExchangePackage,
  decryptExchangePackage,
  encryptExchangePackage,
  parseExchangePackage,
  serializeExchangePackage
};
