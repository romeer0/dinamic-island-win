'use strict';
// Notes: bloc de notas rápido con autoguardado.
(() => {
  const { icon } = window;
  const I = window.Island;

  I.register({
    id: 'notes', order: 7, label: 'Notes', icon: 'file', accent: '#ffd60a', height: 224, titleHTML: 'Notes',
    mount(root) {
      root.innerHTML = `
        <div class="notes-mod">
          <div class="mod-bar">
            <span class="mod-sub n-cnt">0 chars</span>
            <div style="display:flex;gap:6px">
              <button class="chip-btn" data-copy>${icon('copy', 11)} Copy</button>
              <button class="chip-btn" data-clear>Clear</button>
            </div>
          </div>
          <textarea class="n-area" placeholder="Write quick notes, commands, reminders…"></textarea>
        </div>`;

      const area = root.querySelector('.n-area');
      const cnt = root.querySelector('.n-cnt');
      const copyBtn = root.querySelector('[data-copy]');

      const updateCnt = () => { cnt.textContent = `${area.value.length} chars`; };
      area.value = I.Store.get('quickNote', '');
      updateCnt();

      area.addEventListener('input', () => {
        I.Store.set('quickNote', area.value);
        updateCnt();
      });
      copyBtn.onclick = () => {
        if (!area.value) return;
        window.api.writeClipboard(area.value);
        copyBtn.innerHTML = `${icon('check', 11)} Copied`;
        setTimeout(() => { copyBtn.innerHTML = `${icon('copy', 11)} Copy`; }, 900);
      };
      root.querySelector('[data-clear]').onclick = () => {
        area.value = '';
        I.Store.set('quickNote', '');
        updateCnt();
        area.focus();
      };
    },
  });
})();
