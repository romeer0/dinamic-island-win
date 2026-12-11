'use strict';
// Stats: monitor ligero de CPU, RAM y tiempo encendido (solo sondea al estar visible).
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  let el = {};
  let pollTimer = 0;
  let boosting = false;
  let boostMsgUntil = 0;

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

  function applyStats(s) {
    if (!s) return;
    el.cpuVal.textContent = `${s.cpu}%`;
    el.cpuRing.style.setProperty('--p', String(s.cpu / 100));
    el.ramVal.textContent = `${s.memPct}%`;
    el.ramRing.style.setProperty('--p', String(s.memPct / 100));
    if (Date.now() >= boostMsgUntil) {
      el.ramSub.classList.remove('boosted');
      el.ramSub.textContent = `${s.memUsedGb} / ${s.memTotalGb} GB`;
    }
    el.upVal.textContent = fmtUptime(s.uptimeSec);
  }

  async function poll() {
    try { applyStats(await window.api.sysStats()); } catch { /* ignorar */ }
  }

  async function boostRam() {
    if (boosting) return;
    boosting = true;
    boostMsgUntil = Date.now() + 8000;
    el.boostBtn.disabled = true;
    el.boostBtn.classList.add('busy');
    el.ramSub.classList.add('boosted');
    el.ramSub.textContent = t('stt.cleaning');
    try {
      const res = await window.api.sysBoostRam();
      boostMsgUntil = Date.now() + 3400;
      if (res && res.stats) applyStats(res.stats);
      const freed = Number(res?.freedMb || 0);
      const closed = Number(res?.closed || 0);
      if (closed > 0) el.ramSub.textContent = t('stt.freed', { mb: Math.max(1, freed), n: closed });
      else if (freed >= 5) el.ramSub.textContent = t('stt.freedOnly', { mb: freed });
      else el.ramSub.textContent = t('stt.optimized');
      el.boostBtn.classList.remove('busy');
      el.boostBtn.classList.add('done');
      el.boostBtn.innerHTML = icon('check', 12);
      setTimeout(() => {
        el.boostBtn.classList.remove('done');
        el.boostBtn.innerHTML = icon('broom', 12);
      }, 1600);
      setTimeout(() => poll(), 3500);
    } catch {
      boostMsgUntil = 0;
      el.boostBtn.classList.remove('busy');
      poll();
    } finally {
      boosting = false;
      el.boostBtn.disabled = false;
    }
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
            <button class="ram-boost" data-boost title="${t('stt.cleanRam')}">${icon('broom', 12)}</button>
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
      el = { cpuVal: q('.cpu-v'), cpuRing: q('.cpu-r'), ramVal: q('.ram-v'), ramRing: q('.ram-r'), ramSub: q('.ram-sub'), upVal: q('.up-v'), boostBtn: q('[data-boost]') };

      el.boostBtn.onclick = boostRam;
      I.on('expanded', syncTimer);
      I.on('view', syncTimer);
    },
    onShow() { poll(); syncTimer(); },
  });
})();
