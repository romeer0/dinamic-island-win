'use strict';
// Reproductor multimedia integrado con Windows (SMTC) a través de smtc.ps1
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const pad = I.pad;
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };

  let st = { active: false, title: '', artist: '', playing: false, pos: 0, dur: 0, key: '' };
  let receivedAt = performance.now();
  let art = null;
  let muted = false;
  let timeTimer = 0;
  let el = {};

  function syncTimer() {
    const need = !!(st.playing && I.expanded && I.current === 'music');
    if (need && !timeTimer) timeTimer = setInterval(renderTime, 250);
    else if (!need && timeTimer) { clearInterval(timeTimer); timeTimer = 0; }
  }

  function position() {
    if (!st.active) return 0;
    let p = st.pos + (st.playing ? (performance.now() - receivedAt) / 1000 : 0);
    if (st.dur > 0) p = Math.min(p, st.dur);
    return p;
  }

  function renderStatic() {
    el.title.textContent = st.active && st.title ? st.title : t('mus.notPlaying');
    el.artist.textContent = st.active ? st.artist : '';
    el.play.innerHTML = icon(st.active && st.playing ? 'pause' : 'play', 26);
    el.img.hidden = !art;
    if (art) el.img.src = art;
    el.note.style.display = art ? 'none' : '';
    ['prev', 'play', 'next', 'lyrics'].forEach((k) => { el[k].disabled = !st.active; });
    el.bar.style.pointerEvents = st.active && st.dur > 0 ? 'auto' : 'none';
    I.setPill('playing', st.active && st.playing);
  }

  function renderTime() {
    const p = position();
    el.tl.textContent = fmt(p);
    el.tr.textContent = '-' + fmt(Math.max(0, st.dur - p));
    el.fill.style.width = st.dur > 0 ? `${Math.min(100, (p / st.dur) * 100)}%` : '0%';
  }

  function onMedia(m) {
    if (!m) return;
    const keyChanged = m.key !== st.key;
    if (!m.active || keyChanged) art = null;
    if (m.art) art = m.art;
    st = { active: !!m.active, title: m.title || '', artist: m.artist || '', playing: !!m.playing,
      pos: m.pos || 0, dur: m.dur || 0, key: m.key || '' };
    receivedAt = performance.now();
    renderStatic();
    renderTime();
    syncTimer();
  }

  I.register({
    id: 'music', order: 1, eager: true, label: t('mus.label'), icon: 'note', accent: '#ff375f', height: 214, titleHTML: '',
    mount(root) {
      root.innerHTML = `
        <div class="music">
          <div class="m-top">
            <div class="m-art"><img alt="" hidden><span class="note">${icon('note', 30)}</span></div>
            <div class="m-meta"><div class="m-title">${t('mus.notPlaying')}</div><div class="m-artist"></div></div>
          </div>
          <div class="m-prog"><span class="tl">00:00</span>
            <div class="bar"><span class="fill"></span></div><span class="tr">-00:00</span></div>
          <div class="m-ctrl">
            <button class="side" data-a="lyrics" title="${t('mus.lyrics')}">${icon('lyrics', 18)}</button>
            <div class="mid">
              <button data-a="prev" title="${t('mus.prev')}">${icon('prev', 24)}</button>
              <button class="play" data-a="toggle" title="${t('mus.play')}"></button>
              <button data-a="next" title="${t('mus.next')}">${icon('next', 24)}</button>
            </div>
            <button class="side" data-a="mute" title="${t('mus.mute')}">${icon('mute', 18)}</button>
          </div>
        </div>`;
      const q = (s) => root.querySelector(s);
      el = { title: q('.m-title'), artist: q('.m-artist'), img: q('.m-art img'), note: q('.note'),
        tl: q('.tl'), tr: q('.tr'), fill: q('.fill'), bar: q('.bar'), play: q('.play'),
        prev: q('[data-a=prev]'), next: q('[data-a=next]'), lyrics: q('[data-a=lyrics]'), mute: q('[data-a=mute]') };

      el.prev.onclick = () => window.api.media('prev');
      el.next.onclick = () => window.api.media('next');
      el.play.onclick = () => {
        window.api.media('toggle');
        st.playing = !st.playing; st.pos = position(); receivedAt = performance.now(); renderStatic(); syncTimer(); // respuesta inmediata
      };
      el.mute.onclick = () => {
        window.api.media('mute');
        muted = !muted; el.mute.innerHTML = icon(muted ? 'mute' : 'vol', 18);
      };
      el.mute.innerHTML = icon('vol', 18);
      el.lyrics.onclick = () => {
        const q2 = encodeURIComponent(`${st.title} ${st.artist} lyrics`);
        window.api.openExternal(`https://www.google.com/search?q=${q2}`);
      };
      el.bar.addEventListener('click', (e) => {
        const r = el.bar.getBoundingClientRect();
        const sec = ((e.clientX - r.left) / r.width) * st.dur;
        window.api.media('seek', sec);
        st.pos = sec; receivedAt = performance.now(); renderTime();
      });

      renderStatic();
      window.api.onMedia(onMedia);
      window.api.lastMedia().then(onMedia).catch(() => {});
      I.on('expanded', syncTimer);
      I.on('view', syncTimer);
    },
    onShow() { renderTime(); syncTimer(); },
  });
})();
