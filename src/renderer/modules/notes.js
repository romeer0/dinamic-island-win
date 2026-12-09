'use strict';
// Notes: bloc de notas rápido con autoguardado.
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;

  I.register({
    id: 'notes', order: 7, label: t('not.label'), icon: 'file', accent: '#ffd60a', height: 224, titleHTML: t('not.title'),
    mount(root) {
      root.innerHTML = `
        <div class="notes-mod">
          <div class="mod-bar">
            <span class="mod-sub n-cnt">${t('not.chars', { n: 0 })}</span>
            <div style="display:flex;gap:6px">
              <button class="chip-btn" data-copy>${icon('copy', 11)} ${t('not.copy')}</button>
              <button class="chip-btn" data-clear>${t('not.clear')}</button>
            </div>
          </div>
          <textarea class="n-area" placeholder="${t('not.ph')}"></textarea>
        </div>`;

      const area = root.querySelector('.n-area');
      const cnt = root.querySelector('.n-cnt');
      const copyBtn = root.querySelector('[data-copy]');

      const updateCnt = () => { cnt.textContent = t('not.chars', { n: area.value.length }); };
      area.value = I.Store.get('quickNote', '');
      updateCnt();

      area.addEventListener('input', () => {
        I.Store.set('quickNote', area.value);
        updateCnt();
      });
      copyBtn.onclick = () => {
        if (!area.value) return;
        window.api.writeClipboard(area.value);
        copyBtn.innerHTML = `${icon('check', 11)} ${t('not.copied')}`;
        setTimeout(() => { copyBtn.innerHTML = `${icon('copy', 11)} ${t('not.copy')}`; }, 900);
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
