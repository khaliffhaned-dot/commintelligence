/// <reference types="vite/client" />
// Content Credentials (C2PA) check, run in the browser on the ORIGINAL file the person chose. The image never leaves the device for
// this step. The library (@contentauth/c2pa-web, MIT) and its WebAssembly file are only downloaded when an image is checked.
//
// What "valid" means here: the credential's signature is intact and the file has not been changed since it was signed. It does NOT
// mean the signer is trusted or that the picture is true: a credential only says who signed it and what they declared.
// A missing credential proves nothing: screenshots, re-shares and most social platforms strip it.

const AI_SOURCE = /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia/i;
const TIMEOUT_MS = 25000;

export interface CredentialResult {
    status: 'none' | 'valid' | 'invalid' | 'error';
    issuer: string | null;       // who signed it
    generator: string | null;    // the tool that wrote it (claim generator)
    aiGenerated: boolean;        // the signed actions declare generative AI as the source
    problems: string[];          // validation failures, short codes from the library
}

const empty = (status: CredentialResult['status']): CredentialResult => ({ status, issuer: null, generator: null, aiGenerated: false, problems: [] });

async function run(file: File): Promise<CredentialResult> {
    const { createC2pa, Reader } = await import('@contentauth/c2pa-web');
    const wasmSrc = (await import('@contentauth/c2pa-web/resources/c2pa.wasm?url')).default;
    const c2pa = await createC2pa({ wasmSrc });
    let reader: any = null;
    try {
        try { reader = await Reader.fromBlob(c2pa, file.type, file); } catch { return empty('none'); } // the library throws when there is no manifest
        const store: any = reader ? await reader.manifestStore() : null;
        const active = store && store.active_manifest && store.manifests ? store.manifests[store.active_manifest] : null;
        if (!active) return empty('none');

        const problems: string[] = (store.validation_status || []).filter((s: any) => s && s.code && !/\.(validated|trusted|untrusted)$/.test(s.code)).map((s: any) => String(s.code)).slice(0, 5);
        const failed = problems.length > 0 || String(store.validation_state || '').toLowerCase() === 'invalid';
        const actions: any[] = (active.assertions || []).filter((a: any) => /^c2pa\.actions/.test(a.label || '')).flatMap((a: any) => (a.data && a.data.actions) || []);
        const aiGenerated = actions.some((a) => AI_SOURCE.test(String(a.digitalSourceType || ''))) || AI_SOURCE.test(JSON.stringify(active.assertions || []).slice(0, 20000));
        return {
            status: failed ? 'invalid' : 'valid',
            issuer: (active.signature_info && active.signature_info.issuer) || null,
            generator: active.claim_generator_info && active.claim_generator_info[0] ? String(active.claim_generator_info[0].name || '') || null : (active.claim_generator ? String(active.claim_generator) : null),
            aiGenerated, problems,
        };
    } finally {
        try { await reader?.free(); } catch { /* already released */ }
    }
}

/** Never throws and never hangs: a failure to load or read just means "could not be checked here". */
export async function verifyCredentials(file: File): Promise<CredentialResult> {
    try {
        return await Promise.race([run(file), new Promise<CredentialResult>((resolve) => setTimeout(() => resolve(empty('error')), TIMEOUT_MS))]);
    } catch (e) {
        console.error('content credentials check failed', e);
        return empty('error');
    }
}
