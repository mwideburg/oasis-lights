// Talks to the Oasis cloud straight from the browser. Unofficial.
// It writes only Power, Brightness, CCT (white) and Light Set (color). Don't add Light Mode: it can override the color.
const API = 'https://0sb7eb48mj.execute-api.us-east-1.amazonaws.com/dev/v1';
const GAINS = [1, 0.72, 0.85];   // green and blue LEDs look brighter than red, so turn them down

export class SignedOut extends Error {}

async function http(method, path, body, token) {
    let res;
    try {
        res = await fetch(API + path, {
            method,
            headers: { ...(token && { Authorization: token }), ...(body && { 'Content-Type': 'application/json' }) },
            body: body && JSON.stringify(body),
            signal: AbortSignal.timeout(20000),
        });
    } catch {
        throw new Error("Couldn't reach Oasis. Check the internet connection.");
    }
    return { status: res.status, data: await res.json().catch(() => ({})) };
}

function toSession(user, data, refresh) {
    const tokens = [data.accesstoken, data.idtoken].filter(Boolean);
    return tokens.length ? { user, tokens, refresh: data.refreshtoken || refresh } : null;
}

export async function signIn(user, password) {
    const { status, data } = await http('POST', '/login2', { user_name: user, password });
    const session = status < 400 && toSession(user, data);
    if (!session) throw new SignedOut(`Oasis sign-in failed: ${data.description || 'HTTP ' + status}`);
    return session;
}

/** Screen colors aren't linear and LED levels are, so convert before dimming. */
export function levels(hex, brightness) {
    const dim = Math.max(0.02, (brightness / 100) ** 1.6);
    const [red, green, blue] = GAINS.map((gain, i) =>
        Number(((parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255) ** 2.2 * gain * dim).toFixed(4)));
    return { red, green, blue, cold: 0, warm: 0 };
}

export class Oasis {
    /** `keep` is told about every new session, so it can be remembered. */
    constructor(session, keep) {
        this.session = session;
        this.keep = keep;
    }

    async call(method, path, body) {
        for (let fresh = false; ; fresh = true) {
            for (const token of this.session.tokens) {
                const { status, data } = await http(method, path, body, token);
                if (status === 401 || status === 403) continue;
                if (status >= 400) throw new Error(`Oasis said no: ${data.description || 'HTTP ' + status}`);
                return data;
            }
            const next = !fresh && this.session.refresh && await this.refresh();
            if (!next) throw new SignedOut('Please sign in again.');
            this.session = next;
            this.keep(next);
        }
    }

    async refresh() {
        const { user, refresh } = this.session;
        const { status, data } = await http('POST', '/login2', { user_name: user, refreshtoken: refresh });
        if (status >= 500) throw new Error('Oasis is having trouble. Try again in a minute.');
        return status < 400 ? toSession(user, data, refresh) : null;
    }

    async lights() {
        const out = [];
        for (let start = ''; ;) {
            const page = await this.call('GET', '/user/nodes?node_details=true' + (start && '&start_id=' + encodeURIComponent(start)));
            for (const n of page.node_details || []) {
                for (const d of n.config?.devices || []) {
                    const p = n.params?.[d.name] || {};
                    const node = n.id || n.node_id;
                    out.push({
                        id: `${node}/${d.name}`, node, device: d.name, name: String(p.Name || d.name),
                        online: n.status?.connectivity?.connected !== false, power: p.Power === true, brightness: p.Brightness || 0, cct: p.CCT,
                    });
                }
            }
            if (!page.next_id || page.next_id === start) return out.sort((a, b) => a.name.localeCompare(b.name));
            start = page.next_id;
        }
    }

    async send(light, values) {
        const reply = await this.call('PUT', '/user/nodes/params', [{ node_id: light.node, payload: { [light.device]: values } }]);
        const bad = [reply].flat().find(r => r.status && r.status !== 'success');
        if (bad) throw new Error(bad.description || 'Oasis refused the change');
    }
}

/** Pretend lights, for trying the page without touching real ones. */
export class Demo {
    sent = [];
    list = ['Bridge lamp', 'Ready room lamp', 'Engineering bulb', 'Cargo bay bulb'].map((name, i) =>
        ({ id: `demo${i}`, name, online: i !== 3, power: i === 0, brightness: i < 2 ? 60 : 0, cct: 2700 }));
    async lights() { return structuredClone(this.list); }
    async send(light, values) {
        this.sent.push([light.id, values]);
        apply(this.list.find(l => l.id === light.id), values);
    }
}

function apply(light, v) {
    if ('Power' in v) light.power = v.Power;
    if ('Brightness' in v) light.brightness = v.Brightness;
    if ('CCT' in v) light.cct = v.CCT;
}

/**
 * Oasis can report an old value for a while, and doesn't report a custom color or its level at all.
 * So a light shows what was last sent: for a color as long as it's in use, for the rest until Oasis has caught up.
 * `colors` holds the sent colors as { hex, level }.
 */
const CATCH_UP = 20000;
const recent = new Map();

export function look(lights, colors, now = Date.now()) {
    for (const l of lights) {
        const r = recent.get(l.id);
        if (r && r.until > now) apply(l, r.values);
        const c = colors[l.id];
        l.color = c?.hex;
        if (c) l.brightness = c.level;
    }
    return lights;
}

export async function change(home, ids, action, value, colors, settle = 2000) {
    const lights = look(await home.lights(), colors);
    const errors = [];
    const send = async (l, values) => {
        try {
            await home.send(l, values);
        } catch (e) {
            if (e instanceof SignedOut) throw e;
            errors.push(`${l.name}: ${e.message}`);
            return false;
        }
        apply(l, values);
        const { 'Light Set': _, ...plain } = values;
        const old = recent.get(l.id);
        recent.set(l.id, { values: { ...(old?.until > Date.now() && old.values), ...plain }, until: Date.now() + CATCH_UP });
        return true;
    };
    const paint = async (l, hex, level) => {
        if (await send(l, { Power: true, 'Light Set': levels(hex, level) })) colors[l.id] = { hex, level };
    };
    let chosen = lights.filter(l => ids.includes(l.id));
    if (action === 'white' || action === 'color') {   // an off or fully dimmed light may not show it, so turn it on first
        const asleep = chosen.filter(l => !l.power || !l.brightness);
        for (const l of asleep) {
            l.brightness ||= 50;
            if (!await send(l, { Power: true, Brightness: l.brightness })) chosen = chosen.filter(x => x !== l);
        }
        if (asleep.length) await new Promise(r => setTimeout(r, settle));
    }
    for (const l of chosen) {
        const c = colors[l.id];
        if (action === 'color') await paint(l, value, l.brightness);
        else if (action === 'white') {
            // The level belonged to the color, so carry it over to white.
            if (await send(l, { Power: true, CCT: value, ...(c && { Brightness: c.level }) })) delete colors[l.id];
        }
        // In color mode the color carries the brightness. Sending Brightness as well could switch the light to white.
        else if (action === 'brightness') await (c ? paint(l, c.hex, value) : send(l, { Power: true, Brightness: value }));
        else if (value && c) await paint(l, c.hex, c.level);
        else await send(l, { Power: value });
    }
    return { lights: look(lights, colors), errors };
}
