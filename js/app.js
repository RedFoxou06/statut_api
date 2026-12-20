(() => {
  'use strict';

  const API_URL = 'https://foxhub.redfoxou.dev/app.json';
  const INTERVAL_S = 900;
  const TIMEOUT_MS = 10000;
  const SLOW_MS = 1500;
  const STORE_KEY = 'api-status-history-v1';
  const RETENTION_MS = 7 * 864e5;
  const COMPACT_AT = 4000;
  const HOUR = 36e5;
  const PERIODS = { '1h': [HOUR, '1\u00a0h'], '6h': [6 * HOUR, '6\u00a0h'], '24h': [24 * HOUR, '24\u00a0h'], '7d': [168 * HOUR, '7\u00a0jours'] };
  const HTTP_TEXT = {
    200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified',
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests',
    500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout'
  };

  const $ = (id) => document.getElementById(id);
  const dtf = (o) => new Intl.DateTimeFormat('fr-FR', o);
  const fmtClock = dtf({ hour: '2-digit', minute: '2-digit' });
  const fmtDay = dtf({ day: 'numeric', month: 'short' });
  const fmtShort = dtf({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtFull = dtf({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
  const num = (v) => nf.format(Math.round(v));
  const ms = (v) => num(v) + '\u00a0ms';
  const sleep = (t) => new Promise(r => setTimeout(r, t));

  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const setMeta = (el, text, tone = '') => { el.dataset.tone = tone; setText(el, text); };
  function setValue(el, main, unit = '') {
    const key = main + '|' + unit;
    if (el.dataset.k === key) return;
    const first = el.dataset.k === undefined;
    el.dataset.k = key;
    el.innerHTML = '';
    el.append(main, ...(unit ? [Object.assign(document.createElement('span'), { className: 'unit', textContent: unit })] : []));
    if (!first || main !== '–') { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }
  function relTime(t) {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 5) return 'à l\u2019instant';
    if (s < 60) return 'il y a ' + s + '\u00a0s';
    if (s < 3600) return 'il y a ' + Math.floor(s / 60) + '\u00a0min';
    return 'il y a ' + Math.floor(s / 3600) + '\u00a0h';
  }

  let history = [];
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (Array.isArray(saved)) history = saved.filter(h => h && Number.isFinite(h.t));
  } catch {}
  let busy = false, remaining = INTERVAL_S, nextAt = Date.now() + INTERVAL_S * 1000, phase = 'idle';
  let last = null, doneTimer = 0;
  let period = '1h', hoverI = null, pinT = null, cs = null;
  const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  async function probe() {
    const r = { t: Date.now(), state: 'down', ms: null, http: null, count: null, problem: null };
    const hard = [], soft = [];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const start = performance.now();
    try {
      const res = await fetch(API_URL, { cache: 'no-store', signal: ctrl.signal });
      const text = await res.text();
      r.ms = Math.round(performance.now() - start);
      r.http = res.status;

      if (!res.ok) hard.push('API joignable : HTTP ' + res.status);
      if (r.ms > SLOW_MS) soft.push('Temps de réponse : ' + r.ms + ' ms (seuil ' + SLOW_MS + ' ms)');

      let json = null;
      try { json = JSON.parse(text); } catch { hard.push('JSON valide : Réponse illisible'); }
      if (json) {
        const apps = Array.isArray(json.apps) ? json.apps : null;
        if (!apps || !apps.length) hard.push('Liste « apps » présente : ' + (apps ? '0 entrées' : 'Absente'));
        if (apps) {
          r.count = apps.length;
          const bad = apps.filter(a => !a || typeof a.id !== 'string' || typeof a.name !== 'string').length;
          if (bad) hard.push('Chaque app a un id et un nom : ' + bad + ' invalide(s)');
          const dupes = apps.length - new Set(apps.map(a => a && a.id)).size;
          if (dupes) soft.push('Identifiants uniques : ' + dupes + ' doublon(s)');
        }
      }
    } catch (err) {
      hard.push('API joignable : ' + (err && err.name === 'AbortError' ? 'Délai dépassé (' + TIMEOUT_MS / 1000 + ' s)' : 'Requête impossible (réseau, DNS ou CORS)'));
    } finally {
      clearTimeout(timer);
    }
    r.state = hard.length ? 'down' : soft.length ? 'warn' : 'ok';
    r.problem = hard[0] || soft[0] || null;
    return r;
  }

  function renderLastCheck() {
    const el = $('lastCheck');
    setText(el, 'Dernière vérification : ' + (last ? relTime(last.t) : 'en cours…'));
    if (last) el.title = fmtFull.format(last.t);
  }

  function renderCtl() {
    $('ctl').dataset.phase = phase;
    let text = 'En attente', more = '· prochaine vérification dans ' + clock(remaining);
    if (phase === 'checking') { text = 'Vérification en cours…'; more = ''; }
    else if (phase === 'done') text = last.state === 'down' ? 'Vérification terminée : échec' : 'Vérification terminée en ' + last.ms + '\u00a0ms';
    setText($('ctlText'), text);
    setText($('ctlMore'), more);
    $('btn').setAttribute('aria-disabled', String(phase === 'checking'));
    setText($('btnLabel'), phase === 'checking' ? 'Vérification…' : 'Vérifier l\u2019API');
  }

  function renderResult(r) {
    $('ctl').dataset.result = r.state;
    $('badge').dataset.state = r.state;
    setText($('badgeText'), { ok: 'Opérationnelle', warn: 'Dégradée', down: 'Indisponible' }[r.state]);

    const alert = $('alert');
    alert.hidden = r.state === 'ok';
    if (!alert.hidden) {
      alert.dataset.tone = r.state === 'warn' ? 'warn' : 'bad';
      setText($('alertTitle'), r.state === 'warn' ? 'Service dégradé.' : 'API indisponible.');
      setText($('alertText'), r.problem + '.');
    }

    const code = r.http;
    setValue($('vHttp'), code == null ? '–' : String(code));
    $('vHttp').dataset.tone = code >= 400 ? 'bad' : '';
    setMeta($('mHttp'), code == null ? 'Aucune réponse' : HTTP_TEXT[code] || 'Réponse HTTP',
      code == null || code >= 400 ? 'bad' : code < 300 ? 'ok' : 'warn');

    const n = r.count;
    setValue($('vApps'), n == null ? '–' : num(n), n == null ? '' : n > 1 ? 'applications' : 'application');
    setMeta($('mApps'), n == null ? 'Donnée indisponible' : 'Applications disponibles');

    if (r.ms == null) { setValue($('vLat'), '–'); setMeta($('mLat'), 'Aucune mesure', 'bad'); }
    else {
      setValue($('vLat'), num(r.ms), 'ms');
      setMeta($('mLat'), r.ms > SLOW_MS ? 'Élevée' : 'Normale', r.ms > SLOW_MS ? 'warn' : 'ok');
    }
    renderUptime(); renderLastCheck(); renderChart();
  }

  function renderUptime() {
    const fill = $('upFill');
    if (!history.length) { setValue($('vUp'), '–'); setMeta($('mUp'), 'Aucune mesure'); fill.style.width = '0'; return; }
    const pct = history.filter(h => h.state !== 'down').length / history.length * 100;
    setValue($('vUp'), nf.format(pct), '%');
    setMeta($('mUp'), 'Depuis le ' + fmtShort.format(history[0].t));
    fill.style.width = pct.toFixed(2) + '%';
    fill.dataset.tone = pct >= 100 ? '' : 'warn';
  }

  function smooth(p) {
    const f = (v) => v.toFixed(1), n = p.length, d = [], s = [];
    for (let i = 0; i < n - 1; i++) d[i] = (p[i + 1].y - p[i].y) / Math.max(p[i + 1].x - p[i].x, 0.01);
    s[0] = d[0]; s[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) s[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
    let path = 'M' + f(p[0].x) + ',' + f(p[0].y);
    for (let i = 0; i < n - 1; i++) {
      const b = p[i], c = p[i + 1], dx = (c.x - b.x) / 3;
      path += 'C' + f(b.x + dx) + ',' + f(b.y + s[i] * dx) + ' ' + f(c.x - dx) + ',' + f(c.y - s[i + 1] * dx) + ' ' + f(c.x) + ',' + f(c.y);
    }
    return path;
  }

  function nearest(xs, x) {
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] < x) lo = mid; else hi = mid; }
    return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
  }

  function setReadout(it) {
    const v = $('rdValue');
    v.dataset.tone = it && it.ms == null ? 'bad' : '';
    if (!it) { v.textContent = '–'; setText($('rdMeta'), ''); return; }
    v.innerHTML = it.ms == null ? 'Hors ligne' : num(it.ms) + '<span class="unit">ms</span>';
    setText($('rdMeta'), fmtFull.format(it.t) + (it.state === 'down' ? ' · échec' : ''));
  }

  function renderChart() {
    const host = $('chart'), svg = $('chartSvg'), empty = $('chartEmpty');
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const [span, label] = PERIODS[period];
    const raw = history.filter(h => h.t >= Date.now() - span);
    const oks = raw.filter(h => h.ms != null);
    const avg = oks.length ? oks.reduce((s, h) => s + h.ms, 0) / oks.length : null;
    setText($('avg'), avg == null ? '–' : ms(avg));
    setText($('avgLabel'), 'Moyenne sur ' + label);

    cs = null; hoverI = null;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    empty.hidden = raw.length >= 2;
    if (raw.length < 2) {
      svg.replaceChildren(); $('tip').hidden = true;
      setText(empty, raw.length ? 'Une seule mesure pour le moment. La courbe apparaît dès la deuxième.' : 'Aucune mesure sur cette période.');
      setReadout(raw[0]);
      host.setAttribute('aria-label', 'Graphique de la latence : pas assez de mesures sur ' + label + '.');
      return;
    }

    const m = { l: 54, r: 14, t: 14, b: 28 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, base = m.t + ph;
    const t0 = raw[0].t, range = (raw[raw.length - 1].t - t0) || 1;
    const maxV = Math.max(100, ...oks.map(h => h.ms));
    const rough = maxV * 1.15 / 4, mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= rough);
    const X = (t) => m.l + (t - t0) / range * pw;
    const Y = (v) => base - v / (step * 4) * ph;
    const items = raw.map(h => ({ ...h, x: X(h.t), y: h.ms == null ? base : Y(h.ms) }));

    let s = '<defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".16"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></linearGradient></defs>';
    for (let k = 0; k <= 4; k++) {
      const y = Y(k * step).toFixed(1);
      s += `<line class="grid-line${k ? '' : ' base'}" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/>`
        + `<text class="ax" x="${m.l - 8}" y="${y}" text-anchor="end" dominant-baseline="middle">${num(k * step)}${k === 4 ? '\u00a0ms' : ''}</text>`;
    }
    const fmtX = range > HOUR * 36 ? fmtDay : fmtClock;
    for (let k = 0; k <= 4; k++) {
      const t = t0 + range * k / 4;
      s += `<text class="ax" x="${X(t).toFixed(1)}" y="${H - 8}" text-anchor="${['start', 'middle', 'middle', 'middle', 'end'][k]}">${fmtX.format(t)}</text>`;
    }

    const segs = []; let cur = null;
    for (const i of items) {
      if (i.ms == null) { cur = null; continue; }
      if (!cur) segs.push(cur = []);
      cur.push(i);
    }
    for (const sg of segs) {
      if (sg.length === 1) { s += `<circle class="lone" cx="${sg[0].x.toFixed(1)}" cy="${sg[0].y.toFixed(1)}" r="2.5"/>`; continue; }
      const d = smooth(sg);
      s += `<path d="${d}L${sg[sg.length - 1].x.toFixed(1)},${base}L${sg[0].x.toFixed(1)},${base}Z" fill="url(#areaFill)"/><path class="line" d="${d}"/>`;
    }
    for (const i of items) if (i.state === 'down') s += `<line class="fail" x1="${i.x.toFixed(1)}" x2="${i.x.toFixed(1)}" y1="${base}" y2="${base - 10}"/>`;
    s += `<line class="guide" y1="${m.t}" y2="${base}"/><circle class="halo" r="9"/><circle class="pt" r="4.5"/>`;
    svg.innerHTML = s;

    cs = { items, W, X, xs: items.map(i => i.x), guide: svg.querySelector('.guide'), halo: svg.querySelector('.halo'), pt: svg.querySelector('.pt') };
    if (pinT != null && (pinT < t0 || pinT > raw[raw.length - 1].t)) pinT = null;
    host.setAttribute('aria-label', 'Graphique de la latence sur ' + label + ' : ' + raw.length + ' mesures' + (avg == null ? '' : ', moyenne ' + ms(avg))
      + '. Flèches gauche et droite pour parcourir les mesures, Échap pour désélectionner.');
    showActive();
  }

  const activeIndex = () => hoverI != null ? hoverI : pinT != null ? nearest(cs.xs, cs.X(pinT)) : cs.items.length - 1;

  function showActive() {
    if (!cs) return;
    const it = cs.items[activeIndex()];
    const bad = it.ms == null || it.state === 'down';
    for (const el of [cs.pt, cs.halo]) { el.setAttribute('cx', it.x); el.setAttribute('cy', it.y); el.classList.toggle('bad', bad); }
    cs.guide.setAttribute('x1', it.x); cs.guide.setAttribute('x2', it.x);
    cs.guide.style.opacity = hoverI != null ? 1 : 0;
    setReadout(it);

    const tip = $('tip');
    tip.hidden = hoverI == null;
    if (tip.hidden) return;
    tip.innerHTML = '<span class="t">' + fmtFull.format(it.t) + '</span><b' + (it.ms == null ? ' class="bad">Hors ligne' : '>' + ms(it.ms)) + '</b>';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const x = Math.min(Math.max(it.x - tw / 2, 4), cs.W - tw - 4);
    const y = it.y - th - 14 < 4 ? it.y + 14 : it.y - th - 14;
    tip.style.transform = 'translate(' + x.toFixed(0) + 'px,' + y.toFixed(0) + 'px)';
  }

  const chartEl = $('chart');
  const pick = (e) => nearest(cs.xs, e.clientX - chartEl.getBoundingClientRect().left);
  const unhover = () => { hoverI = null; showActive(); };
  chartEl.addEventListener('pointermove', e => { if (cs) { hoverI = pick(e); showActive(); } });
  chartEl.addEventListener('pointerdown', e => {
    if (!cs) return;
    hoverI = pick(e);
    const t = cs.items[hoverI].t;
    pinT = pinT === t ? null : t;
    showActive();
  });
  for (const type of ['pointerup', 'pointercancel']) chartEl.addEventListener(type, e => { if (e.pointerType === 'touch') unhover(); });
  chartEl.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') unhover(); });
  chartEl.addEventListener('blur', unhover);
  chartEl.addEventListener('keydown', e => {
    if (!cs) return;
    const end = cs.items.length - 1, cur = activeIndex();
    if (e.key === 'Escape') { pinT = null; unhover(); return; }
    const next = { ArrowLeft: Math.max(0, cur - 1), ArrowRight: Math.min(end, cur + 1), Home: 0, End: end }[e.key];
    if (next == null) return;
    e.preventDefault();
    hoverI = next; pinT = cs.items[next].t; showActive();
  });

  let raf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(renderChart); }).observe(chartEl);

  $('seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-p]');
    if (!b || b.dataset.p === period) return;
    period = b.dataset.p;
    for (const x of $('seg').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    renderChart();
  });

  function persist() {
    const now = Date.now();
    history = history.filter(h => h.t >= now - RETENTION_MS);
    if (history.length > COMPACT_AT) history = history.filter((h, i) => i % 2 === 0 || h.t >= now - 864e5);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(history)); } catch {}
  }

  async function check() {
    if (busy) return;
    busy = true;
    clearTimeout(doneTimer);
    phase = 'checking';
    renderCtl();
    try {
      [last] = await Promise.all([probe(), sleep(600)]);
      history.push({ t: last.t, state: last.state, ms: last.ms });
      persist();
      renderResult(last);
    } finally {
      nextAt = Date.now() + INTERVAL_S * 1000;
      remaining = INTERVAL_S;
      busy = false;
      phase = last ? 'done' : 'idle';
      renderCtl();
      doneTimer = setTimeout(() => { phase = 'idle'; renderCtl(); }, 3200);
    }
  }

  $('btn').addEventListener('click', check);

  setInterval(() => {
    renderLastCheck();
    if (busy) return;
    remaining = Math.max(0, Math.ceil((nextAt - Date.now()) / 1000));
    renderCtl();
    if (remaining === 0) check();
  }, 1000);

  renderCtl(); renderUptime();
  check();
})();
