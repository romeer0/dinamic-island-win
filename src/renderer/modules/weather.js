'use strict';
// Weather: previsión actual y por horas (Open-Meteo, detección automática de ciudad).
(() => {
  const { icon } = window;
  const I = window.Island;
  const { t } = window.I18n;
  const FALLBACK_LOC = { name: 'Madrid', country: 'ES', admin1: 'Madrid', lat: 40.4168, lon: -3.7038 };

  const storedLoc = I.Store.get('weatherLoc', null);
  let loc = storedLoc || { ...FALLBACK_LOC, name: t('wth.loading') };
  let needsAutoLoc = !storedLoc;
  let data = null;
  let loading = false;
  let editing = false;
  let errMsg = '';
  let el = {};

  function wmoInfo(code, isDay = 1) {
    const c = Number(code);
    if (c === 0) return { label: t('wth.c.clear'), ic: isDay ? 'sun' : 'moon', theme: isDay ? 'theme-sun' : 'theme-night' };
    if (c === 1) return { label: t('wth.c.mostlyClear'), ic: isDay ? 'cloudSun' : 'moon', theme: isDay ? 'theme-sun' : 'theme-night' };
    if (c === 2) return { label: t('wth.c.partly'), ic: isDay ? 'cloudSun' : 'cloud', theme: isDay ? 'theme-cloud' : 'theme-night' };
    if (c === 3) return { label: t('wth.c.overcast'), ic: 'cloud', theme: 'theme-cloud' };
    if (c === 45 || c === 48) return { label: t('wth.c.fog'), ic: 'fog', theme: 'theme-cloud' };
    if (c >= 51 && c <= 57) return { label: t('wth.c.drizzle'), ic: 'rain', theme: 'theme-rain' };
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { label: t('wth.c.rain'), ic: 'rain', theme: 'theme-rain' };
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { label: t('wth.c.snow'), ic: 'snow', theme: 'theme-cloud' };
    if (c >= 95) return { label: t('wth.c.storm'), ic: 'storm', theme: 'theme-storm' };
    return { label: t('wth.c.cloudy'), ic: 'cloud', theme: 'theme-cloud' };
  }

  function render() {
    el.card.classList.toggle('editing', editing);
    el.cityLabel.textContent = loc.name || t('wth.title');

    if (editing) {
      el.cityInput.value = loc.name || '';
      el.status.textContent = errMsg;
      return;
    }

    if (!data || !data.current) {
      el.card.className = 'w-card theme-night';
      el.heroIcon.innerHTML = icon('cloudSun', 34);
      el.temp.textContent = '--°';
      el.cond.textContent = loading ? t('wth.loading') : (errMsg || t('wth.noData'));
      el.hl.textContent = '';
      el.chips.innerHTML = '';
      el.hours.innerHTML = '';
      return;
    }

    const cur = data.current;
    const info = wmoInfo(cur.weather_code, cur.is_day);
    el.card.className = `w-card ${info.theme}`;
    el.heroIcon.innerHTML = icon(info.ic, 34);
    el.temp.textContent = `${Math.round(cur.temperature_2m)}°`;
    el.cond.textContent = info.label;

    const hi = data.daily?.temperature_2m_max?.[0];
    const lo = data.daily?.temperature_2m_min?.[0];
    el.hl.textContent = (hi !== undefined && lo !== undefined)
      ? t('wth.hl', { hi: Math.round(hi), lo: Math.round(lo) })
      : '';

    el.chips.innerHTML =
      `<span class="w-chip" title="${t('wth.feelsTitle')}">${t('wth.feels', { t: Math.round(cur.apparent_temperature) })}</span>` +
      `<span class="w-chip" title="${t('wth.humTitle')}">${icon('droplet', 11)} ${Math.round(cur.relative_humidity_2m)}%</span>` +
      `<span class="w-chip" title="${t('wth.windTitle')}">${icon('wind', 11)} ${Math.round(cur.wind_speed_10m)} km/h</span>`;

    // Próximas 5 horas desde la hora actual del proveedor
    const times = data.hourly?.time || [];
    const temps = data.hourly?.temperature_2m || [];
    const codes = data.hourly?.weather_code || [];
    const probs = data.hourly?.precipitation_probability || [];
    const days = data.hourly?.is_day || [];
    const nowIso = String(cur.time || '').slice(0, 13);
    let startIdx = times.findIndex((t) => String(t).slice(0, 13) > nowIso);
    if (startIdx < 0) startIdx = 0;

    const tiles = [];
    for (let i = startIdx; i < Math.min(times.length, startIdx + 5); i++) {
      const hh = String(times[i]).slice(11, 16);
      const hInfo = wmoInfo(codes[i], days[i] ?? 1);
      const pop = Number(probs[i] || 0);
      tiles.push(
        `<div class="w-hr">` +
          `<span class="w-ht">${hh}</span>` +
          `<span class="w-hic">${icon(hInfo.ic, 16)}</span>` +
          `<span class="w-htemp">${Math.round(temps[i])}°</span>` +
          `<span class="w-hpop">${pop >= 10 ? pop + '%' : ''}</span>` +
        `</div>`,
      );
    }
    el.hours.innerHTML = tiles.join('');
  }

  async function refreshWeather() {
    if (loading) return;
    loading = true;
    errMsg = '';
    el.refreshBtn?.classList.add('spin');
    render();
    try {
      data = await window.api.weatherFetch({ lat: loc.lat, lon: loc.lon });
    } catch {
      errMsg = t('wth.offline');
    } finally {
      loading = false;
      el.refreshBtn?.classList.remove('spin');
      render();
    }
  }

  async function saveCity() {
    const q = el.cityInput.value.trim();
    if (!q) { editing = false; render(); return; }
    el.status.textContent = t('wth.searching');
    try {
      const hit = await window.api.weatherGeocode(q);
      if (!hit) { el.status.textContent = t('wth.notFound'); return; }
      loc = hit;
      I.Store.set('weatherLoc', loc);
      I.emit('weather:loc', loc);
      editing = false;
      errMsg = '';
      data = null;
      refreshWeather();
    } catch {
      el.status.textContent = t('wth.fail');
    }
  }

  I.register({
    id: 'weather', order: 4, label: t('wth.label'), icon: 'sun', accent: '#38bdf8', height: 224, titleHTML: t('wth.title'),
    mount(root) {
      root.innerHTML = `
        <div class="w-card theme-night">
          <div class="w-main">
            <div class="w-top">
              <div class="w-left">
                <div class="w-icon"></div>
                <div>
                  <div class="w-temp-row">
                    <span class="w-temp">--°</span>
                    <button class="w-city" title="${t('wth.changeCity')}">${icon('mapPin', 12)}<span class="w-city-txt"></span></button>
                  </div>
                  <div class="w-sub">
                    <span class="w-cond">${t('wth.loading')}</span>
                    <span class="w-hl"></span>
                  </div>
                </div>
              </div>
              <div class="w-right">
                <div class="w-chips"></div>
                <button class="icon-btn w-ref" title="${t('wth.refresh')}">${icon('refresh', 13)}</button>
              </div>
            </div>
            <div class="w-hours"></div>
          </div>

          <div class="w-search">
            <div class="tf-top">
              <input class="tf-text w-in" placeholder="${t('wth.cityPh')}" maxlength="60">
              <button class="btn accent" data-wa="save">${t('wth.save')}</button>
              <button class="round sm" data-wa="cancel" title="${t('wth.cancel')}">${icon('x', 14)}</button>
            </div>
            <div class="sync-msg w-msg"></div>
          </div>
        </div>`;

      const q = (s) => root.querySelector(s);
      el = {
        card: q('.w-card'),
        heroIcon: q('.w-icon'),
        temp: q('.w-temp'),
        cityBtn: q('.w-city'),
        cityLabel: q('.w-city-txt'),
        cond: q('.w-cond'),
        hl: q('.w-hl'),
        chips: q('.w-chips'),
        hours: q('.w-hours'),
        refreshBtn: q('.w-ref'),
        cityInput: q('.w-in'),
        status: q('.w-msg'),
      };

      el.refreshBtn.onclick = refreshWeather;
      el.cityBtn.onclick = () => {
        editing = true; errMsg = ''; render();
        el.cityInput.focus(); el.cityInput.select();
      };
      q('[data-wa=save]').onclick = saveCity;
      q('[data-wa=cancel]').onclick = () => { editing = false; errMsg = ''; render(); };
      el.cityInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveCity();
        if (e.key === 'Escape') { editing = false; errMsg = ''; render(); e.stopPropagation(); }
      });

      window.api.onSystemWake(() => refreshWeather());
      I.on('weather:loc', (newLoc) => {
        if (newLoc && Number.isFinite(newLoc.lat)) { loc = newLoc; I.Store.set('weatherLoc', loc); refreshWeather(); }
      });
      render();
      if (needsAutoLoc) {
        needsAutoLoc = false;
        window.api.weatherAutoLoc().then((auto) => {
          loc = auto || FALLBACK_LOC;
          I.Store.set('weatherLoc', loc);
          refreshWeather();
        }).catch(() => {
          loc = FALLBACK_LOC;
          refreshWeather();
        });
      } else {
        refreshWeather();
      }
      setInterval(refreshWeather, 30 * 60000);
    },
    onShow() { if (!data && !loading) refreshWeather(); },
  });
})();
