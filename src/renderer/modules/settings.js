'use strict';
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t, LANGUAGES } = window.I18n;

  I.register({
    id: 'settings', order: 99, label: t('set.label'), icon: 'gear', accent: '#d1d1d6', height: 334, titleHTML: t('set.title'),
    mount(root) {
      const sw = (k) => `<button class="sw" data-sw="${k}"></button>`;
      let mode = null; // null | 'moodle' | 'classroom'
      let profiles = [];
      let syncSt = { moodleUrl: '', moodleCount: 0, chromeProfile: '', googleClientId: '', hasClientSecret: false, googleConnected: false, lastSync: 0 };
      const langOpts = LANGUAGES.map((l) => `<option value="${l.code}">${l.name}</option>`).join('');

      root.innerHTML = `
        <div class="settings-wrap">
          <div class="settings">
            <div class="scard">
              <div class="srow head2">${t('set.general')}</div>
              <div class="srow"><span class="lbl">${t('set.hover')}</span>${sw('expandOnHover')}</div>
              <div class="srow"><span class="lbl">${t('set.slim')}</span>${sw('compactInWindow')}</div>
              <div class="srow"><span class="lbl">${t('set.clock24')}</span>${sw('clock24')}</div>
              <div class="srow"><span class="lbl">${t('set.nav')}</span>
                <div class="seg" data-seg="navStyle"><button data-v="icons">${t('set.icons')}</button><button data-v="dots">${t('set.dots')}</button></div></div>
              <div class="srow"><span class="lbl">${t('set.language')}</span><select class="sel sel-sm" data-lang>${langOpts}</select></div>
              <div class="srow" data-disprow hidden><span class="lbl">${t('set.display')}</span><select class="sel sel-sm" data-disp></select></div>
              <div class="srow" data-loginrow hidden><span class="lbl">${t('set.startup')}</span><button class="sw" data-login></button></div>
            </div>

            <div class="scol-r">
              <div class="scard">
                <div class="srow head2">${t('set.gadgets')}</div>
                <div class="ggrid"></div>
              </div>
              <div class="scard">
                <div class="srow head2">${t('set.sync')}</div>
                <div class="srow"><span class="lbl">Moodle / iCal</span><button class="status-pill" data-open="moodle">${t('set.setup')}</button></div>
                <div class="srow"><span class="lbl">Classroom</span><button class="status-pill" data-open="classroom">${t('set.setup')}</button></div>
              </div>
            </div>

            <div class="foot">
              <div class="foot-left">
                <button class="chip-btn" data-export>${t('set.export')}</button>
                <button class="chip-btn" data-import>${t('set.import')}</button>
                <button class="chip-btn" data-wizard>${t('set.wizard')}</button>
                <span class="sync-foot"></span>
              </div>
              <div class="foot-acts">
                <button class="chip-btn" data-syncnow>${icon('refresh', 11)} ${t('set.syncNow')}</button>
                <button class="btn danger" data-quit>${icon('power', 13)} ${t('set.quit')}</button>
              </div>
            </div>
          </div>

          <div class="sform" data-form="moodle">
            <div class="tf-top" style="align-items:flex-start">
              <textarea class="tf-area" rows="3" data-in="moodleUrl" placeholder="${t('set.moodlePh')}"></textarea>
              <div style="display:flex;flex-direction:column;gap:6px">
                <button class="btn accent" data-save-moodle>${t('set.saveSync')}</button>
                <button class="chip-btn" data-cancel style="height:28px">${t('set.cancel')}</button>
              </div>
            </div>
            <div class="tf-row">
              <span class="mod-sub">${t('set.openIn')}</span>
              <select class="sel" data-prof="moodle"></select>
            </div>
            <div class="tf-hint">${t('set.moodleHint')}</div>
            <div class="sync-msg" data-msg="moodle"></div>
          </div>

          <div class="sform" data-form="classroom">
            <div class="tf-top">
              <input class="tf-text" data-in="clientId" placeholder="${t('set.cidPh')}">
              <button class="btn accent" data-connect-google>${t('set.connect')}</button>
              <button class="round sm" data-cancel title="${t('set.cancel')}">${icon('x', 14)}</button>
            </div>
            <div class="tf-row">
              <input class="tf-text" type="password" data-in="clientSecret" placeholder="${t('set.secPh')}">
              <button class="chip-btn" data-save-google>${t('set.save')}</button>
              <button class="chip-btn" data-disconnect-google hidden>${t('set.disconnect')}</button>
            </div>
            <div class="tf-row">
              <span class="mod-sub">${t('set.openIn')}</span>
              <select class="sel" data-prof="classroom"></select>
            </div>
            <div class="sync-msg" data-msg="classroom"></div>
          </div>
        </div>`;

      const wrap = root.querySelector('.settings-wrap');
      const gl = root.querySelector('.ggrid');
      const btnMoodle = root.querySelector('[data-open=moodle]');
      const btnClass = root.querySelector('[data-open=classroom]');
      const btnDisc = root.querySelector('[data-disconnect-google]');
      const btnConn = root.querySelector('[data-connect-google]');
      const syncFoot = root.querySelector('.sync-foot');
      const msgMoodle = root.querySelector('[data-msg=moodle]');
      const msgClass = root.querySelector('[data-msg=classroom]');
      const inMoodle = root.querySelector('[data-in=moodleUrl]');
      const inCid = root.querySelector('[data-in=clientId]');
      const inSec = root.querySelector('[data-in=clientSecret]');
      const profSels = root.querySelectorAll('[data-prof]');

      const langSel = root.querySelector('[data-lang]');
      langSel.value = I.settings.lang || window.I18n.lang;
      langSel.onchange = () => {
        I.setSetting('lang', langSel.value);
        window.api.setLang(langSel.value);
        sessionStorage.setItem('island:reopen', 'settings');
        location.reload();
      };

      const fillProfiles = () => {
        const cur = syncSt.chromeProfile || '';
        const opts = `<option value="">${t('ob.defBrowser')}</option>` +
          profiles.map((p) => `<option value="${p.id.replace(/"/g, '&quot;')}">${p.label.replace(/</g, '&lt;')}</option>`).join('');
        profSels.forEach((sel) => {
          sel.innerHTML = opts;
          const exact = profiles.find((p) => p.id === cur) || profiles.find((p) => cur && p.id.endsWith(':' + cur));
          sel.value = exact ? exact.id : '';
        });
      };

      const tileHTML = (g) =>
        `<button class="gtile ${g.on ? 'on' : ''}" data-gadget="${g.id}" style="--gc:${g.accent || '#30d158'}">` +
        `${icon(g.icon || 'gear', 13)}<span>${g.label}</span></button>`;

      const drawGadgets = () => {
        const list = I.gadgets();
        const core = list.filter((g) => g.core);
        const extras = list.filter((g) => !g.core);
        gl.innerHTML = core.map(tileHTML).join('') +
          (extras.length ? `<div class="gdiv">${t('set.extras')}</div>` + extras.map(tileHTML).join('') : '');
      };

      const refresh = () => {
        root.querySelectorAll('[data-sw]').forEach((b) => b.classList.toggle('on', !!I.settings[b.dataset.sw]));
        root.querySelectorAll('[data-seg] button').forEach((b) => b.classList.toggle('on', I.settings.navStyle === b.dataset.v));
        drawGadgets();
        const mc = syncSt.moodleCount || (syncSt.moodleUrl ? 1 : 0);
        btnMoodle.textContent = mc > 1 ? t('set.urls', { n: mc }) : mc === 1 ? t('set.active') : t('set.setup');
        btnMoodle.classList.toggle('on', mc > 0);
        btnClass.textContent = syncSt.googleConnected ? t('set.connected') : t('set.setup');
        btnClass.classList.toggle('on', !!syncSt.googleConnected);
        btnDisc.hidden = !syncSt.googleConnected;
        btnConn.textContent = syncSt.googleConnected ? t('set.reconnect') : t('set.connect');
        wrap.dataset.mode = mode || '';
      };

      const openMode = (m) => {
        mode = m;
        msgMoodle.textContent = '';
        msgClass.textContent = '';
        if (m === 'moodle') inMoodle.value = syncSt.moodleUrl || '';
        if (m === 'classroom') {
          inCid.value = syncSt.googleClientId || '';
          inSec.value = syncSt.hasClientSecret ? '__KEEP__' : '';
        }
        fillProfiles();
        refresh();
        if (m === 'moodle') inMoodle.focus();
        if (m === 'classroom') inCid.focus();
      };

      root.addEventListener('click', async (ev) => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.sw) I.setSetting(b.dataset.sw, !I.settings[b.dataset.sw]);
        else if (b.closest('[data-seg]')) I.setSetting('navStyle', b.dataset.v);
        else if (b.dataset.gadget) I.setEnabled(b.dataset.gadget, !I.isEnabled(b.dataset.gadget));
        else if (b.dataset.open) { openMode(b.dataset.open); return; }
        else if (b.hasAttribute('data-cancel')) { mode = null; }
        else if (b.hasAttribute('data-save-moodle')) {
          msgMoodle.textContent = t('set.syncingCal');
          const cfg = { moodleUrl: inMoodle.value };
          if (profiles.length > 0) cfg.chromeProfile = root.querySelector('[data-prof=moodle]').value;
          syncSt = await window.api.syncSave(cfg);
          const res = await window.api.syncNow();
          if (res && res.status) syncSt = res.status;
          msgMoodle.textContent = res && res.errors && res.errors.length
            ? res.errors.join(' · ')
            : t('set.syncedMsg', { n: (res?.tasks || []).length, m: syncSt.moodleCount || 0 });
        } else if (b.hasAttribute('data-save-google')) {
          const cfg = { googleClientId: inCid.value, googleClientSecret: inSec.value };
          if (profiles.length > 0) cfg.chromeProfile = root.querySelector('[data-prof=classroom]').value;
          syncSt = await window.api.syncSave(cfg);
          msgClass.textContent = t('set.credSaved');
        } else if (b.hasAttribute('data-connect-google')) {
          msgClass.textContent = t('ob.signInBrowser');
          const cfg = { googleClientId: inCid.value, googleClientSecret: inSec.value };
          if (profiles.length > 0) cfg.chromeProfile = root.querySelector('[data-prof=classroom]').value;
          syncSt = await window.api.syncSave(cfg);
          try {
            const out = await window.api.syncGoogleConnect();
            if (out && out.status) syncSt = out.status;
            const n = (out?.sync?.tasks || []).filter((tk) => tk.source === 'classroom').length;
            msgClass.textContent = t('set.classSynced', { n });
          } catch (e) {
            msgClass.textContent = String(e.message || e);
          }
        } else if (b.hasAttribute('data-disconnect-google')) {
          syncSt = await window.api.syncGoogleDisconnect();
          msgClass.textContent = t('set.classDisc');
        } else if (b.hasAttribute('data-export')) {
          const data = {};
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('island:')) data[k] = localStorage.getItem(k);
          }
          const ok = await window.api.backupExport(JSON.stringify({ app: 'dynamic-island-win', version: 1, data }, null, 2));
          if (ok) { syncFoot.textContent = t('set.backupSaved'); setTimeout(() => { syncFoot.textContent = ''; }, 2500); }
        } else if (b.hasAttribute('data-import')) {
          try {
            const parsed = await window.api.backupImport();
            if (parsed && parsed.data && typeof parsed.data === 'object') {
              for (const [k, v] of Object.entries(parsed.data)) {
                if (k.startsWith('island:') && typeof v === 'string') localStorage.setItem(k, v);
              }
              location.reload();
            }
          } catch { syncFoot.textContent = t('set.backupBad'); setTimeout(() => { syncFoot.textContent = ''; }, 2500); }
        } else if (b.hasAttribute('data-syncnow')) {
          syncFoot.textContent = t('set.syncing');
          const res = await window.api.syncNow();
          if (res && res.status) syncSt = res.status;
          syncFoot.textContent = res?.errors?.length
            ? res.errors[0]
            : t('set.syncedShort', { n: res?.tasks?.length || 0 });
          setTimeout(() => { syncFoot.textContent = ''; }, 3500);
        } else if (b.hasAttribute('data-wizard')) {
          if (I.openOnboarding) I.openOnboarding();
          return;
        } else if (b.hasAttribute('data-login')) {
          const on = !b.classList.contains('on'); b.classList.toggle('on', on); window.api.setLogin(on);
        } else if (b.hasAttribute('data-quit')) window.api.quit();
        refresh();
      });

      refresh();
      window.api.syncStatus().then((st) => { if (st) { syncSt = st; fillProfiles(); refresh(); } }).catch(() => {});
      window.api.browserProfiles().then((list) => { if (Array.isArray(list)) { profiles = list; fillProfiles(); } }).catch(() => {});
      Promise.all([window.api.listDisplays(), window.api.getDisplay()]).then(([list, cur]) => {
        if (!Array.isArray(list) || list.length <= 1) return;
        const row = root.querySelector('[data-disprow]');
        const sel = root.querySelector('[data-disp]');
        sel.innerHTML = `<option value="">${t('set.primary')}</option>` +
          list.map((d) => `<option value="${d.id}">${d.label}</option>`).join('');
        sel.value = cur || '';
        sel.onchange = () => window.api.setDisplay(sel.value);
        row.hidden = false;
      }).catch(() => {});
      window.api.getLogin().then((v) => {
        if (v === null || v === undefined) return;
        root.querySelector('[data-loginrow]').hidden = false;
        root.querySelector('[data-login]').classList.toggle('on', !!v);
      }).catch(() => {});
    },
  });
})();
