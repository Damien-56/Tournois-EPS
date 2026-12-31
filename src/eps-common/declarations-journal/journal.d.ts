import type { InteropEnvelope, JournalResult } from "./types.ts";
export declare function sameOperation(left: InteropEnvelope, right: InteropEnvelope): boolean;
/** In-memory core. A browser adapter can persist the same records in IndexedDB. */
export declare class EventJournal {
    private readonly events;
    private readonly current;
    private readonly statuses;
    private readonly pendingBranches;
    private appendMeeting;
    append<T>(envelope: InteropEnvelope<T>): JournalResult<T>;
    getCurrent(resource: InteropEnvelope["resource"], entityId: string): InteropEnvelope | undefined;
    getStatus(sourceApp: string, eventId: string): JournalResult | undefined;
    size(): number;
}
