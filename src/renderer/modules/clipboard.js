'use strict';
// Clipboard: historial de los últimos 15 textos copiados.
(() => {
  const { icon } = window;
  const I = window.Island;
  const MAX = 15;
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let items = I.Store.get('clipHistory', []);
  let el = {};

  const save = () => I.Store.set('clipHistory', items);

  function addText(txt) {
    const clean = String(txt || '').trim();
    if (!clean) return;
    items = [clean, ...items.filter((x) => x !== clean)].slice(0, MAX);
    save();
    if (el.list) render();
  }

  function render() {
    el.empty.hidden = items.length > 0;
    el.list.hidden = items.length === 0;
    el.clear.disabled = items.length === 0;
    el.list.innerHTML = items.map((t, idx) =>
      `<li class="citem" data-i="${idx}" title="${esc(t.slice(0, 300))}">` +
        `<span class="ctxt">${esc(t.replace(/\s+/g, ' '))}</span>` +
        `<button class="cdel" data-rm="${idx}" title="Remove">${icon('x', 12)}</button>` +
      `</li>`).join('');
  }

  I.register({
    id: 'clipboard', order: 6, label: 'Clipboard', icon: 'copy', accent: '#64d2ff', height: 224, titleHTML: 'Clipboard',
    mount(root) {
      root.innerHTML = `
        <div class="clip-mod">
          <div class="mod-bar">
            <span class="mod-sub">Click any item to copy back</span>
            <button class="chip-btn" data-clear>Clear</button>
          </div>
          <div class="mod-panel">
            <ul class="clist"></ul>
            <div class="empty">${icon('copy', 30)}<div>Copy text anywhere to save it here.</div></div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = { list: q('.clist'), empty: q('.empty'), clear: q('[data-clear]') };

      el.clear.onclick = () => { items = []; save(); render(); };
      el.list.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) {
          items.splice(Number(rm.dataset.rm), 1);
          save(); render(); return;
        }
        const li = e.target.closest('.citem');
        if (!li) return;
        const txt = items[Number(li.dataset.i)];
        if (!txt) return;
        window.api.writeClipboard(txt);
        li.classList.add('copied');
        setTimeout(() => li.classList.remove('copied'), 700);
      });

      window.api.onClipboard(addText);
      render();
    },
    onShow() { if (el.list) render(); },
  });
})();
