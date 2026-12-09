'use strict';
// Launcher: accesos directos editables para apps y webs del día a día.
(() => {
  const { icon } = window;
  const I = window.Island;
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const DEFAULTS = [
    { id: '1', name: 'Portada Alta', target: 'https://ciclos.iesportada.org', color: '#30d158' },
    { id: '2', name: 'Moodle Centros', target: 'https://educacionadistancia.juntadeandalucia.es/centros/malaga/', color: '#ff9f0a' },
    { id: '3', name: 'Classroom', target: 'https://classroom.google.com', color: '#0a84ff' },
    { id: '4', name: 'GitHub', target: 'https://github.com', color: '#d1d1d6' },
    { id: '5', name: 'VS Code', target: 'code', color: '#38bdf8' },
    { id: '6', name: 'Terminal', target: 'wt', color: '#bf5af2' },
  ];

  let items = I.Store.get('launcherItems', DEFAULTS);
  let editing = false;
  let adding = false;
  let el = {};

  const save = () => I.Store.set('launcherItems', items);

  function render() {
    el.wrap.classList.toggle('adding', adding);
    el.editBtn.textContent = editing ? 'Done' : 'Edit';
    el.grid.innerHTML = items.map((it) =>
      `<button class="ltile" data-id="${esc(String(it.id))}" style="--lc:${it.color || '#30d158'}" title="${esc(it.target)}">` +
        `<span class="ldot"></span><span class="lname">${esc(it.name)}</span>` +
        (editing ? `<span class="lrm" data-rm="${esc(String(it.id))}">${icon('x', 11)}</span>` : '') +
      `</button>`).join('');
  }

  I.register({
    id: 'launcher', order: 9, label: 'Launcher', icon: 'grid', accent: '#30d158', height: 224, titleHTML: 'Launcher',
    mount(root) {
      root.innerHTML = `
        <div class="lch-mod">
          <div class="lch-main">
            <div class="mod-bar">
              <span class="mod-sub">Quick apps & links</span>
              <div style="display:flex;gap:6px">
                <button class="chip-btn" data-add>${icon('plus', 11)} Add</button>
                <button class="chip-btn" data-edit>Edit</button>
              </div>
            </div>
            <div class="lgrid"></div>
          </div>

          <div class="lch-form">
            <div class="tf-top">
              <input class="tf-text l-name" placeholder="Name (e.g. YouTube, Spotify)" maxlength="28">
              <button class="btn accent" data-save>Save</button>
              <button class="round sm" data-cancel>${icon('x', 14)}</button>
            </div>
            <input class="tf-text l-target" placeholder="URL (https://...) or command (code, wt, calc)">
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = { wrap: q('.lch-mod'), grid: q('.lgrid'), editBtn: q('[data-edit]'), fName: q('.l-name'), fTarget: q('.l-target') };

      q('[data-add]').onclick = () => { adding = true; editing = false; el.fName.value = ''; el.fTarget.value = ''; render(); el.fName.focus(); };
      el.editBtn.onclick = () => { editing = !editing; render(); };
      q('[data-cancel]').onclick = () => { adding = false; render(); };

      const doSave = () => {
        const name = el.fName.value.trim();
        const target = el.fTarget.value.trim();
        if (!name || !target) return;
        const colors = ['#30d158', '#38bdf8', '#ff9f0a', '#bf5af2', '#ff375f', '#64d2ff'];
        items.push({ id: String(Date.now()), name, target, color: colors[items.length % colors.length] });
        save(); adding = false; render();
      };
      q('[data-save]').onclick = doSave;
      el.fTarget.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSave();
        if (e.key === 'Escape') { adding = false; render(); e.stopPropagation(); }
      });

      el.grid.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) {
          items = items.filter((x) => String(x.id) !== rm.dataset.rm);
          save(); render(); return;
        }
        if (editing) return;
        const tile = e.target.closest('.ltile'); if (!tile) return;
        const it = items.find((x) => String(x.id) === tile.dataset.id);
        if (it) window.api.launchApp(it.target);
      });

      render();
    },
  });
})();
