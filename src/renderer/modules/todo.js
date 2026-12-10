'use strict';
// TodoList con fecha/hora y recordatorios.
//  - Cada tarea puede tener fecha y hora de vencimiento.
//  - Al llegar la hora (con la app abierta) o al arrancar el PC si ya pasó: notificación de Windows,
//    la isla se abre sola y la píldora muestra un punto rojo.
//  - Si sigue pendiente, se vuelve a avisar cada REPEAT_MIN minutos hasta que la completes o borres.
//  - Las tareas completadas en días anteriores se purgan solas.
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const pad = I.pad;
  const REPEAT_MIN = 30;
  const DEFAULT_TIME = '09:00';
  const MONTHS = window.I18n.monthsShort;

  let tasks = I.Store.get('tasks', []); // { id, text, done, doneDay, due (ms|null), nextRemind (ms|0), extId?, source?, course? }
  let dismissed = new Set(I.Store.get('dismissedExt', []));
  let showDone = I.Store.get('showDone', true);
  let adding = false;
  let editing = false;
  let viewingId = null;
  let away = false;
  let el = {};

  const save = () => I.Store.set('tasks', tasks);
  const saveDismissed = () => I.Store.set('dismissedExt', Array.from(dismissed).slice(-200));
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
  const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const isLate = (t) => !t.done && t.due && t.due <= Date.now();

  function dueLabel(t) {
    if (!t.due) return '';
    const d = new Date(t.due);
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - t0.getTime()) / 86400000);
    const day = days === 0 ? window.I18n.t('td.today') : days === 1 ? window.I18n.t('td.tomorrow') : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return `${day} ${hhmm(t.due)}`;
  }

  function purge() {
    const before = tasks.length;
    tasks = tasks.filter((t) => !t.done || t.doneDay === I.dayKey());
    if (tasks.length !== before) save();
  }

  // ---------------------------------------------------------------- recordatorios
  function checkDue(opts = {}) {
    I.setPill('alert', tasks.some(isLate));
    if (I.current === 'todo' && !adding) render();
    if (away) return;

    const now = Date.now();
    const due = tasks.filter((t) => isLate(t) && (!t.nextRemind || t.nextRemind <= now));
    if (due.length) {
      due.forEach((t) => { t.nextRemind = now + REPEAT_MIN * 60000; });
      save();
      const body = due.slice(0, 4).map((tk) => `• ${tk.text}${tk.due ? ' (' + dueLabel(tk) + ')' : ''}`).join('\n');
      const title = (opts.startup || opts.wake)
        ? (due.length === 1 ? t('td.missed1') : t('td.missedN', { n: due.length }))
        : (due.length === 1 ? t('td.due1') : t('td.dueN', { n: due.length }));
      I.notify(title, body, 'todo');
      I.flash('todo', 9000);
    }
  }

  // ---------------------------------------------------------------- render
  function renderDetail(tk) {
    const badgeLetter = tk.source === 'portada' ? 'P' : tk.source === 'classroom' ? 'C' : 'M';
    el.dHead.innerHTML = (tk.source ? `<span class="src ${esc(tk.source)}">${badgeLetter}</span>` : '') +
      `<span class="td-course">${esc(tk.course || t('td.label'))}</span>` +
      (tk.due ? `<span class="due${isLate(tk) ? ' late' : ''}">${dueLabel(tk)}</span>` : '') +
      `<button class="round sm" data-a="close-detail" title="${t('ai.back')}">${icon('x', 14)}</button>`;
    el.dTitle.textContent = tk.fullTitle || tk.text;
    el.dDesc.textContent = tk.description || t('td.noDetails');
    el.dDesc.classList.toggle('muted', !tk.description);
    el.dOpen.hidden = !tk.url;
    if (tk.url) el.dOpen.textContent = tk.source === 'classroom' ? t('td.openClass') : t('td.openMoodle');
    el.dChk.textContent = tk.done ? t('td.markPending') : t('td.markDone');
  }

  function render() {
    const pending = tasks.filter((x) => !x.done).length;
    el.count.textContent = String(pending);
    el.sub.textContent = pending === 0 ? t('td.allDone') : pending === 1 ? t('td.oneToDo') : t('td.manyToDo');
    el.edit.disabled = tasks.length === 0;
    el.edit.classList.toggle('dim', !editing);
    el.edit.lastChild.textContent = editing ? t('td.done') : t('td.editTask');
    el.cal.classList.toggle('dot', showDone);
    el.todo.classList.toggle('adding', adding);
    el.todo.classList.toggle('editing', editing);

    const viewTask = viewingId && !adding && !editing ? tasks.find((x) => String(x.id) === String(viewingId)) : null;
    if (!viewTask && viewingId) viewingId = null;
    el.todo.classList.toggle('viewing', !!viewTask);
    if (viewTask) renderDetail(viewTask);

    const visible = tasks.filter((x) => showDone || !x.done).sort((a, b) =>
      (a.done - b.done) || ((a.due || Infinity) - (b.due || Infinity)));
    el.list.innerHTML = '';
    el.empty.hidden = visible.length > 0;
    el.list.hidden = visible.length === 0;
    for (const tk of visible) {
      const li = document.createElement('li');
      li.className = 'task' + (tk.done ? ' done' : '') + (isLate(tk) ? ' late' : '');
      li.dataset.id = tk.id;
      const badgeLetter = tk.source === 'portada' ? 'P' : tk.source === 'classroom' ? 'C' : 'M';
      const badge = tk.source
        ? `<span class="src ${esc(tk.source)}" title="${esc(tk.course || tk.source)}">${badgeLetter}</span>`
        : '';
      li.innerHTML = `<button class="chk" data-a="chk">${icon('check', 12)}</button>` +
        (editing
          ? `<input value="${esc(tk.text)}" maxlength="120"><button class="del" data-a="del" title="${t('td.delete')}">${icon('x', 14)}</button>`
          : `${badge}<span class="txt" title="${esc((tk.course ? tk.course + ': ' : '') + (tk.fullTitle || tk.text))}">${esc(tk.text)}</span><span class="due">${dueLabel(tk)}</span>`);
      el.list.appendChild(li);
    }
  }

  // ---------------------------------------------------------------- formulario
  const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function openForm() {
    adding = true; editing = false; viewingId = null;
    el.fText.value = ''; el.fDate.value = ''; el.fTime.value = '';
    render();
    el.fText.focus();
  }
  function closeForm() { adding = false; render(); }
  function saveForm() {
    const text = el.fText.value.trim();
    if (!text) { el.fText.focus(); return; }
    let due = null;
    if (el.fDate.value || el.fTime.value) {
      const [h, m] = (el.fTime.value || DEFAULT_TIME).split(':').map(Number);
      let d;
      if (el.fDate.value) {
        const [y, mo, da] = el.fDate.value.split('-').map(Number);
        d = new Date(y, mo - 1, da, h, m, 0, 0);
      } else { // solo hora: hoy, o mañana si ya pasó
        d = new Date(); d.setHours(h, m, 0, 0);
        if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      }
      due = d.getTime();
    }
    tasks.push({ id: Date.now() + Math.random(), text, done: false, doneDay: null, due, nextRemind: 0 });
    save(); adding = false; render(); checkDue();
  }

  function mergeSynced(res) {
    if (!res || !Array.isArray(res.tasks)) return;
    let changed = false;
    const incomingIds = new Set();

    for (const ext of res.tasks) {
      if (!ext.extId) continue;
      incomingIds.add(ext.extId);
      if (dismissed.has(ext.extId)) continue;
      const existing = tasks.find((t) => t.extId === ext.extId);
      if (existing) {
        const nextCourse = ext.course || '';
        const nextFull = ext.fullTitle || ext.text;
        const nextDesc = ext.description || '';
        const nextUrl = ext.url || '';
        if (
          existing.text !== ext.text ||
          existing.due !== ext.due ||
          existing.course !== nextCourse ||
          existing.fullTitle !== nextFull ||
          existing.description !== nextDesc ||
          existing.url !== nextUrl
        ) {
          existing.text = ext.text;
          existing.due = ext.due;
          existing.course = nextCourse;
          existing.fullTitle = nextFull;
          existing.description = nextDesc;
          existing.url = nextUrl;
          changed = true;
        }
        if (ext.done && !existing.done) {
          existing.done = true;
          existing.doneDay = I.dayKey();
          existing.nextRemind = 0;
          changed = true;
        }
      } else {
        tasks.push({
          id: Date.now() + Math.random(),
          extId: ext.extId,
          source: ext.source,
          course: ext.course || '',
          text: ext.text,
          fullTitle: ext.fullTitle || ext.text,
          description: ext.description || '',
          url: ext.url || '',
          done: !!ext.done,
          doneDay: ext.done ? I.dayKey() : null,
          due: ext.due || null,
          nextRemind: 0,
        });
        changed = true;
      }
    }

    if (Array.isArray(res.syncedPrefixes) && res.syncedPrefixes.length) {
      const before = tasks.length;
      tasks = tasks.filter((t) => {
        if (!t.extId) return true;
        const owned = res.syncedPrefixes.some((p) => t.extId.startsWith(p));
        return !owned || incomingIds.has(t.extId);
      });
      if (tasks.length !== before) changed = true;
    }

    if (changed) {
      purge();
      save();
      render();
      checkDue();
    }
  }

  I.register({
    id: 'todo', order: 3, eager: true, label: t('td.label'), icon: 'list', accent: '#30d158', height: 226,
    titleHTML: t('td.title'),
    mount(root) {
      root.innerHTML = `
        <div class="todo">
          <div class="left">
            <div class="count-row"><div class="count">0</div>
              <button class="cal" title="${t('td.toggleDone')}">${icon('calendar', 17)}</button></div>
            <div class="sub">${t('td.manyToDo')}</div>
            <div class="btns">
              <button class="btn" data-a="add"><span class="circ">${icon('plus', 13)}</span>${t('td.addTask')}</button>
              <button class="btn dim" data-a="edit">${icon('pencil', 15)}<span>${t('td.editTask')}</span></button>
            </div>
          </div>
          <div class="panel">
            <ul></ul>
            <div class="empty">${icon('list', 34)}<div>${t('td.empty')}</div></div>
          </div>
          <div class="tform">
            <div class="tf-top">
              <input class="tf-text" placeholder="${t('td.newPh')}" maxlength="120">
              <button class="btn accent" data-a="save">${t('td.save')}</button>
              <button class="round" data-a="cancel" title="${t('td.cancel')}">${icon('x', 15)}</button>
            </div>
            <div class="tf-row">
              <input type="date" class="tf-date">
              <input type="time" class="tf-time">
              <button class="chip-btn" data-q="today">${t('td.today')}</button>
              <button class="chip-btn" data-q="tomorrow">${t('td.tomorrow')}</button>
              <button class="chip-btn" data-q="none">${t('td.noDate')}</button>
            </div>
            <div class="tf-hint">${t('td.hint')}</div>
          </div>
          <div class="tdetail">
            <div class="td-head"></div>
            <div class="td-title"></div>
            <div class="td-desc"></div>
            <div class="td-acts">
              <button class="btn accent" data-a="open-url">${t('td.openMoodle')}</button>
              <button class="btn" data-a="detail-chk">${t('td.markDone')}</button>
            </div>
          </div>
        </div>`;
      const q = (s) => root.querySelector(s);
      el = { todo: q('.todo'), count: q('.count'), sub: q('.sub'), cal: q('.cal'), edit: q('[data-a=edit]'), addBtn: q('[data-a=add]'),
        list: q('ul'), empty: q('.empty'), fText: q('.tf-text'), fDate: q('.tf-date'), fTime: q('.tf-time'),
        dHead: q('.td-head'), dTitle: q('.td-title'), dDesc: q('.td-desc'),
        dOpen: q('[data-a=open-url]'), dChk: q('[data-a=detail-chk]') };

      el.addBtn.onclick = openForm;
      el.edit.onclick = () => { editing = !editing; viewingId = null; render(); };
      el.cal.onclick = () => { showDone = !showDone; I.Store.set('showDone', showDone); render(); };
      q('[data-a=save]').onclick = saveForm;
      q('[data-a=cancel]').onclick = closeForm;
      el.fText.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveForm();
        if (e.key === 'Escape') { closeForm(); e.stopPropagation(); }
      });
      root.querySelectorAll('[data-q]').forEach((b) => {
        b.onclick = () => {
          const d = new Date();
          if (b.dataset.q === 'none') { el.fDate.value = ''; el.fTime.value = ''; el.fText.focus(); return; }
          if (b.dataset.q === 'tomorrow') d.setDate(d.getDate() + 1);
          el.fDate.value = dateStr(d);
          if (!el.fTime.value) el.fTime.value = DEFAULT_TIME;
          el.fText.focus();
        };
      });

      el.list.addEventListener('click', (e) => {
        const li = e.target.closest('li');
        if (!li) return;
        const t = tasks.find((x) => String(x.id) === li.dataset.id);
        if (!t) return;
        const b = e.target.closest('button');
        if (!b) {
          if (!editing && !e.target.closest('input')) { viewingId = t.id; render(); }
          return;
        }
        if (b.dataset.a === 'chk') { t.done = !t.done; t.doneDay = t.done ? I.dayKey() : null; t.nextRemind = 0; }
        if (b.dataset.a === 'del') {
          if (t.extId) { dismissed.add(t.extId); saveDismissed(); }
          tasks = tasks.filter((x) => x !== t);
        }
        if (!tasks.length) editing = false;
        save(); render(); I.setPill('alert', tasks.some(isLate));
      });
      q('.tdetail').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const t = tasks.find((x) => String(x.id) === String(viewingId));
        if (b.dataset.a === 'close-detail') { viewingId = null; render(); return; }
        if (!t) return;
        if (b.dataset.a === 'open-url' && t.url) { window.api.openExternal(t.url, { school: true }); return; }
        if (b.dataset.a === 'detail-chk') {
          t.done = !t.done; t.doneDay = t.done ? I.dayKey() : null; t.nextRemind = 0;
          save(); render(); I.setPill('alert', tasks.some(isLate));
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && I.current === 'todo' && viewingId && !adding) {
          viewingId = null; render(); e.stopPropagation();
        }
      }, true);
      el.list.addEventListener('input', (e) => {
        const li = e.target.closest('li'); if (!li) return;
        const t = tasks.find((x) => String(x.id) === li.dataset.id);
        if (t) { t.text = e.target.value; save(); }
      });
      el.list.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

      window.api.onSystemAway((v) => { away = v; });
      window.api.onSystemWake(() => { purge(); checkDue({ wake: true }); });
      window.api.onSyncTasks(mergeSynced);

      purge();
      tasks.forEach((t) => { if (isLate(t)) t.nextRemind = 0; });
      render();
      I.setPill('alert', tasks.some(isLate));
      setTimeout(() => checkDue({ startup: true }), 1800); // avisa de lo atrasado al encender/arrancar
      setInterval(() => { purge(); checkDue(); }, 5000);
    },
    onShow() { if (el.list && !adding) render(); },
  });
})();
