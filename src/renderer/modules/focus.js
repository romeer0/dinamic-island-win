'use strict';
// Focus: temporizador / Pomodoro con cuenta atrás en la píldora colapsada.
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const pad = I.pad;

  let totalSec = 25 * 60;
  let remSec = 25 * 60;
  let running = false;
  let endAt = 0;
  let modeLabel = t('foc.focus');
  let tickTimer = 0;
  let el = {};

  function syncTimer() {
    if (running && !tickTimer) tickTimer = setInterval(tick, 250);
    else if (!running && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
  }

  const fmt = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

  function beep() {
    if (I.settings.dnd) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + 0.35);
      g.gain.setValueAtTime(0.14, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.42);
      setTimeout(() => ctx.close().catch(() => {}), 600);
    } catch { /* ignorar */ }
  }

  function render() {
    const s = Math.max(0, Math.ceil(remSec));
    el.time.textContent = fmt(s);
    el.mode.textContent = running ? `${modeLabel} · ${t('foc.running')}` : modeLabel;
    el.toggle.innerHTML = icon(running ? 'pause' : 'play', 16) + `<span>${running ? t('foc.pause') : t('foc.start')}</span>`;
    const ratio = totalSec > 0 ? Math.max(0, Math.min(1, s / totalSec)) : 0;
    el.ring.style.setProperty('--p', String(ratio));
    I.setPill('timer', running ? fmt(s) : '');
  }

  function setPreset(mins, label) {
    running = false;
    syncTimer();
    totalSec = mins * 60;
    remSec = totalSec;
    modeLabel = label;
    render();
  }

  function tick() {
    if (!running) { syncTimer(); return; }
    remSec = (endAt - Date.now()) / 1000;
    if (remSec <= 0) {
      running = false;
      syncTimer();
      remSec = 0;
      render();
      beep();
      I.notify(t('foc.finTitle', { m: modeLabel }), t('foc.finBody'), 'focus');
      I.flash('focus', 7000);
      return;
    }
    render();
  }

  I.register({
    id: 'focus', order: 5, label: t('foc.label'), icon: 'timer', accent: '#ff9f0a', height: 218, titleHTML: t('foc.title'),
    mount(root) {
      root.innerHTML = `
        <div class="focus">
          <div class="f-ring-wrap">
            <svg class="f-svg" viewBox="0 0 100 100">
              <circle class="f-track" cx="50" cy="50" r="42"/>
              <circle class="f-ring" cx="50" cy="50" r="42"/>
            </svg>
            <div class="f-center">
              <div class="f-time">25:00</div>
              <div class="f-mode">${t('foc.focus')}</div>
            </div>
          </div>
          <div class="f-right">
            <div class="f-presets">
              <button class="chip-btn" data-m="5" data-l="${t('foc.quick')}">5m</button>
              <button class="chip-btn" data-m="15" data-l="${t('foc.focus')}">15m</button>
              <button class="chip-btn" data-m="25" data-l="Pomodoro">25m</button>
              <button class="chip-btn" data-m="5" data-l="${t('foc.break')}">${t('foc.break')}</button>
            </div>
            <div class="f-ctrls">
              <button class="btn accent" style="--a:#ff9f0a" data-a="toggle"></button>
              <button class="round" data-a="reset" title="${t('foc.reset')}">${icon('reset', 15)}</button>
              <button class="chip-btn" data-d="-60">-1m</button>
              <button class="chip-btn" data-d="60">+1m</button>
            </div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = { time: q('.f-time'), mode: q('.f-mode'), ring: q('.f-ring'), toggle: q('[data-a=toggle]') };

      root.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.m) { setPreset(Number(b.dataset.m), b.dataset.l || 'Focus'); return; }
        if (b.dataset.d) {
          const delta = Number(b.dataset.d);
          remSec = Math.max(60, remSec + delta);
          if (running) endAt = Date.now() + remSec * 1000;
          else totalSec = Math.max(totalSec, remSec);
          render();
          return;
        }
        if (b.dataset.a === 'toggle') {
          if (remSec <= 0) remSec = totalSec;
          running = !running;
          if (running) endAt = Date.now() + remSec * 1000;
          syncTimer();
          render();
        } else if (b.dataset.a === 'reset') {
          running = false; syncTimer(); remSec = totalSec; render();
        }
      });

      render();
    },
  });
})();
