# Creeper Club

A vibrant community website for coders, gamers, and creators featuring interactive games and resources.

## Features

- **Creeper Pong**: Play Pong against an AI opponent
- **Creeper Crossing**: Frogger-style game with creepers
- **Community Resources**: Links to Google Drive, YouTube channel, and more
- **Cotevr Videos**: A dedicated video page with six channel picks, a player, and links to YouTube
- **Responsive Design**: Works on desktop and mobile devices

## Getting Started

### Installation

```bash
npm install
```

### Running the Server

```bash
npm start
```

The server will run on `http://localhost:3000`

Visit `http://localhost:3000/videos` (or `videos.html`) for the Cotevr video page.
The gallery is curated from [Cotevr's channel](https://www.youtube.com/@OfficialCote_VR23).
To change the selection, edit the video cards in `videos.html`; each card contains
the YouTube video ID, title, thumbnail, and duration. Keep the initial player and
its title/link in sync with the first card. The page does not need a YouTube API key.

## Technologies

- Express.js for server
- HTML5 Canvas for games
- CSS3 for styling
- Vanilla JavaScript for game logic

## License

© 2026 Creeper Club. All rights reserved.

## Deployed on Railway

Visit the live site to play the games!

## Optional whole-site reCAPTCHA

With the gate on, visitors verify once before any Creeper Club page opens.
They continue to the page they requested and browse normally for eight hours.
The verification cookie is host-only, so use your site's canonical HTTPS
hostname (redirect the other hostname at the host if you use both).

This needs the Express server (`npm start`, Node 22+); a static-only host
does not run `server.js`. Only Creeper Club pages and assets are gated; links
to downloads on GitHub or files on Google Drive still follow those sites'
own public/private settings. Verified pages aren't cached by the app.

1. In [Google Cloud](https://docs.cloud.google.com/recaptcha/docs/create-key-website),
   create a website **checkbox** key in the same project you will use for
   [server-side assessments](https://docs.cloud.google.com/recaptcha/docs/create-assessment-website).
   Add your real website hostname(s) and leave domain checking on. Enable the
   reCAPTCHA Enterprise API and create a backend API key restricted to that API.
   Check the project's quota and billing settings before putting the gate on a live site.
2. In your host's **environment variables** panel, configure:
   - `RECAPTCHA_PROJECT_ID`: Google Cloud project ID.
   - `RECAPTCHA_SITE_KEY`: public checkbox site key.
   - `RECAPTCHA_API_KEY`: server-only restricted API key.
   - `RECAPTCHA_HOSTNAMES`: comma-separated allowed hostnames, e.g.
     `mccreeper.lol,www.mccreeper.lol`.
   - `RECAPTCHA_GATE_SECRET`: private random value. Generate it once with
     `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
   - `RECAPTCHA_GATE`: set to `on` only when the other settings are ready.

   Keep the API key and gate secret out of Git, browser code and chat.
3. First try it on an HTTPS preview with a separate test key. In a private
   browser window, visit a deep link such as `/download.html`, check that the
   widget works, then confirm you return to that page and can open `/videos`
   without another prompt. Set any CDN to respect `Cache-Control` (no
   cache-everything rule for this site), clear old cached pages, and set a
   host-level rate limit for `POST /verify` before using it on production.
   A site-wide gate can also prevent search engines from indexing the pages.
4. To turn the gate off, remove `RECAPTCHA_GATE` or set it to `off` and restart
   or redeploy the app. Never set it to `on` without all required variables.

Run `node --test` to check the routes and cookie flow with mocked Google
assessments; a real widget check still needs a site key and allowed HTTPS host.
