export declare const EPS_INTEROP_SCHEMA: "eps.interop-envelope";
export declare const EPS_INTEROP_VERSION: 1;
export declare const APPLICATION_IDS: readonly ["eps-suite-relay", "tableau-de-bord-eps", "gestion-sns", "course-orientation", "crossscan", "tournois-sport-collectif", "tournois-sport-individuel", "intervalle-eps", "tennis-de-table-eps", "acrosport-eps"];
export declare const RESOURCE_NAMES: readonly ["student-class-roster", "sns-roster", "sns-session", "eps-context", "attendance", "cross-event", "cross-result", "orientation-course", "orientation-result", "individual-tournament", "individual-result", "team-tournament", "team-result", "interval-session", "interval-participation", "acro-catalog", "acro-session", "acro-evaluation", "student-sheet", "class-sheet"];
export type ApplicationId = (typeof APPLICATION_IDS)[number];
export type ResourceName = (typeof RESOURCE_NAMES)[number];
export type EnvelopeType = "data" | "event" | "request" | "response";
export type EnvelopeAction = "export" | "upsert" | "delete" | "get" | "import" | "open";
export interface InteropEnvelope<T = unknown> {
    schema: typeof EPS_INTEROP_SCHEMA;
    version: typeof EPS_INTEROP_VERSION;
    /** Canonical event identity. */
    eventId: string;
    /** Legacy alias accepted at the boundary. */
    id?: string;
    type: EnvelopeType;
    source: {
        app: string;
        version: string;
    };
    sourceApp: string;
    target?: {
        app: string;
    };
    resource: ResourceName;
    action: EnvelopeAction;
    entityId: string;
    revision: number;
    baseRevision?: number;
    schemaVersion: string;
    createdAt: string;
    correlationId?: string;
    migration?: {
        from: string;
        appliedAt: string;
        steps: string[];
    };
    payload: T;
}
export interface ValidationResult<T = unknown> {
    ok: boolean;
    value?: InteropEnvelope<T>;
    errors: string[];
    warnings: string[];
}
export type JournalStatus = "applied" | "duplicate" | "stale" | "gap" | "conflict";
export interface JournalResult<T = unknown> {
    status: JournalStatus;
    applied: boolean;
    envelope: InteropEnvelope<T>;
    reason?: string;
}
