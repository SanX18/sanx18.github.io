'use strict';
{
/* ================= utilidades ================= */
const API = 'https://api.tcgdex.net/v2';
const VERSION = 6;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur = new Intl.NumberFormat('es-ES', {style:'currency', currency:'EUR'});
const eur0 = new Intl.NumberFormat('es-ES', {style:'currency', currency:'EUR', maximumFractionDigits:0});
const usd = new Intl.NumberFormat('es-ES', {style:'currency', currency:'USD'});
const money = v => v == null || isNaN(v) ? '—' : (Math.abs(v) >= 10000 ? eur0 : eur).format(v);
const pct = v => v == null || !isFinite(v) ? '' : (v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + '%';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const dayMs = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d).getTime(); };
const numLocal = id => { const n = parseInt(String(id).replace(/\D+/g, ''), 10); return isNaN(n) ? 99999 : n; };
const toast = (t, ms = 2400) => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('on'), ms); };
const parseNum = v => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };

const LANGS = {
  es: {n:'Español', s:'ES', api:'es', cm:4},
  en: {n:'Inglés', s:'EN', api:'en', cm:1},
  ja: {n:'Japonés', s:'JA', api:'ja', cm:7},
  ko: {n:'Coreano', s:'KO', api:'ko', cm:10}
};
const VARS = {
  normal:{n:'Normal'}, holo:{n:'Holo'}, reverse:{n:'Reverse'},
  pokeball:{n:'Reverse Poké Ball'}, masterball:{n:'Reverse Master Ball'},
  first:{n:'1ª Edición'}, promo:{n:'Promo / Sello'}, other:{n:'Otra'}
};
const REV = ['reverse','pokeball','masterball'];
const CONDS = ['Mint','Near Mint','Excellent','Good','Light Played','Played','Poor'];
const GRADERS = ['PSA','CGC','Beckett (BGS)','SGC','TAG','ACE','PCA','Otra'];
const SEALED_TYPES = ['Sobre','Blister','Caja de sobres (Booster Box)','Elite Trainer Box','Colección especial','Colección premium','Lata','Mini lata','Build & Battle','Pack de 3 sobres','Display / Bundle','Otro'];

/* ================= almacenamiento (IndexedDB) ================= */
const DB = {
  db: null, mem: new Map(),
  open() {
    return new Promise(res => {
      try {
        const r = indexedDB.open('mibinder', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => { this.db = r.result; res(); };
        r.onerror = () => res();
      } catch { res(); }
    });
  },
  get(k) {
    if (!this.db) return Promise.resolve(this.mem.get(k));
    return new Promise(res => {
      try { const q = this.db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }
      catch { res(undefined); }
    });
  },
  set(k, v) {
    if (!this.db) { this.mem.set(k, v); return Promise.resolve(); }
    return new Promise(res => {
      try { const tx = this.db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => res(); }
      catch { res(); }
    });
  },
  del(k) {
    if (!this.db) { this.mem.delete(k); return Promise.resolve(); }
    return new Promise(res => { try { const tx = this.db.transaction('kv','readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } });
  },
  keys() {
    if (!this.db) return Promise.resolve([...this.mem.keys()]);
    return new Promise(res => { try { const q = this.db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); } catch { res([]); } });
  }
};

const S = { items: [], sealed: [], history: {}, prices: {}, settings: { rate: 0.86, exploreLang: 'es', range: '1m', ttlH: 12 } };
const save = k => DB.set(k, S[k]);

/* ================= API TCGdex ================= */
const memApi = new Map();
function api(lang, path, ttl = 864e5) {
  const k = 'c:' + lang + path;
  if (memApi.has(k)) return memApi.get(k);
  const p = (async () => {
    const c = await DB.get(k);
    if (c && Date.now() - c.t < ttl) return c.d;
    try {
      const r = await fetch(`${API}/${lang}${path}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      DB.set(k, {t: Date.now(), d});
      return d;
    } catch (e) { if (c) return c.d; throw e; }
  })();
  memApi.set(k, p);
  p.catch(() => memApi.delete(k));
  return p;
}
const logoImg = b => b ? `${b}.webp` : '';
const PH = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
/* si una imagen falla, prueba la siguiente fuente de la lista */
window.imgFail = el => {
  const fb = (el.dataset.fb || '').split('|').filter(Boolean);
  if (fb.length) { el.src = fb.shift(); el.dataset.fb = fb.join('|'); return; }
  el.onerror = null; el.src = PH;
  const box = el.closest('.cimg'); if (box) box.classList.add('noimg');
  else el.style.visibility = 'hidden';
};
/* ---------- fuentes de imagen: TCGdex y Limitless, en el idioma pedido primero ---------- */
const LIM = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com';
const LCODE = { es: 'ES', en: 'EN', fr: 'FR', de: 'DE', it: 'IT', pt: 'PT' };
const pad3 = n => /^\d+$/.test(String(n)) ? String(n).padStart(3, '0') : String(n);
const swapLang = (base, l) => base.replace(/^(https:\/\/assets\.tcgdex\.net\/)[^/]+\//, `$1${l}/`);
/* código de colección en Limitless. Solo se usa el código oficial; si dos colecciones comparten código, no se usa (daría cartas de otra colección) */
const LIM_FIX = { swshp: 'SP', wp: 'WP' };
const NO_LIM = new Set(['30th-c']);
const codeOf = (setId, official) => NO_LIM.has(setId) ? '' : (LIM_FIX[setId] || official || '');
/** o = { base, lang, src, code, setId, serieId, localId } → lista de URLs a probar en orden */
function imgSrcs(o, q = 'low') {
  if (!o) return [];
  if (typeof o === 'string') o = { base: o };
  const L = o.lang || (o.base && (o.base.match(/tcgdex\.net\/([^/]+)\//) || [])[1]) || o.src || 'en';
  const base = o.base || (o.serieId && o.setId && o.localId != null ? `https://assets.tcgdex.net/${o.src || L}/${o.serieId}/${o.setId}/${o.localId}` : '');
  const tc = l => base ? `${swapLang(base, l)}/${q}.webp` : '';
  const sz = q === 'high' ? 'LG' : 'SM';
  const code = NO_LIM.has(o.setId) ? '' : (o.code || codeOf(o.setId));
  const lim = l => code && o.localId != null && LCODE[l] ? `${LIM}/tpci/${code}/${code}_${pad3(o.localId)}_R_${LCODE[l]}_${sz}.png` : '';
  const asian = ['ja', 'ko'].includes(L) || ['ja', 'ko'].includes(o.src);
  const limJP = o.setId && o.localId != null ? `${LIM}/tpc/${o.setId}/${o.setId}_${pad3(o.localId)}_R_JP_${sz}.png` : '';
  const ptcg = /^[a-z]+$/i.test(o.setId || '') && !['sp', 'wp', 'rc', 'jumbo', 'miscp'].includes(o.setId) && /^\d+$/.test(String(o.localId)) ? `https://images.pokemontcg.io/${o.setId.toLowerCase()}/${parseInt(o.localId, 10)}${q === 'high' ? '_hires' : ''}.png` : '';
  const out = asian ? [tc(L), tc('ja'), limJP, base && `${base}/${q}.webp`]
                    : [tc(L), lim(L), tc('en'), lim('en'), ptcg, base && `${base}/${q}.webp`];
  return [...new Set(out.filter(Boolean))];
}
/* avisa si la imagen que cargó no está en el idioma pedido */
window.imgOk = el => {
  const want = el.dataset.want; if (!want) return;
  const m = el.src.match(/tcgdex\.net\/([a-z-]+)\//) || el.src.match(/_R_([A-Z]{2})_/);
  const got = m ? (m[1] === 'JP' ? 'ja' : m[1].toLowerCase()) : '';
  const box = el.closest('.cimg');
  if (box && got && got !== want) box.dataset.got = `Imagen en ${LANGS[got]?.n.toLowerCase() || got.toUpperCase()}: no hay en ${LANGS[want]?.n.toLowerCase() || want}`;
};
const itemImg = it => ({ base: it.img, lang: it.lang, src: it.src, code: it.set?.code, setId: it.set?.id, serieId: it.set?.serie?.id, localId: it.localId });
function cimg(o, name, opts = {}) {
  const list = imgSrcs(o, opts.q || 'low');
  const first = list.shift();
  return `<div class="cimg ${opts.foil ? 'f-' + opts.foil : ''} ${first ? '' : 'noimg'}" data-name="${esc(name)}">${first ? `<img loading="lazy" decoding="async" src="${esc(first)}" data-fb="${esc(list.join('|'))}" ${opts.flag && o && o.lang ? `data-want="${esc(o.lang)}" onload="imgOk(this)"` : ''} alt="${esc(name)}" onerror="imgFail(this)">` : ''}${opts.extra || ''}</div>`;
}

/* datos de set (serie, logo, total, código oficial) con caché */
async function setInfo(src, setId) {
  const s = await api(src, '/sets/' + encodeURIComponent(setId), 7 * 864e5);
  if (!s) return null;
  return { id: s.id, name: s.name, logo: s.logo || '', symbol: s.symbol || '', total: s.cardCount?.official || s.cardCount?.total || 0,
           serie: s.serie ? { id: s.serie.id, name: s.serie.name } : { id: 'otros', name: 'Otros' }, date: s.releaseDate || '', code: codeOf(s.id, s.abbreviation?.official || s.abbreviations?.official || s.tcgOnline) };
}

/* ================= precios ================= */
function tpKey(tp, v) {
  const keys = Object.keys(tp).filter(k => tp[k] && typeof tp[k] === 'object');
  if (!keys.length) return null;
  const f = re => keys.find(k => re.test(k));
  if (REV.includes(v)) return f(/reverse/i);
  if (v === 'first') return f(/1st|first/i) || f(/holo/i);
  if (v === 'holo') return f(/^holo(foil)?$/i) || keys.find(k => /holo/i.test(k) && !/reverse/i.test(k));
  return f(/^normal$/i) || f(/unlimited/i) || keys.find(k => !/reverse/i.test(k)) || keys[0];
}
/** precio de mercado por unidad para una variante */
function market(pricing, v) {
  if (!pricing) return null;
  const cm = pricing.cardmarket, tp = pricing.tcgplayer;
  const rev = REV.includes(v);
  if (cm) {
    const pick = suf => { const g = f => { const x = cm[f + suf]; return typeof x === 'number' && x > 0 ? x : null; };
      return { trend: g('trend'), avg: g('avg'), low: g('low'), a1: g('avg1'), a7: g('avg7'), a30: g('avg30') }; };
    let o = pick(rev ? '-holo' : ''), approx = false;
    if (rev && !(o.trend || o.a7 || o.a30 || o.avg)) { o = pick(''); approx = true; }
    const val = o.trend ?? o.a7 ?? o.a30 ?? o.avg;
    if (val) return { eur: val, src: 'Cardmarket', approx, ...o, updated: cm.updated };
  }
  if (tp) {
    const k = tpKey(tp, v);
    const o = k && tp[k];
    const m = o && (o.marketPrice ?? o.midPrice ?? o.lowPrice);
    if (m) return { eur: m * (S.settings.rate || 0.86), usd: m, src: 'TCGplayer', approx: true, tpVariant: k, updated: tp.updated };
  }
  return null;
}
const pkey = it => it.src + ':' + it.cardId;
function unitValue(it) {
  if (it.price != null) return it.price;
  if (it.graded && it.graded.value != null) return it.graded.value;
  return market(S.prices[pkey(it)]?.p, it.variant)?.eur ?? 0;
}
const itemValue = it => unitValue(it) * (it.qty || 1);
const sealedValue = s => (s.value ?? s.paid ?? 0) * (s.qty || 1);
function totals() {
  let cards = 0, cost = 0, n = 0, sealed = 0;
  for (const it of S.items) { cards += itemValue(it); cost += (it.paid || 0) * (it.qty || 1); n += it.qty || 1; }
  for (const s of S.sealed) { sealed += sealedValue(s); cost += (s.paid || 0) * (s.qty || 1); }
  return { cards, sealed, total: cards + sealed, cost, n, ns: S.sealed.reduce((a, s) => a + (s.qty || 1), 0) };
}
function snapshot() {
  if (!S.items.length && !S.sealed.length) return;
  const t = totals(), p = {};
  for (const it of S.items) { const k = pkey(it) + '|' + it.variant; const v = market(S.prices[pkey(it)]?.p, it.variant)?.eur; if (v) p[k] = +v.toFixed(2); }
  S.history[today()] = { v: +t.total.toFixed(2), c: +t.cards.toFixed(2), s: +t.sealed.toFixed(2), k: +t.cost.toFixed(2), p };
  save('history');
}
let syncing = false, syncText = '';
async function refreshPrices(force = false) {
  if (syncing) return; syncing = true;
  const keys = [...new Set(S.items.map(pkey))];
  const ttl = (S.settings.ttlH || 12) * 36e5;
  const stale = keys.filter(k => force || !S.prices[k] || Date.now() - S.prices[k].t > ttl);
  let done = 0, fail = 0;
  const setSync = () => { const el = $('#sync'); if (el) { el.classList.toggle('on', syncing); el.innerHTML = `<i class="spin"></i> ${syncText}`; } };
  syncText = stale.length ? `0/${stale.length}` : '';
  if (stale.length) setSync();
  const queue = stale.slice();
  const worker = async () => {
    while (queue.length) {
      const k = queue.shift(); const [src, ...rest] = k.split(':'); const id = rest.join(':');
      try {
        memApi.delete('c:' + src + '/cards/' + encodeURIComponent(id));
        const c = await api(src, '/cards/' + encodeURIComponent(id), force ? 0 : ttl / 2);
        S.prices[k] = { t: Date.now(), p: c?.pricing || null, en: S.prices[k]?.en };
        if (c) for (const it of S.items) if (pkey(it) === k) {
          if (!it.img && c.image) it.img = c.image;
          if (it.set && it.set.code === undefined) { try { const si = await setInfo(src, it.set.id); it.set.code = si?.code || ''; if (si && it.set.serie?.id === 'otros') it.set.serie = si.serie; } catch {} }
        }
      } catch { fail++; }
      done++;
      syncText = `${done}/${stale.length}`; setSync();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (stale.length) { save('prices'); save('items'); }
  snapshot();
  syncing = false; syncText = '';
  setSync();
  if (fail && force) toast(`No se pudieron actualizar ${fail} precios. ¿Tienes conexión?`);
  if (stale.length && (tab === 'home' || tab === 'coll') && stack.length === 1) render(true);
}

/* ================= navegación ================= */
let tab = 'home';
let stack = [];
const TABS = { home: viewHome, coll: viewColl, explore: viewExplore, sealed: viewSealed, settings: viewSettings };
function go(t) {
  tab = t; stack = [{ fn: TABS[t], args: [] }];
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === t ? 'page' : 'false'));
  try { localStorage.setItem('tab', t); } catch {}
  render();
}
function push(fn, ...args) { stack[stack.length - 1].y = scrollY; stack.push({ fn, args }); render(); }
function back() { if (stack.length > 1) { stack.pop(); render(true); } }
let renderSeq = 0;
async function render(keepScroll = false) {
  const seq = ++renderSeq;
  const top = stack[stack.length - 1];
  const out = await top.fn(...top.args);
  if (seq !== renderSeq) return;
  const canBack = stack.length > 1;
  $('#top').innerHTML = `${canBack ? `<button class="ib" data-act="back" aria-label="Atrás"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>` : ''}
    <h1>${esc(out.title)}${out.sub ? `<span class="sub">${esc(out.sub)}</span>` : ''}</h1>
    <span id="sync" class="${syncing ? 'on' : ''}"><i class="spin"></i> ${esc(syncText)}</span>${out.right || ''}`;
  $('#view').innerHTML = out.html;
  document.documentElement.style.setProperty('--toph', $('#top').offsetHeight + 'px');
  renderAddUI();
  out.after && out.after();
  window.scrollTo(0, keepScroll ? (top.y || 0) : 0);
}
const loading = (title = 'Cargando…') => ({ title, html: `<div class="msg"><i class="spin" style="display:inline-block;width:22px;height:22px"></i></div>` });
const errorView = (title, e) => ({ title, html: `<div class="msg"><b>No se pudo cargar</b>Revisa la conexión a internet e inténtalo de nuevo.<br><small>${esc(e?.message || '')}</small><br><button class="btn pri" data-act="retry">Reintentar</button></div>` });

/* ================= gráfica de línea ================= */
function lineChart(box, pts, fmt = money) {
  const svg = box.querySelector('svg'), tip = box.querySelector('.tip');
  if (!svg) return;
  const draw = () => {
    const W = svg.clientWidth || 360, H = svg.clientHeight || 200, pl = 16, pr = 16, pt = 30, pb = 26;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (y1 - y0 < 1e-6) { y0 -= 1; y1 += 1; }
    const pad = (y1 - y0) * 0.12; y0 -= pad; y1 += pad;
    const X = x => pl + (x1 === x0 ? (W - pl - pr) / 2 : (x - x0) / (x1 - x0) * (W - pl - pr));
    const Y = y => pt + (1 - (y - y0) / (y1 - y0)) * (H - pt - pb);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
    const up = pts[pts.length - 1].y >= pts[0].y;
    const col = up ? 'var(--up)' : 'var(--down)';
    const fd = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
    svg.innerHTML = `<defs><linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${up ? '#34d27b' : '#ff5d5d'}" stop-opacity=".28"/><stop offset="1" stop-color="${up ? '#34d27b' : '#ff5d5d'}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${X(x1).toFixed(1)} ${H - pb} L${X(x0).toFixed(1)} ${H - pb} Z" fill="url(#gA)"/>
      <path d="${d}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.length < 40 ? pts.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3" fill="${col}"/>`).join('') : ''}
      <text x="${pl}" y="${H - 6}" font-size="12" fill="var(--mut)">${fd.format(x0)}</text>
      <text x="${W - pr}" y="${H - 6}" font-size="12" fill="var(--mut)" text-anchor="end">${fd.format(x1)}</text>
      <line id="cur" x1="0" x2="0" y1="${pt - 8}" y2="${H - pb}" stroke="var(--mut)" stroke-dasharray="3 3" opacity="0"/>`;
    const cur = svg.querySelector('#cur');
    const move = e => {
      const r = svg.getBoundingClientRect(); const mx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
      let best = pts[0]; for (const p of pts) if (Math.abs(X(p.x) - mx) < Math.abs(X(best.x) - mx)) best = p;
      cur.setAttribute('x1', X(best.x)); cur.setAttribute('x2', X(best.x)); cur.setAttribute('opacity', 1);
      tip.style.display = 'block'; tip.style.left = Math.min(Math.max(X(best.x), 60), W - 60) + 'px';
      tip.textContent = `${fmt(best.y)} · ${fd.format(best.x)}`;
    };
    const leave = () => { cur.setAttribute('opacity', 0); tip.style.display = 'none'; };
    svg.onpointermove = move; svg.onpointerdown = move; svg.onpointerleave = leave; svg.onpointerup = () => setTimeout(leave, 1500);
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
}

/* ================= INICIO ================= */
async function viewHome() {
  const t = totals();
  const hist = Object.entries(S.history).sort((a, b) => a[0] < b[0] ? -1 : 1);
  const r = S.settings.range || '1m';
  const cut = { '1s': 7, '1m': 31, '3m': 92, '1a': 366, 'todo': 1e5 }[r];
  const pts = hist.filter(([d]) => Date.now() - dayMs(d) <= cut * 864e5).map(([d, h]) => ({ x: dayMs(d), y: h.v }));
  const ref = pts.length > 1 ? pts[0].y : null;
  const dv = ref != null ? t.total - ref : null;
  const profit = t.total - t.cost;
  const top = S.items.map(it => ({ it, u: unitValue(it), m: market(S.prices[pkey(it)]?.p, it.variant) }))
    .filter(o => o.u > 0).sort((a, b) => b.u - a.u).slice(0, 15);
  const empty = !S.items.length && !S.sealed.length;
  return {
    title: 'Mi Binder', sub: 'Valor de tu colección',
    html: empty ? `
      <div class="msg" style="margin-top:20px"><b>Tu binder está vacío</b>Busca tus cartas en Explorar y añádelas con su idioma y variante. También puedes añadir producto sellado.
      <div class="btns"><button class="btn pri" data-act="tab" data-t="explore">Buscar cartas</button><button class="btn" data-act="tab" data-t="sealed">Añadir sellado</button></div></div>` : `
      <section class="hero">
        <div class="lbl">Valor total</div>
        <div class="big num">${money(t.total)}</div>
        ${dv != null ? `<div class="delta num ${dv >= 0 ? 'up' : 'down'}">${dv >= 0 ? '▲' : '▼'} ${money(Math.abs(dv))} (${pct(ref ? dv / ref * 100 : 0)}) <span style="color:var(--mut);font-weight:500">en el periodo</span></div>` : ''}
      </section>
      <div class="chartbox" id="hc">${pts.length > 1 ? '<svg role="img" aria-label="Evolución del valor total"></svg><div class="tip"></div>' : `<div class="empty-chart">La gráfica se completa sola: la app guarda el valor de tu colección cada día que la abres. Vuelve mañana y verás la primera línea.</div>`}</div>
      <div class="ranges" role="group" aria-label="Periodo">${['1s','1m','3m','1a','todo'].map(k => `<button data-act="range" data-r="${k}" aria-pressed="${k === r}">${{ '1s':'1S','1m':'1M','3m':'3M','1a':'1A','todo':'Todo' }[k]}</button>`).join('')}</div>
      <div class="kpis">
        <div class="kpi"><b class="num">${money(t.cards)}</b><span>${t.n} ${t.n === 1 ? 'carta' : 'cartas'}</span></div>
        <div class="kpi"><b class="num">${money(t.sealed)}</b><span>${t.ns} ${t.ns === 1 ? 'sellado' : 'sellados'}</span></div>
        <div class="kpi"><b class="num">${money(t.cost)}</b><span>Lo que has pagado</span></div>
        <div class="kpi"><b class="num" style="color:${profit >= 0 ? 'var(--up)' : 'var(--down)'}">${profit >= 0 ? '+' : ''}${money(profit)}</b><span>Ganancia</span></div>
      </div>
      <h2>Tus cartas más caras <small>precio por carta</small></h2>
      <div class="rows">${top.length ? top.map((o, i) => itemRow(o.it, o.m, i + 1)).join('') : '<div class="msg">Aún no hay precios. Se cargan al abrir la app con conexión.</div>'}</div>`,
    after() { if (pts.length > 1) lineChart($('#hc'), pts); }
  };
}
function trendPct(m) { return m && m.trend && m.a30 ? (m.trend - m.a30) / m.a30 * 100 : null; }
function itemRow(it, m, rank) {
  const tp = trendPct(m);
  const u = unitValue(it);
  return `<button class="row" data-act="card" data-src="${esc(it.src)}" data-id="${esc(it.cardId)}">
    ${rank ? `<span class="rank">${rank}</span>` : ''}
    <div class="th">${cimg(itemImg(it), it.name, { foil: it.variant !== 'normal' ? it.variant : '' })}</div>
    <div class="mid"><div class="t">${esc(it.name)}</div><div class="m">${esc(it.set?.name || '')} · ${esc(it.localId)} · ${LANGS[it.lang]?.s || ''} · ${esc(VARS[it.variant]?.n || it.variant)}${it.graded ? ' · ' + esc(it.graded.company + ' ' + it.graded.grade) : ''}</div></div>
    <div class="v num">${money(u)}${it.qty > 1 ? `<small style="color:var(--mut)">×${it.qty}</small>` : ''}${tp != null && it.price == null && !it.graded ? `<small style="color:${tp >= 0 ? 'var(--up)' : 'var(--down)'}">${pct(tp)} 30d</small>` : ''}</div>
  </button>`;
}

/* ================= EXPLORAR ================= */
const langChips = (cur, act = 'elang') => `<div class="chips" role="group" aria-label="Idioma">${Object.entries(LANGS).map(([k, l]) => `<button class="chip" data-act="${act}" data-l="${k}" aria-pressed="${k === cur}">${l.n}</button>`).join('')}</div>`;
const searchBox = (ph, val = '', id = 'q') => `<form class="search" data-form="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="${id}" type="search" enterkeyhint="search" placeholder="${esc(ph)}" value="${esc(val)}" autocomplete="off"></form>`;

async function viewExplore() {
  const L = S.settings.exploreLang;
  let series;
  try { series = await api(LANGS[L].api, '/series', 3 * 864e5); } catch (e) { return errorView('Explorar', e); }
  series = (series || []).slice().reverse();
  const koNote = L === 'ko' ? `<div class="hint">TCGdex aún tiene pocas colecciones en coreano. Si no encuentras tu carta, búscala en <b>Japonés</b> (las colecciones coreanas son las mismas) y al añadirla elige el idioma <b>Coreano</b>.</div>` : '';
  return {
    title: 'Explorar', sub: 'Todas las colecciones por serie',
    html: `${langChips(L)}${searchBox('Buscar carta, p. ej. Charizard 199')}${koNote}
      ${series.length ? `<div class="grid-series">${series.map(s => `<button class="sbox" data-act="serie" data-id="${esc(s.id)}" data-n="${esc(s.name)}"><div class="lg">${s.logo ? `<img loading="lazy" src="${esc(logoImg(s.logo))}" alt="" onerror="imgFail(this)">` : ''}</div><b>${esc(s.name)}</b></button>`).join('')}</div>` : `<div class="msg"><b>Sin colecciones en este idioma</b>Prueba con otro idioma.</div>`}`
  };
}
async function viewSerie(id, name) {
  const L = S.settings.exploreLang;
  let s;
  try { s = await api(LANGS[L].api, '/series/' + encodeURIComponent(id), 3 * 864e5); } catch (e) { return errorView(name, e); }
  const sets = (s?.sets || []).slice().reverse();
  const ownedBySet = {};
  for (const it of S.items) if (it.src === LANGS[L].api) (ownedBySet[it.set?.id] ||= new Set()).add(it.cardId);
  return {
    title: s?.name || name, sub: `${sets.length} colecciones · ${LANGS[L].n}`,
    html: `<div class="setlist">${sets.map(x => {
      const tot = x.cardCount?.official || x.cardCount?.total || 0, own = ownedBySet[x.id]?.size || 0;
      return `<button class="setrow" data-act="set" data-id="${esc(x.id)}" data-n="${esc(x.name)}"><div class="lg">${x.logo ? `<img loading="lazy" src="${esc(logoImg(x.logo))}" alt="" onerror="imgFail(this)">` : ''}</div><div class="mid"><b>${esc(x.name)}</b><span>${own ? `${own} de ${tot} cartas` : `${tot} cartas`}</span>${own ? `<div class="bar"><i style="width:${Math.min(100, own / (tot || 1) * 100)}%"></i></div>` : ''}</div></button>`;
    }).join('') || '<div class="msg">Sin colecciones.</div>'}</div>`
  };
}
/* ---------- modo «Añadir cartas» ---------- */
const ADD = { on: false, sel: [], pick: null, hist: [] };
const PV = ['normal', 'holo', 'reverse', 'pokeball', 'masterball', 'first'];
const VSHORT = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse', pokeball: 'Poké Ball', masterball: 'Master Ball', first: '1ª Ed.' };
const VICON = {
  normal: '<svg viewBox="0 0 32 32"><rect x="8" y="4" width="16" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  holo: '<svg viewBox="0 0 32 32"><rect x="8" y="4" width="16" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M16 9l1.8 4.2L22 15l-4.2 1.8L16 21l-1.8-4.2L10 15l4.2-1.8z" fill="#ffcb05"/></svg>',
  reverse: '<svg viewBox="0 0 32 32"><defs><linearGradient id="rv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fd3ff"/><stop offset=".5" stop-color="#ffd2f4"/><stop offset="1" stop-color="#fff29a"/></linearGradient></defs><rect x="8" y="4" width="16" height="24" rx="2.5" fill="url(#rv)"/><rect x="11" y="8" width="10" height="8" rx="1" fill="var(--s1)"/></svg>',
  pokeball: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#e5403b"/><g fill="#fff" opacity=".85"><circle cx="11" cy="11" r="2"/><circle cx="21" cy="11" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="11" cy="21" r="2"/><circle cx="21" cy="21" r="2"/></g></svg>',
  masterball: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#7b3fd6"/><g fill="#fff" opacity=".85"><circle cx="11" cy="11" r="2"/><circle cx="21" cy="11" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="11" cy="21" r="2"/><circle cx="21" cy="21" r="2"/></g></svg>',
  first: '<svg viewBox="0 0 32 32"><rect x="8" y="4" width="16" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.2"/><text x="16" y="21" font-size="11" font-weight="800" text-anchor="middle" fill="currentColor">1</text></svg>'
};
const selN = (src, id, v) => ADD.sel.filter(e => e.src === src && e.cardId === id && (!v || e.variant === v)).reduce((a, e) => a + e.qty, 0);
const selTotal = () => ADD.sel.reduce((a, e) => a + e.qty, 0);
function addBar(L) {
  return ADD.on
    ? `<div class="addon"><b>Modo añadir</b><span>Toca cartas y elige la variante. Al final eliges idioma y estado para todas.</span><button class="btn" data-act="addMode">Salir</button></div>`
    : `<button class="btn pri full addbtn" data-act="addMode"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Añadir cartas</button>`;
}
function qTile(c, src, n, opts = {}) {
  const sel = selN(src, c.id);
  const picked = ADD.on && ADD.pick && ADD.pick.id === c.id && ADD.pick.src === src;
  return `<div class="tile ${n || sel ? '' : (opts.dim ? 'miss' : '')} ${picked ? 'picked' : ''}" data-cid="${esc(c.id)}"><div class="tw">
    <button class="tmain" data-act="${ADD.on ? 'qpick' : 'card'}" data-src="${src}" data-id="${esc(c.id)}" data-o="${esc(JSON.stringify(opts.o || {}))}" data-name="${esc(c.name)}" data-lid="${esc(c.localId)}" aria-label="${esc(c.name)}">
      ${cimg(opts.o || c.image, c.name, { extra: `${n ? `<span class="obadge">×${n}</span>` : ''}<span class="badge" ${sel ? '' : 'hidden'}>+${sel}</span>` })}
    </button></div>
    <span class="tn">${opts.label || `${esc(c.localId)} · ${esc(c.name)}`}</span>${opts.label2 ? `<span class="tn">${opts.label2}</span>` : ''}
  </div>`;
}
function paintTile(src, id) {
  const sel = selN(src, id);
  document.querySelectorAll(`.tile[data-cid="${CSS.escape(id)}"]`).forEach(t => {
    const b = t.querySelector('.badge'); if (b) { b.hidden = !sel; b.textContent = '+' + sel; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    if (sel) t.classList.remove('miss');
  });
}
function renderAddUI() {
  const show = ADD.on && tab === 'explore';
  document.body.classList.toggle('adding', show);
  const tr = $('#tray'), pk = $('#picker');
  if (!show) { tr.hidden = true; pk.hidden = true; return; }
  const n = selTotal();
  tr.hidden = false;
  tr.innerHTML = `<div class="tr-t"><b>${n}</b> ${n === 1 ? 'carta seleccionada' : 'cartas seleccionadas'}</div>
    ${n ? `<button class="btn" data-act="selClear">Vaciar</button>` : ''}<button class="btn pri" data-act="review" ${n ? '' : 'disabled'}>Revisar y añadir</button>`;
  const k = ADD.pick;
  if (!k) { pk.hidden = true; return; }
  pk.hidden = false;
  const vs = PV.filter(v => v !== 'first' || (k.av && k.av.includes('first')));
  pk.innerHTML = `<div class="pk-h"><div class="pk-th">${cimg(k.o, k.name)}</div><div class="mid"><b>${esc(k.name)}</b><span>${esc(k.lid)} · toca para sumar una</span></div>
      ${ADD.hist.length ? `<button class="btn sm" data-act="selUndo">Deshacer</button>` : ''}<button class="ib" data-act="pkClose" aria-label="Cerrar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="pk-v">${vs.map(v => { const c = selN(k.src, k.id, v); const dim = k.av && !k.av.includes(v);
      return `<button class="pkb ${dim ? 'dim' : ''} ${c ? 'on' : ''}" data-act="qsel" data-v="${v}">${VICON[v]}<span>${VSHORT[v]}</span>${c ? `<i>${c}</i>` : ''}</button>`; }).join('')}</div>
    ${k.av ? `<div class="pk-n">${k.av.length ? 'Variantes que existen de esta carta: ' + k.av.map(v => VSHORT[v] || VARS[v]?.n).join(', ') + '.' : ''}</div>` : ''}`;
}
async function qPick(el) {
  const src = el.dataset.src, id = el.dataset.id;
  document.querySelectorAll('.tile.picked').forEach(t => t.classList.remove('picked'));
  el.closest('.tile')?.classList.add('picked');
  let o = {}; try { o = JSON.parse(el.dataset.o || '{}'); } catch {}
  ADD.pick = { src, id, name: el.dataset.name, o, img: o.base || '', lid: el.dataset.lid, av: null };
  renderAddUI();
  try {
    const c = await api(src, '/cards/' + encodeURIComponent(id), 6 * 36e5);
    if (c && ADD.pick && ADD.pick.id === id) { ADD.pick.av = availVariants(c); renderAddUI(); }
  } catch {}
}
function qSel(v) {
  const k = ADD.pick; if (!k) return;
  let e = ADD.sel.find(x => x.src === k.src && x.cardId === k.id && x.variant === v);
  if (e) e.qty++; else ADD.sel.push(e = { src: k.src, cardId: k.id, name: k.name, img: k.img, o: k.o, localId: k.lid, variant: v, qty: 1 });
  ADD.hist.push(e);
  if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
  paintTile(k.src, k.id); renderAddUI();
}
function selUndo() {
  const e = ADD.hist.pop(); if (!e) return;
  e.qty--; if (e.qty <= 0) ADD.sel = ADD.sel.filter(x => x !== e);
  paintTile(e.src, e.cardId); renderAddUI();
}
function openReview() {
  const L = S.settings.exploreLang;
  let lang = S.settings.lastLang && LANGS[S.settings.lastLang] ? S.settings.lastLang : L;
  const list = () => ADD.sel.map((e, i) => `<div class="rv">
      <div class="th">${cimg({ ...e.o, lang }, e.name, { foil: e.variant !== 'normal' ? e.variant : '' })}</div>
      <div class="mid"><b>${esc(e.name)}</b><span>${esc(e.localId)} · ${esc(VSHORT[e.variant] || e.variant)}</span></div>
      <div class="step sm"><button type="button" data-rq="${i}" data-d="-1" aria-label="Una menos">−</button><span class="num">${e.qty}</span><button type="button" data-rq="${i}" data-d="1" aria-label="Una más">+</button></div></div>`).join('');
  sheet(`<h3>Añadir ${selTotal()} ${selTotal() === 1 ? 'carta' : 'cartas'}</h3>
    <form id="rvf">
      <div class="rvlist" id="rvl">${list()}</div>
      <div class="fld"><span class="lb">Idioma de todas</span><div class="wrapchips">${Object.entries(LANGS).map(([k, l]) => `<button type="button" class="chip" data-pick="lang" data-val="${k}" aria-pressed="${lang === k}">${l.n}</button>`).join('')}</div></div>
      <div class="two">
        <div class="fld"><label for="r-cond">Estado</label><select id="r-cond">${CONDS.map(x => `<option ${x === (S.settings.lastCond || 'Near Mint') ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="fld"><label for="r-paid">Pagaste (€ por carta)</label><input id="r-paid" inputmode="decimal" placeholder="Opcional"></div>
      </div>
      <p class="note">Después puedes cambiar cualquier carta por separado (precio, graduación, notas) desde su ficha.</p>
      <button class="btn pri full" type="submit" id="rvgo">Añadir a mi colección</button>
    </form>`, () => {
    const f = $('#rvf');
    f.addEventListener('click', e => {
      const p = e.target.closest('[data-pick]');
      if (p) { lang = p.dataset.val; f.querySelectorAll('[data-pick]').forEach(b => b.setAttribute('aria-pressed', b === p)); $('#rvl').innerHTML = list(); }
      const q = e.target.closest('[data-rq]');
      if (q) {
        const en = ADD.sel[+q.dataset.rq]; en.qty += +q.dataset.d;
        if (en.qty <= 0) { ADD.sel.splice(+q.dataset.rq, 1); ADD.hist = ADD.hist.filter(x => x !== en); }
        paintTile(en.src, en.cardId); renderAddUI();
        if (!ADD.sel.length) { closeSheet(); return; }
        $('#rvl').innerHTML = list(); f.parentElement.querySelector('h3').textContent = `Añadir ${selTotal()} ${selTotal() === 1 ? 'carta' : 'cartas'}`;
      }
    });
    f.onsubmit = async e => {
      e.preventDefault();
      const cond = $('#r-cond').value, paid = parseNum($('#r-paid').value), go_ = $('#rvgo');
      go_.disabled = true;
      let i = 0, fail = 0, total = selTotal();
      for (const en of ADD.sel) {
        go_.textContent = `Añadiendo ${++i} de ${ADD.sel.length}…`;
        try {
          const c = await api(en.src, '/cards/' + encodeURIComponent(en.cardId), 6 * 36e5);
          if (!c) { fail++; continue; }
          const k = en.src + ':' + c.id;
          S.prices[k] = { ...(S.prices[k] || {}), t: Date.now(), p: c.pricing || null };
          const ex = S.items.find(x => x.src === en.src && x.cardId === c.id && x.lang === lang && x.variant === en.variant && !x.graded && x.price == null && x.cond === cond && (x.paid ?? null) === paid);
          if (ex) { ex.qty = (ex.qty || 1) + en.qty; continue; }
          let enC = null, set = null;
          if (en.src !== 'en' && !c.image) { try { enC = await api('en', '/cards/' + encodeURIComponent(c.id), 7 * 864e5); } catch {} }
          try { set = await setInfo(en.src, c.set.id); } catch {}
          set ||= { id: c.set?.id, name: c.set?.name, logo: c.set?.logo || '', total: c.set?.cardCount?.official || 0, serie: { id: 'otros', name: 'Otros' }, date: '' };
          S.items.push({ id: uid(), src: en.src, cardId: c.id, name: c.name, enName: enC?.name || (en.src === 'en' ? c.name : ''), localId: c.localId, rarity: c.rarity || '', img: c.image || enC?.image || en.img || '',
            
            set, added: Date.now(), lang, variant: en.variant, qty: en.qty, cond, paid, price: null, notes: '', graded: null });
        } catch { fail++; }
      }
      S.settings.lastLang = lang; S.settings.lastCond = cond;
      await save('items'); save('prices'); save('settings'); snapshot();
      ADD.sel = []; ADD.hist = []; ADD.pick = null; ADD.on = false;
      closeSheet(); render(true);
      toast(fail ? `Añadidas, pero ${fail} fallaron (¿sin conexión?)` : `${total} ${total === 1 ? 'carta añadida' : 'cartas añadidas'} a tu colección`, 3000);
    };
  });
}

async function viewSet(id, name) {
  const L = S.settings.exploreLang, src = LANGS[L].api;
  let s;
  try { s = await api(src, '/sets/' + encodeURIComponent(id), 864e5); } catch (e) { return errorView(name, e); }
  if (!s) return { title: name, html: '<div class="msg">Colección no encontrada.</div>' };
  let cards = s.cards || [];
  /* respaldo de imágenes en inglés para colecciones internacionales */
  const ctx = { lang: L, src, code: codeOf(s.id, s.abbreviation?.official || s.abbreviations?.official || s.tcgOnline), setId: s.id, serieId: s.serie?.id };
  const owned = {};
  for (const it of S.items) if (it.src === src && it.set?.id === s.id) owned[it.cardId] = (owned[it.cardId] || 0) + (it.qty || 1);
  const ownN = Object.keys(owned).length, tot = s.cardCount?.official || cards.length;
  const top = stack[stack.length - 1]; top._s = s;
  const f = top.filter || 'all';
  const shown = cards.filter(c => f === 'all' || (f === 'own' ? owned[c.id] : !owned[c.id]));
  return {
    title: s.name, sub: `${s.serie?.name || ''} · ${ownN}/${tot}`,
    html: `<div class="bar" style="margin:0 0 10px"><i id="setbar" style="width:${Math.min(100, ownN / (tot || 1) * 100)}%"></i></div>
      ${addBar(L)}
      <div class="chips">${[['all', 'Todas ' + cards.length], ['own', 'Tengo ' + ownN], ['miss', 'Me faltan ' + (cards.length - ownN)]].map(([k, n]) => `<button class="chip" data-act="sfilter" data-f="${k}" id="sf-${k}" aria-pressed="${f === k}">${n}</button>`).join('')}</div>
      <div class="cgrid">${shown.map(c => qTile(c, src, owned[c.id], { o: { ...ctx, base: c.image || '', localId: c.localId }, dim: f === 'all' && ownN })).join('')}</div>`
  };
}
async function viewSearch(q) {
  const L = S.settings.exploreLang, src = LANGS[L].api;
  const m = q.trim().match(/^(.*?)[\s#]+(\d+[a-z]?)$/i);
  const name = (m ? m[1] : q).trim(), num = m ? m[2] : null;
  let res, sets;
  try {
    [res, sets] = await Promise.all([
      api(src, `/cards?name=${encodeURIComponent(name)}&pagination:itemsPerPage=250`, 864e5),
      api(src, '/sets', 864e5).catch(() => [])
    ]);
  } catch (e) { return errorView('Buscar', e); }
  const setMap = {}; for (const s of sets || []) setMap[s.id] = s;
  let list = (res || []);
  if (num) list = list.filter(c => String(c.localId).replace(/^0+/, '').toLowerCase() === num.replace(/^0+/, '').toLowerCase());
  const owned = {}; for (const it of S.items) if (it.src === src) owned[it.cardId] = (owned[it.cardId] || 0) + (it.qty || 1);
  const sidOf = c => c.id.slice(0, c.id.lastIndexOf('-'));
  const need = [...new Set(list.filter(c => !c.image).map(sidOf))].slice(0, 25);
  const infos = {}; await Promise.all(need.map(async id => { try { infos[id] = await setInfo(src, id); } catch {} }));
  return {
    title: `“${q}”`, sub: `${list.length} resultados · ${LANGS[L].n}`,
    html: `${searchBox('Buscar carta', q)}${list.length ? `${addBar(L)}<div class="cgrid">${list.map(c => {
      const sid = c.id.slice(0, c.id.lastIndexOf('-')); const st = setMap[sid];
      const si = infos[sid];
      return qTile(c, src, owned[c.id], { o: { base: c.image || '', lang: L, src, setId: sid, serieId: si?.serie?.id, code: si?.code || codeOf(sid), localId: c.localId }, label: esc(c.name), label2: `${esc(st?.name || sid)} · ${esc(c.localId)}` });
    }).join('')}</div>` : `<div class="msg"><b>Sin resultados</b>Prueba con el nombre tal como aparece en la carta en ${LANGS[L].n.toLowerCase()}${L === 'ja' ? ' (en japonés, p. ej. リザードン)' : ''}, o cambia de idioma.</div>`}`
  };
}

/* ================= DETALLE DE CARTA ================= */
function availVariants(c) {
  const out = new Set();
  for (const v of c.variants_detailed || c.variantsDetailed || []) {
    const foil = (v.foil || '').toLowerCase(), st = (v.stamp || []).join(' ');
    if (/1st/.test(st)) out.add('first');
    else if (st) out.add('promo');
    else if (v.type === 'reverse') out.add(/master/.test(foil) ? 'masterball' : /pok[eé]/.test(foil) ? 'pokeball' : 'reverse');
    else if (VARS[v.type]) out.add(v.type);
  }
  const vv = c.variants || {};
  if (!out.size) { if (vv.normal) out.add('normal'); if (vv.holo) out.add('holo'); if (vv.reverse) out.add('reverse'); if (vv.firstEdition) out.add('first'); }
  if (!out.size) out.add('normal');
  return [...out];
}
const cmUrl = (name, lang) => `https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent(name)}${LANGS[lang] ? '&language=' + LANGS[lang].cm : ''}`;
const ebayUrl = q => `https://www.ebay.es/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`;

async function viewCard(src, id) {
  let c;
  try { c = await api(src, '/cards/' + encodeURIComponent(id), 6 * 36e5); } catch (e) { return errorView('Carta', e); }
  if (!c) return { title: 'Carta', html: '<div class="msg">No se encontró la carta.</div>' };
  const k = src + ':' + c.id;
  S.prices[k] = { ...(S.prices[k] || {}), t: Date.now(), p: c.pricing || null };
  /* nombre e imagen en inglés para enlaces y respaldo */
  let en = null;
  if (src !== 'en') { try { en = await api('en', '/cards/' + encodeURIComponent(c.id), 7 * 864e5); } catch {} }
  let si = null; try { si = await setInfo(src, c.set?.id); } catch {}
  const firstLang0 = Object.keys(LANGS).find(l => LANGS[l].api === src) || 'en';
  const ilangs = [...new Set([...(['ja', 'ko'].includes(src) ? ['ja', 'ko'] : ['es', 'en']), ...S.items.filter(it => it.src === src && it.cardId === c.id).map(it => it.lang)])];
  const topI = stack[stack.length - 1];
  const il = topI.il && ilangs.includes(topI.il) ? topI.il : firstLang0;
  const imgO = { base: c.image || en?.image || '', lang: il, src, setId: c.set?.id, serieId: si?.serie?.id, code: si?.code || codeOf(c.set?.id), localId: c.localId };
  const enName = (src === 'en' ? c.name : en?.name) || c.name;
  const mine = S.items.filter(it => it.src === src && it.cardId === c.id);
  const av = availVariants(c);
  for (const it of mine) if (!av.includes(it.variant)) av.push(it.variant);
  const top = stack[stack.length - 1];
  const sel = top.v && av.includes(top.v) ? top.v : (mine[0]?.variant || av[0]);
  const m = market(c.pricing, sel);
  const cm = c.pricing?.cardmarket, tp = c.pricing?.tcgplayer;
  const rev = REV.includes(sel);
  const g = f => { const x = cm?.[rev ? f + '-holo' : f]; return typeof x === 'number' && x > 0 ? x : null; };
  /* historial propio */
  const hk = k + '|' + sel;
  const own = Object.entries(S.history).filter(([, h]) => h.p && h.p[hk]).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, h]) => ({ x: dayMs(d), y: h.p[hk] }));
  const bars = m && m.src === 'Cardmarket' ? [['Media 30 días', m.a30], ['Media 7 días', m.a7], ['Ayer', m.a1], ['Tendencia', m.trend]].filter(b => b[1]) : [];
  const bmax = Math.max(...bars.map(b => b[1]), 0.01), bmin = Math.min(...bars.map(b => b[1]));
  const bh = v => bmax - bmin < 0.01 ? 60 : 18 + (v - bmin) / (bmax - bmin) * 62;
  const tpRows = tp ? Object.entries(tp).filter(([, o]) => o && typeof o === 'object').map(([vk, o]) => `<tr><td>TCGplayer · ${esc(vk)}</td><td class="num">${o.marketPrice ? usd.format(o.marketPrice) : o.midPrice ? usd.format(o.midPrice) : '—'}</td></tr>`).join('') : '';
  const tpChg = trendPct(m);
  const firstLang = Object.keys(LANGS).find(l => LANGS[l].api === src) || 'en';
  return {
    title: c.name, sub: `${c.set?.name || ''} · ${c.localId}${c.set?.cardCount?.official ? '/' + c.set.cardCount.official : ''}`,
    html: `<div class="cd">
      <div><div class="big">${cimg(imgO, c.name, { q: 'high', flag: true, foil: sel !== 'normal' ? sel : '' })}</div>
        <div class="vsw ilang" role="group" aria-label="Idioma de la imagen">${ilangs.map(l => `<button class="chip" data-act="ilang" data-l="${l}" aria-pressed="${l === il}">${LANGS[l]?.s || l}</button>`).join('')}</div>
        <details class="diag"><summary>¿No se ve la imagen?</summary><p class="note">La app prueba estas fuentes en orden. Toca una para ver si existe:</p><ol>${imgSrcs(imgO, 'high').map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https:\/\//, ''))}</a></li>`).join('')}</ol></details>
        <div class="vsw" role="group" aria-label="Variante">${av.map(v => `<button class="chip" data-act="vsel" data-v="${v}" aria-pressed="${v === sel}">${esc(VARS[v]?.n || v)}${mine.some(it => it.variant === v) ? ' ✓' : ''}</button>`).join('')}</div>
      </div>
      <div>
        <div class="pbox">
          <h3>Precio de mercado · ${esc(VARS[sel]?.n || sel)}</h3>
          <div class="pt"><b class="num">${m ? money(m.eur) : '—'}</b>${tpChg != null ? `<span class="delta num ${tpChg >= 0 ? 'up' : 'down'}">${pct(tpChg)} vs media 30 días</span>` : ''}</div>
          <div class="note">${m ? `${m.src}${m.usd ? ` (${usd.format(m.usd)} convertido)` : ''}${m.approx && m.src === 'Cardmarket' ? ' · sin precio separado para reverse, se muestra el de la normal' : ''}${m.updated ? ' · actualizado ' + new Date(m.updated).toLocaleDateString('es-ES') : ''}. Cardmarket mezcla todos los idiomas.` : (src === 'ja' || src === 'ko' ? 'No hay precio gratuito para cartas asiáticas. Añádela y pon tu propio precio, o mira los anuncios en Cardmarket.' : 'Sin precio disponible para esta carta.')}</div>
          ${bars.length ? `<div class="mbars">${bars.map(b => `<div><b class="num">${money(b[1])}</b><i style="height:${bh(b[1]).toFixed(0)}%"></i><span>${b[0]}</span></div>`).join('')}</div>` : ''}
          ${own.length > 1 ? `<h3 style="margin-top:16px">Tu historial de esta carta</h3><div class="chartbox" id="cc" style="height:170px;margin:0"><svg role="img" aria-label="Historial de precio"></svg><div class="tip"></div></div>` : ''}
          ${cm || tpRows ? `<table class="ptab"><tbody>
            ${cm ? `<tr><td>Cardmarket · desde</td><td class="num">${money(g('low'))}</td></tr><tr><td>Cardmarket · media venta</td><td class="num">${money(g('avg'))}</td></tr><tr><td>Cardmarket · tendencia</td><td class="num">${money(g('trend'))}</td></tr>` : ''}
            ${tpRows}</tbody></table>` : ''}
        </div>
        <div class="btns">
          <a class="btn" href="${esc(cmUrl(enName, firstLang))}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>Cardmarket</a>
          <a class="btn" href="${esc(ebayUrl(`${enName} ${c.localId} PSA`))}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>Graduadas (eBay)</a>
        </div>
        <button class="btn pri full" data-act="add" data-v="${sel}">Añadir a mi colección</button>
        ${mine.length ? `<h2>En tu colección <small>${(n => n + (n === 1 ? ' copia' : ' copias'))(mine.reduce((a, it) => a + (it.qty || 1), 0))}</small></h2><div class="owned">${mine.map(it => `<button class="oi" data-act="edit" data-iid="${it.id}">
            <div class="mid"><b>${esc(VARS[it.variant]?.n || it.variant)} · ${LANGS[it.lang]?.n || it.lang}</b><span>${it.qty > 1 ? `×${it.qty} · ` : ''}${esc(it.cond || '')}${it.paid != null ? ' · pagaste ' + money(it.paid) : ''}${it.price != null ? ' · precio propio' : ''}</span>${it.graded ? `<span><span class="pill g">${esc(it.graded.company)} ${esc(it.graded.grade)}</span>${it.graded.value != null ? money(it.graded.value) : ''}</span>` : ''}</div>
            <div class="v num">${money(itemValue(it))}</div></button>`).join('')}</div>` : ''}
        <h2>Datos</h2>
        <div class="meta">
          <div><span>Rareza</span><b>${esc(c.rarity || '—')}</b></div>
          <div><span>Número</span><b>${esc(c.localId)}${c.set?.cardCount?.official ? '/' + c.set.cardCount.official : ''}</b></div>
          <div><span>Ilustrador</span><b>${esc(c.illustrator || '—')}</b></div>
          <div><span>Tipo</span><b>${esc(c.category || '—')}${c.hp ? ' · ' + c.hp + ' PS' : ''}</b></div>
        </div>
      </div></div>`,
    after() { if (own.length > 1) lineChart($('#cc'), own); top._c = c; top._en = en; }
  };
}

/* ================= formulario de carta ================= */
function sheet(html, after) { $('#sheetIn').innerHTML = html; $('#sheet').classList.add('on'); document.body.style.overflow = 'hidden'; after && after(); }
function closeSheet() { $('#sheet').classList.remove('on'); document.body.style.overflow = ''; }

async function openItemForm({ src, card, en, item, variant }) {
  const isNew = !item;
  const c = card;
  const av = c ? availVariants(c) : [item.variant];
  const it = item || { variant: variant || av[0], lang: Object.keys(LANGS).find(l => LANGS[l].api === src) || 'en', cond: 'Near Mint', qty: 1 };
  const allV = [...new Set([...av, ...Object.keys(VARS)])];
  sheet(`<h3>${isNew ? 'Añadir' : 'Editar'}: ${esc(c?.name || item.name)}</h3>
    <form id="itf">
      <div class="fld"><span class="lb">Idioma de tu carta</span><div class="wrapchips">${Object.entries(LANGS).map(([k, l]) => `<button type="button" class="chip" data-pick="lang" data-val="${k}" aria-pressed="${it.lang === k}">${l.n}</button>`).join('')}</div></div>
      <div class="fld"><span class="lb">Variante</span><div class="wrapchips">${allV.map(v => `<button type="button" class="chip" data-pick="variant" data-val="${v}" aria-pressed="${it.variant === v}" ${!av.includes(v) ? 'style="opacity:.7"' : ''}>${esc(VARS[v].n)}</button>`).join('')}</div></div>
      <div class="two">
        <div class="fld"><label for="f-qty">Cantidad</label><div class="step"><button type="button" data-step="-1">−</button><input id="f-qty" inputmode="numeric" value="${it.qty || 1}"><button type="button" data-step="1">+</button></div></div>
        <div class="fld"><label for="f-cond">Estado</label><select id="f-cond">${CONDS.map(x => `<option ${x === it.cond ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      </div>
      <div class="two">
        <div class="fld"><label for="f-paid">Pagaste (€ por carta)</label><input id="f-paid" inputmode="decimal" placeholder="0,00" value="${it.paid ?? ''}"></div>
        <div class="fld"><label for="f-price">Tu precio (opcional)</label><input id="f-price" inputmode="decimal" placeholder="Usa el de mercado" value="${it.price ?? ''}"></div>
      </div>
      <label class="toggle">Carta graduada<input type="checkbox" id="f-gr" ${it.graded ? 'checked' : ''}></label>
      <div id="grbox" style="display:${it.graded ? 'block' : 'none'}">
        <div class="two">
          <div class="fld"><label for="f-gc">Empresa</label><select id="f-gc">${GRADERS.map(x => `<option ${x === it.graded?.company ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="fld"><label for="f-gg">Nota</label><input id="f-gg" inputmode="decimal" placeholder="10" value="${esc(it.graded?.grade ?? '')}"></div>
        </div>
        <div class="fld"><label for="f-gv">Valor de la graduada (€)</label><input id="f-gv" inputmode="decimal" placeholder="Mira ventas reales en eBay" value="${it.graded?.value ?? ''}"></div>
        <div class="fld"><label for="f-gn">Nº de certificado (opcional)</label><input id="f-gn" value="${esc(it.graded?.cert ?? '')}"></div>
      </div>
      <div class="fld"><label for="f-notes">Notas</label><textarea id="f-notes" rows="2">${esc(it.notes || '')}</textarea></div>
      <button class="btn pri full" type="submit">${isNew ? 'Añadir' : 'Guardar'}</button>
      ${!isNew ? `<button class="btn dan full" type="button" data-act="delItem" data-iid="${item.id}" style="margin-top:8px">Eliminar de la colección</button>` : ''}
    </form>`, () => {
    const f = $('#itf');
    const pick = { lang: it.lang, variant: it.variant };
    f.addEventListener('click', e => {
      const p = e.target.closest('[data-pick]');
      if (p) { pick[p.dataset.pick] = p.dataset.val; f.querySelectorAll(`[data-pick="${p.dataset.pick}"]`).forEach(b => b.setAttribute('aria-pressed', b === p)); }
      const st = e.target.closest('[data-step]');
      if (st) { const q = $('#f-qty'); q.value = Math.max(1, (parseInt(q.value) || 1) + +st.dataset.step); }
    });
    $('#f-gr').onchange = e => { $('#grbox').style.display = e.target.checked ? 'block' : 'none'; };
    f.onsubmit = async e => {
      e.preventDefault();
      const data = {
        lang: pick.lang, variant: pick.variant, qty: Math.max(1, parseInt($('#f-qty').value) || 1), cond: $('#f-cond').value,
        paid: parseNum($('#f-paid').value), price: parseNum($('#f-price').value), notes: $('#f-notes').value.trim(),
        graded: $('#f-gr').checked ? { company: $('#f-gc').value, grade: $('#f-gg').value.trim(), value: parseNum($('#f-gv').value), cert: $('#f-gn').value.trim() } : null
      };
      if (isNew) {
        let set = null;
        try { set = await setInfo(src, c.set.id); } catch {}
        set ||= { id: c.set?.id, name: c.set?.name, logo: c.set?.logo || '', total: c.set?.cardCount?.official || 0, serie: { id: 'otros', name: 'Otros' }, date: '' };
        S.items.push({ id: uid(), src, cardId: c.id, name: c.name, enName: en?.name || (src === 'en' ? c.name : ''), localId: c.localId, rarity: c.rarity || '', img: c.image || en?.image || '', set, added: Date.now(), ...data });
        toast('Añadida a tu colección');
      } else { Object.assign(item, data); toast('Guardado'); }
      await save('items'); await save('prices');
      snapshot(); closeSheet(); render(true);
    };
  });
}

/* ================= COLECCIÓN ================= */
function collFilter(top) {
  const lf = top.lf || 'all', q = (top.q || '').toLowerCase();
  return S.items.filter(it => (lf === 'all' || it.lang === lf) && (!q || (it.name + ' ' + (it.enName || '') + ' ' + (it.set?.name || '') + ' ' + it.localId).toLowerCase().includes(q)));
}
function collList(top) {
  const q = (top.q || '').toLowerCase();
  const its = collFilter(top);
  if (q) return `<div class="rows">${its.sort((a, b) => unitValue(b) - unitValue(a)).map(it => itemRow(it, market(S.prices[pkey(it)]?.p, it.variant))).join('') || '<div class="msg">Nada coincide.</div>'}</div>`;
  const series = {};
  for (const it of its) {
    const sid = it.set?.serie?.id || 'otros';
    const se = series[sid] ||= { name: it.set?.serie?.name || 'Otros', date: '', sets: {}, v: 0, n: 0 };
    const key = it.src + '|' + (it.set?.id || '?');
    const st = se.sets[key] ||= { set: it.set || {}, src: it.src, ids: new Set(), v: 0, n: 0 };
    st.ids.add(it.cardId); st.v += itemValue(it); st.n += it.qty || 1; se.v += itemValue(it); se.n += it.qty || 1;
    if ((it.set?.date || '') > se.date) se.date = it.set?.date || '';
  }
  const ser = Object.values(series).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return ser.map((se, i) => `<details class="grp" ${i < 3 || ser.length < 5 ? 'open' : ''}><summary>${esc(se.name)}<span class="num">${money(se.v)}</span></summary><div class="in">${Object.values(se.sets).sort((a, b) => (b.set.date || '').localeCompare(a.set.date || '')).map(st => `
        <button class="setrow" data-act="cset" data-src="${esc(st.src)}" data-id="${esc(st.set.id)}"><div class="lg">${st.set.logo ? `<img loading="lazy" src="${esc(logoImg(st.set.logo))}" alt="" onerror="imgFail(this)">` : ''}</div>
        <div class="mid"><b>${esc(st.set.name || st.set.id)}</b><span>${LANGS[Object.keys(LANGS).find(l => LANGS[l].api === st.src)]?.s || ''} · ${st.ids.size}${st.set.total ? '/' + st.set.total : ''} distintas · ${st.n} copias · ${money(st.v)}</span>${st.set.total ? `<div class="bar"><i style="width:${Math.min(100, st.ids.size / st.set.total * 100)}%"></i></div>` : ''}</div></button>`).join('')}</div></details>`).join('');
}
async function viewColl() {
  const top = stack[stack.length - 1];
  const lf = top.lf || 'all';
  const its = collFilter(top);
  if (!S.items.length) return { title: 'Colección', html: `<div class="msg"><b>Todavía no tienes cartas</b>Ve a Explorar, entra en una colección o busca una carta y pulsa «Añadir».<br><button class="btn pri" data-act="tab" data-t="explore">Ir a Explorar</button></div>` };
  const counts = { all: S.items.length }; for (const it of S.items) counts[it.lang] = (counts[it.lang] || 0) + 1;
  return {
    title: 'Colección', sub: `${its.reduce((a, i) => a + (i.qty || 1), 0)} cartas · ${money(its.reduce((a, i) => a + itemValue(i), 0))}`,
    html: `<div class="chips"><button class="chip" data-act="clang" data-l="all" aria-pressed="${lf === 'all'}">Todas ${counts.all}</button>${Object.entries(LANGS).filter(([k]) => counts[k]).map(([k, l]) => `<button class="chip" data-act="clang" data-l="${k}" aria-pressed="${lf === k}">${l.n} ${counts[k]}</button>`).join('')}</div>
      ${searchBox('Buscar en tu colección', top.q || '', 'cq')}
      <div id="collList">${collList(top)}</div>`
  };
}
async function viewCollSet(src, setId) {
  const top = stack[stack.length - 1];
  const mineAll = S.items.filter(it => it.src === src && it.set?.id === setId);
  const set = mineAll[0]?.set || { name: setId };
  const showMiss = !!top.miss;
  let missing = [];
  if (showMiss) {
    try {
      const s = await api(src, '/sets/' + encodeURIComponent(setId), 864e5);
      const have = new Set(mineAll.map(i => i.cardId));
      const L0 = Object.keys(LANGS).find(l => LANGS[l].api === src) || 'en';
      missing = (s?.cards || []).filter(c => !have.has(c.id)).map(c => ({ miss: true, cardId: c.id, name: c.name, localId: c.localId,
        o: { base: c.image || '', lang: L0, src, setId: s.id, serieId: s.serie?.id, code: codeOf(s.id, s.abbreviation?.official || s.abbreviations?.official || s.tcgOnline), localId: c.localId } }));
    } catch { toast('No se pudo cargar la colección completa'); }
  }
  const tiles = [...mineAll.map(it => ({ ...it })), ...missing].sort((a, b) => numLocal(a.localId) - numLocal(b.localId) || String(a.localId).localeCompare(String(b.localId)) || (a.variant || '').localeCompare(b.variant || ''));
  const v = mineAll.reduce((a, i) => a + itemValue(i), 0);
  const uniq = new Set(mineAll.map(i => i.cardId)).size;
  return {
    title: set.name, sub: `${uniq}${set.total ? '/' + set.total : ''} distintas · ${money(v)}`,
    html: `<div class="chips"><button class="chip" data-act="cmiss" aria-pressed="${showMiss}">${showMiss ? 'Ocultar' : 'Mostrar'} las que me faltan</button></div>
      <div class="cgrid">${tiles.map(t => t.miss ? `<button class="tile miss" data-act="card" data-src="${esc(src)}" data-id="${esc(t.cardId)}">${cimg(t.o, t.name)}<span class="tn">${esc(t.localId)} · ${esc(t.name)}</span></button>` :
        `<button class="tile" data-act="card" data-src="${esc(src)}" data-id="${esc(t.cardId)}">${cimg(itemImg(t), t.name, { foil: t.variant !== 'normal' ? t.variant : '', extra: `${t.qty > 1 ? `<span class="badge">×${t.qty}</span>` : ''}<span class="ltag">${LANGS[t.lang]?.s || ''}${t.graded ? ' · ' + esc(t.graded.company.split(' ')[0] + ' ' + t.graded.grade) : ''}</span>${t.variant !== 'normal' ? `<span class="vtag">${esc(VARS[t.variant]?.n || t.variant)}</span>` : ''}` })}
        <span class="tn">${esc(t.localId)} · ${esc(t.name)}</span><span class="tp num">${money(unitValue(t))}</span></button>`).join('')}</div>`
  };
}

/* ================= SELLADO ================= */
async function viewSealed() {
  const list = S.sealed.slice().sort((a, b) => sealedValue(b) - sealedValue(a));
  const v = list.reduce((a, s) => a + sealedValue(s), 0);
  const box = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>`;
  return {
    title: 'Sellado', sub: `${(n => n + (n === 1 ? ' producto' : ' productos'))(list.reduce((a, s) => a + (s.qty || 1), 0))} · ${money(v)}`,
    html: `${list.length ? `<div class="sgrid">${list.map(s => `<button class="sitem" data-act="editSealed" data-sid="${s.id}"><div class="ph" style="${s.photo ? `background-image:url('${s.photo}')` : ''}">${s.photo ? '' : box}${s.qty > 1 ? `<span class="badge">×${s.qty}</span>` : ''}<span class="ltag">${LANGS[s.lang]?.s || esc(s.lang || '')}</span></div>
        <div class="bd2"><b>${esc(s.name)}</b><span>${esc(s.type || '')}</span><div class="pr num">${money(s.value ?? s.paid)}</div></div></button>`).join('')}</div>
      <p class="note">El valor del sellado lo pones tú. Pulsa un producto y usa «Ver en Cardmarket» para comparar precios.</p>` :
      `<div class="msg"><b>Sin producto sellado</b>Añade sobres, ETB, cajas… con su foto, idioma y lo que pagaste.<br><button class="btn pri" data-act="newSealed">Añadir producto</button></div>`}
      <button class="fab" data-act="newSealed" aria-label="Añadir producto sellado"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>`
  };
}
function compressPhoto(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { const M = 800, k = Math.min(1, M / Math.max(im.width, im.height)); const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); res(cv.toDataURL('image/jpeg', 0.78)); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}
function openSealedForm(s) {
  const isNew = !s;
  const d = s || { lang: 'es', qty: 1, type: SEALED_TYPES[3] };
  let photo = d.photo || '';
  sheet(`<h3>${isNew ? 'Añadir producto sellado' : 'Editar producto'}</h3>
    <form id="sf">
      <div class="fld"><span class="lb">Foto</span><div class="photo"><div class="pv" id="pv" style="${photo ? `background-image:url('${photo}')` : ''}"></div>
        <div style="display:flex;flex-direction:column;gap:8px;flex:1"><label class="btn" for="f-ph">Hacer foto o elegir</label>${photo ? '<button type="button" class="btn dan" id="rmph">Quitar foto</button>' : ''}</div>
        <input type="file" id="f-ph" accept="image/*" hidden></div></div>
      <div class="fld"><label for="f-sn">Nombre</label><input id="f-sn" required placeholder="p. ej. ETB Evoluciones Prismáticas" value="${esc(d.name || '')}"></div>
      <div class="two">
        <div class="fld"><label for="f-st">Tipo</label><select id="f-st">${SEALED_TYPES.map(x => `<option ${x === d.type ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="fld"><label for="f-sl">Idioma</label><select id="f-sl">${Object.entries(LANGS).map(([k, l]) => `<option value="${k}" ${k === d.lang ? 'selected' : ''}>${l.n}</option>`).join('')}<option value="otro" ${d.lang === 'otro' ? 'selected' : ''}>Otro</option></select></div>
      </div>
      <div class="two">
        <div class="fld"><label for="f-sq">Cantidad</label><div class="step"><button type="button" data-step="-1">−</button><input id="f-sq" inputmode="numeric" value="${d.qty || 1}"><button type="button" data-step="1">+</button></div></div>
        <div class="fld"><label for="f-sp">Pagaste (€ cada uno)</label><input id="f-sp" inputmode="decimal" placeholder="0,00" value="${d.paid ?? ''}"></div>
      </div>
      <div class="fld"><label for="f-sv">Valor actual (€ cada uno)</label><input id="f-sv" inputmode="decimal" placeholder="Precio actual en Cardmarket" value="${d.value ?? ''}"></div>
      <div class="fld"><label for="f-sx">Notas</label><textarea id="f-sx" rows="2">${esc(d.notes || '')}</textarea></div>
      <a class="btn full" id="cmS" href="#" target="_blank" rel="noopener" style="margin-bottom:8px">Ver en Cardmarket</a>
      <button class="btn pri full" type="submit">${isNew ? 'Añadir' : 'Guardar'}</button>
      ${!isNew ? `<button class="btn dan full" type="button" data-act="delSealed" data-sid="${s.id}" style="margin-top:8px">Eliminar</button>` : ''}
    </form>`, () => {
    const f = $('#sf');
    const upd = () => { const n = $('#f-sn').value.trim(); $('#cmS').href = n ? cmUrl(n, $('#f-sl').value) : 'https://www.cardmarket.com/es/Pokemon'; };
    upd(); $('#f-sn').oninput = upd; $('#f-sl').onchange = upd;
    f.addEventListener('click', e => { const st = e.target.closest('[data-step]'); if (st) { const q = $('#f-sq'); q.value = Math.max(1, (parseInt(q.value) || 1) + +st.dataset.step); } });
    $('#f-ph').onchange = async e => { const file = e.target.files[0]; if (!file) return; try { photo = await compressPhoto(file); $('#pv').style.backgroundImage = `url('${photo}')`; } catch { toast('No se pudo leer la foto'); } };
    const rm = $('#rmph'); if (rm) rm.onclick = () => { photo = ''; $('#pv').style.backgroundImage = ''; rm.remove(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const data = { name: $('#f-sn').value.trim(), type: $('#f-st').value, lang: $('#f-sl').value, qty: Math.max(1, parseInt($('#f-sq').value) || 1), paid: parseNum($('#f-sp').value), value: parseNum($('#f-sv').value), notes: $('#f-sx').value.trim(), photo };
      if (!data.name) return toast('Ponle un nombre');
      if (isNew) S.sealed.push({ id: uid(), added: Date.now(), ...data }); else Object.assign(s, data);
      await save('sealed'); snapshot(); closeSheet(); toast(isNew ? 'Producto añadido' : 'Guardado'); render(true);
    };
  });
}

/* ================= AJUSTES ================= */
async function viewSettings() {
  let persisted = null; try { persisted = await navigator.storage?.persisted?.(); } catch {}
  const days = Object.keys(S.history).length;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return {
    title: 'Ajustes',
    html: `${!standalone ? `<div class="hint"><b>Instálala en tu iPhone:</b> en Safari pulsa el botón Compartir y elige «Añadir a pantalla de inicio». Así se abre a pantalla completa como una app.</div>` : ''}
      <h2>Copia de seguridad</h2>
      <p class="note">Tus datos se guardan solo en este dispositivo${persisted ? ' (almacenamiento protegido)' : ''}. Haz una copia de vez en cuando y guárdala en Archivos o iCloud.</p>
      <div class="btns"><button class="btn pri" data-act="export">Exportar copia</button><button class="btn" data-act="import">Importar copia</button></div>
      <h2>Precios</h2>
      <div class="fld"><label for="s-rate">Cambio USD → EUR (solo si no hay precio de Cardmarket)</label><input id="s-rate" inputmode="decimal" value="${S.settings.rate}"></div>
      <div class="fld"><label for="s-ttl">Actualizar precios cada</label><select id="s-ttl">${[[6, '6 horas'], [12, '12 horas'], [24, '24 horas']].map(([h, n]) => `<option value="${h}" ${S.settings.ttlH == h ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <button class="btn full" data-act="refresh">Actualizar todos los precios ahora</button>
      <p class="note">Fuente: TCGdex (precios de Cardmarket en € y TCGplayer en $). Cardmarket da un precio que mezcla todos los idiomas, así que para cartas en un idioma concreto puedes poner tu propio precio en cada carta. Historial guardado: ${days} ${days === 1 ? 'día' : 'días'}.</p>
      <h2>Datos</h2>
      <button class="btn dan full" data-act="wipe">Borrar toda la colección</button>
      <p class="note">Mi Binder v${VERSION} · app personal. Datos de cartas e imágenes de TCGdex. Pokémon es una marca de Nintendo, Creatures y GAME FREAK; esta app no está afiliada.</p>`,
    after() {
      $('#s-rate').onchange = e => { const v = parseNum(e.target.value); if (v) { S.settings.rate = v; save('settings'); toast('Guardado'); } };
      $('#s-ttl').onchange = e => { S.settings.ttlH = +e.target.value; save('settings'); toast('Guardado'); };
    }
  };
}
async function exportData() {
  const data = JSON.stringify({ app: 'mibinder', v: 1, exported: new Date().toISOString(), items: S.items, sealed: S.sealed, history: S.history, settings: S.settings });
  const name = `mi-binder-${today()}.json`;
  const file = new File([data], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Copia de Mi Binder' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function confirmBox(text, okText, fn, danger = false) {
  sheet(`<h3>${esc(text)}</h3><div class="btns"><button class="btn" data-act="closeSheet">Cancelar</button><button class="btn ${danger ? 'dan' : 'pri'}" id="okb">${esc(okText)}</button></div>`, () => { $('#okb').onclick = () => { closeSheet(); fn(); }; });
}
$('#fileImport').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!Array.isArray(d.items)) throw new Error('formato');
    sheet(`<h3>Importar copia</h3><p class="note">${d.items.length} cartas, ${(d.sealed || []).length} sellados, ${Object.keys(d.history || {}).length} días de historial.</p>
      <div class="btns"><button class="btn" id="imM">Añadir a lo que tengo</button><button class="btn pri" id="imR">Reemplazar todo</button></div>`, () => {
      const run = async replace => {
        if (replace) { S.items = d.items; S.sealed = d.sealed || []; S.history = d.history || {}; }
        else {
          const ids = new Set(S.items.map(i => i.id)); S.items.push(...d.items.filter(i => !ids.has(i.id)));
          const sids = new Set(S.sealed.map(i => i.id)); S.sealed.push(...(d.sealed || []).filter(i => !sids.has(i.id)));
          for (const [k, v] of Object.entries(d.history || {})) if (!S.history[k]) S.history[k] = v;
        }
        await Promise.all(['items', 'sealed', 'history'].map(save));
        closeSheet(); toast('Copia importada'); go('home'); refreshPrices();
      };
      $('#imM').onclick = () => run(false); $('#imR').onclick = () => run(true);
    });
  } catch { toast('Ese archivo no es una copia válida de Mi Binder'); }
};

/* ================= acciones (delegación) ================= */
const cur = () => stack[stack.length - 1];
const ACT = {
  back, closeSheet,
  tab: el => go(el.dataset.t),
  retry: () => render(),
  range: el => { S.settings.range = el.dataset.r; save('settings'); render(true); },
  elang: el => { S.settings.exploreLang = el.dataset.l; save('settings'); render(); },
  serie: el => push(viewSerie, el.dataset.id, el.dataset.n),
  set: el => push(viewSet, el.dataset.id, el.dataset.n),
  sfilter: el => { cur().filter = el.dataset.f; render(true); },
  card: el => push(viewCard, el.dataset.src, el.dataset.id),
  addMode: () => { if (ADD.on && ADD.sel.length) { openReview(); return; } ADD.on = !ADD.on; ADD.pick = null; render(true); },
  qpick: el => qPick(el),
  qsel: el => qSel(el.dataset.v),
  selUndo: () => selUndo(),
  pkClose: () => { ADD.pick = null; document.querySelectorAll('.tile.picked').forEach(t => t.classList.remove('picked')); renderAddUI(); },
  selClear: () => confirmBox('¿Vaciar la selección?', 'Vaciar', () => { const ids = ADD.sel.map(e => [e.src, e.cardId]); ADD.sel = []; ADD.hist = []; ids.forEach(([a, b]) => paintTile(a, b)); renderAddUI(); }, true),
  review: () => { if (ADD.sel.length) openReview(); },
  vsel: el => { cur().v = el.dataset.v; render(true); },
  ilang: el => { cur().il = el.dataset.l; render(true); },
  add: el => { const t = cur(); if (t._c) openItemForm({ src: t.args[0], card: t._c, en: t._en, variant: el.dataset.v }); },
  edit: el => { const it = S.items.find(i => i.id === el.dataset.iid); const t = cur(); if (it) openItemForm({ src: it.src, card: t._c, en: t._en, item: it }); },
  delItem: el => confirmBox('¿Eliminar esta carta de tu colección?', 'Eliminar', async () => { S.items = S.items.filter(i => i.id !== el.dataset.iid); await save('items'); snapshot(); toast('Eliminada'); render(true); }, true),
  clang: el => { cur().lf = el.dataset.l; render(true); },
  cset: el => push(viewCollSet, el.dataset.src, el.dataset.id),
  cmiss: () => { cur().miss = !cur().miss; render(true); },
  newSealed: () => openSealedForm(null),
  editSealed: el => openSealedForm(S.sealed.find(s => s.id === el.dataset.sid)),
  delSealed: el => confirmBox('¿Eliminar este producto?', 'Eliminar', async () => { S.sealed = S.sealed.filter(s => s.id !== el.dataset.sid); await save('sealed'); snapshot(); toast('Eliminado'); render(true); }, true),
  export: exportData,
  import: () => $('#fileImport').click(),
  refresh: () => { toast('Actualizando precios…'); refreshPrices(true).then(() => toast('Precios actualizados')); },
  wipe: () => confirmBox('¿Borrar TODA tu colección, sellado e historial? No se puede deshacer. Haz antes una copia.', 'Borrar todo', async () => { S.items = []; S.sealed = []; S.history = {}; S.prices = {}; await Promise.all(['items', 'sealed', 'history', 'prices'].map(save)); toast('Colección borrada'); go('home'); }, true)
};
document.addEventListener('click', e => {
  const n = e.target.closest('#nav [data-tab]'); if (n) { if (n.dataset.tab === tab && stack.length > 1) { stack = [stack[0]]; render(true); } else go(n.dataset.tab); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const fn = ACT[a.dataset.act]; if (fn) { e.preventDefault(); fn(a, e); }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const v = f.querySelector('input').value.trim();
  if (f.dataset.form === 'q') { if (v) { f.querySelector('input').blur(); if (cur().fn === viewSearch) { stack.pop(); } push(viewSearch, v); } }
  if (f.dataset.form === 'cq') { cur().q = v; f.querySelector('input').blur(); const l = $('#collList'); if (l) l.innerHTML = collList(cur()); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'cq') { clearTimeout(ACT._t); ACT._t = setTimeout(() => { cur().q = e.target.value.trim(); const l = $('#collList'); if (l) l.innerHTML = collList(cur()); }, 250); }
});
/* gesto de volver: deslizar desde el borde izquierdo */
let sx = null, sy0 = 0;
addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX < 24 && stack.length > 1 && !$('#sheet').classList.contains('on') ? t.clientX : null; sy0 = t.clientY; }, { passive: true });
addEventListener('touchend', e => { if (sx == null) return; const t = e.changedTouches[0]; if (t.clientX - sx > 70 && Math.abs(t.clientY - sy0) < 60) back(); sx = null; }, { passive: true });

/* ================= arranque ================= */
(async () => {
  await DB.open();
  try { navigator.storage?.persist?.(); } catch {}
  const [items, sealed, history, prices, settings] = await Promise.all(['items', 'sealed', 'history', 'prices', 'settings'].map(k => DB.get(k)));
  S.items = items || []; S.sealed = sealed || []; S.history = history || {}; S.prices = prices || {};
  Object.assign(S.settings, settings || {});
  /* corrige códigos de colección deducidos por versiones anteriores */
  for (const it of S.items) if (it.set && (NO_LIM.has(it.set.id) || (/^[a-z]+$/i.test(it.set.id || '') && !LIM_FIX[it.set.id] && it.set.code === String(it.set.id).toUpperCase() && it.set.id !== 'mep'))) it.set.code = undefined;
  let t = 'home'; try { t = localStorage.getItem('tab') || 'home'; } catch {}
  go(TABS[t] ? t : 'home');
  refreshPrices();
  /* limpiar caché vieja de la API */
  DB.keys().then(ks => ks.filter(k => typeof k === 'string' && k.startsWith('c:')).forEach(async k => { const c = await DB.get(k); if (c && Date.now() - c.t > 30 * 864e5) DB.del(k); }));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
