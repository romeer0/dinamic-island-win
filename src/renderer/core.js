'use strict';
/**
 * Núcleo de la isla: estado (colapsado/expandido), reloj, batería, navegación,
 * ajustes persistentes y registro de módulos. Cada módulo se registra con:
 *   Island.register({ id, order, label, icon, accent, height, titleHTML, mount(root), onShow() })
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');

  // ---------------------------------------------------------------- almacenamiento
  const Store = {
    get(k, d) {
      try { const v = localStorage.getItem('island:' + k); return v === null ? d : JSON.parse(v); }
      catch { return d; }
    },
    set(k, v) { try { localStorage.setItem('island:' + k, JSON.stringify(v)); } catch { /* */ }
  },
  };

  // ---------------------------------------------------------------- eventos
  const listeners = {};
  const on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  const emit = (ev, ...a) => (listeners[ev] || []).forEach((fn) => {
    try { fn(...a); } catch (e) { console.error(e); }
  });

  // ---------------------------------------------------------------- ajustes
  const DEFAULTS = { expandOnHover: true, compactInWindow: true, clock24: true, navStyle: 'icons', dnd: false };
  const settings = { ...DEFAULTS, ...Store.get('settings', {}) };
  function setSetting(k, v) { settings[k] = v; Store.set('settings', settings); emit('settings', k, v); }

  // ---------------------------------------------------------------- gadgets (activar / desactivar)
  const CORE_GADGETS = new Set(['music', 'shelf', 'todo', 'weather', 'focus']);
  const enabled = Store.get('gadgets', {});
  const isEnabled = (id) => {
    if (id === 'settings') return true;
    if (enabled[id] !== undefined) return !!enabled[id];
    return CORE_GADGETS.has(id);
  };
  const active = () => modules.filter((m) => isEnabled(m.id));
  const gadgets = () => modules.filter((m) => m.id !== 'settings')
    .map((m) => ({ id: m.id, label: m.label, icon: m.icon, accent: m.accent, core: CORE_GADGETS.has(m.id), on: isEnabled(m.id) }));
  function setEnabled(id, v) {
    enabled[id] = !!v; Store.set('gadgets', enabled);
    buildNav(); renderPill();
    if (current && !isEnabled(current.id)) show(active()[0].id);
    else if (current) show(current.id);
    emit('gadgets', id, !!v);
  }

  // ---------------------------------------------------------------- fecha / hora
  const DAYS = ['do.', 'lu.', 'ma.', 'mi.', 'ju.', 'vi.', 'sá.'];
  const MONTHS = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function fmtTime(d) {
    if (settings.clock24) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  }
  const fmtDate = (d) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

  function tickClock() {
    const d = new Date();
    const t = fmtTime(d);
    document.querySelectorAll('[data-clock]').forEach((el) => { if (el.textContent !== t) el.textContent = t; });
    const ds = fmtDate(d);
    const he = $('#headDate');
    if (he.textContent !== ds) he.textContent = ds;
  }

  // ---------------------------------------------------------------- batería
  const BATT_SVG = `<svg viewBox="0 0 24 24" width="22" height="22">
    <circle class="track" cx="12" cy="12" r="9.5"/><circle class="ring" cx="12" cy="12" r="9.5"/>
    <path class="bolt" d="M13 5.5 8.2 12.6h3.4l-.6 5.9 4.8-7.1h-3.4z"/>
    <text class="pct" x="12" y="15.2" text-anchor="middle"></text></svg>`;
  function setBatt(level, charging) {
    const pct = Math.max(0, Math.min(100, Math.round(level * 100)));
    document.querySelectorAll('[data-batt]').forEach((el) => {
      el.style.setProperty('--lvl', String(level));
      el.classList.toggle('low', level <= 0.2 && !charging);
      el.classList.toggle('charging', !!charging);
      el.classList.toggle('full-pct', pct >= 100);
      el.title = `${pct}%${charging ? ' · Charging' : ''}`;
      const txt = el.querySelector('.pct');
      if (txt) txt.textContent = String(pct);
    });
  }
  async function initBattery() {
    document.querySelectorAll('[data-batt]').forEach((el) => { el.innerHTML = BATT_SVG; });
    try {
      const b = await navigator.getBattery();
      const upd = () => setBatt(b.level, b.charging);
      b.addEventListener('levelchange', upd);
      b.addEventListener('chargingchange', upd);
      upd();
    } catch { setBatt(1, true); }
  }

  // ---------------------------------------------------------------- módulos / navegación
  const modules = [];
  const register = (m) => { modules.push(m); modules.sort((a, b) => a.order - b.order); };
  let current = null;
  let root, islandEl, viewsEl, navEl, dotsEl, headTitle, pinBtn, dndBtn;

  function buildNav() {
    navEl.innerHTML = '';
    dotsEl.innerHTML = '';
    active().forEach((m) => {
      if (m.id === 'settings') { const s = document.createElement('i'); s.className = 'sep'; navEl.appendChild(s); }
      const b = document.createElement('button');
      b.title = m.label; b.dataset.view = m.id;
      b.style.setProperty('--c', m.accent);
      b.innerHTML = window.icon(m.icon, 16);
      b.addEventListener('click', () => show(m.id));
      navEl.appendChild(b);

      const d = document.createElement('button');
      d.dataset.view = m.id; d.title = m.label;
      d.addEventListener('click', () => show(m.id));
      dotsEl.appendChild(d);
    });
  }

  function show(id) {
    const m = modules.find((x) => x.id === id);
    if (!m) return;
    current = m;
    modules.forEach((x) => x.root.classList.toggle('active', x === m));
    document.querySelectorAll('#nav button, #dots button').forEach((b) => b.classList.toggle('active', b.dataset.view === id));
    headTitle.innerHTML = m.titleHTML || '';
    root.style.setProperty('--h', m.height + 'px');
    if (m.onShow) m.onShow();
    Store.set('lastView', id);
    emit('view', id);
  }
  const step = (d) => {
    const list = active();
    const i = Math.max(0, list.indexOf(current));
    show(list[(i + d + list.length) % list.length].id);
  };

  // ---------------------------------------------------------------- expandir / colapsar
  const S = { hover: false, pinned: false, busy: false, dragging: false, flashUntil: 0, expanded: false, inWindow: false };
  let collapseTimer = 0;

  function updateCompact() {
    if (islandEl) islandEl.classList.toggle('compact', !!(settings.compactInWindow && S.inWindow && !S.expanded));
  }

  function setExpanded(v) {
    if (v === S.expanded) return;
    S.expanded = v;
    islandEl.classList.toggle('expanded', v);
    islandEl.classList.toggle('collapsed', !v);
    updateCompact();
    if (v && current && current.onShow) current.onShow();
    emit('expanded', v);
  }
  function update() {
    const want = S.pinned || S.busy || S.dragging || performance.now() < S.flashUntil ||
      (settings.expandOnHover && S.hover);
    clearTimeout(collapseTimer);
    if (want) setExpanded(true);
    else if (S.expanded) collapseTimer = setTimeout(() => { if (!wantNow()) setExpanded(false); }, 260);
  }
  const wantNow = () => S.pinned || S.busy || S.dragging || performance.now() < S.flashUntil ||
    (settings.expandOnHover && S.hover);

  /** Abre la isla unos segundos mostrando una vista (alarmas, recordatorios…) */
  function flash(viewId, ms = 6000) {
    if (settings.dnd) return;
    if (viewId) show(viewId);
    S.flashUntil = performance.now() + ms;
    update();
    setTimeout(update, ms + 60);
  }

  function setPinned(v) {
    S.pinned = v;
    pinBtn.classList.toggle('on', v);
    pinBtn.title = v ? 'Soltar' : 'Mantener abierta';
    update();
  }

  // ---------------------------------------------------------------- extras en la píldora
  const pill = { playing: false, alert: false, timer: '' };
  function renderPill() {
    const eq = pill.playing && isEnabled('music');
    const al = pill.alert && isEnabled('todo');
    const tm = pill.timer && isEnabled('focus') ? String(pill.timer) : '';
    $('#pillExtra').innerHTML =
      (tm ? `<span class="pill-tmr">${tm}</span>` : '') +
      (eq ? '<span class="eq"><i></i><i></i><i></i></span>' : '') +
      (al ? '<span class="dot-alert" title="Tasks due"></span>' : '');
    if (islandEl) islandEl.classList.toggle('has-alert', al);
    root.style.setProperty('--pw', `${156 + (eq ? 26 : 0) + (al ? 16 : 0) + (tm ? 48 : 0)}px`);
  }
  function setPill(k, v) { pill[k] = v; renderPill(); }

  function renderDnd() {
    if (!dndBtn) return;
    const on = !!settings.dnd;
    dndBtn.classList.toggle('on', on);
    dndBtn.innerHTML = window.icon(on ? 'bellOff' : 'bell', 14);
    dndBtn.title = on ? 'Do Not Disturb (On)' : 'Do Not Disturb';
  }

  // ---------------------------------------------------------------- arranque
  function start() {
    root = document.documentElement;
    islandEl = $('#island'); viewsEl = $('#views'); navEl = $('#nav'); dotsEl = $('#dots');
    headTitle = $('#headTitle'); pinBtn = $('#pinBtn'); dndBtn = $('#dndBtn');

    pinBtn.innerHTML = window.icon('pin', 15);
    renderDnd();
    $('#prevView').innerHTML = window.icon('left', 16);
    $('#nextView').innerHTML = window.icon('right', 16);

    modules.forEach((m) => {
      const sec = document.createElement('section');
      sec.className = 'view'; sec.dataset.view = m.id;
      viewsEl.appendChild(sec);
      m.root = sec;
      m.mount(sec);
    });
    buildNav();
    applyNavStyle();
    on('settings', (k) => { if (k === 'navStyle') applyNavStyle(); if (k === 'clock24') tickClock(); if (k === 'dnd') renderDnd(); update(); updateCompact(); });

    initBattery();
    tickClock();
    setInterval(tickClock, 1000);

    const last = Store.get('lastView');
    show(active().some((m) => m.id === last) ? last : active()[0].id);

    // click en la píldora -> expandir y fijar
    $('#pill').addEventListener('click', () => setPinned(true));
    pinBtn.addEventListener('click', () => setPinned(!S.pinned));
    dndBtn.addEventListener('click', () => setSetting('dnd', !settings.dnd));
    $('#prevView').addEventListener('click', () => step(-1));
    $('#nextView').addEventListener('click', () => step(1));

    // hover (lo detecta el proceso principal sondeando el cursor)
    window.api.onHover((h) => { S.hover = h; update(); });
    window.api.onForeground((v) => { S.inWindow = v; updateCompact(); });
    window.api.lastForeground().then((v) => { S.inWindow = !!v; updateCompact(); }).catch(() => {});
    window.api.onNotifyClick((viewId) => flash(viewId || 'todo', 9000));

    // enfoque en campos de texto => mantener abierta
    document.addEventListener('focusin', (e) => { if (e.target.matches('input, textarea')) { S.busy = true; update(); } });
    document.addEventListener('focusout', (e) => {
      if (e.target.matches('input, textarea')) setTimeout(() => {
        S.busy = document.activeElement && document.activeElement.matches('input, textarea'); update();
      }, 50);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { setPinned(false); document.activeElement && document.activeElement.blur(); }
      if (e.target.matches('input, textarea')) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    });

    // arrastrar archivos desde fuera => abrir en el Shelf
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e) || !isEnabled('shelf')) return;
      e.preventDefault();
      if (++depth === 1) { S.dragging = true; show('shelf'); update(); emit('dragstate', true); }
    });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      if (--depth <= 0) { depth = 0; S.dragging = false; update(); emit('dragstate', false); }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0; S.dragging = false; emit('dragstate', false);
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length && isEnabled('shelf')) { show('shelf'); emit('files', files); }
      update();
    });

    // informar al proceso principal del rectángulo de la isla (para hover / click-through)
    const report = () => {
      const r = islandEl.getBoundingClientRect();
      window.api.sendRect({ left: r.left, right: r.right, bottom: r.bottom });
    };
    new ResizeObserver(report).observe(islandEl);
    report();
  }

  function applyNavStyle() {
    document.body.dataset.nav = settings.navStyle;
  }

  window.Island = {
    Store, on, emit, register, start, show, flash, setPill, setSetting, settings, dayKey, pad,
    gadgets, isEnabled, setEnabled,
    get expanded() { return S.expanded; },
    get current() { return current && current.id; },
    notify: (title, body, view) => { if (!settings.dnd) window.api.notify(title, body, view); },
  };
})();
