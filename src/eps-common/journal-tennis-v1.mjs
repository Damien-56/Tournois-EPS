var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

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
function overlay(previous, changes) {
  return Object.fromEntries([.../* @__PURE__ */ new Set([...Object.keys(previous), ...Object.keys(changes)])].map((key) => {
    const old = previous[key], next = changes[key];
    if (!Object.hasOwn(changes, key)) return [key, structuredClone(old)];
    return [key, object(old) && object(next) ? overlay(old, next) : structuredClone(next)];
  }));
}
function retainsFields(previous, next) {
  if (!object(previous)) return true;
  return object(next) && Object.keys(previous).every((k) => Object.hasOwn(next, k) && retainsFields(previous[k], next[k]));
}
function profileEnvelope(e) {
  return tagged(e.payload);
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

// D:/DevData/EPS-Audit-CI-20261222/relais-contrat-v2-labo/src/interop/journal.ts
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, v]) => v !== void 0).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function sameOperation(left, right) {
  return stable(left) === stable(right);
}
function entityKey(envelope) {
  return `${envelope.resource}:${envelope.entityId}`;
}
function eventKey(envelope) {
  return `${envelope.source.app}:${envelope.eventId}`;
}
var EventJournal = class {
  constructor() {
    __publicField(this, "events", /* @__PURE__ */ new Map());
    __publicField(this, "current", /* @__PURE__ */ new Map());
    __publicField(this, "statuses", /* @__PURE__ */ new Map());
    __publicField(this, "pendingBranches", /* @__PURE__ */ new Map());
  }
  appendMeeting(envelope) {
    const validation = validateEnvelope(envelope);
    if (!validation.ok) throw new Error(validation.errors.join("; "));
    const key = eventKey(envelope);
    const entity = entityKey(envelope);
    const head = this.current.get(entity);
    const p = envelope.payload;
    const previous = head?.payload;
    const finish = (status, reason) => ({
      envelope,
      status,
      applied: status === "applied",
      reason
    });
    const recorded = this.events.get(key);
    if (recorded) {
      if (stable(recorded) !== stable(envelope)) return finish("conflict", "operation ID reused");
      const prior = this.statuses.get(key);
      return prior.applied ? finish("duplicate") : finish(prior.status, prior.reason);
    }
    const branches = this.pendingBranches.get(entity) ?? /* @__PURE__ */ new Set();
    const remember = (result) => {
      this.events.set(key, structuredClone(envelope));
      this.statuses.set(key, structuredClone(result));
      return result;
    };
    const conflict = (reason) => {
      branches.add(envelope.eventId);
      this.pendingBranches.set(entity, branches);
      return remember(finish("conflict", reason));
    };
    if (head && !profileEnvelope(head)) return finish("conflict", "legacy ID requires explicit mapping");
    if (head?.action === "delete") return remember(finish("stale", "terminal tombstone"));
    if (Number(envelope.baseRevision) > (head?.revision ?? 0)) return finish("gap", "fetch missing operations and retry");
    if (envelope.baseRevision && ![...this.events.values()].some((parent) => entityKey(parent) === entity && parent.eventId === p.parentOperation && parent.revision === envelope.baseRevision))
      return finish("gap", "fetch parent operation before processing its branch");
    if (head && (head.eventId !== p.parentOperation || envelope.baseRevision !== head.revision))
      return conflict("concurrent branch");
    const resolves = p.resolves ?? [];
    if (resolves.length !== branches.size || resolves.some((op) => !branches.has(op)))
      return finish("conflict", "explicit resolution of every pending branch required");
    if (!head && envelope.action === "delete") return finish("conflict", "missing creation");
    if (previous) {
      for (const field of ["creator", "eventId", "activityId", "format", "resultId", "studentId"]) {
        if (previous[field] !== p[field]) return finish("conflict", "identity or origin changed: " + field);
      }
      const { resolves: ignored, ...state } = previous;
      if (!retainsFields(state, p)) return finish("conflict", "incomplete snapshot");
      if (object(previous.results) && object(p.results)) {
        for (const [id2, row] of Object.entries(previous.results)) {
          const next = p.results[id2];
          if (object(row) && object(next) && row.studentId !== next.studentId)
            return finish("conflict", "result changed student");
        }
      }
    }
    if (envelope.resource === "individual-result") {
      const meeting = this.getCurrent("individual-tournament", String(p.eventId));
      if (!meeting || meeting.revision < Number(p.meetingRevision)) return finish("gap", "meeting revision missing");
      const snapshot = this.events.get(String(p.meetingOperationSource) + ":" + String(p.meetingOperation));
      const origin = snapshot?.payload;
      if (!snapshot || snapshot.resource !== "individual-tournament" || snapshot.entityId !== p.eventId || snapshot.revision !== p.meetingRevision || !this.statuses.get(eventKey(snapshot))?.applied || !object(origin) || !object(origin.results)) return finish("conflict", "unknown meeting contribution");
      if (previous && Number(p.meetingRevision) <= Number(previous.meetingRevision))
        return finish("conflict", "projection cannot regress or repeat a contribution");
      const row = origin.results[String(p.resultId)];
      if (!object(row) || ["studentId", "score", "rank", "matchCount"].some((k) => row[k] !== p[k]) || p.status !== origin.status || p.format !== origin.format || p.coverage !== origin.coverage)
        return finish("conflict", "result differs from meeting contribution");
    }
    branches.clear();
    this.current.set(entity, structuredClone(envelope));
    return remember(finish("applied"));
  }
  append(envelope) {
    const key = eventKey(envelope);
    if (profileEnvelope(envelope)) return this.appendMeeting(envelope);
    if (envelope.source.app === "tennis-de-table-eps" || envelope.sourceApp === "tennis-de-table-eps")
      throw new Error("Missing registered meeting profile");
    const currentProfile = this.current.get(entityKey(envelope));
    if (currentProfile && profileEnvelope(currentProfile))
      return { status: "conflict", applied: false, envelope, reason: "shared entity requires its versioned profile" };
    const existingEvent = this.events.get(key);
    if (existingEvent) {
      const result2 = { status: "duplicate", applied: false, envelope, reason: "event already seen" };
      this.statuses.set(key, result2);
      return result2;
    }
    this.events.set(key, envelope);
    const current = this.current.get(entityKey(envelope));
    if (!current) {
      this.current.set(entityKey(envelope), envelope);
      const result2 = { status: "applied", applied: true, envelope };
      this.statuses.set(key, result2);
      return result2;
    }
    if (envelope.revision < current.revision) {
      const result2 = { status: "stale", applied: false, envelope, reason: "revision is older than current state" };
      this.statuses.set(key, result2);
      return result2;
    }
    if (envelope.revision === current.revision) {
      const samePayload = stable(envelope.payload) === stable(current.payload);
      const result2 = {
        status: samePayload ? "duplicate" : "conflict",
        applied: false,
        envelope,
        reason: samePayload ? "same revision and same payload" : "same revision with different payload"
      };
      this.statuses.set(key, result2);
      return result2;
    }
    if (envelope.baseRevision !== void 0 && envelope.baseRevision !== current.revision) {
      const result2 = { status: "conflict", applied: false, envelope, reason: "baseRevision does not match current revision" };
      this.statuses.set(key, result2);
      return result2;
    }
    this.current.set(entityKey(envelope), envelope);
    const status = envelope.revision > current.revision + 1 ? "gap" : "applied";
    const result = { status, applied: true, envelope, reason: status === "gap" ? "missing intermediate revision" : void 0 };
    this.statuses.set(key, result);
    return result;
  }
  getCurrent(resource, entityId) {
    const current = this.current.get(resource + ":" + entityId);
    if (current && profileEnvelope(current)) {
      if (resource === "individual-result" && object(current.payload)) {
        const parent = this.current.get("individual-tournament:" + current.payload.eventId);
        if (!parent || parent.action === "delete" || parent.eventId !== current.payload.meetingOperation)
          return void 0;
      }
      return structuredClone(current);
    }
    return current;
  }
  getStatus(sourceApp, eventId) {
    const result = this.statuses.get(sourceApp + ":" + eventId);
    return result && profileEnvelope(result.envelope) ? structuredClone(result) : result;
  }
  size() {
    return this.events.size;
  }
};
export {
  EventJournal,
  TT_CAPABILITY,
  TT_PROFILE,
  overlay,
  profileEnvelope,
  retainsFields,
  sameOperation,
  validateEnvelope
};
