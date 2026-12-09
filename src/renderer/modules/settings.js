'use strict';
(() => {
  const { icon } = window;
  const I = window.Island;

  I.register({
    id: 'settings', order: 99, label: 'Settings', icon: 'gear', accent: '#d1d1d6', height: 298, titleHTML: 'Settings',
    mount(root) {
      const sw = (k) => `<button class="sw" data-sw="${k}"></button>`;
      let mode = null; // null | 'moodle' | 'classroom'
      let syncSt = { moodleUrl: '', moodleCount: 0, googleClientId: '', hasClientSecret: false, googleConnected: false, lastSync: 0 };

      root.innerHTML = `
        <div class="settings-wrap">
          <div class="settings">
            <div class="scard">
              <div class="srow head2">General</div>
              <div class="srow"><span class="lbl">Expand on hover</span>${sw('expandOnHover')}</div>
              <div class="srow"><span class="lbl">Slim bar in windows</span>${sw('compactInWindow')}</div>
              <div class="srow"><span class="lbl">24-hour clock</span>${sw('clock24')}</div>
              <div class="srow"><span class="lbl">Navigation</span>
                <div class="seg" data-seg="navStyle"><button data-v="icons">Icons</button><button data-v="dots">Dots</button></div></div>
              <div class="srow" data-loginrow hidden><span class="lbl">Launch at startup</span><button class="sw" data-login></button></div>
            </div>

            <div class="scol-r">
              <div class="scard">
                <div class="srow head2">Gadgets</div>
                <div class="ggrid"></div>
              </div>
              <div class="scard">
                <div class="srow head2">Sync</div>
                <div class="srow"><span class="lbl">Moodle / iCal</span><button class="status-pill" data-open="moodle">Setup</button></div>
                <div class="srow"><span class="lbl">Classroom</span><button class="status-pill" data-open="classroom">Setup</button></div>
              </div>
            </div>

            <div class="foot">
              <span class="sync-foot">Esc closes · ‹ › keys switch view</span>
              <div class="foot-acts">
                <button class="chip-btn" data-syncnow>${icon('refresh', 11)} Sync</button>
                <button class="btn danger" data-quit>${icon('power', 13)} Quit</button>
              </div>
            </div>
          </div>

          <div class="sform" data-form="moodle">
            <div class="tf-top" style="align-items:flex-start">
              <textarea class="tf-area" rows="3" data-in="moodleUrl" placeholder="One .ics URL per line (Moodle Centros, Portada Alta, Google Calendar)…"></textarea>
              <div style="display:flex;flex-direction:column;gap:6px">
                <button class="btn accent" data-save-moodle>Save & Sync</button>
                <button class="chip-btn" data-cancel style="height:28px">Cancel</button>
              </div>
            </div>
            <div class="tf-hint">Pega una URL .ics por línea (Calendario → Exportar calendario → Obtener URL).</div>
            <div class="sync-msg" data-msg="moodle"></div>
          </div>

          <div class="sform" data-form="classroom">
            <div class="tf-top">
              <input class="tf-text" data-in="clientId" placeholder="Google OAuth Client ID (...apps.googleusercontent.com)">
              <button class="btn accent" data-connect-google>Connect</button>
              <button class="round sm" data-cancel title="Cancel">${icon('x', 14)}</button>
            </div>
            <div class="tf-row">
              <input class="tf-text" type="password" data-in="clientSecret" placeholder="Client Secret (optional for Desktop OAuth)">
              <button class="chip-btn" data-save-google>Save</button>
              <button class="chip-btn" data-disconnect-google hidden>Disconnect</button>
            </div>
            <div class="tf-hint">Google Cloud Console → Classroom API → OAuth Client ID (Desktop app).</div>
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

      const drawGadgets = () => {
        gl.innerHTML = I.gadgets().map((g) =>
          `<button class="gtile ${g.on ? 'on' : ''}" data-gadget="${g.id}" style="--gc:${g.accent || '#30d158'}">` +
          `${icon(g.icon || 'gear', 13)}<span>${g.label}</span></button>`).join('');
      };

      const refresh = () => {
        root.querySelectorAll('[data-sw]').forEach((b) => b.classList.toggle('on', !!I.settings[b.dataset.sw]));
        root.querySelectorAll('[data-seg] button').forEach((b) => b.classList.toggle('on', I.settings.navStyle === b.dataset.v));
        drawGadgets();
        const mc = syncSt.moodleCount || (syncSt.moodleUrl ? 1 : 0);
        btnMoodle.textContent = mc > 1 ? `${mc} URLs` : mc === 1 ? 'Active' : 'Setup';
        btnMoodle.classList.toggle('on', mc > 0);
        btnClass.textContent = syncSt.googleConnected ? 'Connected' : 'Setup';
        btnClass.classList.toggle('on', !!syncSt.googleConnected);
        btnDisc.hidden = !syncSt.googleConnected;
        btnConn.textContent = syncSt.googleConnected ? 'Reconnect' : 'Connect';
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
          msgMoodle.textContent = 'Syncing calendars…';
          syncSt = await window.api.syncSave({ moodleUrl: inMoodle.value });
          const res = await window.api.syncNow();
          if (res && res.status) syncSt = res.status;
          msgMoodle.textContent = res && res.errors && res.errors.length
            ? res.errors.join(' · ')
            : `Synced ${(res?.tasks || []).length} tasks from ${syncSt.moodleCount || 0} calendar(s).`;
        } else if (b.hasAttribute('data-save-google')) {
          syncSt = await window.api.syncSave({ googleClientId: inCid.value, googleClientSecret: inSec.value });
          msgClass.textContent = 'Credentials saved.';
        } else if (b.hasAttribute('data-connect-google')) {
          msgClass.textContent = 'Complete sign-in in your browser…';
          syncSt = await window.api.syncSave({ googleClientId: inCid.value, googleClientSecret: inSec.value });
          try {
            const out = await window.api.syncGoogleConnect();
            if (out && out.status) syncSt = out.status;
            const n = (out?.sync?.tasks || []).filter((t) => t.source === 'classroom').length;
            msgClass.textContent = `Connected! Synced ${n} Classroom tasks.`;
          } catch (e) {
            msgClass.textContent = String(e.message || e);
          }
        } else if (b.hasAttribute('data-disconnect-google')) {
          syncSt = await window.api.syncGoogleDisconnect();
          msgClass.textContent = 'Google Classroom disconnected.';
        } else if (b.hasAttribute('data-syncnow')) {
          syncFoot.textContent = 'Syncing…';
          const res = await window.api.syncNow();
          if (res && res.status) syncSt = res.status;
          syncFoot.textContent = res?.errors?.length
            ? res.errors[0]
            : `Synced ${res?.tasks?.length || 0} tasks`;
          setTimeout(() => { syncFoot.textContent = 'Esc closes · ‹ › keys switch view'; }, 3500);
        } else if (b.hasAttribute('data-login')) {
          const on = !b.classList.contains('on'); b.classList.toggle('on', on); window.api.setLogin(on);
        } else if (b.hasAttribute('data-quit')) window.api.quit();
        refresh();
      });

      refresh();
      window.api.syncStatus().then((st) => { if (st) { syncSt = st; refresh(); } }).catch(() => {});
      window.api.getLogin().then((v) => {
        if (v === null || v === undefined) return;
        root.querySelector('[data-loginrow]').hidden = false;
        root.querySelector('[data-login]').classList.toggle('on', !!v);
      }).catch(() => {});
    },
  });
})();
