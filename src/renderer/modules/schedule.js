'use strict';
// Schedule: horario semanal de clases (L–V) con clase actual y siguiente.
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const DAYS = window.I18n.weekdays;
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toMin = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return h * 60 + m; };

  let classes = I.Store.get('schedule', []);
  let selDay = (() => { const d = new Date().getDay(); return d >= 1 && d <= 5 ? d : 1; })();
  let adding = false;
  let holidaysByDate = {};
  let holMeta = { countryCode: '', regionCode: '' };
  let el = {};
  let tickTimer = 0;

  function syncTimer() {
    const need = !!(I.expanded && I.current === 'schedule' && !adding);
    if (need && !tickTimer) tickTimer = setInterval(() => { if (!adding) render(); }, 30000);
    else if (!need && tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
  }

  if (I.Store.get('gadgets', {}).schedule === undefined) {
    window.api.scheduleGet().then((priv) => {
      if (Array.isArray(priv) && priv.length > 0) {
        classes = priv;
        I.Store.set('schedule', classes);
        if (I.Store.get('gadgets', {}).schedule === undefined) I.setEnabled('schedule', true);
        if (el.list) render();
      }
    }).catch(() => {});
  }

  const save = () => {
    I.Store.set('schedule', classes);
    window.api.scheduleSave(classes).catch(() => {});
  };

  function schoolWeekDate(dayId) {
    const now = new Date();
    const wd = now.getDay();
    const monOffset = wd === 6 ? 2 : wd === 0 ? 1 : -(wd - 1);
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + monOffset + (dayId - 1));
    return I.dayKey(d);
  }

  async function loadHolidays(loc) {
    const targetLoc = loc || I.Store.get('weatherLoc', null);
    const y1 = new Date().getFullYear();
    const y2 = Number(schoolWeekDate(5).slice(0, 4));
    const years = y2 !== y1 ? [y1, y2] : [y1];
    try {
      const results = await Promise.all(years.map((y) => window.api.holidaysGet(targetLoc, y)));
      const map = {};
      for (const r of results) {
        if (!r) continue;
        if (r.countryCode) holMeta = { countryCode: r.countryCode, regionCode: r.regionCode || '' };
        for (const h of (r.holidays || [])) map[h.date] = h;
      }
      holidaysByDate = map;
      if (el.list) render();
    } catch { /* offline fallback */ }
  }

  function render() {
    el.wrap.classList.toggle('adding', adding);
    el.days.querySelectorAll('button').forEach((b) => {
      const id = Number(b.dataset.d);
      const dObj = DAYS.find((x) => x.id === id);
      const h = holidaysByDate[schoolWeekDate(id)];
      b.classList.toggle('on', id === selDay);
      b.classList.toggle('hol', !!h);
      b.title = h ? `${dObj?.name || ''} · ${h.localName || h.name}` : (dObj?.name || '');
    });

    const regLbl = holMeta.regionCode || holMeta.countryCode || '';
    el.reg.textContent = regLbl;
    el.reg.hidden = !regLbl;

    const now = new Date();
    const todayId = now.getDay();
    const todayHol = holidaysByDate[I.dayKey(now)];
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const todayList = classes.filter((c) => c.day === todayId).sort((a, b) => toMin(a.start) - toMin(b.start));
    const cur = todayList.find((c) => nowMin >= toMin(c.start) && nowMin < toMin(c.end));
    const next = todayList.find((c) => toMin(c.start) > nowMin);

    if (todayHol) {
      el.banner.innerHTML = `<span class="sch-hol">${esc(t('sch.holiday'))}: <b>${esc(todayHol.localName || todayHol.name)}</b></span>` +
        `<span class="sch-next">${esc(t('sch.noClassesHol'))}</span>`;
    } else if (todayId === 0 || todayId === 6) {
      el.banner.innerHTML = `<span class="sch-next">${esc(t('sch.weekend'))}</span>`;
    } else if (cur) {
      const left = toMin(cur.end) - nowMin;
      el.banner.innerHTML = `<span class="sch-now">${esc(t('sch.now'))}: <b>${esc(cur.name)}</b> (${esc(t('sch.left', { m: left }))})</span>` +
        (next ? `<span class="sch-next">${esc(t('sch.next'))}: ${esc(next.name)} ${next.start}</span>` : '');
    } else if (next) {
      const until = toMin(next.start) - nowMin;
      el.banner.innerHTML = `<span class="sch-now">${esc(t('sch.next'))}: <b>${esc(next.name)}</b> ${esc(t('sch.in', { m: until }))} (${next.start})</span>`;
    } else {
      el.banner.innerHTML = `<span class="sch-next">${esc(t('sch.noMore'))}</span>`;
    }

    const selHol = holidaysByDate[schoolWeekDate(selDay)];
    el.hstrip.hidden = !selHol;
    if (selHol) {
      el.hstrip.textContent = `${t('sch.noClassesDay')} · ${selHol.localName || selHol.name}`;
    }

    const dayList = classes.filter((c) => c.day === selDay).sort((a, b) => toMin(a.start) - toMin(b.start));
    el.empty.hidden = dayList.length > 0;
    el.list.hidden = dayList.length === 0;
    el.list.classList.toggle('is-holiday', !!selHol);
    el.list.innerHTML = dayList.map((c) => {
      const active = !selHol && c.day === todayId && nowMin >= toMin(c.start) && nowMin < toMin(c.end);
      return `<li class="sch-row${active ? ' now' : ''}">` +
        `<span class="sch-t">${c.start}–${c.end}</span>` +
        `<span class="sch-n">${esc(c.name)}</span>` +
        `<button class="cdel" data-rm="${c.id}" title="${esc(t('sch.delete'))}">${icon('x', 12)}</button>` +
      `</li>`;
    }).join('');
  }

  I.register({
    id: 'schedule', order: 8, label: t('sch.label'), icon: 'calendar', accent: '#5e5ce6', height: 232, titleHTML: t('sch.title'),
    mount(root) {
      root.innerHTML = `
        <div class="sch-mod">
          <div class="sch-main">
            <div class="mod-bar">
              <div class="sch-days">${DAYS.map((d) => `<button class="chip-btn" data-d="${d.id}">${d.lbl}</button>`).join('')}</div>
              <div style="display:flex;gap:6px;align-items:center">
                <span class="sch-reg" hidden></span>
                <button class="chip-btn" data-add>${icon('plus', 11)} ${t('sch.add')}</button>
              </div>
            </div>
            <div class="sch-banner"></div>
            <div class="sch-hstrip" hidden></div>
            <div class="mod-panel">
              <ul class="sch-list"></ul>
              <div class="empty">${icon('calendar', 28)}<div>${t('sch.empty')}</div></div>
            </div>
          </div>

          <div class="sch-form">
            <div class="tf-top">
              <input class="tf-text sch-in" placeholder="${t('sch.subjPh')}" maxlength="50">
              <button class="btn accent" style="--a:#5e5ce6;color:#fff" data-save>${t('sch.save')}</button>
              <button class="round sm" data-cancel>${icon('x', 14)}</button>
            </div>
            <div class="tf-row">
              <input type="time" class="sch-s" value="08:15">
              <span style="color:#8e8e93">→</span>
              <input type="time" class="sch-e" value="09:15">
              <span class="mod-sub" style="margin-left:auto">${t('sch.dayLbl')}: <b class="sch-dlbl"></b></span>
            </div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = {
        wrap: q('.sch-mod'), days: q('.sch-days'), reg: q('.sch-reg'), banner: q('.sch-banner'), hstrip: q('.sch-hstrip'),
        list: q('.sch-list'), empty: q('.empty'),
        fName: q('.sch-in'), fStart: q('.sch-s'), fEnd: q('.sch-e'), fDayLbl: q('.sch-dlbl'),
      };

      el.days.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        selDay = Number(b.dataset.d); render();
      });
      q('[data-add]').onclick = () => {
        adding = true; el.fName.value = '';
        el.fDayLbl.textContent = (DAYS.find((d) => d.id === selDay) || DAYS[0]).name;
        render(); el.fName.focus();
      };
      q('[data-cancel]').onclick = () => { adding = false; render(); };
      const doSave = () => {
        const name = el.fName.value.trim();
        if (!name) { el.fName.focus(); return; }
        classes.push({ id: Date.now() + Math.random(), day: selDay, start: el.fStart.value || '08:15', end: el.fEnd.value || '09:15', name });
        save(); adding = false; render();
      };
      q('[data-save]').onclick = doSave;
      el.fName.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSave();
        if (e.key === 'Escape') { adding = false; render(); e.stopPropagation(); }
      });
      el.list.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]'); if (!rm) return;
        classes = classes.filter((c) => String(c.id) !== rm.dataset.rm);
        save(); render();
      });

      window.api.scheduleGet().then((priv) => {
        if (Array.isArray(priv)) {
          classes = priv;
          I.Store.set('schedule', classes);
          if (classes.length > 0 && I.Store.get('gadgets', {}).schedule === undefined) {
            I.setEnabled('schedule', true);
          }
          render();
        } else if (classes.length > 0) {
          window.api.scheduleSave(classes).catch(() => {});
        }
      }).catch(() => {});

      I.on('weather:loc', (newLoc) => loadHolidays(newLoc));
      I.on('expanded', syncTimer);
      I.on('view', syncTimer);
      loadHolidays();

      render();
      syncTimer();
    },
    onShow() { if (el.list && !adding) render(); syncTimer(); },
  });
})();
