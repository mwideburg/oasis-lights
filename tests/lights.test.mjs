// Run with: node --test tests/*.mjs   Uses a stand-in for Oasis: never signs in or touches a light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Demo, Oasis, SignedOut, change, levels, look, signIn } from '../docs/oasis.js';
import { unlock } from '../docs/vault.js';
import { fromHex, toHex } from '../docs/wheel.js';
import { makeVault, readEnv } from '../tools/build.mjs';

const LONG = 'Zq8-Vw3x_Lk5tRm2pYc7', LONG2 = 'Hn4+Gd9sBf6jXa1eUo0T';
const OASIS = { OASIS_EMAIL: 'me@example.com', OASIS_PASSWORD: 'oasis-secret' };

function fakeOasis(answers) {
    const calls = [];
    globalThis.fetch = async (url, { method, headers, body }) => {
        calls.push([method, new URL(url).pathname.replace('/dev/v1', ''), headers.Authorization, body && JSON.parse(body)]);
        const [status, data] = answers.shift();
        return new Response(JSON.stringify(data), { status });
    };
    return calls;
}

test('each app login unlocks the Oasis sign-in, and nothing else does', async () => {
    const vault = await makeVault({ APP_USER: 'Kirk', APP_PASSWORD: LONG, APP_USER_2: 'uhura', APP_PASSWORD_2: LONG2, ...OASIS });
    const want = { user: 'me@example.com', password: 'oasis-secret' };
    assert.deepEqual(await unlock(vault, 'kirk ', LONG), want);
    assert.deepEqual(await unlock(vault, 'uhura', LONG2), want);
    assert.equal(await unlock(vault, 'kirk', LONG2), null);
    assert.equal(await unlock(vault, 'kirk', LONG + 'x'), null);
    const published = JSON.stringify(vault);
    for (const secret of ['me@example.com', 'oasis-secret', 'irk', 'uhura', LONG]) assert(!published.includes(secret));
});

test('weak or incomplete logins are refused', async () => {
    assert.equal(await makeVault({}), null);
    for (const env of [{ APP_USER: 'a', APP_PASSWORD: 'short', ...OASIS }, { APP_USER: 'a', APP_PASSWORD: 'a'.repeat(30), ...OASIS }, { APP_USER: 'a', ...OASIS },
        { APP_USER: 'a', APP_PASSWORD: LONG }, { APP_USER: 'a', APP_PASSWORD: LONG, OASIS_EMAIL: 'x', OASIS_PASSWORD: LONG }]) await assert.rejects(makeVault(env));
});

test('reads .env', () => assert.deepEqual(readEnv('# note\nA=1=2\nB="x y"\nC=\n'), { A: '1=2', B: 'x y', C: '' }));

test('color levels match the ones that worked in oasis.py', () => {
    assert.deepEqual(levels('#ff0000', 100), { red: 1, green: 0, blue: 0, cold: 0, warm: 0 });
    assert.deepEqual(levels('#FF0080', 60), { red: 0.4416, green: 0, blue: 0.0824, cold: 0, warm: 0 });
});

test('a color wakes the light, brightness follows the color, white clears it', async () => {
    const home = new Demo(), colors = {};
    await change(home, ['demo2'], 'color', '#ff0000', colors, 0);
    assert.deepEqual(home.sent[0], ['demo2', { Power: true, Brightness: 50 }]);
    const red = home.sent[1][1]['Light Set'].red;
    await change(home, ['demo2'], 'brightness', 100, colors, 0);
    assert(home.sent.at(-1)[1]['Light Set'].red > red);
    await change(home, ['demo2'], 'white', 2000, colors, 0);
    assert.deepEqual([home.sent.at(-1), colors], [['demo2', { Power: true, CCT: 2000, Brightness: 100 }], {}]);
});

test('brightness holds while Oasis still reports old values', async () => {
    const home = new Demo(), colors = {}, stale = await home.lights();
    home.lights = async () => structuredClone(stale);
    const shown = async now => look(await home.lights(), colors, now)[1];
    const later = Date.now() + 60000;
    await change(home, ['demo1'], 'brightness', 25, colors, 0);
    assert.equal((await shown()).brightness, 25);
    assert.equal((await shown(later)).brightness, 60);
    await change(home, ['demo1'], 'color', '#00ff00', colors, 0);
    await change(home, ['demo1'], 'brightness', 80, colors, 0);
    assert.deepEqual(Object.keys(home.sent.at(-1)[1]), ['Power', 'Light Set']);
    assert.deepEqual([(await shown(later)).brightness, (await shown(later)).color], [80, '#00ff00']);
    const painted = home.sent.at(-1);
    await change(home, ['demo1'], 'power', false, colors, 0);
    await change(home, ['demo1'], 'power', true, colors, 0);
    assert.deepEqual(home.sent.at(-1), painted);
});

test('the wheel gives the right colors both ways', () => {
    assert.deepEqual([0, 60, 120, 180, 240, 300].map(h => toHex(h, 1)), ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff']);
    assert.equal(toHex(200, 0), '#ffffff');
    for (const hex of ['#ff0080', '#80ff40', '#ffc0a0']) assert.equal(toHex(fromHex(hex).hue, fromHex(hex).strength), hex);
});

test('one failing light does not stop the rest', async () => {
    const home = new Demo(), real = home.send;
    home.send = (l, v) => l.id === 'demo0' ? Promise.reject(new Error('no answer')) : real.call(home, l, v);
    const { errors } = await change(home, ['demo0', 'demo1'], 'power', true, {}, 0);
    assert.deepEqual([errors, home.sent], [['Bridge lamp: no answer'], [['demo1', { Power: true }]]]);
});

test('sends one light its setting, in the format that worked', async () => {
    const calls = fakeOasis([[200, [{ node_id: 'n', status: 'success' }]]]);
    await new Oasis({ tokens: ['t'] }, () => {}).send({ node: 'n', device: 'Light' }, { Power: true });
    assert.deepEqual(calls, [['PUT', '/user/nodes/params', 't', [{ node_id: 'n', payload: { Light: { Power: true } } }]]]);
    fakeOasis([[207, [{ status: 'failure', description: 'offline' }]]]);
    await assert.rejects(new Oasis({ tokens: ['t'] }, () => {}).send({ node: 'n', device: 'Light' }, {}), /offline/);
});

test('renews an expired sign-in once, else asks to sign in', async () => {
    let kept;
    const calls = fakeOasis([[401, {}], [200, { accesstoken: 'new' }], [200, { node_details: [{ id: 'n', config: { devices: [{ name: 'Light' }] }, params: { Light: { Name: 'Lamp', Power: true } } }] }]]);
    const lights = await new Oasis({ user: 'me', tokens: ['old'], refresh: 'r' }, s => { kept = s; }).lights();
    assert.equal(lights[0].name, 'Lamp');
    assert.deepEqual(calls[1][3], { user_name: 'me', refreshtoken: 'r' });
    assert.deepEqual(kept, { user: 'me', tokens: ['new'], refresh: 'r' });
    fakeOasis([[401, {}], [401, {}]]);
    await assert.rejects(new Oasis({ tokens: ['old'], refresh: 'r' }, () => {}).lights(), SignedOut);
    fakeOasis([[401, { description: 'bad password' }]]);
    await assert.rejects(signIn('a', 'b'), /bad password/);
});
