/* Nutri — private AI calorie & nutrient tracker.
   All data lives in this browser's localStorage. Nothing is sent anywhere
   except the text you type, which goes to the AI provider you configure. */
(() => {
'use strict';

const APP_VERSION = '1.1.3';
const STORE_KEY = 'nutri.v1';

/* ---------------- Constants ---------------- */
const NUTRIENTS = [
  { key: 'kcal',    label: 'Calories', unit: 'kcal', kind: 'target', color: 'var(--accent)', max: 10000 },
  { key: 'protein', label: 'Protein',  unit: 'g',    kind: 'target', color: 'var(--protein)', max: 1000 },
  { key: 'carbs',   label: 'Carbs',    unit: 'g',    kind: 'target', color: 'var(--carbs)',   max: 2000 },
  { key: 'fat',     label: 'Fat',      unit: 'g',    kind: 'target', color: 'var(--fat)',     max: 1000 },
  { key: 'fiber',   label: 'Fiber',    unit: 'g',    kind: 'target', color: 'var(--fiber)',   max: 500 },
  { key: 'sugar',   label: 'Sugar',    unit: 'g',    kind: 'limit',  color: 'var(--sugar)',   max: 2000 },
  { key: 'sodium',  label: 'Sodium',   unit: 'mg',   kind: 'limit',  color: 'var(--sodium)',  max: 50000 },
];
const N = Object.fromEntries(NUTRIENTS.map(n => [n.key, n]));
const NUM_KEYS = NUTRIENTS.map(n => n.key);
const MACROS = ['protein', 'carbs', 'fat'];
const MORE = ['fiber', 'sugar', 'sodium'];
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const MEAL_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

const ACCENTS = {
  forest:   { light: '#2f6f5e', dark: '#4fa58c' },
  ocean:    { light: '#2563eb', dark: '#5b8def' },
  graphite: { light: '#2b2d31', dark: '#e8e9eb', darkContrast: '#111214' },
  violet:   { light: '#6d5bd0', dark: '#9284e6' },
  coral:    { light: '#e0674b', dark: '#ef8063' },
  rose:     { light: '#cf4a7d', dark: '#e0719b' },
  amber:    { light: '#b7791f', dark: '#d9a03f' },
};

const GEMINI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_FALLBACKS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-flash-latest'];

const DEFAULT_SETTINGS = {
  theme: 'system',
  accent: 'forest',
  goals: { kcal: 2000, protein: 120, carbs: 220, fat: 65, fiber: 30, sugar: 50, sodium: 2300, water: 2500 },
  ai: {
    provider: 'gemini',
    geminiKey: '', geminiModel: GEMINI_DEFAULT_MODEL,
    oaBase: 'https://openrouter.ai/api/v1', oaKey: '', oaModel: '',
  },
  prefs: { confirm: false, water: true, glass: 250, recent: true, notes: '' },
  weight: { unit: 'kg', goal: 0, show: true },
  profile: { sex: 'male', age: '', height: '', weight: '', activity: '1.375', goal: '0' },
};

/* ---------------- Helpers ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clone = o => JSON.parse(JSON.stringify(o));
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const round1 = n => Math.round(n * 10) / 10;

function deepMerge(target, src) {
  if (!isObj(src)) return target;
  for (const k of Object.keys(src)) {
    if (isObj(target[k]) && isObj(src[k])) deepMerge(target[k], src[k]);
    else if (src[k] !== undefined && (target[k] === undefined || typeof target[k] === typeof src[k])) target[k] = src[k];
  }
  return target;
}
function fmt(n, unit) {
  const v = Number(n) || 0;
  const r = unit === 'kcal' || unit === 'mg' || unit === 'ml' || Math.abs(v) >= 100 ? Math.round(v) : round1(v);
  return r.toLocaleString('en-US');
}
function num(v, max) {
  let n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.').replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(n) || n < 0) n = 0;
  if (max) n = Math.min(n, max);
  return n;
}

/* Dates use LOCAL time, never UTC, so "today" matches your clock. */
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
const todayKey = () => dateKey(new Date());
function mealForTime(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 4 && h < 11) return 'breakfast';
  if (h >= 11 && h < 15.5) return 'lunch';
  if (h >= 17.5 && h < 22.5) return 'dinner';
  return 'snack';
}
function friendlyDate(k) {
  const t = todayKey();
  if (k === t) return 'Today';
  if (k === addDays(t, -1)) return 'Yesterday';
  if (k === addDays(t, 1)) return 'Tomorrow';
  return parseKey(k).toLocaleDateString(undefined, { weekday: 'long' });
}
const longDate = k => parseKey(k).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = k => parseKey(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/* ---------------- State ---------------- */
function normalize(raw) {
  const s = isObj(raw) ? raw : {};
  const settings = deepMerge(clone(DEFAULT_SETTINGS), s.settings);
  if (!ACCENTS[settings.accent]) settings.accent = DEFAULT_SETTINGS.accent;
  if (settings.ai.oaBase === 'https://api.groq.com/openai/v1' && !settings.ai.oaKey) settings.ai.oaBase = 'https://openrouter.ai/api/v1';
  const days = {};
  if (isObj(s.days)) {
    for (const [k, d] of Object.entries(s.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isObj(d)) continue;
      days[k] = {
        entries: Array.isArray(d.entries) ? d.entries.map(cleanStoredEntry).filter(Boolean) : [],
        water: num(d.water, 20000),
        chat: Array.isArray(d.chat) ? d.chat.filter(m => isObj(m) && typeof m.text === 'string').slice(-200) : [],
      };
    }
  }
  const weights = {};
  if (isObj(s.weights)) {
    for (const [k, v] of Object.entries(s.weights)) {
      const n = Number(v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && n >= 20 && n <= 400) weights[k] = Math.round(n * 100) / 100;
    }
  }
  if (!['kg', 'lb'].includes(settings.weight.unit)) settings.weight.unit = 'kg';
  settings.weight.goal = num(settings.weight.goal, 400);
  return { version: 1, settings, days, weights };
}
function cleanStoredEntry(e) {
  if (!isObj(e) || !e.name) return null;
  const out = {
    id: String(e.id || uid()),
    name: String(e.name).slice(0, 80),
    qty: String(e.qty || '').slice(0, 40),
    meal: MEALS.includes(e.meal) ? e.meal : 'snack',
    t: Number(e.t) || Date.now(),
  };
  for (const k of NUM_KEYS) out[k] = num(e[k], N[k].max);
  return out;
}

let state = load();
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (err) { console.error('Could not load data', err); }
  return normalize({});
}
function save() {
  for (const [k, d] of Object.entries(state.days)) {
    if (!d.entries.length && !d.water && !d.chat.length) delete state.days[k];
  }
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (err) { console.error(err); toast('Could not save — storage is full. Export a backup and erase old data.'); }
}
function getDay(k) {
  if (!state.days[k]) state.days[k] = { entries: [], water: 0, chat: [] };
  return state.days[k];
}
const peekDay = k => state.days[k] || { entries: [], water: 0, chat: [] };
function totals(entries) {
  const t = Object.fromEntries(NUM_KEYS.map(k => [k, 0]));
  for (const e of entries) for (const k of NUM_KEYS) t[k] += Number(e[k]) || 0;
  return t;
}
const S = () => state.settings;

let viewDate = todayKey();
let lastSeenToday = todayKey();
let currentTab = 'today';

/* ---------------- Theme ---------------- */
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const { theme, accent } = S();
  const resolved = theme === 'system' ? (darkMQ.matches ? 'dark' : 'light') : theme;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  const a = ACCENTS[accent] || ACCENTS.forest;
  const isDark = resolved !== 'light';
  root.style.setProperty('--accent', isDark ? a.dark : a.light);
  root.style.setProperty('--accent-contrast', isDark && a.darkContrast ? a.darkContrast : '#ffffff');
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  $('#meta-theme-color').setAttribute('content', bg || '#f6f6f4');
}
darkMQ.addEventListener?.('change', () => { if (S().theme === 'system') applyTheme(); });

/* ---------------- Toast ---------------- */
let toastTimer;
function toast(msg, opts = {}) {
  const el = $('#toast');
  el.innerHTML = esc(msg) + (opts.action ? ` <button class="toast-action">${esc(opts.action)}</button>` : '');
  el.hidden = false;
  if (opts.action) {
    $('.toast-action', el).onclick = () => { el.hidden = true; opts.onAction?.(); };
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, opts.action ? 6000 : 3200);
}

/* ---------------- Confirm dialog ---------------- */
function askConfirm(message, okLabel = 'OK', danger = false) {
  return new Promise(resolve => {
    const wrap = $('#confirm-sheet');
    $('#confirm-text').textContent = message;
    const ok = $('#confirm-ok'), cancel = $('#confirm-cancel');
    ok.textContent = okLabel;
    ok.className = danger ? 'danger-btn' : 'primary-btn';
    const done = v => { wrap.hidden = true; ok.onclick = cancel.onclick = wrap.onclick = null; resolve(v); };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    wrap.onclick = e => { if (e.target === wrap) done(false); };
    wrap.hidden = false;
  });
}

/* ---------------- Navigation ---------------- */
function showTab(tab) {
  currentTab = tab;
  for (const v of $$('.view')) v.hidden = v.dataset.view !== tab;
  for (const b of $$('#tabbar button')) b.classList.toggle('active', b.dataset.tab === tab);
  $('#composer-wrap').hidden = tab !== 'today';
  if (tab === 'today') renderToday();
  if (tab === 'history') renderHistory();
  if (tab === 'weight') renderWeight();
  if (tab === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
function setViewDate(k) {
  const t = todayKey();
  viewDate = k > t ? t : k;
  wtEditing = false;
  hideAiCard();
  renderToday();
}

/* ---------------- Today view ---------------- */
const RING_C = 2 * Math.PI * 52;

function renderToday() {
  const t = todayKey();
  $('#date-main').textContent = friendlyDate(viewDate);
  $('#date-sub').textContent = longDate(viewDate);
  $('#next-day').disabled = viewDate >= t;
  $('#date-title').title = viewDate === t ? '' : 'Back to today';

  const day = peekDay(viewDate);
  const tot = totals(day.entries);
  const g = S().goals;

  // Ring
  const eaten = Math.round(tot.kcal);
  const goal = Math.max(1, Math.round(g.kcal));
  const over = eaten > goal;
  const pct = Math.min(eaten / goal, 1);
  const fill = $('#ring-fill');
  fill.style.strokeDasharray = RING_C.toFixed(2);
  fill.style.strokeDashoffset = (RING_C * (1 - pct)).toFixed(2);
  fill.classList.toggle('over', over);
  $('#ring-value').textContent = Math.abs(goal - eaten).toLocaleString('en-US');
  $('#ring-value').classList.toggle('over', over);
  $('#ring-label').textContent = over ? 'kcal over' : 'kcal left';
  $('#stat-eaten').textContent = eaten.toLocaleString('en-US');
  $('#stat-goal').textContent = goal.toLocaleString('en-US');
  $('#stat-count').textContent = day.entries.length;

  $('#macros').innerHTML = MACROS.map(k => macroHTML(k, tot[k], g[k])).join('');
  $('#macros-more').innerHTML = MORE.map(k => macroHTML(k, tot[k], g[k])).join('');

  // Water
  const showWater = S().prefs.water;
  $('#water-card').hidden = !showWater;
  if (showWater) {
    const w = day.water || 0;
    $('#water-text').textContent = `${fmt(w, 'ml')} / ${fmt(g.water, 'ml')} ml`;
    $('#water-bar').style.width = Math.min(100, (w / Math.max(1, g.water)) * 100) + '%';
    $('#water-minus').disabled = w <= 0;
  }

  renderWeightCard();
  renderLog(day);
  renderRecent();
}

function macroHTML(k, val, goal) {
  const n = N[k];
  goal = Number(goal) || 0;
  const over = goal > 0 && val > goal;
  const pct = goal > 0 ? Math.min(100, (val / goal) * 100) : 0;
  // Going over a target (protein, fiber) is fine; going over a limit (sugar, sodium) or carbs/fat is flagged.
  const flag = over && (n.kind === 'limit' || k === 'carbs' || k === 'fat');
  let left;
  if (!goal) left = '';
  else if (val <= goal) left = `${fmt(goal - val, n.unit)} ${n.unit} left`;
  else left = n.kind === 'target' && (k === 'protein' || k === 'fiber') ? 'Goal reached' : `${fmt(val - goal, n.unit)} ${n.unit} over`;
  return `<div class="macro">
    <div class="macro-name"><span>${n.label}</span>${n.kind === 'limit' ? '<span>max</span>' : ''}</div>
    <div class="macro-val">${fmt(val, n.unit)}<small> / ${fmt(goal, n.unit)} ${n.unit}</small></div>
    <div class="bar"><div class="bar-fill${flag ? ' over' : ''}" style="width:${pct}%;background:${n.color}"></div></div>
    <div class="macro-left${flag ? ' over' : ''}">${left}</div>
  </div>`;
}

function renderLog(day) {
  const log = $('#log');
  if (!day.entries.length) {
    log.innerHTML = `<div class="empty"><b>${viewDate === todayKey() ? 'Nothing logged yet' : 'Nothing logged this day'}</b>
      Type what you ate below and the AI will do the math.
      <div class="examples">“2 scrambled eggs, toast with butter and a latte”<br>“chicken burrito bowl for lunch”</div></div>`;
    return;
  }
  const html = [];
  for (const meal of MEALS) {
    const items = day.entries.filter(e => e.meal === meal).sort((a, b) => a.t - b.t);
    if (!items.length) continue;
    const kcal = items.reduce((s, e) => s + e.kcal, 0);
    html.push(`<div class="meal">
      <div class="meal-head"><span class="meal-name">${MEAL_LABEL[meal]}</span><span class="meal-kcal">${fmt(kcal, 'kcal')} kcal</span></div>
      <div class="entries">${items.map(entryHTML).join('')}</div></div>`);
  }
  log.innerHTML = html.join('');
}
function entryHTML(e) {
  const meta = [
    e.qty ? esc(e.qty) : '',
    `<span class="p">P ${fmt(e.protein, 'g')}</span> · <span class="c">C ${fmt(e.carbs, 'g')}</span> · <span class="f">F ${fmt(e.fat, 'g')}</span>`,
  ].filter(Boolean).join(' · ');
  return `<button class="entry" data-id="${esc(e.id)}">
    <div class="entry-main"><div class="entry-name">${esc(e.name)}</div><div class="entry-meta">${meta}</div></div>
    <div class="entry-kcal">${fmt(e.kcal, 'kcal')}<small> kcal</small></div></button>`;
}
function flashEntries(ids) {
  for (const id of ids) {
    const el = document.querySelector(`.entry[data-id="${CSS.escape(id)}"]`);
    if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  }
}

function recentFoods() {
  const seen = new Set();
  const out = [];
  const all = [];
  for (const d of Object.values(state.days)) all.push(...d.entries);
  all.sort((a, b) => b.t - a.t);
  for (const e of all) {
    const key = (e.name + '|' + e.qty).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= 12) break;
  }
  return out;
}
function renderRecent() {
  const wrap = $('#recent-wrap');
  if (!S().prefs.recent) { wrap.hidden = true; return; }
  const items = recentFoods();
  wrap.hidden = !items.length;
  $('#recent').innerHTML = items.map((e, i) =>
    `<button class="chip" data-recent="${i}" title="${esc(e.qty)}">${esc(e.name)}<small>${fmt(e.kcal, 'kcal')}</small></button>`).join('');
  $('#recent')._items = items;
}
function addRecent(i) {
  const src = $('#recent')._items?.[i];
  if (!src) return;
  const day = getDay(viewDate);
  const isToday = viewDate === todayKey();
  const e = { ...clone(src), id: uid(), t: Date.now(), meal: isToday ? mealForTime() : src.meal };
  day.entries.push(e);
  save(); renderToday(); flashEntries([e.id]);
  toast(`Added ${e.name}`, { action: 'Undo', onAction: () => { removeEntry(viewDate, e.id); } });
}
function removeEntry(k, id) {
  const day = getDay(k);
  day.entries = day.entries.filter(e => e.id !== id);
  save(); renderToday();
}

/* ---------------- Water ---------------- */
function changeWater(dir) {
  const day = getDay(viewDate);
  const glass = num(S().prefs.glass) || 250;
  day.water = Math.max(0, (day.water || 0) + dir * glass);
  save(); renderToday();
}

/* ---------------- Weight ---------------- */
/* Weights are stored in kg (2 decimals) by date; shown in the unit chosen in Settings. */
const LB_PER_KG = 2.20462262;
const wUnit = () => (S().weight.unit === 'lb' ? 'lb' : 'kg');
const toDisp = kg => (wUnit() === 'lb' ? kg * LB_PER_KG : kg);
const fromDisp = v => (wUnit() === 'lb' ? v / LB_PER_KG : v);
const fmtW = kg => round1(toDisp(kg)).toFixed(1);
const weightKeys = () => Object.keys(state.weights).sort();
const latestWeightKey = () => { const k = weightKeys(); return k[k.length - 1] || null; };
const prevWeightKey = k => { const ks = weightKeys().filter(x => x < k); return ks[ks.length - 1] || null; };
const dayDiff = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 864e5);
const dayLabel = k => (dayDiff(k, todayKey()) <= 6 ? friendlyDate(k) : shortDate(k));
/* Returns kg, null for empty input, or NaN when out of range. */
function parseWeightInput(str) {
  const v = num(str);
  if (!v) return null;
  const kg = fromDisp(v);
  return kg >= 20 && kg <= 400 ? Math.round(kg * 100) / 100 : NaN;
}
const weightRangeMsg = () => (wUnit() === 'lb' ? 'Enter a weight between 44 and 880 lb.' : 'Enter a weight between 20 and 400 kg.');
/* Green when moving toward your goal, orange when moving away (neutral with no goal). */
function deltaClass(deltaKg, fromKg) {
  const goal = S().weight.goal;
  if (!goal || Math.abs(deltaKg) < 0.05) return '';
  return (goal < fromKg) === (deltaKg < 0) ? 'good' : 'bad';
}
function deltaText(deltaKg) {
  const d = round1(toDisp(deltaKg));
  if (d === 0) return '±0.0';
  return (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1);
}
function updateUnitLabels() { for (const el of $$('.wt-unit-label')) el.textContent = wUnit(); }
function saveWeight(k, kg) {
  state.weights[k] = kg;
  save();
}

let wtEditing = false;
function renderWeightCard() {
  const card = $('#weight-card');
  card.hidden = !S().weight.show;
  if (card.hidden) return;
  updateUnitLabels();
  const kg = state.weights[viewDate];
  const pk = prevWeightKey(viewDate);
  const form = $('#wt-form'), val = $('#wt-value');
  if (kg != null && !wtEditing) {
    form.hidden = true; val.hidden = false;
    let delta = '';
    if (pk) {
      const d = kg - state.weights[pk];
      delta = `<span class="wt-delta ${deltaClass(d, state.weights[pk])}">${deltaText(d)} since ${esc(dayLabel(pk).toLowerCase() === 'yesterday' ? 'yesterday' : dayLabel(pk))}</span>`;
    }
    val.innerHTML = `<b>${fmtW(kg)}<small> ${wUnit()}</small></b>${delta}`;
    $('#wt-sub').textContent = 'Tap the number to edit';
  } else {
    form.hidden = false; val.hidden = true;
    const inp = $('#wt-input');
    if (document.activeElement !== inp) inp.value = kg != null ? fmtW(kg) : '';
    inp.placeholder = pk ? fmtW(state.weights[pk]) : '0.0';
    $('#wt-sub').textContent = pk ? `Last: ${fmtW(state.weights[pk])} ${wUnit()} · ${dayLabel(pk)}` : 'Weigh yourself each morning';
  }
}
function saveWeightCard(e) {
  e.preventDefault();
  const inp = $('#wt-input');
  const kg = parseWeightInput(inp.value);
  if (kg === null) {
    if (state.weights[viewDate] != null) { wtEditing = false; renderWeightCard(); }
    else inp.focus();
    return;
  }
  if (Number.isNaN(kg)) { toast(weightRangeMsg()); return; }
  const prev = state.weights[viewDate];
  saveWeight(viewDate, kg);
  wtEditing = false;
  inp.blur();
  renderWeightCard();
  const k = viewDate;
  toast(`Weight saved: ${fmtW(kg)} ${wUnit()}`, { action: 'Undo', onAction: () => {
    if (prev == null) delete state.weights[k]; else state.weights[k] = prev;
    save(); if (currentTab === 'today') renderWeightCard();
  } });
}

let wRange = '30';
function renderWeight() {
  updateUnitLabels();
  const t = todayKey();
  const keys = weightKeys();
  const latest = keys[keys.length - 1];
  const goal = S().weight.goal;
  const u = wUnit();

  // Hero
  if (latest) {
    $('#wt-current').innerHTML = `${fmtW(state.weights[latest])}<small> ${u}</small>`;
    const pk = prevWeightKey(latest);
    let sub = dayLabel(latest);
    if (pk) {
      const d = state.weights[latest] - state.weights[pk];
      sub += ` · <span class="${deltaClass(d, state.weights[pk])}">${deltaText(d)} ${u}</span> vs ${esc(dayLabel(pk) === 'Yesterday' ? 'yesterday' : dayLabel(pk))}`;
    }
    $('#wt-current-sub').innerHTML = sub;
  } else {
    $('#wt-current').textContent = '—';
    $('#wt-current-sub').textContent = 'No weigh-ins yet';
  }
  const gb = $('#wt-goal-box');
  if (goal && latest) {
    const start = state.weights[keys[0]], cur = state.weights[latest];
    const total = Math.abs(goal - start), done = Math.abs(cur - start);
    const reached = (goal <= start && cur <= goal) || (goal >= start && cur >= goal);
    const towards = (goal < start) === (cur < start) || cur === start;
    const pct = reached ? 100 : total > 0 && towards ? Math.min(100, (done / total) * 100) : 0;
    gb.innerHTML = `Goal<b>${fmtW(goal)} ${u}</b>${reached ? 'Goal reached' : `${fmtW(Math.abs(goal - cur))} ${u} to go`}
      <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>`;
  } else if (goal) {
    gb.innerHTML = `Goal<b>${fmtW(goal)} ${u}</b>`;
  } else {
    gb.innerHTML = '<button class="link-btn" id="wt-set-goal" style="margin:0">Set a goal</button>';
    $('#wt-set-goal').onclick = () => { showTab('settings'); setTimeout(() => $('#wt-goal-input').scrollIntoView({ block: 'center' }), 50); };
  }

  // Range
  const startK = wRange === 'all' ? (keys[0] || t) : addDays(t, -(Number(wRange) - 1));
  const inRange = keys.filter(k => k >= startK && k <= t);
  $('#wt-chart').innerHTML = weightChartSVG(inRange, startK < (keys[0] || t) && wRange === 'all' ? keys[0] : startK, t, goal);

  // Stats
  const tiles = [];
  if (inRange.length >= 2) {
    const first = state.weights[inRange[0]], last = state.weights[inRange[inRange.length - 1]];
    const d = last - first;
    tiles.push(['Change', `<span class="${deltaClass(d, first)}">${deltaText(d)}</span>`, u]);
  }
  const rate = weeklyRate(keys);
  if (rate != null) tiles.push(['Weekly rate (4 wk)', `<span class="${deltaClass(rate, state.weights[latest])}">${deltaText(rate)}</span>`, `${u}/wk`]);
  if (inRange.length) {
    const vals = inRange.map(k => state.weights[k]);
    tiles.push(['Lowest', fmtW(Math.min(...vals)), u], ['Highest', fmtW(Math.max(...vals)), u]);
  }
  // Average calories eaten over the same period, to connect intake with weight change.
  const foodDays = [];
  for (let k = startK; k <= t; k = addDays(k, 1)) { const d = state.days[k]; if (d && d.entries.length) foodDays.push(totals(d.entries).kcal); }
  if (foodDays.length) tiles.push(['Avg calories eaten', fmt(foodDays.reduce((a, b) => a + b, 0) / foodDays.length, 'kcal'), `kcal · ${foodDays.length} d`]);
  if (goal && rate != null && latest) {
    const cur = state.weights[latest];
    const towards = (goal < cur && rate < 0) || (goal > cur && rate > 0);
    if (Math.abs(goal - cur) < 0.05) tiles.push(['Goal', 'Reached', '']);
    else if (towards && Math.abs(rate) >= 0.02) {
      const days = Math.ceil(Math.abs(goal - cur) / (Math.abs(rate) / 7));
      if (days <= 3650) tiles.push(['Goal ETA at this pace', esc(parseKey(addDays(t, days)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })), '']);
    }
  }
  $('#wt-stats-note').textContent = inRange.length ? `· ${inRange.length} weigh-in${inRange.length === 1 ? '' : 's'}` : '';
  $('#wt-stats').innerHTML = tiles.length
    ? tiles.map(([l, v, un]) => `<div class="avg"><div class="avg-label">${l}</div><div class="avg-val">${v} <small>${un}</small></div></div>`).join('')
    : '<div class="muted small">Log a few weigh-ins to see your progress.</div>';

  // Entries
  const list = inRange.slice().reverse();
  $('#wt-list').innerHTML = list.length ? list.map(k => {
    const pk = prevWeightKey(k);
    const d = pk ? state.weights[k] - state.weights[pk] : null;
    return `<button class="day-row" data-wkey="${k}"><div><div class="d">${esc(dayLabel(k))}${dayDiff(k, t) <= 6 && dayDiff(k, t) > 1 ? ` · ${shortDate(k)}` : ''}</div>
      <div class="s ${d == null ? '' : deltaClass(d, state.weights[pk])}">${d == null ? 'First entry' : `${deltaText(d)} ${u}`}</div></div>
      <div class="k">${fmtW(state.weights[k])} ${u}</div></button>`;
  }).join('') : '<div class="muted small">No weigh-ins in this period.</div>';
}

/* Linear-regression slope over the last 28 days, in kg per week. Needs ≥3 weigh-ins spanning ≥6 days. */
function weeklyRate(keys) {
  if (keys.length < 3) return null;
  const last = keys[keys.length - 1];
  const pts = keys.filter(k => dayDiff(k, last) <= 27).map(k => [-dayDiff(k, last), state.weights[k]]);
  if (pts.length < 3 || pts[pts.length - 1][0] - pts[0][0] < 6) return null;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  return sxx ? (sxy / sxx) * 7 : null;
}

function weightChartSVG(ks, startK, endK, goalKg) {
  if (ks.length < 2) return `<div class="chart-empty">${ks.length ? 'Log one more weigh-in to see your trend line.' : 'No weigh-ins in this period yet.'}</div>`;
  const W = 340, H = 180, padL = 36, padR = 8, padT = 10, padB = 22;
  const iw = W - padL - padR, ih = H - padT - padB;
  const span = Math.max(1, dayDiff(startK, endK));
  const x = k => padL + (dayDiff(startK, k) / span) * iw;
  const vals = ks.map(k => toDisp(state.weights[k]));
  // 7-day moving average (all weigh-ins in the 7 days ending on each date)
  const trend = ks.map((k, i) => {
    let sum = 0, n = 0;
    for (let j = i; j >= 0 && dayDiff(ks[j], k) < 7; j--) { sum += vals[j]; n++; }
    return sum / n;
  });
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const goal = goalKg ? toDisp(goalKg) : null;
  const showGoal = goal != null && goal >= lo - Math.max(3, hi - lo) && goal <= hi + Math.max(3, hi - lo);
  if (showGoal) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
  const r = Math.max(hi - lo, 1);
  lo -= r * 0.12; hi += r * 0.12;
  const step = [0.2, 0.5, 1, 2, 5, 10, 20, 50].find(st => (hi - lo) / st <= 5) || 100;
  const y = v => padT + ih - ((v - lo) / (hi - lo)) * ih;
  const parts = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    parts.push(`<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`);
    parts.push(`<text x="${padL - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${step < 1 ? v.toFixed(1) : Math.round(v)}</text>`);
  }
  for (let i = 0; i < 4; i++) {
    const k = addDays(startK, Math.round((span * i) / 3));
    const d = parseKey(k);
    parts.push(`<text x="${x(k).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}">${d.getDate()}/${d.getMonth() + 1}${span > 400 ? '/' + String(d.getFullYear()).slice(2) : ''}</text>`);
  }
  if (showGoal) parts.push(`<line class="goal-line" x1="${padL}" x2="${W - padR}" y1="${y(goal).toFixed(1)}" y2="${y(goal).toFixed(1)}"/>`);
  if (ks.length <= 120) ks.forEach((k, i) => parts.push(`<circle class="wt-dot" cx="${x(k).toFixed(1)}" cy="${y(vals[i]).toFixed(1)}" r="2.6"><title>${shortDate(k)}: ${vals[i].toFixed(1)}</title></circle>`));
  parts.push(`<polyline class="wt-line" points="${ks.map((k, i) => `${x(k).toFixed(1)},${y(trend[i]).toFixed(1)}`).join(' ')}"/>`);
  const lk = ks[ks.length - 1];
  parts.push(`<circle class="wt-dot last" cx="${x(lk).toFixed(1)}" cy="${y(vals[vals.length - 1]).toFixed(1)}" r="3.6"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight over time">${parts.join('')}</svg>`;
}

/* Weight sheet (add / edit any date) */
let wsEditing = null;
function openWeightSheet(k) {
  wsEditing = k || null;
  updateUnitLabels();
  $('#wt-sheet-title').textContent = k ? 'Edit weight' : 'Log weight';
  const d = $('#ws-date');
  d.value = k || todayKey(); d.max = todayKey();
  const lk = latestWeightKey();
  $('#ws-weight').value = k ? fmtW(state.weights[k]) : '';
  $('#ws-weight').placeholder = lk ? fmtW(state.weights[lk]) : '';
  $('#ws-delete').hidden = !k;
  $('#ws-hint').textContent = '';
  $('#wt-sheet').hidden = false;
  if (!k) setTimeout(() => $('#ws-weight').focus(), 50);
}
function closeWeightSheet() { $('#wt-sheet').hidden = true; wsEditing = null; }
function saveWeightSheet(e) {
  e.preventDefault();
  const date = $('#ws-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayKey()) { $('#ws-hint').textContent = 'Pick a date up to today.'; return; }
  const kg = parseWeightInput($('#ws-weight').value);
  if (kg === null || Number.isNaN(kg)) { $('#ws-hint').textContent = weightRangeMsg(); return; }
  if (wsEditing && wsEditing !== date) delete state.weights[wsEditing];
  saveWeight(date, kg);
  closeWeightSheet();
  if (currentTab === 'weight') renderWeight(); else renderToday();
  toast(`Saved ${fmtW(kg)} ${wUnit()} for ${dayLabel(date)}`);
}
function deleteWeightFromSheet() {
  const k = wsEditing; if (!k) return;
  const old = state.weights[k];
  delete state.weights[k];
  save(); closeWeightSheet(); renderWeight();
  toast('Weigh-in deleted', { action: 'Undo', onAction: () => { state.weights[k] = old; save(); renderWeight(); } });
}

/* Typing "weight 82.4" (or "I weigh 82.4 kg") in the chat logs it instantly, without the AI. */
function parseWeightMessage(text) {
  const m = text.trim().match(/^(?:i\s+weigh(?:ed)?|my\s+weight\s+is|weight|weigh(?:ed)?|wt|w)\s*(?:is|was|today|this morning)?\s*[:=]?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(kg|kgs|kilos?|lbs?|pounds?)?\s*(?:today|this morning)?\s*\.?$/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  const unit = m[2] ? (/^(lb|lbs|pound|pounds)$/i.test(m[2]) ? 'lb' : 'kg') : wUnit();
  const kg = unit === 'lb' ? v / LB_PER_KG : v;
  return kg >= 20 && kg <= 400 ? Math.round(kg * 100) / 100 : NaN;
}

/* ---------------- Entry sheet (manual add / edit) ---------------- */
let editing = null; // { id|null }
function openEntrySheet(id) {
  const day = peekDay(viewDate);
  const e = id ? day.entries.find(x => x.id === id) : null;
  if (id && !e) return;
  editing = { id: e ? e.id : null };
  $('#entry-title').textContent = e ? 'Edit entry' : 'Add food';
  $('#e-name').value = e ? e.name : '';
  $('#e-qty').value = e ? e.qty : '';
  $('#e-meal').value = e ? e.meal : (viewDate === todayKey() ? mealForTime() : 'snack');
  $('#e-nutrients').innerHTML = NUTRIENTS.map(n => `
    <div class="row stack"><label for="e-${n.key}">${n.label} (${n.unit})</label>
    <input id="e-${n.key}" type="text" inputmode="decimal" autocomplete="off" min="0" step="any" value="${e ? (n.unit === 'kcal' ? Math.round(e[n.key]) : round1(e[n.key])) : ''}" placeholder="0"></div>`).join('');
  $('#e-delete').hidden = !e;
  $('#entry-sheet').hidden = false;
  if (!e) setTimeout(() => $('#e-name').focus(), 50);
}
function closeEntrySheet() { $('#entry-sheet').hidden = true; editing = null; }
function saveEntrySheet(ev) {
  ev.preventDefault();
  if (!editing) return;
  const name = $('#e-name').value.trim();
  if (!name) { $('#e-name').focus(); return; }
  const day = getDay(viewDate);
  const data = { name: name.slice(0, 80), qty: $('#e-qty').value.trim().slice(0, 40), meal: $('#e-meal').value };
  for (const n of NUTRIENTS) data[n.key] = num($('#e-' + n.key).value, n.max);
  data.kcal = Math.round(data.kcal);
  let id = editing.id;
  if (id) {
    const e = day.entries.find(x => x.id === id);
    if (e) Object.assign(e, data);
  } else {
    id = uid();
    day.entries.push({ id, t: Date.now(), ...data });
  }
  save(); closeEntrySheet(); renderToday(); flashEntries([id]);
}
function deleteFromSheet() {
  if (!editing?.id) return;
  const day = getDay(viewDate);
  const idx = day.entries.findIndex(x => x.id === editing.id);
  if (idx < 0) return;
  const [removed] = day.entries.splice(idx, 1);
  const k = viewDate;
  save(); closeEntrySheet(); renderToday();
  toast(`Deleted ${removed.name}`, { action: 'Undo', onAction: () => { getDay(k).entries.push(removed); save(); renderToday(); } });
}

/* ---------------- Chat sheet ---------------- */
function openChat() {
  const day = peekDay(viewDate);
  $('#chat-date').textContent = friendlyDate(viewDate);
  $('#chat-list').innerHTML = day.chat.length
    ? day.chat.map(m => `<div class="bubble ${m.role === 'user' ? 'user' : 'ai'}">${esc(m.text)}<time>${new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>`).join('')
    : '<div class="muted small" style="text-align:center;margin-top:24px">No messages for this day yet.</div>';
  $('#chat-sheet').hidden = false;
  const list = $('#chat-list'); list.scrollTop = list.scrollHeight;
}

/* ---------------- AI ---------------- */
const ITEM_PROPS = {
  name: { type: 'STRING' }, qty: { type: 'STRING' },
  meal: { type: 'STRING', enum: MEALS },
  kcal: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, carbs: { type: 'NUMBER' }, fat: { type: 'NUMBER' },
  fiber: { type: 'NUMBER' }, sugar: { type: 'NUMBER' }, sodium: { type: 'NUMBER' },
};
const ITEM_REQ = Object.keys(ITEM_PROPS);
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    add: { type: 'ARRAY', items: { type: 'OBJECT', properties: ITEM_PROPS, required: ITEM_REQ } },
    update: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, ...ITEM_PROPS }, required: ['id', ...ITEM_REQ] } },
    remove: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['reply', 'add', 'update', 'remove'],
};

const SYSTEM_PROMPT = `You are the assistant inside a personal calorie and nutrient tracking app. The user writes what they ate in free text (any language). You turn it into food log entries with nutrition estimates.

RULES
1. Split the message into separate foods/drinks ("2 eggs and toast with butter" -> eggs, toast, butter). Keep a dish as one item when it is clearly one dish (e.g. "lasagna", "Big Mac").
2. Estimate realistic values for the stated amount using standard nutrition data (USDA, food labels, typical restaurant portions). For a named brand or restaurant item, use its published values if you know them.
3. If no amount is given, assume one typical serving and write the assumed amount in "qty" (e.g. "1 medium (118 g)", "1 cup (240 ml)").
4. Units: kcal = kilocalories; protein, carbs, fat, fiber, sugar in grams; sodium in milligrams. Numbers only. kcal must be consistent with the macros (about 4*protein + 4*carbs + 9*fat, plus 7 per gram of alcohol).
5. "meal" is one of breakfast, lunch, dinner, snack. Use what the user says; otherwise infer from the food and the current time.
6. "name": short, clear, capitalized, in the user's language (e.g. "Greek yogurt 2%"). Put amounts in "qty", not in the name.
7. Corrections: if the user changes something already in the log ("actually 2 slices", "the pasta was 300 g", "move the coffee to breakfast"), put the full corrected item in "update" using its existing "id". If they ask to delete something, put its id in "remove". Do not re-add items that are already logged unless the user says they had them again.
8. If the message is a question or not about food (e.g. "how much protein do I have left?", "what should I eat for dinner?"), answer in "reply" using the goals and totals given, and leave add/update/remove empty.
9. "reply": 1–2 short, friendly sentences in the user's language: what you logged and its total kcal, plus any important assumption — or the answer to their question. Plain text, no markdown.
10. Always follow the user's personal notes when they apply.

OUTPUT: only a JSON object of this exact shape:
{"reply": string,
 "add": [{"name": string, "qty": string, "meal": "breakfast"|"lunch"|"dinner"|"snack", "kcal": number, "protein": number, "carbs": number, "fat": number, "fiber": number, "sugar": number, "sodium": number}],
 "update": [{"id": string, ...same fields as add}],
 "remove": [string]}`;

function buildUserPrompt(text, k) {
  const day = peekDay(k);
  const g = S().goals;
  const tot = totals(day.entries);
  const now = new Date();
  const isToday = k === todayKey();
  const log = day.entries.map(e => ({ id: e.id, name: e.name, qty: e.qty, meal: e.meal, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat }));
  const history = day.chat.slice(-9, -1).map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join('\n');
  const notes = (S().prefs.notes || '').trim();
  const r = n => Math.round(n);
  return [
    `Log date: ${k}${isToday ? ` (today; the user's local time is ${pad(now.getHours())}:${pad(now.getMinutes())})` : ' (a past day; the user is logging after the fact)'}`,
    `Daily goals: ${r(g.kcal)} kcal, protein ${r(g.protein)} g, carbs ${r(g.carbs)} g, fat ${r(g.fat)} g, fiber ${r(g.fiber)} g, sugar max ${r(g.sugar)} g, sodium max ${r(g.sodium)} mg.`,
    `Totals logged so far this day: ${r(tot.kcal)} kcal, protein ${r(tot.protein)} g, carbs ${r(tot.carbs)} g, fat ${r(tot.fat)} g, fiber ${r(tot.fiber)} g, sugar ${r(tot.sugar)} g, sodium ${r(tot.sodium)} mg.`,
    `Current food log for this day (JSON): ${JSON.stringify(log)}`,
    notes ? `User's personal notes (portions, habits, location): ${notes}` : '',
    latestWeightKey() ? `Latest body weight: ${state.weights[latestWeightKey()]} kg (on ${latestWeightKey()})${S().weight.goal ? `, goal weight ${S().weight.goal} kg` : ''}.` : '',
    history ? `Recent conversation:\n${history}` : '',
    `New message from the user:\n"""${text}"""`,
  ].filter(Boolean).join('\n\n');
}

class AIError extends Error {
  constructor(message, status = 0, retryable = false, raw = '') { super(message); this.status = status; this.retryable = retryable; this.raw = raw; }
}

async function fetchJSON(url, opts, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try { res = await fetch(url, { ...opts, signal: ctrl.signal }); }
  catch (err) {
    if (err.name === 'AbortError') throw new AIError('The AI took too long to answer. Please try again, or pick a “flash-lite” model in Settings.', 408, true);
    throw new AIError(navigator.onLine === false ? 'You are offline. Connect to the internet to use the AI.' : 'Could not reach the AI service. Check your internet connection and try again.', 0, true);
  } finally { clearTimeout(timer); }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  return { res, data };
}

function friendlyHttpError(status, msg, provider) {
  const m = (msg || '').toLowerCase();
  if (status === 400 && (m.includes('api key') || m.includes('api_key'))) return new AIError('Your API key isn’t valid. Re-copy it into Settings → AI assistant.', status);
  if (status === 401) return new AIError('Your API key was rejected. Re-copy it into Settings → AI assistant.', status);
  if (status === 403) return new AIError(`Access denied by ${provider}. Make sure the key is correct and the API is enabled for it.`, status);
  if (status === 429) return new AIError('Free-tier limit reached for now. Wait a minute and try again (daily limits reset overnight).', status, true);
  if (status === 402) return new AIError('This model isn’t free (or your credit balance is empty). In Settings, pick a model whose name ends in “:free”.', status);
  if (status === 404) return new AIError(`Model not found: ${msg || ''}`, status, true);
  if (status >= 500) return new AIError(`${provider} is busy right now. Try again in a moment.`, status, true);
  return new AIError(`${provider} error (${status}): ${msg || 'unknown error'}`, status, false, msg);
}

async function callGemini(system, user, model, key, useSchema, limitThinking, timeoutMs = window.__nutriTimeoutMs || 45000) {
  model = model.replace(/^models\//, '').trim();
  // Newer Gemini models "think" before answering, which is slow and unnecessary for food logging.
  const thinkingConfig = /gemini-2\.5/.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0.2, responseMimeType: 'application/json',
      ...(useSchema ? { responseSchema: RESPONSE_SCHEMA } : {}),
      ...(limitThinking ? { thinkingConfig } : {}),
    },
  };
  const { res, data } = await fetchJSON(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  }, timeoutMs);
  if (!res.ok) throw friendlyHttpError(res.status, data?.error?.message, 'Gemini');
  const cand = data?.candidates?.[0];
  if (!cand) {
    const br = data?.promptFeedback?.blockReason;
    throw new AIError(br ? `Gemini declined this message (${br}). Try rephrasing.` : 'Gemini returned an empty answer. Try again.', 0, true);
  }
  const text = (cand.content?.parts || []).filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
  if (!text) throw new AIError(`Gemini returned no text (${cand.finishReason || 'unknown reason'}). Try again.`, 0, true);
  return text;
}

async function callOpenAI(system, user, base, key, model, useFormat) {
  const url = base.replace(/\/+$/, '') + '/chat/completions';
  const body = {
    model, temperature: 0.2,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    ...(useFormat ? { response_format: { type: 'json_object' } } : {}),
  };
  const { res, data } = await fetchJSON(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message;
    throw friendlyHttpError(res.status, msg, 'The AI provider');
  }
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new AIError('The AI returned an empty answer. Try again.', 0, true);
  return text;
}

function parseAIJSON(text) {
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* try to extract */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fallthrough */ } }
  throw new AIError('The AI gave an answer the app couldn’t read. Please try again.', 0, true);
}

/* Inside a Claude chat artifact, the app can use Claude itself as the AI (no key needed). */
const IN_CLAUDE = !!(window.claude && typeof window.claude.use === 'function');
async function callClaude(system, user) {
  let sample = null;
  try { sample = await window.claude.use('sample'); } catch { sample = null; }
  if (!sample) throw new AIError('Claude AI isn’t available in this view. Try reopening the artifact.', 0);
  try {
    const r = await sample(`${system}\n\n---\n\n${user}`, { modelTier: 'quick', cache: false });
    return r.text;
  } catch (err) {
    if (err && err.code === 'rate_limited') throw new AIError('Claude is rate-limited right now. Wait a moment and try again.', 429);
    if (err && err.code === 'not_granted') throw new AIError('Permission to use Claude wasn’t granted. Send again and allow it when asked.', 0);
    throw new AIError((err && err.message) || 'Claude couldn’t answer. Try again.', 0, true);
  }
}

function aiConfigured() {
  const ai = S().ai;
  if (ai.provider === 'claude') return IN_CLAUDE;
  return ai.provider === 'gemini' ? !!ai.geminiKey.trim() : !!(ai.oaKey.trim() && ai.oaBase.trim() && ai.oaModel.trim());
}

/* Ask the AI. Returns { data, model }. Tries fallback models on 404/429/5xx. */
async function askAI(userPrompt) {
  const ai = S().ai;
  if (ai.provider === 'claude') {
    const text = await callClaude(SYSTEM_PROMPT, userPrompt);
    return { data: parseAIJSON(text), model: 'Claude' };
  }
  if (ai.provider === 'openai') {
    const base = ai.oaBase.trim(), key = ai.oaKey.trim(), model = ai.oaModel.trim();
    let text;
    try { text = await callOpenAI(SYSTEM_PROMPT, userPrompt, base, key, model, true); }
    catch (err) {
      if (err.status === 400 && /response_format|json/i.test(err.raw || '')) text = await callOpenAI(SYSTEM_PROMPT, userPrompt, base, key, model, false);
      else throw err;
    }
    return { data: parseAIJSON(text), model };
  }
  const key = ai.geminiKey.trim();
  const models = [...new Set([(ai.geminiModel || '').trim() || GEMINI_DEFAULT_MODEL, ...GEMINI_FALLBACKS])];
  // Request variants, from best to most compatible. A 400 "bad request" moves on to the next variant
  // (some models don't accept the thinking setting or the schema).
  const variants = [{ schema: true, think: true }, { schema: true, think: false }, { schema: false, think: false }];
  const started = Date.now();
  let lastErr;
  for (const model of models) {
    if (lastErr && Date.now() - started > 100000) break; // don't keep you waiting forever
    try {
      let text, vErr;
      for (const v of variants) {
        try { text = await callGemini(SYSTEM_PROMPT, userPrompt, model, key, v.schema, v.think); vErr = null; break; }
        catch (err) {
          vErr = err;
          if (!(err.status === 400 && !/api key/i.test(err.raw || err.message))) throw err;
        }
      }
      if (vErr) throw vErr;
      return { data: parseAIJSON(text), model };
    } catch (err) {
      lastErr = err;
      // Model missing, busy, rate-limited or too slow → try the next model.
      if (!(err.status === 404 || err.status === 408 || err.status === 429 || err.status >= 500)) throw err;
    }
  }
  throw lastErr;
}

function cleanAIItem(it) {
  if (!isObj(it)) return null;
  const name = String(it.name ?? '').trim().slice(0, 80);
  if (!name) return null;
  const e = { name, qty: String(it.qty ?? '').trim().slice(0, 40), meal: MEALS.includes(String(it.meal).toLowerCase()) ? String(it.meal).toLowerCase() : null };
  for (const n of NUTRIENTS) e[n.key] = n.key === 'kcal' ? Math.round(num(it[n.key], n.max)) : round1(num(it[n.key], n.max));
  return e;
}
function sanitizeOps(raw, k) {
  const arr = v => (Array.isArray(v) ? v : []);
  const ids = new Set(peekDay(k).entries.map(e => e.id));
  const ops = { reply: typeof raw?.reply === 'string' ? raw.reply.trim().slice(0, 800) : '', add: [], update: [], remove: [] };
  for (const it of arr(raw?.add)) { const e = cleanAIItem(it); if (e) ops.add.push(e); }
  for (const it of arr(raw?.update)) {
    const id = String(it?.id ?? '');
    if (!ids.has(id)) continue;
    const e = cleanAIItem(it); if (e) { e.id = id; ops.update.push(e); }
  }
  for (const id of arr(raw?.remove)) { const s = String(id); if (ids.has(s) && !ops.remove.includes(s)) ops.remove.push(s); }
  ops.update = ops.update.filter(u => !ops.remove.includes(u.id));
  return ops;
}
const hasChanges = ops => ops.add.length + ops.update.length + ops.remove.length > 0;

function applyOps(ops, k) {
  const day = getDay(k);
  const before = clone(day.entries);
  const defaultMeal = k === todayKey() ? mealForTime() : 'snack';
  const now = Date.now();
  const touched = [];
  day.entries = day.entries.filter(e => !ops.remove.includes(e.id));
  for (const u of ops.update) {
    const e = day.entries.find(x => x.id === u.id);
    if (!e) continue;
    const { id, ...rest } = u;
    Object.assign(e, rest, { meal: rest.meal || e.meal });
    touched.push(e.id);
  }
  ops.add.forEach((a, i) => {
    const e = { id: uid(), t: now + i, ...a, meal: a.meal || defaultMeal };
    day.entries.push(e); touched.push(e.id);
  });
  save();
  return { before, touched };
}

/* ---------------- AI card (result / error / pending) ---------------- */
let busy = false;
let aiCardTimer;
function hideAiCard() { clearTimeout(aiCardTimer); const c = $('#ai-card'); c.hidden = true; c.innerHTML = ''; c.classList.remove('error'); }
/* Success cards fade away on their own after a while (unless you're touching them). */
function autoHideAiCard(ms = 12000) {
  clearTimeout(aiCardTimer);
  aiCardTimer = setTimeout(() => {
    const c = $('#ai-card');
    if (c.matches(':hover') || c.contains(document.activeElement)) { autoHideAiCard(4000); return; }
    hideAiCard();
  }, ms);
}

function opsListHTML(ops, k) {
  const day = peekDay(k);
  const rows = [];
  for (const a of ops.add) rows.push(`<li><span><span class="tag">Add</span>${esc(a.name)}${a.qty ? ` · ${esc(a.qty)}` : ''}</span><span>${fmt(a.kcal, 'kcal')} kcal</span></li>`);
  for (const u of ops.update) rows.push(`<li><span><span class="tag">Edit</span>${esc(u.name)}${u.qty ? ` · ${esc(u.qty)}` : ''}</span><span>${fmt(u.kcal, 'kcal')} kcal</span></li>`);
  for (const id of ops.remove) {
    const e = day.entries.find(x => x.id === id);
    if (e) rows.push(`<li><span><span class="tag">Remove</span>${esc(e.name)}</span><span>−${fmt(e.kcal, 'kcal')} kcal</span></li>`);
  }
  return rows.length ? `<ul class="ai-items">${rows.join('')}</ul>` : '';
}

function showResultCard(ops, k, before) {
  const c = $('#ai-card');
  c.classList.remove('error');
  const reply = ops.reply || (hasChanges(ops) ? 'Done.' : 'I didn’t find any food in that message.');
  c.innerHTML = `<button class="ai-close" aria-label="Close">×</button><div class="ai-text">${esc(reply)}</div>${opsListHTML(ops, k)}
    ${before ? '<div class="ai-actions"><button class="small-btn" data-ai="undo">Undo</button></div>' : ''}`;
  clearTimeout(aiCardTimer);
  c.hidden = false;
  autoHideAiCard();
  $('.ai-close', c).onclick = hideAiCard;
  const undo = $('[data-ai="undo"]', c);
  if (undo) undo.onclick = () => {
    getDay(k).entries = before;
    const chat = getDay(k).chat; chat.push({ role: 'ai', text: '(Undone)', t: Date.now() });
    save(); hideAiCard(); renderToday(); toast('Undone');
  };
}

function showPendingCard(ops, k) {
  clearTimeout(aiCardTimer);
  const c = $('#ai-card');
  c.classList.remove('error');
  c.innerHTML = `<div class="ai-text">${esc(ops.reply || 'Here’s what I found:')}</div>${opsListHTML(ops, k)}
    <div class="ai-actions"><button class="small-btn" data-ai="discard">Discard</button><button class="primary-btn" data-ai="apply" style="padding:7px 14px;font-size:13px">Add to log</button></div>`;
  c.hidden = false;
  $('[data-ai="discard"]', c).onclick = () => {
    getDay(k).chat.push({ role: 'ai', text: '(Discarded)', t: Date.now() }); save(); hideAiCard();
  };
  $('[data-ai="apply"]', c).onclick = () => {
    const { before, touched } = applyOps(ops, k);
    renderToday(); flashEntries(touched);
    showResultCard({ ...ops, reply: 'Added to your log.' , add: [], update: [], remove: [] }, k, before);
  };
}

function showErrorCard(message, opts = {}) {
  clearTimeout(aiCardTimer);
  const c = $('#ai-card');
  c.classList.add('error');
  c.innerHTML = `<button class="ai-close" aria-label="Close">×</button><div class="ai-text">${esc(message)}</div>
    ${opts.settings ? '<div class="ai-actions"><button class="primary-btn" data-ai="settings" style="padding:7px 14px;font-size:13px">Open settings</button></div>' : ''}`;
  c.hidden = false;
  $('.ai-close', c).onclick = hideAiCard;
  const b = $('[data-ai="settings"]', c);
  if (b) b.onclick = () => { hideAiCard(); showTab('settings'); setTimeout(() => $('#ai-provider').scrollIntoView({ block: 'center' }), 50); };
}

async function sendMessage() {
  if (busy) return;
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text) return;
  const wkg = parseWeightMessage(text);
  if (wkg !== null) {
    if (Number.isNaN(wkg)) { showErrorCard(weightRangeMsg()); return; }
    const k = viewDate, prev = state.weights[k];
    saveWeight(k, wkg);
    const day = getDay(k);
    day.chat.push({ role: 'user', text, t: Date.now() }, { role: 'ai', text: `Weight logged: ${fmtW(wkg)} ${wUnit()}`, t: Date.now() });
    save();
    input.value = ''; autoGrow(input); input.blur();
    renderToday();
    const c = $('#ai-card'); c.classList.remove('error');
    c.innerHTML = `<button class="ai-close" aria-label="Close">×</button><div class="ai-text">Weight logged for ${esc(friendlyDate(k).toLowerCase() === 'today' ? 'today' : friendlyDate(k))}: <b>${fmtW(wkg)} ${wUnit()}</b></div><div class="ai-actions"><button class="small-btn" data-ai="undo">Undo</button></div>`;
    c.hidden = false; autoHideAiCard(8000);
    $('.ai-close', c).onclick = hideAiCard;
    $('[data-ai="undo"]', c).onclick = () => { if (prev == null) delete state.weights[k]; else state.weights[k] = prev; save(); hideAiCard(); renderToday(); };
    return;
  }
  if (!aiConfigured()) {
    showErrorCard('Add your free AI key first (takes 2 minutes). Go to Settings → AI assistant.', { settings: true });
    return;
  }
  const k = viewDate;
  busy = true;
  setSending(true);
  input.value = ''; autoGrow(input);
  input.blur();
  hideAiCard();
  const day = getDay(k);
  day.chat.push({ role: 'user', text, t: Date.now() });
  save();
  try {
    const { data } = await askAI(buildUserPrompt(text, k));
    const ops = sanitizeOps(data, k);
    getDay(k).chat.push({ role: 'ai', text: ops.reply || (hasChanges(ops) ? 'Logged.' : 'No food found.'), t: Date.now() });
    save();
    if (k !== viewDate) { renderToday(); toast(`Logged to ${friendlyDate(k)}`); }
    if (hasChanges(ops) && S().prefs.confirm) {
      showPendingCard(ops, k);
    } else if (hasChanges(ops)) {
      const { before, touched } = applyOps(ops, k);
      renderToday(); flashEntries(touched);
      showResultCard(ops, k, before);
    } else {
      showResultCard(ops, k, null);
    }
  } catch (err) {
    console.error(err);
    // Remove the unanswered user message so chat history stays clean, and give the text back.
    const chat = getDay(k).chat;
    if (chat.length && chat[chat.length - 1].role === 'user' && chat[chat.length - 1].text === text) chat.pop();
    save();
    if (!input.value) { input.value = text; autoGrow(input); }
    const isKey = err.status === 400 || err.status === 401 || err.status === 403;
    showErrorCard(err.message || 'Something went wrong. Try again.', { settings: isKey });
  } finally {
    busy = false;
    setSending(false);
  }
}
function setSending(on) {
  const b = $('#send-btn');
  b.classList.toggle('loading', on);
  b.disabled = on;
  $('#composer-input').placeholder = on ? 'Thinking…' : 'What did you eat?';
}
function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

/* ---------------- History ---------------- */
let historyRange = 7;
function renderHistory() {
  const t = todayKey();
  const keys = [];
  for (let i = historyRange - 1; i >= 0; i--) keys.push(addDays(t, -i));
  const g = S().goals;
  const rows = keys.map(k => { const d = peekDay(k); return { k, n: d.entries.length, water: d.water || 0, ...totals(d.entries) }; });
  $('#chart').innerHTML = chartSVG(rows, g.kcal);

  const logged = rows.filter(r => r.n > 0);
  const avg = key => logged.length ? logged.reduce((s, r) => s + r[key], 0) / logged.length : 0;
  const withinGoal = logged.filter(r => Math.abs(r.kcal - g.kcal) <= g.kcal * 0.1).length;
  const waterDays = rows.filter(r => r.water > 0);
  $('#avg-note').textContent = logged.length ? `· ${logged.length} of ${historyRange} days logged` : '';
  const tiles = [
    ['Calories', fmt(avg('kcal'), 'kcal'), 'kcal'],
    ['Protein', fmt(avg('protein'), 'g'), 'g'],
    ['Carbs', fmt(avg('carbs'), 'g'), 'g'],
    ['Fat', fmt(avg('fat'), 'g'), 'g'],
    ['Fiber', fmt(avg('fiber'), 'g'), 'g'],
    ['Sugar', fmt(avg('sugar'), 'g'), 'g'],
    ['Sodium', fmt(avg('sodium'), 'mg'), 'mg'],
    ['Within ±10% of goal', `${withinGoal}`, logged.length ? `/ ${logged.length} days` : 'days'],
  ];
  if (S().prefs.water) tiles.splice(7, 0, ['Water', fmt(waterDays.length ? waterDays.reduce((s, r) => s + r.water, 0) / waterDays.length : 0, 'ml'), 'ml']);
  $('#avg-grid').innerHTML = logged.length
    ? tiles.map(([l, v, u]) => `<div class="avg"><div class="avg-label">${l}</div><div class="avg-val">${v} <small>${u}</small></div></div>`).join('')
    : '<div class="muted small">No food logged in this period yet.</div>';

  const list = rows.filter(r => r.n > 0 || r.water > 0).reverse();
  $('#day-list').innerHTML = list.length ? list.map(r => {
    const over = r.kcal > g.kcal;
    return `<button class="day-row" data-day="${r.k}"><div><div class="d">${friendlyDate(r.k)}${r.k === t || r.k === addDays(t, -1) ? '' : ` · ${shortDate(r.k)}`}</div>
      <div class="s">${r.n} item${r.n === 1 ? '' : 's'} · P ${fmt(r.protein, 'g')} · C ${fmt(r.carbs, 'g')} · F ${fmt(r.fat, 'g')}</div></div>
      <div class="k${over ? ' over' : ''}">${fmt(r.kcal, 'kcal')} kcal</div></button>`;
  }).join('') : '<div class="muted small">Nothing here yet.</div>';
}

function chartSVG(rows, goal) {
  const W = 340, H = 170, padL = 34, padR = 6, padT = 10, padB = 22;
  const iw = W - padL - padR, ih = H - padT - padB;
  const maxVal = Math.max(goal * 1.25, ...rows.map(r => r.kcal), 100);
  const step = maxVal > 4000 ? 1000 : 500;
  const top = Math.ceil(maxVal / step) * step;
  const y = v => padT + ih - (v / top) * ih;
  const n = rows.length;
  const slot = iw / n;
  const bw = Math.max(2, Math.min(28, slot * 0.62));
  const parts = [];
  for (let v = 0; v <= top; v += step) {
    parts.push(`<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/>`);
    parts.push(`<text x="${padL - 6}" y="${y(v) + 3}" text-anchor="end">${v >= 1000 ? (v / 1000) + 'k' : v}</text>`);
  }
  const labelEvery = n <= 7 ? 1 : n <= 30 ? 5 : 15;
  rows.forEach((r, i) => {
    const x = padL + i * slot + (slot - bw) / 2;
    const h = r.kcal > 0 ? Math.max(2, (r.kcal / top) * ih) : 3;
    const cls = r.kcal <= 0 ? 'empty' : r.kcal > goal * 1.1 ? 'over' : '';
    parts.push(`<rect class="bar-rect ${cls}" x="${x.toFixed(1)}" y="${(padT + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, bw / 2)}"><title>${shortDate(r.k)}: ${Math.round(r.kcal)} kcal</title></rect>`);
    const fromEnd = n - 1 - i;
    if (fromEnd % labelEvery === 0) {
      const d = parseKey(r.k);
      const label = n <= 7 ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : `${d.getDate()}/${d.getMonth() + 1}`;
      parts.push(`<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${label}</text>`);
    }
  });
  parts.push(`<line class="goal-line" x1="${padL}" x2="${W - padR}" y1="${y(goal)}" y2="${y(goal)}"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories per day">${parts.join('')}</svg>`;
}

/* ---------------- Settings ---------------- */
function renderSettings() {
  const s = S();
  for (const b of $$('#theme-seg button')) b.classList.toggle('active', b.dataset.theme === s.theme);
  $('#accent-swatches').innerHTML = Object.entries(ACCENTS).map(([name, a]) =>
    `<button class="swatch${s.accent === name ? ' active' : ''}" data-accent="${name}" style="background:${document.documentElement.dataset.theme === 'light' ? a.light : a.dark}" aria-label="${name}" title="${name[0].toUpperCase() + name.slice(1)}"></button>`).join('');

  const goalRows = [
    ['kcal', 'Calories', 'kcal', 'var(--accent)'],
    ['protein', 'Protein', 'g', 'var(--protein)'],
    ['carbs', 'Carbs', 'g', 'var(--carbs)'],
    ['fat', 'Fat', 'g', 'var(--fat)'],
    ['fiber', 'Fiber', 'g', 'var(--fiber)'],
    ['sugar', 'Sugar', 'g', 'var(--sugar)', 'max'],
    ['sodium', 'Sodium', 'mg', 'var(--sodium)', 'max'],
    ['water', 'Water', 'ml', 'var(--water)'],
  ];
  $('#goals-form').innerHTML = goalRows.map(([k, l, u, c, kind]) =>
    `<div class="row"><label for="goal-${k}"><span class="goal-dot" style="background:${c}"></span>${l}${kind ? `<span class="goal-kind">${kind}</span>` : ''}</label>
     <div class="unit-input"><input id="goal-${k}" data-goal="${k}" type="number" inputmode="numeric" min="0" step="1" value="${Math.round(s.goals[k])}"><span>${u}</span></div></div>`).join('')
    + `<div class="hint" id="macro-hint"></div>`;
  updateMacroHint();

  const p = s.profile;
  $('#p-sex').value = p.sex; $('#p-age').value = p.age; $('#p-height').value = p.height; $('#p-weight').value = p.weight;
  $('#p-activity').value = p.activity; $('#p-goal').value = p.goal;
  updateCalc();

  $('#ai-provider').value = s.ai.provider;
  $('#opt-claude').hidden = !IN_CLAUDE;
  $('#opt-claude').disabled = !IN_CLAUDE;
  $('#claude-fields').hidden = s.ai.provider !== 'claude';
  $('#gemini-fields').hidden = s.ai.provider !== 'gemini';
  $('#openai-fields').hidden = s.ai.provider !== 'openai';
  $('#gemini-key').value = s.ai.geminiKey;
  $('#gemini-model').value = s.ai.geminiModel;
  $('#oa-base').value = s.ai.oaBase; $('#oa-key').value = s.ai.oaKey; $('#oa-model').value = s.ai.oaModel;

  for (const b of $$('#wt-unit-seg button')) b.classList.toggle('active', b.dataset.unit === s.weight.unit);
  updateUnitLabels();
  $('#wt-goal-input').value = s.weight.goal ? fmtW(s.weight.goal) : '';
  $('#pref-weight').checked = s.weight.show;
  const lwk = latestWeightKey();
  $('#p-weight').placeholder = lwk ? `${round1(state.weights[lwk])} (latest)` : 'kg';

  $('#pref-confirm').checked = s.prefs.confirm;
  $('#pref-water').checked = s.prefs.water;
  $('#pref-glass').value = s.prefs.glass;
  $('#pref-recent').checked = s.prefs.recent;
  $('#pref-notes').value = s.prefs.notes;

  const nDays = Object.values(state.days).filter(d => d.entries.length).length;
  const nItems = Object.values(state.days).reduce((a, d) => a + d.entries.length, 0);
  const nW = Object.keys(state.weights).length;
  $('#storage-info').textContent = `${nItems} food entr${nItems === 1 ? 'y' : 'ies'} across ${nDays} day${nDays === 1 ? '' : 's'} and ${nW} weigh-in${nW === 1 ? '' : 's'}, stored only on this device. Backups don't include your API key.`;
  $('#app-version').textContent = 'v' + APP_VERSION;
}
function updateMacroHint() {
  const g = S().goals;
  const kcal = Math.round(g.protein * 4 + g.carbs * 4 + g.fat * 9);
  const diff = kcal - g.kcal;
  const el = $('#macro-hint');
  if (!el) return;
  el.textContent = `Protein, carbs and fat add up to ${kcal.toLocaleString('en-US')} kcal` +
    (Math.abs(diff) > g.kcal * 0.05 ? ` — that's ${Math.abs(diff).toLocaleString('en-US')} ${diff > 0 ? 'more' : 'less'} than your calorie goal.` : ' — matches your calorie goal.');
}

let calcResult = null;
function updateCalc() {
  const p = S().profile;
  const lwk = latestWeightKey();
  const age = num(p.age), h = num(p.height), w = num(p.weight) || (lwk ? state.weights[lwk] : 0);
  const out = $('#calc-result');
  if (!(age >= 13 && age <= 100 && h >= 100 && h <= 250 && w >= 30 && w <= 300)) {
    out.innerHTML = 'Fill in your age, height and weight to get a suggested goal.';
    $('#calc-apply').disabled = true; calcResult = null; return;
  }
  const bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === 'female' ? -161 : 5);
  const tdee = bmr * Number(p.activity);
  const floor = p.sex === 'female' ? 1200 : 1500;
  let kcal = Math.round((tdee + Number(p.goal)) / 10) * 10;
  const clamped = kcal < floor;
  if (clamped) kcal = floor;
  const protein = Math.round(w * (Number(p.goal) < 0 ? 2.0 : 1.6));
  const fat = Math.round((kcal * 0.27) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const fiber = Math.round((kcal / 1000) * 14);
  calcResult = { kcal, protein, fat, carbs, fiber };
  out.innerHTML = `Suggested: <b>${kcal.toLocaleString('en-US')} kcal</b> / day<br>
    Protein ${protein} g · Carbs ${carbs} g · Fat ${fat} g · Fiber ${fiber} g<br>
    <span class="small">Maintenance ≈ ${Math.round(tdee).toLocaleString('en-US')} kcal (BMR ${Math.round(bmr).toLocaleString('en-US')}, Mifflin–St Jeor).${clamped ? ` Raised to a ${floor} kcal minimum for safety.` : ''} Estimates only — adjust based on how your weight actually changes over 2–3 weeks.</span>`;
  $('#calc-apply').disabled = false;
}

async function loadModels(provider) {
  const ai = S().ai;
  const listEl = provider === 'gemini' ? $('#gemini-model-list') : $('#oa-model-list');
  const btn = provider === 'gemini' ? $('#load-gemini-models') : $('#load-oa-models');
  btn.disabled = true; btn.textContent = 'Loading…';
  try {
    let names = [];
    if (provider === 'gemini') {
      if (!ai.geminiKey.trim()) throw new AIError('Paste your API key first.');
      const { res, data } = await fetchJSON('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': ai.geminiKey.trim() } }, 20000);
      if (!res.ok) throw friendlyHttpError(res.status, data?.error?.message, 'Gemini');
      names = (data?.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => String(m.name).replace(/^models\//, ''))
        .filter(n => /gemini/i.test(n) && !/(tts|image|embed|live|audio|transcribe|robotics|computer-use|omni|translate)/i.test(n));
      names.sort((a, b) => (/latest/.test(b) - /latest/.test(a)) || b.localeCompare(a, undefined, { numeric: true }));
    } else {
      if (!ai.oaKey.trim() || !ai.oaBase.trim()) throw new AIError('Fill in the base URL and API key first.');
      const { res, data } = await fetchJSON(ai.oaBase.trim().replace(/\/+$/, '') + '/models', { headers: { Authorization: `Bearer ${ai.oaKey.trim()}` } }, 20000);
      if (!res.ok) throw friendlyHttpError(res.status, data?.error?.message, 'The AI provider');
      names = (data?.data || []).map(m => m.id).filter(Boolean).sort();
      // On OpenRouter, only show the free models (IDs ending in ":free").
      if (/openrouter\.ai/i.test(ai.oaBase)) names = names.filter(n => n.endsWith(':free'));
    }
    if (!names.length) throw new AIError('No suitable models found for this key.');
    const current = provider === 'gemini' ? ai.geminiModel : ai.oaModel;
    listEl.innerHTML = names.slice(0, 40).map(n => `<button class="chip${n === current ? ' active' : ''}" data-model="${esc(n)}" data-provider="${provider}">${esc(n)}</button>`).join('');
  } catch (err) {
    toast(err.message || 'Could not load models');
  } finally {
    btn.disabled = false; btn.textContent = 'Load list';
  }
}

async function testAI() {
  const out = $('#test-result');
  const btn = $('#test-ai');
  if (!aiConfigured()) { out.className = 'hint bad'; out.textContent = S().ai.provider === 'gemini' ? 'Paste your Gemini API key first.' : S().ai.provider === 'claude' ? 'Claude is only available inside the Claude app.' : 'Fill in base URL, key and model first.'; return; }
  btn.disabled = true; btn.textContent = 'Testing…'; out.className = 'hint'; out.textContent = '';
  const t0 = Date.now();
  const tick = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); btn.textContent = `Testing… ${sec}s`; if (sec >= 15) out.textContent = 'Still waiting for Gemini — keep the app open. If one model is slow, the app tries a faster one.'; }, 1000);
  try {
    const prompt = `Log date: ${todayKey()}\n\nCurrent food log for this day (JSON): []\n\nNew message from the user:\n"""1 medium banana"""`;
    const { data, model } = await askAI(prompt);
    const ops = sanitizeOps(data, '0000-00-00');
    const item = ops.add[0];
    out.className = 'hint ok';
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    out.textContent = (model !== (S().ai.provider === 'gemini' ? (S().ai.geminiModel || GEMINI_DEFAULT_MODEL) : model) ? `(Your model didn't answer, so the app used ${model}. Tip: set Model to ${model}.) ` : '') + `[${secs}s] ` + (item
      ? `✓ Working (model: ${model}). Test: “${item.name}” ≈ ${item.kcal} kcal, ${item.carbs} g carbs.`
      : `✓ Connected (model: ${model}), but the reply had no items. Logging should still work.`);
  } catch (err) {
    out.className = 'hint bad';
    out.textContent = '✗ ' + (err.message || 'Failed');
  } finally {
    clearInterval(tick);
    btn.disabled = false; btn.textContent = 'Test connection';
  }
}

/* ---------------- Data import / export ---------------- */
async function shareOrDownload(filename, content, type) {
  const blob = new Blob([content], { type });
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  if (mobile && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function exportJSON() {
  const s = clone(state);
  s.settings.ai.geminiKey = ''; s.settings.ai.oaKey = '';
  const payload = { app: 'nutri', version: 1, exportedAt: new Date().toISOString(), ...s };
  shareOrDownload(`nutri-backup-${todayKey()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}
function exportCSV() {
  const q = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [['date', 'time', 'meal', 'food', 'amount', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg'].join(',')];
  for (const k of Object.keys(state.days).sort()) {
    for (const e of [...state.days[k].entries].sort((a, b) => a.t - b.t)) {
      const d = new Date(e.t);
      lines.push([k, `${pad(d.getHours())}:${pad(d.getMinutes())}`, e.meal, e.name, e.qty, Math.round(e.kcal), round1(e.protein), round1(e.carbs), round1(e.fat), round1(e.fiber), round1(e.sugar), Math.round(e.sodium)].map(q).join(','));
    }
  }
  shareOrDownload(`nutri-export-${todayKey()}.csv`, lines.join('\n'), 'text/csv');
}
function exportWeightCSV() {
  const lines = ['date,weight_kg,weight_lb'];
  for (const k of weightKeys()) lines.push(`${k},${state.weights[k].toFixed(2)},${(state.weights[k] * LB_PER_KG).toFixed(1)}`);
  shareOrDownload(`nutri-weight-${todayKey()}.csv`, lines.join('\n'), 'text/csv');
}
function importJSON(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const raw = JSON.parse(reader.result);
      if (!isObj(raw) || !isObj(raw.days)) throw new Error('not a backup');
      const incoming = normalize(raw);
      const n = Object.values(incoming.days).reduce((a, d) => a + d.entries.length, 0);
      if (!(await askConfirm(`Restore this backup? It has ${n} food entries across ${Object.keys(incoming.days).length} days. This REPLACES the data currently in the app. Your API key stays.`, 'Restore'))) return;
      incoming.settings.ai.geminiKey = S().ai.geminiKey || incoming.settings.ai.geminiKey;
      incoming.settings.ai.oaKey = S().ai.oaKey || incoming.settings.ai.oaKey;
      state = incoming;
      save(); applyTheme(); renderSettings(); toast('Backup restored');
    } catch (err) {
      console.error(err);
      toast('That file isn’t a valid Nutri backup.');
    }
  };
  reader.readAsText(file);
}
async function clearAll() {
  if (!(await askConfirm('Erase ALL food logs and settings, including your API key? This cannot be undone. Consider making a backup first.', 'Erase everything', true))) return;
  try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
  state = normalize({});
  viewDate = todayKey();
  save(); applyTheme(); renderSettings(); toast('All data erased');
}

/* ---------------- Mobile keyboard handling ---------------- */
function setupKeyboard() {
  const input = $('#composer-input');
  const vv = window.visualViewport;
  const update = () => {
    if (!document.body.classList.contains('typing') || !vv) { document.body.style.removeProperty('--kb'); return; }
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.body.style.setProperty('--kb', kb + 'px');
  };
  input.addEventListener('focus', () => { document.body.classList.add('typing'); update(); });
  input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input) { document.body.classList.remove('typing'); update(); } }, 60); });
  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);
}

/* Reserve scroll space for the floating composer + AI card so they never cover the log. */
function setupOverlaySpace() {
  const wrap = $('#composer-wrap'), tab = $('#tabbar');
  const update = () => {
    const h = (wrap.hidden ? 0 : wrap.offsetHeight) + tab.offsetHeight + 12;
    document.documentElement.style.setProperty('--overlay-h', h + 'px');
  };
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(update); ro.observe(wrap); ro.observe(tab); }
  window.addEventListener('resize', update);
  update();
}

/* ---------------- Events ---------------- */
function bind() {
  // Tabs
  $('#tabbar').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) showTab(b.dataset.tab); });

  // Day navigation
  $('#prev-day').onclick = () => setViewDate(addDays(viewDate, -1));
  $('#next-day').onclick = () => setViewDate(addDays(viewDate, 1));
  $('#date-title').onclick = () => setViewDate(todayKey());

  // More nutrients
  $('#toggle-more').onclick = () => {
    const more = $('#macros-more'); more.hidden = !more.hidden;
    $('#toggle-more').textContent = more.hidden ? 'More nutrients' : 'Fewer nutrients';
    $('#toggle-more').setAttribute('aria-expanded', String(!more.hidden));
  };

  // Weight (Today card)
  $('#wt-form').addEventListener('submit', saveWeightCard);
  $('#wt-value').onclick = () => { wtEditing = true; renderWeightCard(); const i = $('#wt-input'); i.focus(); i.select(); };
  $('#wt-input').addEventListener('blur', () => setTimeout(() => {
    if (wtEditing && document.activeElement !== $('#wt-input') && !$('#wt-input').value) { wtEditing = false; renderWeightCard(); }
  }, 150));

  // Weight tab
  $('#wt-add').onclick = () => openWeightSheet(null);
  $('#wt-list').addEventListener('click', e => { const b = e.target.closest('[data-wkey]'); if (b) openWeightSheet(b.dataset.wkey); });
  $('#wt-range').addEventListener('click', e => {
    const b = e.target.closest('button[data-wrange]'); if (!b) return;
    wRange = b.dataset.wrange;
    for (const x of $$('#wt-range button')) x.classList.toggle('active', x === b);
    renderWeight();
  });
  $('#wt-sheet-form').addEventListener('submit', saveWeightSheet);
  $('#ws-cancel').onclick = closeWeightSheet;
  $('#ws-delete').onclick = deleteWeightFromSheet;
  $('#wt-sheet').addEventListener('click', e => { if (e.target.id === 'wt-sheet') closeWeightSheet(); });

  // Settings: weight
  $('#wt-unit-seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-unit]'); if (!b) return;
    S().weight.unit = b.dataset.unit; save(); renderSettings();
  });
  $('#wt-goal-input').addEventListener('change', e => {
    const raw = e.target.value.trim();
    if (!raw) { S().weight.goal = 0; save(); return; }
    const kg = parseWeightInput(raw);
    if (kg === null || Number.isNaN(kg)) { toast(weightRangeMsg()); e.target.value = S().weight.goal ? fmtW(S().weight.goal) : ''; return; }
    S().weight.goal = kg; save(); e.target.value = fmtW(kg);
  });
  $('#pref-weight').onchange = e => { S().weight.show = e.target.checked; save(); };

  // Water
  $('#water-plus').onclick = () => changeWater(1);
  $('#water-minus').onclick = () => changeWater(-1);

  // Log, recent
  $('#log').addEventListener('click', e => { const b = e.target.closest('.entry'); if (b) openEntrySheet(b.dataset.id); });
  $('#recent').addEventListener('click', e => { const b = e.target.closest('[data-recent]'); if (b) addRecent(Number(b.dataset.recent)); });
  $('#add-manual').onclick = () => openEntrySheet(null);
  $('#open-chat').onclick = openChat;

  // Entry sheet
  $('#entry-form').addEventListener('submit', saveEntrySheet);
  $('#e-cancel').onclick = closeEntrySheet;
  $('#e-delete').onclick = deleteFromSheet;
  $('#entry-sheet').addEventListener('click', e => { if (e.target.id === 'entry-sheet') closeEntrySheet(); });

  // Chat sheet
  $('#chat-close').onclick = () => { $('#chat-sheet').hidden = true; };
  $('#chat-sheet').addEventListener('click', e => { if (e.target.id === 'chat-sheet') $('#chat-sheet').hidden = true; });

  // Composer
  const input = $('#composer-input');
  $('#composer').addEventListener('submit', e => { e.preventDefault(); sendMessage(); });
  input.addEventListener('input', () => autoGrow(input));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
  });
  // Keep focus on the textarea when tapping send, so the layout doesn't jump mid-tap.
  $('#send-btn').addEventListener('pointerdown', e => e.preventDefault());

  // History
  $('#range-seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-range]'); if (!b) return;
    historyRange = Number(b.dataset.range);
    for (const x of $$('#range-seg button')) x.classList.toggle('active', x === b);
    renderHistory();
  });
  $('#day-list').addEventListener('click', e => {
    const b = e.target.closest('[data-day]'); if (!b) return;
    viewDate = b.dataset.day; showTab('today');
  });

  // Settings: appearance
  $('#theme-seg').addEventListener('click', e => {
    const b = e.target.closest('button[data-theme]'); if (!b) return;
    S().theme = b.dataset.theme; save(); applyTheme(); renderSettings();
  });
  $('#accent-swatches').addEventListener('click', e => {
    const b = e.target.closest('[data-accent]'); if (!b) return;
    S().accent = b.dataset.accent; save(); applyTheme(); renderSettings();
  });

  // Settings: goals (delegated, since rows are rendered dynamically)
  $('#goals-form').addEventListener('change', e => {
    const inp = e.target.closest('[data-goal]'); if (!inp) return;
    const k = inp.dataset.goal;
    const v = Math.round(num(inp.value));
    if (v > 0) { S().goals[k] = v; save(); }
    inp.value = Math.round(S().goals[k]);
    updateMacroHint();
  });

  // Settings: calculator
  for (const id of ['p-sex', 'p-age', 'p-height', 'p-weight', 'p-activity', 'p-goal']) {
    const el = $('#' + id);
    const key = { 'p-sex': 'sex', 'p-age': 'age', 'p-height': 'height', 'p-weight': 'weight', 'p-activity': 'activity', 'p-goal': 'goal' }[id];
    el.addEventListener('input', () => { S().profile[key] = el.value; save(); updateCalc(); });
  }
  $('#calc-apply').onclick = () => {
    if (!calcResult) return;
    const prev = clone(S().goals);
    Object.assign(S().goals, calcResult);
    save(); renderSettings();
    toast('Goals updated', { action: 'Undo', onAction: () => { S().goals = prev; save(); renderSettings(); } });
  };

  // Settings: AI
  $('#ai-provider').addEventListener('change', e => { S().ai.provider = e.target.value; save(); renderSettings(); $('#test-result').textContent = ''; });
  const bindText = (id, setter) => $('#' + id).addEventListener('input', e => { setter(e.target.value.trim()); save(); });
  bindText('gemini-key', v => { S().ai.geminiKey = v; });
  bindText('gemini-model', v => { S().ai.geminiModel = v; });
  bindText('oa-base', v => { S().ai.oaBase = v; });
  bindText('oa-key', v => { S().ai.oaKey = v; });
  bindText('oa-model', v => { S().ai.oaModel = v; });
  $('#gemini-model').addEventListener('blur', e => { if (!e.target.value.trim()) { S().ai.geminiModel = GEMINI_DEFAULT_MODEL; e.target.value = GEMINI_DEFAULT_MODEL; save(); } });
  for (const b of $$('[data-toggle-pw]')) {
    b.onclick = () => { const inp = $('#' + b.dataset.togglePw); const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show'; };
  }
  $('#load-gemini-models').onclick = () => loadModels('gemini');
  $('#load-oa-models').onclick = () => loadModels('openai');
  for (const list of ['#gemini-model-list', '#oa-model-list']) {
    $(list).addEventListener('click', e => {
      const b = e.target.closest('[data-model]'); if (!b) return;
      if (b.dataset.provider === 'gemini') { S().ai.geminiModel = b.dataset.model; $('#gemini-model').value = b.dataset.model; }
      else { S().ai.oaModel = b.dataset.model; $('#oa-model').value = b.dataset.model; }
      save();
      for (const c of $$('[data-model]', $(list))) c.classList.toggle('active', c === b);
    });
  }
  $('#test-ai').onclick = testAI;

  // Settings: preferences
  $('#pref-confirm').onchange = e => { S().prefs.confirm = e.target.checked; save(); };
  $('#pref-water').onchange = e => { S().prefs.water = e.target.checked; save(); };
  $('#pref-recent').onchange = e => { S().prefs.recent = e.target.checked; save(); };
  $('#pref-glass').onchange = e => {
    const v = Math.round(num(e.target.value));
    if (v >= 50 && v <= 2000) { S().prefs.glass = v; save(); }
    e.target.value = S().prefs.glass;
  };
  $('#pref-notes').addEventListener('input', e => { S().prefs.notes = e.target.value.slice(0, 1500); save(); });

  // Data
  $('#export-json').onclick = exportJSON;
  $('#export-csv').onclick = exportCSV;
  $('#export-wcsv').onclick = exportWeightCSV;
  $('#import-json').onclick = () => $('#import-file').click();
  $('#import-file').onchange = e => { const f = e.target.files?.[0]; if (f) importJSON(f); e.target.value = ''; };
  $('#clear-data').onclick = clearAll;

  // Escape closes sheets (desktop)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#entry-sheet').hidden) closeEntrySheet();
    if (!$('#chat-sheet').hidden) $('#chat-sheet').hidden = true;
    if (!$('#wt-sheet').hidden) closeWeightSheet();
  });

  // When the app comes back after midnight, jump to the new day.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const t = todayKey();
    if (t !== lastSeenToday) {
      if (viewDate === lastSeenToday) viewDate = t;
      lastSeenToday = t;
    }
    if (currentTab === 'today') renderToday();
    if (currentTab === 'history') renderHistory();
    if (currentTab === 'weight') renderWeight();
  });

  // Keep multiple open tabs in sync.
  window.addEventListener('storage', e => {
    if (e.key !== STORE_KEY) return;
    state = load(); applyTheme();
    showTab(currentTab);
  });
}

/* ---------------- Start ---------------- */
function init() {
  if (IN_CLAUDE) {
    const ai = S().ai;
    if (!ai.geminiKey && !ai.oaKey && ai.provider !== 'claude') { ai.provider = 'claude'; save(); }
    document.body.classList.add('in-claude');
  }
  applyTheme();
  bind();
  setupKeyboard();
  setupOverlaySpace();
  showTab('today');
  navigator.storage?.persist?.().catch(() => {});
  if (!IN_CLAUDE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registration failed', err));
  }
}
init();
})();
