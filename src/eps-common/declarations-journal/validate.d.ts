import { type EnvelopeAction, type ValidationResult } from "./types.ts";
/**
 * Converts the current v1 envelope and the older Tournois/Intervalle shape to the
 * canonical fields without touching application storage.
 */
export declare function normalizeLegacyEnvelope(input: unknown): ValidationResult;
export declare function validateEnvelope<T = unknown>(input: unknown): ValidationResult<T>;
export declare function isCanonicalAction(action: EnvelopeAction): boolean;
