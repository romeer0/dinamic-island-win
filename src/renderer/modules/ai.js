'use strict';
// AI Chat: mini chat para preguntas rápidas (Gemini API o Ollama local).
(() => {
  const { icon } = window;
  const I = window.Island;
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let cfg = { provider: 'gemini', model: 'gemini-2.5-flash', hasApiKey: false, ollamaUrl: 'http://127.0.0.1:11434', ollamaModel: '' };
  let msgs = []; // [{ role: 'user'|'assistant', content }]
  let setup = false;
  let thinking = false;
  let el = {};

  function renderMsgs() {
    el.empty.hidden = msgs.length > 0;
    el.feed.hidden = msgs.length === 0;
    el.clear.disabled = msgs.length === 0 || thinking;
    el.feed.innerHTML = msgs.map((m, i) =>
      m.role === 'user'
        ? `<div class="ai-msg user">${esc(m.content)}</div>`
        : `<div class="ai-msg bot"><span>${esc(m.content)}</span>` +
            `<button class="ai-copy" data-cp="${i}" title="Copy">${icon('copy', 11)}</button></div>`
    ).join('') + (thinking ? `<div class="ai-msg bot thinking">Thinking…</div>` : '');
    el.feed.scrollTop = el.feed.scrollHeight;
  }

  function render() {
    el.wrap.classList.toggle('setup', setup);
    const isOllama = cfg.provider === 'ollama';
    el.badge.textContent = isOllama ? `Ollama${cfg.ollamaModel ? ' · ' + cfg.ollamaModel : ''}` : 'Gemini';
    el.badge.classList.toggle('ready', isOllama || cfg.hasApiKey || cfg.hasProxy);
    el.sendBtn.disabled = thinking;
    el.provBtns.forEach((b) => b.classList.toggle('on', b.dataset.p === cfg.provider));
    el.gPanel.hidden = isOllama;
    el.oPanel.hidden = !isOllama;
    renderMsgs();
  }

  async function ask() {
    if (thinking) return;
    const text = el.input.value.trim();
    if (!text) return;
    el.input.value = '';
    msgs.push({ role: 'user', content: text });
    thinking = true;
    render();
    try {
      const reply = await window.api.aiAsk(msgs.slice(-10));
      msgs.push({ role: 'assistant', content: reply });
    } catch (e) {
      msgs.push({ role: 'assistant', content: `Error: ${e.message || e}` });
    } finally {
      thinking = false;
      render();
      el.input.focus();
    }
  }

  async function openSetup() {
    setup = true;
    el.status.textContent = '';
    el.keyIn.value = cfg.hasApiKey ? '__KEEP__' : '';
    el.gModelIn.value = cfg.model || 'gemini-2.5-flash';
    el.oUrlIn.value = cfg.ollamaUrl || 'http://127.0.0.1:11434';
    el.oModelIn.value = cfg.ollamaModel || '';
    render();
    if (cfg.provider === 'ollama') loadOllamaModels();
  }

  async function loadOllamaModels() {
    const models = await window.api.aiOllamaModels().catch(() => []);
    if (models.length && !el.oModelIn.value) el.oModelIn.value = models[0];
    el.status.textContent = models.length
      ? `Ollama detected: ${models.slice(0, 3).join(', ')}`
      : 'Ollama not detected on 127.0.0.1:11434 (start it or use Gemini).';
  }

  I.register({
    id: 'ai', order: 4.5, label: 'AI', icon: 'sparkle', accent: '#a78bfa', height: 248,
    titleHTML: 'AI <span style="color:#a78bfa">Chat</span>',
    mount(root) {
      root.innerHTML = `
        <div class="ai-mod">
          <div class="ai-main">
            <div class="mod-bar">
              <span class="status-pill ai-badge">Gemini</span>
              <div style="display:flex;gap:6px">
                <button class="chip-btn" data-clear>Clear</button>
                <button class="chip-btn" data-setup>Setup</button>
              </div>
            </div>
            <div class="mod-panel ai-box">
              <div class="ai-feed"></div>
              <div class="empty">${icon('sparkle', 28)}<div>Ask anything short (code, doubts, definitions…).</div></div>
            </div>
            <div class="ai-bar">
              <input class="tf-text ai-in" placeholder="Ask a quick question…" maxlength="500">
              <button class="btn accent" style="--a:#a78bfa" data-send title="Send">${icon('send', 14)}</button>
            </div>
          </div>

          <div class="ai-setup">
            <div class="tf-top" style="justify-content:space-between">
              <div class="seg" data-pseg>
                <button data-p="gemini">Gemini (Free key)</button>
                <button data-p="ollama">Ollama (Local)</button>
              </div>
              <button class="round sm" data-back title="Back">${icon('x', 14)}</button>
            </div>

            <div class="ai-g">
              <div class="tf-top">
                <input class="tf-text ai-key" type="password" placeholder="Gemini API key (AIza...)">
                <button class="chip-btn" data-getkey>Get free key</button>
              </div>
              <input class="tf-text ai-gm" placeholder="Model (gemini-2.5-flash)">
            </div>

            <div class="ai-o" hidden>
              <input class="tf-text ai-om" placeholder="Model (e.g. llama3.2, qwen2.5)">
              <input class="tf-text ai-ou" placeholder="http://127.0.0.1:11434">
            </div>

            <div class="tf-top">
              <button class="btn accent" style="--a:#a78bfa" data-save>Save</button>
              <span class="sync-msg ai-st" style="flex:1"></span>
            </div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = {
        wrap: q('.ai-mod'),
        badge: q('.ai-badge'),
        clear: q('[data-clear]'),
        feed: q('.ai-feed'),
        empty: q('.empty'),
        input: q('.ai-in'),
        sendBtn: q('[data-send]'),
        provBtns: root.querySelectorAll('[data-pseg] button'),
        gPanel: q('.ai-g'),
        oPanel: q('.ai-o'),
        keyIn: q('.ai-key'),
        gModelIn: q('.ai-gm'),
        oModelIn: q('.ai-om'),
        oUrlIn: q('.ai-ou'),
        status: q('.ai-st'),
      };

      el.sendBtn.onclick = ask;
      el.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });
      el.clear.onclick = () => { msgs = []; render(); };
      q('[data-setup]').onclick = openSetup;
      q('[data-back]').onclick = () => { setup = false; render(); };
      q('[data-getkey]').onclick = () => window.api.openExternal('https://aistudio.google.com/apikey');

      el.provBtns.forEach((b) => {
        b.onclick = () => {
          cfg.provider = b.dataset.p;
          el.status.textContent = '';
          render();
          if (cfg.provider === 'ollama') loadOllamaModels();
        };
      });

      q('[data-save]').onclick = async () => {
        cfg = await window.api.aiSave({
          provider: cfg.provider,
          apiKey: el.keyIn.value,
          model: el.gModelIn.value,
          ollamaModel: el.oModelIn.value,
          ollamaUrl: el.oUrlIn.value,
        });
        setup = false;
        render();
      };

      el.feed.addEventListener('click', (e) => {
        const cp = e.target.closest('[data-cp]');
        if (!cp) return;
        const m = msgs[Number(cp.dataset.cp)];
        if (!m) return;
        window.api.writeClipboard(m.content);
        cp.innerHTML = icon('check', 11);
        setTimeout(() => { cp.innerHTML = icon('copy', 11); }, 800);
      });

      window.api.aiConfig().then(async (c) => {
        if (!c) return;
        cfg = c;
        if (c.provider === 'gemini' && !c.hasApiKey && !c.hasProxy && !c.ollamaModel) {
          const models = await window.api.aiOllamaModels().catch(() => []);
          if (models.length) {
            cfg = await window.api.aiSave({ provider: 'ollama', ollamaModel: models[0] }).catch(() => cfg);
          }
        }
        render();
      }).catch(() => {});
      render();
    },
  });
})();
