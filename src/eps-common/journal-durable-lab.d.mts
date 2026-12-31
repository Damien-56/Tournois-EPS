import type { InteropEnvelope, JournalResult } from './journal-tennis-v1.mjs';
export interface LabOutcome {
  status: JournalResult["status"] | "rejected";
  reason?: string;
  collision?: boolean;
}
export interface LabJournalView {
  generation: number;
  projection: InteropEnvelope[];
  outcomes: LabOutcome[];
  businessApplied: false;
}
export interface LabJournalCommit extends LabJournalView {
  journalCommitted: true;
}
export interface TestJournal {
  append(envelopes: unknown[]): Promise<LabJournalCommit>;
  prepareRelay(app:string,operations:InteropEnvelope[]):Promise<number>;
  relayBatch(app:string,ids:string[]):{manualRelay:{queue:InteropEnvelope[]}};
  confirmRelay(app:string,before:{manualRelay:{queue:InteropEnvelope[]}},after:{manualRelay:{queue:InteropEnvelope[]}}):Promise<void>;
  transportPort(app:string):{getItem(key:string):Promise<string|null>;setItem(key:string,value:string):Promise<void>};
  retryGap(index: number): Promise<LabJournalCommit>;
  inspect(): LabJournalView;
  exportJSON(): string;
  close(): void;
}
export function openTestJournal(scope: string): Promise<TestJournal>;