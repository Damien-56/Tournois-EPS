import type { InteropEnvelope } from "./types.ts";
export declare const EPS_PACKAGE_SCHEMA: "eps.interop-package";
export declare const EPS_PACKAGE_VERSION: 1;
export declare const EPS_ENCRYPTED_PACKAGE_SCHEMA: "eps.interop-encrypted-package";
export interface ExchangePackage {
    schema: typeof EPS_PACKAGE_SCHEMA;
    version: typeof EPS_PACKAGE_VERSION;
    packageId: string;
    createdAt: string;
    source: {
        app: string;
        version: string;
    };
    envelopes: InteropEnvelope[];
    fingerprint: string;
}
export interface EncryptedExchangePackage {
    schema: typeof EPS_ENCRYPTED_PACKAGE_SCHEMA;
    version: typeof EPS_PACKAGE_VERSION;
    packageId: string;
    createdAt: string;
    algorithm: "AES-GCM";
    kdf: "PBKDF2-SHA-256";
    iterations: number;
    salt: string;
    iv: string;
    ciphertext: string;
}
export interface ExchangeParseResult<T = ExchangePackage> {
    ok: boolean;
    value?: T;
    errors: string[];
    warnings: string[];
}
/** Creates an explicit, self-verifying file package for offline exchange. */
export declare function createExchangePackage(envelopes: InteropEnvelope[], source: {
    app: string;
    version: string;
}, packageId?: string): Promise<ExchangePackage>;
/** Serializes an already-created package without altering its fingerprint. */
export declare function serializeExchangePackage(value: ExchangePackage, pretty?: boolean): string;
/** Validates a plain JSON package, including every contained envelope and its fingerprint. */
export declare function parseExchangePackage(json: string): Promise<ExchangeParseResult>;
/** Encrypts a package for transfer through email, USB, AirDrop or a shared folder. */
export declare function encryptExchangePackage(packageValue: ExchangePackage, passphrase: string): Promise<EncryptedExchangePackage>;
/** Decrypts and validates an encrypted offline package. */
export declare function decryptExchangePackage(json: string, passphrase: string): Promise<ExchangeParseResult>;
export interface LocalWifiInvite {
    schema: "eps.local-wifi-invite";
    version: 1;
    peerId: string;
    displayName: string;
    host: string;
    port: number;
    pairingCode: string;
    createdAt: string;
    expiresAt: string;
}
/** Creates a short-lived pairing invitation for a trusted local Wi-Fi network. */
export declare function createLocalWifiInvite(options: {
    peerId: string;
    displayName: string;
    host: string;
    port: number;
    ttlMs?: number;
    pairingCode?: string;
}): LocalWifiInvite;
export declare function validateLocalWifiInvite(invite: LocalWifiInvite, pairingCode: string, now?: Date): string[];
export declare function localWifiRelayUrl(invite: LocalWifiInvite): string;
export interface LocalWifiExchangeClientOptions {
    invite: LocalWifiInvite;
    pairingCode: string;
    fetcher?: typeof fetch;
}
export interface LocalWifiExchangeResult {
    packageId: string;
    accepted: number;
    duplicates: number;
}
/** Sends a verified package to an explicitly paired relay on the local network. */
export declare class LocalWifiExchangeClient {
    private readonly options;
    constructor(options: LocalWifiExchangeClientOptions);
    send(packageValue: ExchangePackage): Promise<LocalWifiExchangeResult>;
}
