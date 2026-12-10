'use strict';
// Stats: monitor ligero de CPU, RAM y tiempo encendido (solo sondea al estar visible).
(() => {
  const I = window.Island;
  const { t } = window.I18n;
  let el = {};
  let pollTimer = 0;

  function syncTimer() {
    const need = !!(I.expanded && I.current === 'stats');
    if (need && !pollTimer) pollTimer = setInterval(poll, 2000);
    else if (!need && pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
  }

  function fmtUptime(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  async function poll() {
    try {
      const s = await window.api.sysStats();
      el.cpuVal.textContent = `${s.cpu}%`;
      el.cpuRing.style.setProperty('--p', String(s.cpu / 100));
      el.ramVal.textContent = `${s.memPct}%`;
      el.ramSub.textContent = `${s.memUsedGb} / ${s.memTotalGb} GB`;
      el.ramRing.style.setProperty('--p', String(s.memPct / 100));
      el.upVal.textContent = fmtUptime(s.uptimeSec);
    } catch { /* ignorar */ }
  }

  I.register({
    id: 'stats', order: 10, label: t('stt.label'), icon: 'activity', accent: '#ff375f', height: 214, titleHTML: t('stt.title'),
    mount(root) {
      root.innerHTML = `
        <div class="stats-grid">
          <div class="stat-card" style="--sc:#ff375f">
            <div class="st-ring-w">
              <svg viewBox="0 0 64 64"><circle class="st-tr" cx="32" cy="32" r="26"/><circle class="st-fg cpu-r" cx="32" cy="32" r="26"/></svg>
              <span class="st-v cpu-v">0%</span>
            </div>
            <div class="st-lbl">CPU</div>
            <div class="st-sub">${t('stt.proc')}</div>
          </div>
          <div class="stat-card" style="--sc:#38bdf8">
            <div class="st-ring-w">
              <svg viewBox="0 0 64 64"><circle class="st-tr" cx="32" cy="32" r="26"/><circle class="st-fg ram-r" cx="32" cy="32" r="26"/></svg>
              <span class="st-v ram-v">0%</span>
            </div>
            <div class="st-lbl">RAM</div>
            <div class="st-sub ram-sub">-- / -- GB</div>
          </div>
          <div class="stat-card" style="--sc:#30d158">
            <div class="st-up-v up-v">0m</div>
            <div class="st-lbl">${t('stt.uptime')}</div>
            <div class="st-sub">${t('stt.sess')}</div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = { cpuVal: q('.cpu-v'), cpuRing: q('.cpu-r'), ramVal: q('.ram-v'), ramRing: q('.ram-r'), ramSub: q('.ram-sub'), upVal: q('.up-v') };

      I.on('expanded', syncTimer);
      I.on('view', syncTimer);
    },
    onShow() { poll(); syncTimer(); },
  });
})();
