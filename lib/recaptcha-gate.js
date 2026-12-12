'use strict';

const express = require('express');
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

const CHECK = '/verify';
const COOKIE = '__Host-creeper-verified';
const LIFETIME_MS = 8 * 60 * 60 * 1000;

function loadGateConfig(env = process.env) {
    if (env.RECAPTCHA_GATE !== 'on') return null;

    const names = ['RECAPTCHA_PROJECT_ID', 'RECAPTCHA_SITE_KEY', 'RECAPTCHA_API_KEY',
        'RECAPTCHA_GATE_SECRET', 'RECAPTCHA_HOSTNAMES'];
    const missing = names.filter(name => !env[name]?.trim());
    if (missing.length) throw new Error('Missing reCAPTCHA settings: ' + missing.join(', '));

    const secret = env.RECAPTCHA_GATE_SECRET.trim();
    if (!/^[a-f0-9]{64}$/i.test(secret)) {
        throw new Error('RECAPTCHA_GATE_SECRET must be a 32-byte random value encoded as 64 hex characters.');
    }

    const hostnames = new Set(env.RECAPTCHA_HOSTNAMES.toLowerCase().split(',')
        .map(value => value.trim()).filter(Boolean));
    if (!hostnames.size || [...hostnames].some(value => !/^[a-z0-9.-]+$/.test(value))) {
        throw new Error('RECAPTCHA_HOSTNAMES must contain bare hostnames, such as mccreeper.lol.');
    }

    const endpoint = new URL('https://recaptchaenterprise.googleapis.com/v1/projects/' +
        encodeURIComponent(env.RECAPTCHA_PROJECT_ID.trim()) + '/assessments');
    endpoint.searchParams.set('key', env.RECAPTCHA_API_KEY.trim());

    return { siteKey: env.RECAPTCHA_SITE_KEY.trim(), secret: Buffer.from(secret, 'hex'),
        hostnames, endpoint };
}

function createGate(config, { fetchAssessment = globalThis.fetch, now = Date.now } = {}) {
    const router = express.Router();
    const sign = payload => createHmac('sha256', config.secret).update(payload).digest('base64url');

    function validCookie(header = '') {
        const value = header.split(';').map(part => part.trim())
            .find(part => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) ?? '';
        if (!/^\d{13}\.[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/.test(value)) return false;
        const [expiry, nonce, signature] = value.split('.');
        if (Number(expiry) <= now()) return false;
        const expected = sign(expiry + '.' + nonce);
        return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    }

    router.use((_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        next();
    });

    router.get(CHECK, (req, res) => {
        res.set('X-Robots-Tag', 'noindex, nofollow');
        const target = localTarget(req.query.next);
        if (validCookie(req.headers.cookie)) return res.redirect(303, target);
        res.type('html').send(checkPage(config.siteKey, target));
    });

    const parseForm = express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 4 });
    let pending = 0;
    router.post(CHECK, parseForm, async (req, res) => {
        const target = localTarget(req.body?.next);
        const fail = (status, message) => res.status(status).type('html')
            .send(checkPage(config.siteKey, target, message));
        if (validCookie(req.headers.cookie)) return res.redirect(303, target);

        const token = req.body?.['g-recaptcha-response'];
        if (typeof token !== 'string' || !token.trim() || token.length > 12000) {
            return fail(400, 'Tick the box, then press Continue.');
        }
        if (pending >= 32) return fail(503, 'The check is busy. Please try again.');

        pending += 1;
        try {
            const assessment = await fetchAssessment(config.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ event: { token, siteKey: config.siteKey } }),
                signal: AbortSignal.timeout(5000),
                redirect: 'error',
            });
            if (!assessment.ok) return fail(503, 'Verification is unavailable. Please try again later.');

            const properties = (await assessment.json()).tokenProperties;
            const hostname = typeof properties?.hostname === 'string'
                ? properties.hostname.toLowerCase() : '';
            if (properties?.valid !== true || !config.hostnames.has(hostname)) {
                return fail(403, 'That check didn’t go through. Try the new checkbox below.');
            }
        } catch {
            return fail(503, 'Verification is unavailable. Please try again later.');
        } finally {
            pending -= 1;
        }

        const payload = (now() + LIFETIME_MS) + '.' + randomBytes(16).toString('hex');
        res.cookie(COOKIE, payload + '.' + sign(payload), {
            httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: LIFETIME_MS,
        });
        return res.redirect(303, target);
    });

    router.use((req, res, next) => {
        if (validCookie(req.headers.cookie)) return next();
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            return res.status(403).send('Visit /verify to enter Creeper Club.');
        }
        return res.redirect(303, CHECK + '?next=' + encodeURIComponent(localTarget(req.originalUrl)));
    });

    router.use((err, _req, res, next) => {
        if (!err.status || err.status < 400 || err.status >= 500) return next(err);
        res.status(err.status).type('html').send(checkPage(config.siteKey, '/', 'Could not read that check. Try again.'));
    });

    return router;
}

function localTarget(value) {
    if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') ||
        value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) return '/';
    try {
        const base = 'https://gate.invalid';
        const url = new URL(value, base);
        if (url.origin !== base || url.pathname.startsWith('//') || /^\/verify\/?$/i.test(url.pathname)) return '/';
        return url.pathname + url.search;
    } catch {
        return '/';
    }
}

function escapeHtml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
}

function checkPage(siteKey, target, message = '') {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Creeper Club · Quick bot check</title>
<style>
*{box-sizing:border-box}body{display:grid;min-height:100svh;margin:0;place-items:center;background:#102219;color:#eefff0;font:16px/1.5 system-ui,sans-serif;padding:8px}
main{background:#163723;border:1px solid #438451;border-radius:16px;padding:16px;width:min(100%,430px)}
h1{margin:0;font-size:1.6rem}p{margin:.55rem 0 1rem}button{display:block;margin-top:1rem;background:#aaf58b;color:#102219;border:0;border-radius:7px;padding:.7rem 1rem;font:inherit;font-weight:700;cursor:pointer}
.error{color:#ffd2a6}a{color:#aaf58b}button:focus-visible,a:focus-visible{outline:2px solid #fff;outline-offset:3px}
.challenge{max-width:100%;overflow:auto}
</style>
<script src="https://www.google.com/recaptcha/enterprise.js" async defer></script>
</head><body><main><h1>Enter Creeper Club</h1>
<p>Pass a quick bot check to enter. You only need to do this once every eight hours in this browser.</p>
${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ''}
<form action="${CHECK}" method="post">
<input type="hidden" name="next" value="${escapeHtml(target)}">
<div class="challenge"><div class="g-recaptcha" data-sitekey="${escapeHtml(siteKey)}"></div></div>
<button type="submit">Continue</button>
</form>
<noscript><p>Enable JavaScript to use the reCAPTCHA checkbox.</p></noscript>
<p><small>Protected by Google reCAPTCHA. <a href="https://policies.google.com/privacy">Privacy</a> · <a href="https://policies.google.com/terms">Terms</a></small></p>
</main></body></html>`;
}

module.exports = { createGate, loadGateConfig };
