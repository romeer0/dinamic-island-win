'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn } = require('child_process');
const { shell, safeStorage } = require('electron');

const SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
].join(' ');
// Optional Cloudflare Worker URL (see cloud/oauth-worker/README.md) for 1-click OAuth/AI without personal keys.
const DEFAULT_PROXY_URL = '';

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// ---------------------------------------------------------------- configuración persistente
class SyncManager {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'sync-config.json');
    this.cfg = this._load();
    this.oauthServer = null;
  }

  _load() {
    const def = {
      moodleUrl: '',
      chromeProfile: '',
      displayId: '',
      proxyUrl: '',
      googleClientId: '',
      googleClientSecret: '',
      googleTokensEnc: null,
      googleTokens: null,
      lastSync: 0,
      aiProvider: 'gemini',
      aiModel: 'gemini-2.5-flash',
      aiApiKeyEnc: null,
      aiApiKey: '',
      ollamaUrl: 'http://127.0.0.1:11434',
      ollamaModel: '',
    };
    try {
      if (!fs.existsSync(this.file)) return def;
      return { ...def, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      return def;
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2), 'utf8');
    } catch { /* ignorar */ }
  }

  _getTokens() {
    if (this.cfg.googleTokensEnc && safeStorage.isEncryptionAvailable()) {
      try {
        const raw = safeStorage.decryptString(Buffer.from(this.cfg.googleTokensEnc, 'base64'));
        return JSON.parse(raw);
      } catch { /* fallback */ }
    }
    return this.cfg.googleTokens || null;
  }

  _setTokens(tokens) {
    if (!tokens) {
      this.cfg.googleTokensEnc = null;
      this.cfg.googleTokens = null;
    } else if (safeStorage.isEncryptionAvailable()) {
      this.cfg.googleTokensEnc = safeStorage.encryptString(JSON.stringify(tokens)).toString('base64');
      this.cfg.googleTokens = null;
    } else {
      this.cfg.googleTokens = tokens;
      this.cfg.googleTokensEnc = null;
    }
    this._save();
  }

  _proxyUrl() {
    return String(this.cfg.proxyUrl || DEFAULT_PROXY_URL || '').trim().replace(/\/+$/, '');
  }

  getStatus() {
    const tokens = this._getTokens();
    const proxyUrl = this._proxyUrl();
    return {
      moodleUrl: this.cfg.moodleUrl || '',
      moodleCount: parseIcalUrls(this.cfg.moodleUrl).length,
      chromeProfile: this.getChromeProfile(),
      proxyUrl: this.cfg.proxyUrl || '',
      hasProxy: !!proxyUrl,
      googleClientId: this.cfg.googleClientId || '',
      hasClientSecret: !!this.cfg.googleClientSecret,
      googleConnected: !!(tokens && tokens.refresh_token),
      lastSync: this.cfg.lastSync || 0,
    };
  }

  saveConfig({ moodleUrl, chromeProfile, proxyUrl, googleClientId, googleClientSecret }) {
    if (typeof moodleUrl === 'string') this.cfg.moodleUrl = moodleUrl.trim();
    if (typeof chromeProfile === 'string') this.cfg.chromeProfile = chromeProfile.trim();
    if (typeof proxyUrl === 'string') this.cfg.proxyUrl = proxyUrl.trim().replace(/\/+$/, '');
    if (typeof googleClientId === 'string') this.cfg.googleClientId = googleClientId.trim();
    if (typeof googleClientSecret === 'string' && googleClientSecret.trim() !== '__KEEP__') {
      this.cfg.googleClientSecret = googleClientSecret.trim();
    }
    this._save();
    return this.getStatus();
  }

  getChromeProfile() {
    return (this.cfg.chromeProfile || '').trim();
  }

  getDisplayId() {
    return String(this.cfg.displayId || '').trim();
  }

  saveDisplayId(id) {
    this.cfg.displayId = String(id || '').trim();
    this._save();
    return this.getDisplayId();
  }

  isSyncedHost(rawUrl) {
    try {
      const h = new URL(String(rawUrl || '')).hostname.toLowerCase();
      if (h === 'classroom.google.com') return true;
      return parseIcalUrls(this.cfg.moodleUrl).some((u) => {
        try { return new URL(u).hostname.toLowerCase() === h; } catch { return false; }
      });
    } catch {
      return false;
    }
  }

  disconnectGoogle() {
    this._setTokens(null);
    return this.getStatus();
  }

  // ---------------------------------------------------------------- Google OAuth (PKCE + loopback)
  async connectGoogle() {
    let clientId = (this.cfg.googleClientId || '').trim();
    const proxy = this._proxyUrl();
    const usingProxy = !clientId && !!proxy;
    if (usingProxy) {
      const r = await fetch(`${proxy}/oauth/client-id`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.clientId) throw new Error(d.error || 'OAuth proxy did not return a Client ID.');
      clientId = String(d.clientId).trim();
    }
    if (!clientId) throw new Error('Enter your Google OAuth Client ID (or OAuth proxy URL) first.');

    if (this.oauthServer) {
      try { this.oauthServer.close(); } catch { /* */ }
      this.oauthServer = null;
    }

    const verifier = base64url(crypto.randomBytes(32));
    const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64url(crypto.randomBytes(16));

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        try { server.close(); } catch { /* */ }
        this.oauthServer = null;
        reject(new Error('Google sign-in timed out.'));
      }, 180000);

      const server = http.createServer(async (req, res) => {
        try {
          const u = new URL(req.url, 'http://127.0.0.1');
          if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }

          const err = u.searchParams.get('error');
          const code = u.searchParams.get('code');
          const gotState = u.searchParams.get('state');

          if (err || !code || gotState !== state) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h3>Dynamic Island</h3><p>Authorization cancelled or failed. You can close this tab.</p>');
            clearTimeout(timeout);
            server.close();
            this.oauthServer = null;
            reject(new Error(err ? `Google OAuth error: ${err}` : 'Authorization failed.'));
            return;
          }

          const port = server.address().port;
          const redirectUri = `http://127.0.0.1:${port}/callback`;
          let tokenRes;
          if (usingProxy) {
            tokenRes = await fetch(`${proxy}/oauth/exchange`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }),
            });
          } else {
            const body = new URLSearchParams({
              client_id: clientId,
              code,
              code_verifier: verifier,
              grant_type: 'authorization_code',
              redirect_uri: redirectUri,
            });
            if (this.cfg.googleClientSecret) {
              body.set('client_secret', this.cfg.googleClientSecret);
            }
            tokenRes = await fetch('https://oauth2.googleapis.com/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body,
            });
          }
          const data = await tokenRes.json();
          if (!tokenRes.ok || !data.access_token) {
            throw new Error(data.error_description || data.error || 'Token exchange failed');
          }

          const prev = this._getTokens() || {};
          this._setTokens({
            access_token: data.access_token,
            refresh_token: data.refresh_token || prev.refresh_token,
            expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
          });

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<h3>Dynamic Island</h3><p>Google Classroom connected! You can close this window.</p>');
          clearTimeout(timeout);
          server.close();
          this.oauthServer = null;
          resolve(this.getStatus());
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`<h3>Error</h3><p>${String(e.message || e)}</p>`);
          clearTimeout(timeout);
          server.close();
          this.oauthServer = null;
          reject(e);
        }
      });

      this.oauthServer = server;
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', `http://127.0.0.1:${port}/callback`);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        openUrlWithProfile(authUrl.toString(), this.getChromeProfile());
      });
    });
  }

  async _getAccessToken() {
    const tokens = this._getTokens();
    if (!tokens || !tokens.refresh_token) return null;
    if (tokens.access_token && tokens.expires_at && Date.now() < tokens.expires_at) {
      return tokens.access_token;
    }
    const proxy = this._proxyUrl();
    let res;
    if (!this.cfg.googleClientId && proxy) {
      res = await fetch(`${proxy}/oauth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: tokens.refresh_token }),
      });
    } else {
      const body = new URLSearchParams({
        client_id: this.cfg.googleClientId,
        refresh_token: tokens.refresh_token,
        grant_type: 'refresh_token',
      });
      if (this.cfg.googleClientSecret) {
        body.set('client_secret', this.cfg.googleClientSecret);
      }
      res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
    }
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || 'Could not refresh Google token');
    }
    this._setTokens({
      access_token: data.access_token,
      refresh_token: data.refresh_token || tokens.refresh_token,
      expires_at: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
    });
    return data.access_token;
  }

  // ---------------------------------------------------------------- Moodle / iCal (.ics)
  async fetchMoodleTasks() {
    const urls = parseIcalUrls(this.cfg.moodleUrl);
    if (!urls.length) return { tasks: [], errors: [] };

    const tasks = [];
    const errors = [];
    const syncedPrefixes = [];
    for (const url of urls) {
      try {
        if (!/^https?:\/\//i.test(url)) throw new Error('Invalid iCal URL');
        const res = await fetch(url, { redirect: 'follow' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.includes('BEGIN:VCALENDAR')) {
          throw new Error('Not a valid iCal (.ics) calendar');
        }
        const { source, prefix } = sourceForUrl(url);
        tasks.push(...parseIcsEvents(text, source, prefix, url));
        syncedPrefixes.push(`${prefix}:`);
      } catch (e) {
        let host = 'iCal';
        try { host = new URL(url).hostname; } catch { /* */ }
        errors.push(`${host}: ${e.message || e}`);
      }
    }
    return { tasks, errors, syncedPrefixes };
  }

  // ---------------------------------------------------------------- Google Classroom
  async fetchClassroomTasks() {
    const token = await this._getAccessToken();
    if (!token) return [];

    const headers = { Authorization: `Bearer ${token}` };
    const coursesRes = await fetch(
      'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&studentId=me&pageSize=30',
      { headers },
    );
    const coursesData = await coursesRes.json();
    if (!coursesRes.ok) {
      throw new Error(coursesData.error?.message || `Classroom HTTP ${coursesRes.status}`);
    }

    const courses = Array.isArray(coursesData.courses) ? coursesData.courses : [];
    const cutoff = Date.now() - 14 * 86400000;
    const items = [];

    for (const course of courses) {
      const [cwRes, subRes] = await Promise.all([
        fetch(`https://classroom.googleapis.com/v1/courses/${course.id}/courseWork?courseWorkStates=PUBLISHED&pageSize=50`, { headers }),
        fetch(`https://classroom.googleapis.com/v1/courses/${course.id}/courseWork/-/studentSubmissions?userId=me&pageSize=100`, { headers }),
      ]);
      const cwData = await cwRes.json();
      const subData = subRes.ok ? await subRes.json() : {};
      const subMap = new Map();
      for (const s of (subData.studentSubmissions || [])) {
        subMap.set(s.courseWorkId, s.state);
      }

      for (const w of (cwData.courseWork || [])) {
        let due = null;
        if (w.dueDate) {
          const h = w.dueTime?.hours ?? 23;
          const m = w.dueTime?.minutes ?? 59;
          due = Date.UTC(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day, h, m, 0, 0);
        }
        const subState = subMap.get(w.id);
        const done = subState === 'TURNED_IN' || subState === 'RETURNED';
        if (due && due < cutoff) continue;
        if (!due && done) continue;

        const c = formatCourse(course.name || '');
        const fullTitle = (w.title || 'Classroom task').trim();
        items.push({
          extId: `classroom:${course.id}:${w.id}`,
          source: 'classroom',
          course: c.full || course.name || '',
          text: synthesizeTitle(fullTitle, c.short),
          fullTitle,
          description: (w.description || '').trim(),
          url: w.alternateLink || '',
          due,
          done,
        });
      }
    }
    return items;
  }

  // ---------------------------------------------------------------- sincronización completa
  async syncAll() {
    const errors = [];
    const tasks = [];
    const sources = [];
    const syncedPrefixes = [];

    if (parseIcalUrls(this.cfg.moodleUrl).length) {
      sources.push('moodle');
      try {
        const res = await this.fetchMoodleTasks();
        tasks.push(...res.tasks);
        errors.push(...res.errors);
        syncedPrefixes.push(...(res.syncedPrefixes || []));
      } catch (e) {
        errors.push(`Moodle: ${e.message || e}`);
      }
    }

    if (this._getTokens()) {
      sources.push('classroom');
      try {
        tasks.push(...await this.fetchClassroomTasks());
        syncedPrefixes.push('classroom:');
      } catch (e) {
        errors.push(`Classroom: ${e.message || e}`);
      }
    }

    if (sources.length) {
      this.cfg.lastSync = Date.now();
      this._save();
    }

    return {
      tasks,
      sources,
      syncedPrefixes,
      errors,
      status: this.getStatus(),
    };
  }

  // ---------------------------------------------------------------- AI Chat (Gemini / Ollama)
  _getAiKey() {
    if (this.cfg.aiApiKeyEnc && safeStorage.isEncryptionAvailable()) {
      try {
        return safeStorage.decryptString(Buffer.from(this.cfg.aiApiKeyEnc, 'base64'));
      } catch { /* fallback */ }
    }
    return this.cfg.aiApiKey || '';
  }

  _setAiKey(key) {
    const k = String(key || '').trim();
    if (!k) {
      this.cfg.aiApiKeyEnc = null;
      this.cfg.aiApiKey = '';
    } else if (safeStorage.isEncryptionAvailable()) {
      this.cfg.aiApiKeyEnc = safeStorage.encryptString(k).toString('base64');
      this.cfg.aiApiKey = '';
    } else {
      this.cfg.aiApiKey = k;
      this.cfg.aiApiKeyEnc = null;
    }
  }

  getAiConfig() {
    return {
      provider: this.cfg.aiProvider || 'gemini',
      model: this.cfg.aiModel || 'gemini-2.5-flash',
      hasApiKey: !!this._getAiKey(),
      hasProxy: !!this._proxyUrl(),
      ollamaUrl: this.cfg.ollamaUrl || 'http://127.0.0.1:11434',
      ollamaModel: this.cfg.ollamaModel || '',
    };
  }

  saveAiConfig({ provider, model, apiKey, ollamaUrl, ollamaModel }) {
    if (provider === 'gemini' || provider === 'ollama') this.cfg.aiProvider = provider;
    if (typeof model === 'string' && model.trim()) this.cfg.aiModel = model.trim();
    if (typeof apiKey === 'string' && apiKey.trim() !== '__KEEP__') this._setAiKey(apiKey);
    if (typeof ollamaUrl === 'string' && ollamaUrl.trim()) this.cfg.ollamaUrl = ollamaUrl.trim().replace(/\/+$/, '');
    if (typeof ollamaModel === 'string') this.cfg.ollamaModel = ollamaModel.trim();
    this._save();
    return this.getAiConfig();
  }

  async listOllamaModels() {
    const base = (this.cfg.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/tags`);
      if (!res.ok) return [];
      const data = await res.json();
      return (data.models || []).map((m) => m.name).filter(Boolean);
    } catch {
      return [];
    }
  }

  async askAi(messages) {
    const list = Array.isArray(messages) ? messages.slice(-10) : [];
    if (!list.length) throw new Error('Empty prompt');
    const SYS = 'Responde de forma muy breve, clara y directa (máximo 2-4 frases cortas o un bloque compacto), en el mismo idioma de la pregunta.';
    const provider = this.cfg.aiProvider || 'gemini';

    if (provider === 'ollama') {
      const base = (this.cfg.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
      let model = (this.cfg.ollamaModel || '').trim();
      if (!model) {
        const models = await this.listOllamaModels();
        if (!models.length) {
          throw new Error('Ollama no responde o no tiene modelos instalados. Ábrelo o usa Gemini.');
        }
        model = models[0];
      }
      const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          keep_alive: '1m',
          messages: [
            { role: 'system', content: SYS },
            ...list.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
          ],
        }),
      });
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const data = await res.json();
      return String(data.message?.content || '').trim() || 'No response.';
    }

    const key = this._getAiKey();
    const proxy = this._proxyUrl();
    if (!key && !proxy) throw new Error('Configure a Gemini API key in Setup (free) or run Ollama locally.');
    const model = (this.cfg.aiModel || 'gemini-2.5-flash').trim();
    const payload = {
      systemInstruction: { parts: [{ text: SYS }] },
      contents: list.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }],
      })),
    };
    const res = key
      ? await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      : await fetch(`${proxy}/ai/gemini`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, payload }),
        });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || `Gemini HTTP ${res.status}`);
    }
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    return text || 'No response.';
  }
}

// ---------------------------------------------------------------- parser iCal (.ics)
function unescapeIcs(s) {
  return String(s || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(val) {
  if (!val) return null;
  const clean = val.trim();
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const hasTime = m[4] !== undefined;
  if (!hasTime) return new Date(y, mo, d, 23, 59, 0, 0).getTime();
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const se = Number(m[6]);
  if (m[7] === 'Z') return Date.UTC(y, mo, d, h, mi, se, 0);
  return new Date(y, mo, d, h, mi, se, 0).getTime();
}

function parseIcalUrls(raw) {
  return String(raw || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

function sourceForUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    if (h.includes('google.com')) return { source: 'classroom', prefix: `ical:${h}` };
    return { source: 'moodle', prefix: `ical:${h}` };
  } catch {
    return { source: 'moodle', prefix: 'ical' };
  }
}

const SUBJECT_MAP = {
  pr: { short: 'Prog', full: 'Programación' },
  prog: { short: 'Prog', full: 'Programación' },
  ed: { short: 'Entornos', full: 'Entornos de Desarrollo' },
  endes: { short: 'Entornos', full: 'Entornos de Desarrollo' },
  lm: { short: 'Marcas', full: 'Lenguajes de Marcas' },
  lmsgi: { short: 'Marcas', full: 'Lenguajes de Marcas' },
  si: { short: 'Sistemas', full: 'Sistemas Informáticos' },
  sinf: { short: 'Sistemas', full: 'Sistemas Informáticos' },
  bd: { short: 'BBDD', full: 'Bases de Datos' },
  bbdd: { short: 'BBDD', full: 'Bases de Datos' },
  db: { short: 'BBDD', full: 'Bases de Datos' },
  fol: { short: 'IPE', full: 'IPE / FOL' },
  ipe: { short: 'IPE', full: 'IPE / FOL' },
  di: { short: 'Interfaces', full: 'Desarrollo de Interfaces' },
  ad: { short: 'Datos', full: 'Acceso a Datos' },
  psp: { short: 'PSP', full: 'Servicios y Procesos' },
  pm: { short: 'Móviles', full: 'Prog. Multimedia y Móviles' },
  pmdm: { short: 'Móviles', full: 'Prog. Multimedia y Móviles' },
  sge: { short: 'SGE', full: 'Sistemas de Gestión' },
};

function formatCourse(raw) {
  const s = String(raw || '').trim();
  if (!s) return { short: '', full: '' };
  const normalized = s.toLowerCase().replace(/^(dam|daw|asir|smr|eso|bach|\d+)[_-]+/, '');
  const mapped = SUBJECT_MAP[normalized] || SUBJECT_MAP[s.toLowerCase()];
  if (mapped) return mapped;
  const first = s.split(/[·\-:(]/)[0].trim();
  const short = first.length <= 14 ? first : first.slice(0, 13).trim() + '…';
  return { short, full: s };
}

function isTaskEvent(summary, source) {
  const s = String(summary || '').trim();
  if (!s) return false;
  if (/^(festivo|vacaciones|puente|d[ií]a no lectivo|navidad|semana santa|holiday|vacation|no class|break)\b/i.test(s)) return false;
  if (source === 'classroom') return true;
  if (/^(vencimiento de|fecha l[ií]mite de|cierre de|entrega de|se cierra|pendiente:|due:)/i.test(s)) return true;
  if (/(is due|closes)$/i.test(s)) return true;
  return /\b(tarea|actividad|act\.?\s*\d|pr[aá]ctica|entrega|ejercicio|cuestionario|proyecto|assignment|homework|quiz|exam|submission|lab)\b/i.test(s);
}

function cleanTaskTitle(rawSummary) {
  return String(rawSummary || '')
    .replace(/^(vencimiento de|fecha l[ií]mite de|cierre de|se cierra|entrega de|pendiente:|due:)\s+/i, '')
    .replace(/\s+(is due|closes)$/i, '')
    .replace(/\bTarea de Clase\s+/i, 'Tarea ')
    .replace(/\.\s*-\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

function synthesizeTitle(cleaned, courseShort) {
  if (!courseShort) return cleaned;
  const low = cleaned.toLowerCase();
  if (low.startsWith(courseShort.toLowerCase())) return cleaned;
  return `${courseShort} · ${cleaned}`;
}

function unescapeIcsMultiline(s) {
  return String(s || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildMoodleEventUrl(feedUrl, uid, due) {
  if (!feedUrl || !/\/calendar\/export_execute\.php/i.test(feedUrl)) return '';
  try {
    const u = new URL(feedUrl);
    const ts = Math.floor((due || Date.now()) / 1000);
    const base = `${u.origin}${u.pathname.replace(/\/export_execute\.php.*$/i, `/view.php?view=day&time=${ts}`)}`;
    const m = String(uid || '').match(/^(\d+)@/);
    return m ? `${base}#event_${m[1]}` : base;
  } catch {
    return '';
  }
}

function parseIcsEvents(raw, source = 'moodle', prefix = 'moodle', feedUrl = '') {
  const unfolded = raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const cutoff = Date.now() - 14 * 86400000;
  const events = [];
  let cur = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.summary && isTaskEvent(cur.summary, source)) {
        const due = parseIcsDate(cur.dtend || cur.dtstart);
        if (!due || due >= cutoff) {
          const c = formatCourse(cur.categories || '');
          const fullTitle = cleanTaskTitle(cur.summary);
          events.push({
            extId: `${prefix}:${cur.uid || `${cur.summary}:${due || 0}`}`,
            source,
            course: c.full,
            text: synthesizeTitle(fullTitle, c.short),
            fullTitle,
            description: cur.description || '',
            url: cur.url || buildMoodleEventUrl(feedUrl, cur.uid, due),
            due,
            done: false,
          });
        }
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).split(';')[0].toUpperCase();
    const val = line.slice(idx + 1);
    if (key === 'UID') cur.uid = val.trim();
    else if (key === 'SUMMARY') cur.summary = unescapeIcs(val);
    else if (key === 'DESCRIPTION') cur.description = unescapeIcsMultiline(val);
    else if (key === 'URL') cur.url = val.trim();
    else if (key === 'DTSTART') cur.dtstart = val;
    else if (key === 'DTEND') cur.dtend = val;
    else if (key === 'CATEGORIES') cur.categories = unescapeIcs(val);
  }
  return events;
}

function browserExecutables() {
  const local = process.env.LOCALAPPDATA || '';
  return {
    chrome: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ].find((p) => p && fs.existsSync(p)),
    edge: [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ].find((p) => p && fs.existsSync(p)),
  };
}

function listBrowserProfiles() {
  if (process.platform !== 'win32') return [];
  const local = process.env.LOCALAPPDATA || '';
  const sources = [
    { kind: 'chrome', name: 'Chrome', state: path.join(local, 'Google', 'Chrome', 'User Data', 'Local State') },
    { kind: 'edge', name: 'Edge', state: path.join(local, 'Microsoft', 'Edge', 'User Data', 'Local State') },
  ];
  const out = [];
  for (const s of sources) {
    try {
      if (!fs.existsSync(s.state)) continue;
      const d = JSON.parse(fs.readFileSync(s.state, 'utf8'));
      const cache = d.profile?.info_cache || {};
      for (const [dir, info] of Object.entries(cache)) {
        const who = info.user_name ? ` (${info.user_name})` : '';
        out.push({ id: `${s.kind}:${dir}`, label: `${s.name} · ${info.name || dir}${who}`, email: info.user_name || '' });
      }
    } catch { /* ignorar */ }
  }
  return out;
}

function openUrlWithProfile(url, profileSpec) {
  const raw = String(profileSpec || '').trim();
  if (raw && process.platform === 'win32') {
    let kind = 'chrome';
    let dir = raw;
    const colon = raw.indexOf(':');
    if (colon > 0) {
      kind = raw.slice(0, colon);
      dir = raw.slice(colon + 1);
    }
    const exe = browserExecutables()[kind];
    if (exe && dir) {
      let targetUrl = url;
      try {
        const u = new URL(url);
        if (u.hostname.toLowerCase() === 'classroom.google.com' && !u.searchParams.has('authuser')) {
          const prof = listBrowserProfiles().find((p) => p.id === `${kind}:${dir}`);
          if (prof && prof.email) {
            u.searchParams.set('authuser', prof.email);
            targetUrl = u.toString();
          }
        }
      } catch { /* ignore */ }
      const child = spawn(exe, [`--profile-directory=${dir}`, targetUrl], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return;
    }
  }
  shell.openExternal(url);
}

module.exports = { SyncManager, parseIcsEvents, openUrlWithProfile, listBrowserProfiles };
