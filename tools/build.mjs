// Copies the page to site/ and, when an app login is set, adds the locked Oasis sign-in (vault.json).
// Values come from GitHub Secrets in the workflow, or from .env on your computer. They are never printed.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lock } from '../docs/vault.js';

export function readEnv(source) {
    const env = {};
    for (const line of source.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/);
        if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
    return env;
}

export async function makeVault(env) {
    const logins = ['', '_2'].map(n => [env['APP_USER' + n] || '', env['APP_PASSWORD' + n] || '']).filter(l => l.some(Boolean));
    if (!logins.length) return null;
    if (!env.OASIS_EMAIL || !env.OASIS_PASSWORD) throw new Error('OASIS_EMAIL and OASIS_PASSWORD are needed too.');
    for (const [user, password] of logins) {
        if (!user || !password) throw new Error('Each app login needs both a name and a password.');
        if (password.length < 20 || new Set(password).size < 10) throw new Error('App passwords must be random and at least 20 characters. Make one with: openssl rand -base64 24');
        if (password === env.OASIS_PASSWORD) throw new Error('Choose an app password that is different from the Oasis one.');
    }
    return Promise.all(logins.map(([u, p]) => lock(u, p, { user: env.OASIS_EMAIL, password: env.OASIS_PASSWORD })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const at = p => fileURLToPath(new URL('../' + p, import.meta.url));
    try {
        const env = process.env.GITHUB_ACTIONS ? process.env : existsSync(at('.env')) ? readEnv(readFileSync(at('.env'), 'utf8')) : {};
        const vault = await makeVault(env);
        rmSync(at('site'), { recursive: true, force: true });
        cpSync(at('docs'), at('site'), { recursive: true });
        if (vault) writeFileSync(at('site/vault.json'), JSON.stringify(vault));
        console.log(vault ? `Built site/ with ${vault.length} app login(s).` : 'Built site/. No app login set, so the page asks for the Oasis sign-in.');
    } catch (e) {
        console.error(e.message);
        process.exit(1);
    }
}
