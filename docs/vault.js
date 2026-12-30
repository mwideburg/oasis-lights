// The login you choose. The Oasis sign-in is published only in locked form, and the name plus password is the key.
// Anyone can download the locked form and guess offline, so the password has to be long and random.
const ROUNDS = 1_000_000;
const text = new TextEncoder();
const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function keyFor(user, password, salt, use) {
    const base = await crypto.subtle.importKey('raw', text.encode(user.trim().toLowerCase() + '\n' + password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}

export async function lock(user, password, secret) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFor(user, password, salt, 'encrypt');
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text.encode(JSON.stringify(secret).padEnd(512)));
    return { salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
}

/** Returns the Oasis sign-in, or null when the name or password is wrong. */
export async function unlock(entries, user, password) {
    for (const e of entries) {
        const key = await keyFor(user, password, fromB64(e.salt), 'decrypt');
        try {
            return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.iv) }, key, fromB64(e.data))));
        } catch { /* not this one */ }
    }
    return null;
}
