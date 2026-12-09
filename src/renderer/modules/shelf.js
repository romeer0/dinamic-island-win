'use strict';
// Shelf: estante temporal de archivos. Guarda RUTAS (no copia nada).
//  - soltar archivos => se añaden
//  - clic => abre el archivo · arrastrar hacia fuera => copia nativa a otra app/carpeta
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const MAX = 40;
  let items = I.Store.get('shelf', []); // [{ path, name }]
  let el = {};
  const icons = new Map();

  const save = () => I.Store.set('shelf', items);
  const baseName = (p) => p.split(/[\\/]/).pop();

  async function iconFor(p) {
    if (!icons.has(p)) icons.set(p, await window.api.fileIcon(p));
    return icons.get(p);
  }

  async function render() {
    el.zone.classList.toggle('has', items.length > 0);
    el.list.innerHTML = '';
    for (const it of items) {
      const d = document.createElement('div');
      d.className = 'sitem'; d.draggable = true; d.title = it.path;
      d.innerHTML = `<img alt=""><div class="nm"></div>
        <div class="acts">
          <button data-a="copy" title="${t('shf.copy')}">${icon('copy', 12)}</button>
          <button data-a="show" title="${t('shf.show')}">${icon('folder', 12)}</button>
          <button data-a="rm" title="${t('shf.rm')}">${icon('x', 12)}</button>
        </div>`;
      d.querySelector('.nm').textContent = it.name;
      const img = d.querySelector('img');
      iconFor(it.path).then((u) => { if (u) img.src = u; else img.style.visibility = 'hidden'; });

      d.addEventListener('click', (e) => {
        const a = e.target.closest('button');
        if (!a) return window.api.openPath(it.path);
        if (a.dataset.a === 'copy') { window.api.copyFile(it.path); a.innerHTML = icon('check', 12); setTimeout(() => { a.innerHTML = icon('copy', 12); }, 900); }
        if (a.dataset.a === 'show') window.api.showInFolder(it.path);
        if (a.dataset.a === 'rm') { items = items.filter((x) => x.path !== it.path); save(); render(); }
      });
      d.addEventListener('dragstart', (e) => { e.preventDefault(); window.api.startDrag(it.path); });
      el.list.appendChild(d);
    }
  }

  function addFiles(files) {
    for (const f of files) {
      const p = window.api.pathForFile(f);
      if (p && !items.some((x) => x.path === p)) items.unshift({ path: p, name: baseName(p) });
    }
    items = items.slice(0, MAX);
    save(); render();
  }

  I.register({
    id: 'shelf', order: 2, label: t('shf.label'), icon: 'inbox', accent: '#bf5af2', height: 190, titleHTML: t('shf.title'),
    mount(root) {
      root.innerHTML = `
        <div class="shelf-zone">
          <button class="chip-btn shelf-clear">${t('shf.clear')}</button>
          <div class="empty">${icon('tray', 38)}
            <div class="t1">${t('shf.empty1')}</div>
            <div class="t2">${t('shf.empty2')}</div>
          </div>
          <div class="items"></div>
        </div>`;
      el = { zone: root.querySelector('.shelf-zone'), list: root.querySelector('.items') };
      root.querySelector('.shelf-clear').onclick = () => { items = []; save(); render(); };
      I.on('files', addFiles);
      I.on('dragstate', (v) => el.zone.classList.toggle('over', v));
      render();
      // limpia archivos que ya no existen
      window.api.existing(items.map((x) => x.path)).then((ok) => {
        const set = new Set(ok);
        if (set.size !== items.length) { items = items.filter((x) => set.has(x.path)); save(); render(); }
      }).catch(() => {});
    },
  });
})();
