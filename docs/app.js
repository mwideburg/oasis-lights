import { Demo, Oasis, SignedOut, change, look, signIn } from './oasis.js';
import { unlock } from './vault.js';
import { makePresets } from './presets.js';
import { makeWheel } from './wheel.js';

const $ = id => document.getElementById(id);
const DEMO = new URLSearchParams(location.search).has('demo');
const PREFIX = DEMO ? 'lights-demo-' : 'lights-';

// Kept in this browser only.
const load = (key, otherwise) => JSON.parse(localStorage.getItem(PREFIX + key)) ?? otherwise;
const keep = (key, value) => localStorage.setItem(PREFIX + key, JSON.stringify(value));

let home = null, lights = [], groups = load('groups', []), colors = load('colors', {}), chosen = new Set(), jobs = [], working = false, held = false;

function say(text, bad) {
    $('message').textContent = text;
    $('message').className = bad ? 'bad' : '';
}

const connect = session => { home = new Oasis(session, s => keep('session', s)); };

function showLogin() {
    home = null;
    localStorage.removeItem(PREFIX + 'session');
    lights = []; chosen.clear();
    $('bridge').hidden = true;
    $('login').hidden = false;
    jobs = [];
}

// One request at a time, so quick changes can't arrive out of order. A change made meanwhile waits its turn,
// and a newer one with the same `key` takes the place of the one still waiting.
async function run(text, work, key) {
    if (key) jobs = jobs.filter(j => j.key !== key);
    jobs.push({ text, work, key });
    if (working) return;
    working = true;
    document.body.classList.add('busy');
    while (jobs.length) {
        const job = jobs.shift();
        say(job.text);
        try {
            const { lights: found, errors = [] } = await job.work();
            lights = found;
            say(errors.join(' · '), errors.length > 0);
        } catch (e) {
            if (e instanceof SignedOut) showLogin();
            say(e.message, true);
        }
        if (home) draw(!jobs.length);
    }
    working = false;
    document.body.classList.remove('busy');
}

const set = (ids, action, value) => run('Sending…', async () => {
    const result = await change(home, ids, action, value, colors);
    keep('colors', colors);
    return result;
}, action + ids);

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
}

function status(l) {
    if (!l.online) return 'Offline';
    if (!l.power) return 'Off';
    return `${l.brightness}% · ${l.color || (l.cct ? l.cct + ' K' : 'on')}`;
}

/** `sync` also moves the sliders and wheel to what the first chosen light is set to. */
function draw(sync = true) {
    $('login').hidden = true;
    $('bridge').hidden = false;
    const known = new Set(lights.map(l => l.id));
    chosen = new Set([...chosen].filter(id => known.has(id)));

    $('lights').replaceChildren(...lights.map(l => {
        const lit = l.power && l.online;
        const box = el('div', 'item' + (lit ? '' : ' item--off'));
        const pick = el('button', 'item__pick', l.name);
        pick.setAttribute('aria-pressed', chosen.has(l.id));
        const info = el('small', '', status(l));
        if (lit && l.color) {
            const dot = el('span', 'dot');
            dot.style.background = l.color;
            info.prepend(dot);
        }
        pick.append(info);
        pick.onclick = () => { chosen.has(l.id) ? chosen.delete(l.id) : chosen.add(l.id); draw(); };
        const power = el('button', 'item__side', lit ? 'On' : 'Off');
        power.setAttribute('aria-label', `Turn ${l.name} ${lit ? 'off' : 'on'}`);
        power.onclick = () => set([l.id], 'power', !lit);
        box.append(pick, power);
        return box;
    }));
    if (!lights.length) $('lights').append(el('p', 'empty', 'No lights found'));

    const all = { name: 'All lights', lights: [...known] };
    $('groups').replaceChildren(...[all, ...groups].map(g => {
        const ids = g.lights.filter(id => known.has(id));
        const on = ids.length > 0 && ids.length === chosen.size && ids.every(id => chosen.has(id));
        const box = el('div', 'item item--group');
        const pick = el('button', 'item__pick', g.name);
        pick.append(el('small', '', `${ids.length} light${ids.length === 1 ? '' : 's'}`));
        pick.setAttribute('aria-pressed', on);
        pick.onclick = () => { chosen = new Set(on ? [] : ids); draw(); };
        box.append(pick);
        if (g !== all) {
            const del = el('button', 'item__side item__side--delete', '✕');
            del.setAttribute('aria-label', `Delete group ${g.name}`);
            del.onclick = () => confirm(`Delete the group "${g.name}"? The lights stay as they are.`)
                && saveGroups(groups.filter(x => x !== g));
            box.append(del);
        } else {
            pick.style.borderRadius = '28px';
        }
        return box;
    }));

    const picked = lights.filter(l => chosen.has(l.id));
    $('controls').disabled = !picked.length;
    $('target').textContent = !picked.length ? 'Choose a light' : picked.length === 1 ? picked[0].name : `${picked.length} lights`;
    $('wheel').setAttribute('aria-disabled', !picked.length);
    if (picked.length && sync && !held && !wheel.busy()) {
        $('brightness').value = picked[0].brightness || 50;
        $('white').value = picked[0].cct || 2700;
        wheel.set(picked[0].color);
        tint(picked[0].color);
        labels();
    }
}

// The brightness slider runs from black to the chosen color.
const tint = color => $('brightness').style.setProperty('--tint', color || '#ffe0b8');

function labels() {
    $('brightness-out').textContent = $('brightness').value + '%';
    $('white-out').textContent = $('white').value + ' K';
}

function saveGroups(next) {
    groups = next;
    keep('groups', groups);
    draw();
}

const refresh = () => run('Scanning…', async () => ({ lights: look(await home.lights(), colors) }));

// With vault.json the login is the one you chose. Without it, the login is your Oasis account.
async function getVault() {
    const res = await fetch('vault.json', { cache: 'no-store' }).catch(() => null);
    if (res?.status === 404) return null;
    if (!res?.ok) throw new Error("Couldn't load the login. Check the connection and try again.");
    return res.json();
}

$('login').onsubmit = e => {
    e.preventDefault();
    run('Checking…', async () => {
        const vault = await getVault();
        let user = $('user').value.trim(), password = $('password').value;
        if (vault) {
            const found = await unlock(vault, user, password);
            if (!found) throw new Error('Wrong name or password.');
            ({ user, password } = found);
        }
        const session = await signIn(user, password);
        keep('session', session);
        connect(session);
        $('password').value = '';
        return { lights: look(await home.lights(), colors) };
    });
};
$('logout').onclick = () => { showLogin(); say(''); };
$('refresh').onclick = refresh;
document.querySelectorAll('[data-power]').forEach(b => { b.onclick = () => set([...chosen], 'power', b.dataset.power === 'on'); });
// The sliders and the wheel send once, when let go.
for (const id of ['brightness', 'white']) {
    $(id).oninput = () => { held = true; labels(); };
    $(id).onchange = () => { held = false; set([...chosen], id, Number($(id).value)); };
}
addEventListener('pointerup', () => { held = false; });
addEventListener('pointercancel', () => { held = false; });
const wheel = makeWheel($('wheel'), { moving: tint, chosen: hex => set([...chosen], 'color', hex) });
makePresets({
    builtIn: $('presets'), own: $('own-presets'), form: $('preset-form'), input: $('preset-name'), key: PREFIX + 'presets', say,
    use(p) {
        set([...chosen], p.color ? 'color' : 'white', p.color || p.white);
        if (p.level) set([...chosen], 'brightness', p.level);
    },
    current() {
        const l = lights.find(l => chosen.has(l.id) && l.power && l.online);
        return l && { ...(l.color ? { color: l.color } : { white: l.cct || 2700 }), level: l.brightness || 50 };
    },
});
$('group-form').onsubmit = e => {
    e.preventDefault();
    if (!chosen.size) return say('Choose the lights for this group first.', true);
    const name = $('group-name').value.trim();
    if (!name) return;
    $('group-name').value = '';
    saveGroups([...groups.filter(g => g.name.toLowerCase() !== name.toLowerCase()), { name, lights: [...chosen] }]);
    say('');
};

if (DEMO) home = new Demo();
else if (load('session')) connect(load('session'));
if (home) refresh(); else showLogin();
getVault().then(v => { if (!v) $('login-hint').hidden = false; }, () => {});
