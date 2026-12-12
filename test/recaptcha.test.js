'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { createApp } = require('../server');
const { loadGateConfig } = require('../lib/recaptcha-gate');

const env = {
    RECAPTCHA_GATE: 'on',
    RECAPTCHA_PROJECT_ID: 'test-project',
    RECAPTCHA_SITE_KEY: 'public-test-key',
    RECAPTCHA_API_KEY: 'private-test-key',
    RECAPTCHA_GATE_SECRET: '01'.repeat(32),
    RECAPTCHA_HOSTNAMES: 'mccreeper.lol, www.mccreeper.lol',
};

async function run(t, options) {
    const server = createApp(options).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    return (path, init) => fetch('http://127.0.0.1:' + server.address().port + path,
        { redirect: 'manual', ...init });
}

function submit(request, fields) {
    return request('/verify', { method: 'POST', body: new URLSearchParams(fields) });
}

test('gate is opt-in; refuses incomplete configuration if enabled', () => {
    assert.equal(loadGateConfig({}), null);
    assert.throws(() => loadGateConfig({ RECAPTCHA_GATE: 'on' }), /Missing reCAPTCHA settings/);
    assert.throws(() => loadGateConfig({ ...env, RECAPTCHA_GATE_SECRET: 'short' }), /32-byte/);
});

test('existing pages still work when the gate is off', async t => {
    const request = await run(t, { gateConfig: null });
    assert.match(await (await request('/')).text(), /Creeper Club/);
    assert.equal((await request('/videos')).headers.get('location'), '/videos.html');
    assert.equal((await request('/download.html')).status, 200);
    assert.equal((await request('/server.js')).status, 404);
    assert.equal((await request('/lib/recaptcha-gate.js')).status, 404);
});

test('all on-site pages and assets require entry; shows a real checkbox form', async t => {
    const request = await run(t, { gateConfig: loadGateConfig(env) });
    for (const path of ['/', '/videos', '/videos.html', '/videos.js', '/videos.css', '/download.html']) {
        const response = await request(path);
        assert.equal(response.status, 303, path);
        assert.equal(response.headers.get('location'), '/verify?next=' + encodeURIComponent(path));
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    const page = await request('/verify?next=%2Fdownload.html');
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /recaptcha\/enterprise\.js/);
    assert.match(html, /value="\/download.html"/);
    assert.ok(!html.includes(env.RECAPTCHA_API_KEY));
});

test('passes good assessments, preserves the destination, and expires the signed cookie', async t => {
    let time = Date.now();
    const gateConfig = loadGateConfig(env);
    const request = await run(t, { gateConfig, now: () => time, fetchAssessment: async (url, opts) => {
        assert.equal(url.hostname, 'recaptchaenterprise.googleapis.com');
        assert.equal(url.searchParams.get('key'), env.RECAPTCHA_API_KEY);
        assert.deepEqual(JSON.parse(opts.body), { event: { token: 'test-response', siteKey: env.RECAPTCHA_SITE_KEY } });
        return Response.json({ tokenProperties: { valid: true, hostname: 'mccreeper.lol' } });
    } });
    const verified = await submit(request, { next: '/download.html?demo=1', 'g-recaptcha-response': 'test-response' });
    assert.equal(verified.status, 303);
    assert.equal(verified.headers.get('location'), '/download.html?demo=1');
    const setCookie = verified.headers.get('set-cookie');
    assert.match(setCookie, /^__Host-creeper-verified=/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=28800']) assert.ok(setCookie.includes(flag));
    const cookie = setCookie.split(';')[0];
    for (const path of ['/download.html?demo=1', '/videos.css', '/']) {
        const response = await request(path, { headers: { cookie } });
        assert.equal(response.status, 200, path);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    time += 8 * 60 * 60 * 1000;
    assert.equal((await request('/', { headers: { cookie } })).status, 303);
});

test('rejects missing or invalid assessments, other hostnames, and service failures', async t => {
    let calls = 0;
    const request = await run(t, {
        gateConfig: loadGateConfig(env),
        fetchAssessment: async (_url, opts) => {
            calls++;
            const token = JSON.parse(opts.body).event.token;
            if (token === 'unavailable') throw new Error('unavailable');
            return Response.json({ tokenProperties: {
                valid: token !== 'invalid', hostname: token === 'different-host' ? 'example.com' : 'mccreeper.lol',
            } });
        },
    });
    const missing = await submit(request, { next: '/' });
    assert.equal(missing.status, 400);
    assert.equal(calls, 0);
    for (const [token, status] of [['invalid', 403], ['different-host', 403], ['unavailable', 503]]) {
        const response = await submit(request, { 'g-recaptcha-response': token });
        assert.equal(response.status, status);
        assert.equal(response.headers.has('set-cookie'), false);
    }
    const response = await submit(request, { next: 'https://example.com/', 'g-recaptcha-response': 'valid' });
    assert.equal(response.headers.get('location'), '/');
});
