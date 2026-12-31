import type { InteropEnvelope } from "./types.ts";
export declare const TT_PROFILE = "eps.table-tennis-meeting.v1";
export declare const TT_CAPABILITY: string;
export declare const TT_EDITORS: string[];
export declare const TT_RESOURCES: string[];
export declare function object(value: unknown): value is Record<string, unknown>;
export declare function tagged(payload: unknown): boolean;
export declare function profileErrors(e: Record<string, unknown>): string[];
/** Editors overlay known fields onto a complete shared snapshot. Collections use stable ID keys. */
export declare function overlay(previous: Record<string, unknown>, changes: Record<string, unknown>): Record<string, unknown>;
/** Refuse lossy replacements of objects by scalars, including nested extension data. */
export declare function retainsFields(previous: unknown, next: unknown): boolean;
export declare function profileEnvelope(e: InteropEnvelope): boolean;
