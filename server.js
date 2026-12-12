'use strict';

const express = require('express');
const path = require('node:path');
const { createGate, loadGateConfig } = require('./lib/recaptcha-gate');

function createApp({ gateConfig = loadGateConfig(), fetchAssessment, now } = {}) {
    const app = express();
    app.disable('x-powered-by');

    if (gateConfig) app.use(createGate(gateConfig, { fetchAssessment, now }));

    const publicFiles = [
        'creeper-code.html', 'download.html', 'videos.html', 'videos.css', 'videos.js', 'favicon.png', 'fly-away.mp3',
    ];
    const serve = (file, res) => res.sendFile(path.join(__dirname, file), { cacheControl: false });
    for (const file of publicFiles) app.get('/' + file, (_req, res) => serve(file, res));
    app.get('/', (_req, res) => serve('creeper-code.html', res));
    app.get('/videos', (_req, res) => res.redirect('/videos.html'));
    return app;
}

if (require.main === module) {
    const port = process.env.PORT || 3000;
    createApp().listen(port, () => console.log(`Server running on port ${port}`));
}

module.exports = { createApp };
