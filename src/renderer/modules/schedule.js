'use strict';
// Schedule: horario semanal de clases (L–V) con clase actual y siguiente.
(() => {
  const { icon } = window;
  const I = window.Island;
  const DAYS = [
    { id: 1, lbl: 'L', name: 'Lunes' },
    { id: 2, lbl: 'M', name: 'Martes' },
    { id: 3, lbl: 'X', name: 'Miércoles' },
    { id: 4, lbl: 'J', name: 'Jueves' },
    { id: 5, lbl: 'V', name: 'Viernes' },
  ];
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toMin = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return h * 60 + m; };

  let classes = I.Store.get('schedule', []);
  let selDay = (() => { const d = new Date().getDay(); return d >= 1 && d <= 5 ? d : 1; })();
  let adding = false;
  let el = {};

  const save = () => I.Store.set('schedule', classes);

  function render() {
    el.wrap.classList.toggle('adding', adding);
    el.days.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === selDay));

    const now = new Date();
    const todayId = now.getDay();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const todayList = classes.filter((c) => c.day === todayId).sort((a, b) => toMin(a.start) - toMin(b.start));
    const cur = todayList.find((c) => nowMin >= toMin(c.start) && nowMin < toMin(c.end));
    const next = todayList.find((c) => toMin(c.start) > nowMin);

    if (cur) {
      const left = toMin(cur.end) - nowMin;
      el.banner.innerHTML = `<span class="sch-now">Now: <b>${esc(cur.name)}</b> (${left}m left)</span>` +
        (next ? `<span class="sch-next">Next: ${esc(next.name)} ${next.start}</span>` : '');
    } else if (next) {
      const until = toMin(next.start) - nowMin;
      el.banner.innerHTML = `<span class="sch-now">Next: <b>${esc(next.name)}</b> in ${until}m (${next.start})</span>`;
    } else {
      el.banner.innerHTML = `<span class="sch-next">No more classes today</span>`;
    }

    const dayList = classes.filter((c) => c.day === selDay).sort((a, b) => toMin(a.start) - toMin(b.start));
    el.empty.hidden = dayList.length > 0;
    el.list.hidden = dayList.length === 0;
    el.list.innerHTML = dayList.map((c) => {
      const active = c.day === todayId && nowMin >= toMin(c.start) && nowMin < toMin(c.end);
      return `<li class="sch-row${active ? ' now' : ''}">` +
        `<span class="sch-t">${c.start}–${c.end}</span>` +
        `<span class="sch-n">${esc(c.name)}</span>` +
        `<button class="cdel" data-rm="${c.id}" title="Delete">${icon('x', 12)}</button>` +
      `</li>`;
    }).join('');
  }

  I.register({
    id: 'schedule', order: 8, label: 'Schedule', icon: 'calendar', accent: '#5e5ce6', height: 226, titleHTML: 'Schedule',
    mount(root) {
      root.innerHTML = `
        <div class="sch-mod">
          <div class="sch-main">
            <div class="mod-bar">
              <div class="sch-days">${DAYS.map((d) => `<button class="chip-btn" data-d="${d.id}">${d.lbl}</button>`).join('')}</div>
              <button class="chip-btn" data-add>${icon('plus', 11)} Add</button>
            </div>
            <div class="sch-banner"></div>
            <div class="mod-panel">
              <ul class="sch-list"></ul>
              <div class="empty">${icon('calendar', 28)}<div>No classes for this day.</div></div>
            </div>
          </div>

          <div class="sch-form">
            <div class="tf-top">
              <input class="tf-text sch-in" placeholder="Subject (e.g. Programación)" maxlength="50">
              <button class="btn accent" style="--a:#5e5ce6;color:#fff" data-save>Save</button>
              <button class="round sm" data-cancel>${icon('x', 14)}</button>
            </div>
            <div class="tf-row">
              <input type="time" class="sch-s" value="08:15">
              <span style="color:#8e8e93">→</span>
              <input type="time" class="sch-e" value="09:15">
              <span class="mod-sub" style="margin-left:auto">Day: <b class="sch-dlbl"></b></span>
            </div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = {
        wrap: q('.sch-mod'), days: q('.sch-days'), banner: q('.sch-banner'),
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

      render();
      setInterval(() => { if (I.expanded && I.current === 'schedule' && !adding) render(); }, 30000);
    },
    onShow() { if (el.list && !adding) render(); },
  });
})();
