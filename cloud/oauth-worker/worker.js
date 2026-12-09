/**
 * Dynamic Island — Optional OAuth & Gemini Proxy (Cloudflare Worker)
 *
 * Allows desktop users to connect Google Classroom in 1 click using PKCE
 * without creating their own Google Cloud project, and optionally proxies
 * Gemini API requests without embedding secrets in the Electron client.
 *
 * Secrets (configured via `wrangler secret put`):
 *   - GOOGLE_CLIENT_ID
 *   - GOOGLE_CLIENT_SECRET   (optional for Desktop/UWP PKCE, required for Web OAuth clients)
 *   - GEMINI_API_KEY         (optional; enables /ai/gemini)
 */

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function isLoopbackRedirect(uri) {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/i.test(String(uri || ''));
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && (path === '/' || path === '/health')) {
      return json({
        ok: true,
        oauth: Boolean(env.GOOGLE_CLIENT_ID),
        gemini: Boolean(env.GEMINI_API_KEY),
      });
    }

    if (request.method === 'GET' && path === '/oauth/client-id') {
      if (!env.GOOGLE_CLIENT_ID) return json({ error: 'GOOGLE_CLIENT_ID not configured' }, 503);
      return json({ clientId: env.GOOGLE_CLIENT_ID });
    }

    if (request.method === 'POST' && path === '/oauth/exchange') {
      if (!env.GOOGLE_CLIENT_ID) return json({ error: 'GOOGLE_CLIENT_ID not configured' }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      const { code, code_verifier, redirect_uri } = body || {};
      if (!code || !code_verifier || !isLoopbackRedirect(redirect_uri)) {
        return json({ error: 'Missing code, code_verifier, or valid loopback redirect_uri' }, 400);
      }

      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        code: String(code),
        code_verifier: String(code_verifier),
        redirect_uri: String(redirect_uri),
        grant_type: 'authorization_code',
      });
      if (env.GOOGLE_CLIENT_SECRET) params.set('client_secret', env.GOOGLE_CLIENT_SECRET);

      const res = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
      });
      const data = await res.json().catch(() => ({ error: 'Invalid Google response' }));
      return json(data, res.status);
    }

    if (request.method === 'POST' && path === '/oauth/refresh') {
      if (!env.GOOGLE_CLIENT_ID) return json({ error: 'GOOGLE_CLIENT_ID not configured' }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      const { refresh_token } = body || {};
      if (!refresh_token) return json({ error: 'Missing refresh_token' }, 400);

      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        refresh_token: String(refresh_token),
        grant_type: 'refresh_token',
      });
      if (env.GOOGLE_CLIENT_SECRET) params.set('client_secret', env.GOOGLE_CLIENT_SECRET);

      const res = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
      });
      const data = await res.json().catch(() => ({ error: 'Invalid Google response' }));
      return json(data, res.status);
    }

    if (request.method === 'POST' && path === '/ai/gemini') {
      if (!env.GEMINI_API_KEY) return json({ error: 'GEMINI_API_KEY not configured' }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      const model = String(body?.model || 'gemini-2.5-flash').replace(/[^a-zA-Z0-9._-]/g, '');
      const payload = body?.payload;
      if (!payload || !Array.isArray(payload.contents)) {
        return json({ error: 'Missing payload.contents' }, 400);
      }

      const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({ error: 'Invalid Gemini response' }));
      return json(data, res.status);
    }

    return json({ error: 'Not found' }, 404);
  },
};
