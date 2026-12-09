# Dynamic Island — Cloudflare Worker Proxy

Optional serverless proxy so desktop users can connect **Google Classroom** in 1 click (PKCE without creating a Google Cloud project) and optionally use **Gemini AI** without configuring their own API key.

## Endpoints

- `GET /health` — Status & enabled capabilities (`{ ok, oauth, gemini }`)
- `GET /oauth/client-id` — Public Google OAuth `clientId`
- `POST /oauth/exchange` — Exchanges `{ code, code_verifier, redirect_uri }` (loopback-only)
- `POST /oauth/refresh` — Refreshes `{ refresh_token }`
- `POST /ai/gemini` — Proxies `{ model, payload }` to Gemini `generateContent`

## Deploy (Free Tier)

```bash
npm install -g wrangler
wrangler login
cd cloud/oauth-worker

# Configure secrets (never commit these):
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET   # optional if using Desktop PKCE client
wrangler secret put GEMINI_API_KEY         # optional

wrangler deploy
```

Then either:
- Set `DEFAULT_PROXY_URL` in `src/main/sync.js` before building your distributor release, **or**
- Paste the deployed `https://<your-worker>.workers.dev` URL in **Settings → Sync / AI Proxy** (or `sync-config.json` `proxyUrl`).
