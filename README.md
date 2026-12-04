# WP1.4 Travel Evidence — Netlify App

Mobile-first companion for WP1.4 Studio. A phone uploads Google Maps screenshots, OCR reads candidate distance text locally, the user verifies route fields, and the desktop extension imports route metadata. After the HRMIS claim is completed, the extension sends the current Butiran Tuntutan captions to the compile page, which generates an A4 PDF in the browser.

## Deploy to Netlify

1. Upload this project to a new GitHub repository (keep `netlify.toml`, `package.json`, `public/`, and `netlify/` at repository root).
2. In Netlify choose **Add new project → Import an existing project**, connect the repository, and deploy.
3. Build command: `npm run build`. Publish directory: `public`. Functions directory: `netlify/functions` (already configured in `netlify.toml`).
4. After deployment, open `https://YOUR-SITE.netlify.app/api/health`. It should return `ok: true`.
5. Production domain for this deployment: `https://tntlampiran.netlify.app`. WP1.4 Studio v1.4.21 is configured to use this domain automatically; no manual URL entry is required.

You can also run locally with `npm install` then `npm run dev` (requires Netlify CLI login for deployed Blobs; local Blobs are sandboxed).

## Architecture

- Static mobile website: `public/`
- API: `netlify/functions/api.mjs` (`/api/:action`)
- Scheduled cleanup: `netlify/functions/cleanup.mjs` every 15 minutes
- Temporary metadata and screenshots: Netlify Blobs store `wp14-travel-evidence`
- Blob region is explicitly `ap-southeast-1` (Singapore) on every store call.
- Session lifetime: 45 minutes. Lazy expiry also runs on access; scheduled cleanup removes expired sessions/assets.
- Phone and desktop receive separate random tokens. Tokens are placed in URL fragments, then sent in Authorization headers or request bodies; only token hashes are stored in Blobs.
- Each screenshot is compressed in the phone browser and limited to 3.8 MB before upload. This stays below Netlify Functions' effective binary payload limit.
- OCR is client-side through Tesseract.js. It only suggests distance text; origin/destination and distance must be checked by the user.
- PDF generation is client-side on the desktop compile page. Images are not sent to the PDF server because there is no PDF server.

## Important Netlify notes

- Netlify Blobs has no built-in TTL. This project implements expiry timestamps, lazy cleanup, and a scheduled cleanup function.
- The Functions compute region is left at the Netlify account/site default for Free-plan compatibility. Pinning Functions to Singapore is a Pro/Enterprise feature; the Blobs data region is independently set to Singapore in code.
- Netlify Functions have a 6 MB buffered request limit; binary uploads have an effective limit around 4.5 MB after Base64 overhead. The client compresses each image to max 3.8 MB and uploads one image per request.
- Scheduled Functions run only on published deploys. Test deletion manually using the Compile page's **Padam sesi** button during development.

## API routes

- `POST /api/session` — create QR session (`{ tripCount }`)
- `GET /api/session?sid=...&token=...&role=desktop|upload` — session status
- `POST /api/upload` — multipart screenshot upload
- `GET /api/asset?sid=...&token=...&assetId=...` — retrieve screenshot (desktop token)
- `POST /api/captions` — update current HRMIS captions
- `POST /api/close` — delete session and screenshot blobs
- `GET /api/health` — deployment health check

## Limitations in this first build

1. OCR distance extraction is heuristic (`xx km`). User review is mandatory.
2. Origin/destination OCR varies by Google Maps layout and locale. They are editable fields; do not trust unverified OCR.
3. This app is a first integration build. Validate with actual Google Maps screenshots and HRMIS rows before using real claims.
4. Netlify Blobs is key-value storage, not a relational database. The session upload flow writes sequentially from the phone UI to avoid concurrent session metadata updates.
5. Do not upload screenshots containing unrelated sensitive information. Close the session after successful PDF download.


## Version 1.0.1 — browser module loading fix

- `desktop.js`, `upload.js`, and `compile.js` use ES module imports from `common.js`; their HTML script tags now declare `type="module"`.
- The service-worker cache name is bumped to `wp14-travel-shell-v1.0.1` so browsers can replace the earlier cached shell.
- The production deployment domain is `https://tntlampiran.netlify.app`.


## Version 1.0.2 — separate phone upload token

- The desktop QR page now requires and uses the dedicated `uploadToken`.
- The desktop bearer token is no longer reused as the phone upload token.
- A clear message is shown if the extension opens the page without the phone token.
- The service-worker cache is bumped to `wp14-travel-shell-v1.0.2`.


## Version 1.0.3 — upload token parsing fix

- `readHash()` now returns `uploadToken` from the desktop page URL fragment.
- This completes the v1.0.2 flow: the extension passes the dedicated phone upload token to `desktop.html`, and `desktop.js` passes it to the phone QR URL.
- The service worker cache is bumped to `wp14-travel-shell-v1.0.3`, calls `skipWaiting()` and `clients.claim()`, and removes older shell caches after activation.
