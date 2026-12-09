'use strict';
// Colors: cuentagotas de pantalla (EyeDropper API) + historial de colores.
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;

  let history = I.Store.get('colorHistory', ['#30d158', '#38bdf8', '#bf5af2', '#ff375f']);
  let currentHex = history[0] || '#30d158';
  let el = {};

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function hexToHsl(hex) {
    let [r, g, b] = hexToRgb(hex).map((v) => v / 255);
    const max = Math.max(r, g, b); const min = Math.min(r, g, b);
    let h = 0; let s = 0; const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
  }

  function setColor(hex, copyNow = false) {
    currentHex = hex.toLowerCase();
    history = [currentHex, ...history.filter((c) => c !== currentHex)].slice(0, 8);
    I.Store.set('colorHistory', history);
    if (copyNow) window.api.writeClipboard(currentHex);
    render();
  }

  function render() {
    const [r, g, b] = hexToRgb(currentHex);
    el.swatch.style.background = currentHex;
    el.hex.textContent = currentHex.toUpperCase();
    el.rgb.textContent = `rgb(${r}, ${g}, ${b})`;
    el.hsl.textContent = hexToHsl(currentHex);
    el.hist.innerHTML = history.map((c) =>
      `<button class="c-dot${c === currentHex ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('');
  }

  I.register({
    id: 'picker', order: 11, label: t('pck.label'), icon: 'pipette', accent: '#bf5af2', height: 214, titleHTML: t('pck.title'),
    mount(root) {
      root.innerHTML = `
        <div class="pk-mod">
          <div class="pk-left">
            <div class="pk-swatch"></div>
            <button class="btn accent" style="--a:#bf5af2;color:#fff" data-pick>${icon('pipette', 14)} ${t('pck.pick')}</button>
            <input type="color" class="pk-fb" hidden>
          </div>
          <div class="pk-right">
            <div class="pk-vals">
              <button class="pk-val" data-copy="hex"><span class="pk-k">HEX</span><b class="v-hex"></b></button>
              <button class="pk-val" data-copy="rgb"><span class="pk-k">RGB</span><b class="v-rgb"></b></button>
              <button class="pk-val" data-copy="hsl"><span class="pk-k">HSL</span><b class="v-hsl"></b></button>
            </div>
            <div class="pk-hist"></div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = { swatch: q('.pk-swatch'), hex: q('.v-hex'), rgb: q('.v-rgb'), hsl: q('.v-hsl'), hist: q('.pk-hist'), fb: q('.pk-fb') };

      q('[data-pick]').onclick = async () => {
        if (window.EyeDropper) {
          try {
            const res = await new window.EyeDropper().open();
            if (res && res.sRGBHex) setColor(res.sRGBHex, true);
          } catch { /* cancelado */ }
        } else {
          el.fb.value = currentHex;
          el.fb.click();
        }
      };
      el.fb.addEventListener('input', () => setColor(el.fb.value, true));

      root.querySelectorAll('[data-copy]').forEach((btn) => {
        btn.onclick = () => {
          const val = btn.querySelector('b').textContent;
          window.api.writeClipboard(val);
          btn.classList.add('copied');
          setTimeout(() => btn.classList.remove('copied'), 700);
        };
      });
      el.hist.addEventListener('click', (e) => {
        const d = e.target.closest('[data-c]');
        if (d) setColor(d.dataset.c, true);
      });

      render();
    },
  });
})();
