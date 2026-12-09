/* ==========================================================================
   Harmos — interface (JavaScript natif, aucune bibliothèque)
   ========================================================================== */
(() => {
  'use strict';

  // ------------------------------------------------------------------ outils
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (name) => window.ICONS[name] || '';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const THEME_BASES = ['blue-gold', 'navy-copper', 'pine-brass', 'terracotta', 'violet-mint', 'slate-coral', 'lagoon-sun', 'burgundy-blush', 'black-gold', 'inverse'];
  const THEMES = THEME_BASES.map((b) => ({ id: b + '-dark', base: b, dark: true })).concat(THEME_BASES.map((b) => ({ id: b + '-light', base: b })));
  const DEFAULT_THEME = 'blue-gold-dark';
  // anciens thèmes (avant 0.11) → le plus proche des nouveaux
  const LEGACY_THEMES = {
    graphite: 'blue-gold-dark', slate: 'slate-coral-dark', nordic: 'blue-gold-dark', midnight: 'navy-copper-dark',
    forest: 'pine-brass-dark', espresso: 'black-gold-dark', dusk: 'violet-mint-dark',
    paper: 'blue-gold-light', linen: 'terracotta-light', mist: 'lagoon-sun-light', sepia: 'black-gold-light', sage: 'pine-brass-light',
  };
  const themeName = (id) => { const th = THEMES.find((x) => x.id === id); return th ? t('theme.' + th.base) : id; };
  const STAGE_COLORS = ['#7d8fb3', '#c9a063', '#9c84c4', '#6fae8c', '#c97b7b', '#5fa3b3', '#b38f5f', '#8a9a6a'];

  // ------------------------------------------------------------------ état
  const S = {
    config: {}, pipelines: [], tasks: [], archives: [],
    notes: [], kbase: { tabs: [], articles: [] }, files: { categories: [], items: [] },
    lang: {}, fallback: {}, langs: [], langCode: 'en',
    view: 'tasks',
    filters: { q: '', pipeline: null, stage: '',   // pipeline null = pas encore choisi → pipeline par défaut
                difficulty: '', sort: 'updated', dir: 'desc' },
    kanbanPipeline: null,
    settingsTab: 'general',
    settingsPipe: 'base',
    serverOffset: 0,
    dataFolder: '', version: '',
  };

  // ------------------------------------------------------------------ i18n
  function t(key, vars) {
    let s = S.lang[key] ?? S.fallback[key] ?? key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return s;
  }
  async function loadLang(code) {
    try {
      S.lang = await api('GET', '/api/langs/' + encodeURIComponent(code));
      S.langCode = code;
    } catch {
      S.lang = S.fallback; S.langCode = 'en';
    }
    document.documentElement.lang = S.langCode;
    document.documentElement.dir = (S.lang._meta && S.lang._meta.dir) || 'ltr';
  }
  function detectLanguage() {
    const codes = S.langs.map((l) => l.code);
    for (const raw of navigator.languages || [navigator.language || 'en']) {
      const full = raw.toLowerCase();
      const exact = codes.find((c) => c.toLowerCase() === full);
      if (exact) return exact;
      const short = codes.find((c) => c.toLowerCase() === full.split('-')[0]);
      if (short) return short;
    }
    return codes.includes('en') ? 'en' : codes[0] || 'en';
  }

  // ------------------------------------------------------------------ API
  async function api(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* vide */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || res.statusText);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  function applyState(st) {
    S.config = st.config; S.pipelines = st.pipelines; S.tasks = st.tasks; S.archives = st.archives;
    S.testdataEnabled = !!st.testdataEnabled;
    S.console = st.console || { supported: false, visible: true };
    S.brokenLinks = st.brokenLinks || [];
    S.filesFp = st.filesFp || '';
    S.notes = st.notes || []; S.kbase = st.kbase || { tabs: [], articles: [] }; S.files = st.files || { categories: [], items: [] };
    S.dataFolder = st.dataFolder; S.version = st.version;
    S.serverOffset = Date.parse(st.serverTime) - Date.now();
  }
  async function refresh(rerender = true) {
    applyState(await api('GET', '/api/state'));
    if (rerender && !Drag.active) render();
  }
  function fail(err) {
    console.error(err);
    const msg = err && err.message && S.lang[err.message] ? t(err.message) : t('toast.error');
    toast(msg, 'error');
  }

  // ------------------------------------------------------------------ données
  const pipelineById = (id) => S.pipelines.find((p) => p.id === id) || S.pipelines[0];
  const pipelineName = (p) => (p ? p.name || t(p.key) : '');
  const stageName = (s) => (s ? s.name || t(s.key) : '');
  function stageOf(task) {
    const p = pipelineById(task.pipeline);
    return p.stages.find((s) => s.id === task.stage) || p.stages[0];
  }
  const nowMs = () => Date.now() + S.serverOffset;
  function spentSeconds(task) {
    let s = task.timeTotal || 0;
    if (task.timerStart) s += Math.max(0, Math.floor((nowMs() - Date.parse(task.timerStart)) / 1000));
    return s;
  }
  function fmtDuration(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    try { return new Intl.DateTimeFormat(S.langCode, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)); }
    catch { return iso; }
  }
  // Durée lisible : « 3 j 4 h », « 2 h 15 min », « 12 min », « < 1 min ».
  function fmtSpan(ms) {
    const min = Math.floor(ms / 60000);
    if (min < 1) return t('time.lessMin');
    if (min < 60) return t('time.min', { n: min });
    const h = Math.floor(min / 60);
    if (h < 24) return t('time.hm', { h, m: min % 60 });
    return t('time.dh', { d: Math.floor(h / 24), h: h % 24 });
  }

  // ---- échéances (date seule, heure locale)
  const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const dayOf = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); };
  // Réglages des tâches (Paramètres › Tâches)
  const cfgN = (k, d) => { const v = Number(S.config[k]); return Number.isFinite(v) ? v : d; };
  const workDaySet = () => new Set(String(S.config.workDays || '1,2,3,4,5').split(',').filter(Boolean).map(Number));
  const isWorkDay = (d) => workDaySet().has(new Date(d).getDay());
  // État de l'échéance : over (dépassée, après la tolérance), grace (dépassée mais dans la tolérance),
  // today, soon (≤ seuil « bientôt »), later ; null sans échéance ou tâche clôturée
  function dueInfo(task) {
    if (!task.due || task.closedAt || task.archivedAt) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((dayOf(task.due) - today) / 86400000);
    const grace = cfgN('lateGrace', 0), soon = cfgN('soonDays', 3);
    return { days, state: days < -grace ? 'over' : days < 0 ? 'grace' : days === 0 ? 'today' : days <= soon ? 'soon' : 'later' };
  }
  function fmtDay(iso, opts = { day: 'numeric', month: 'short' }) {
    try { return new Intl.DateTimeFormat(S.langCode, opts).format(dayOf(iso)); } catch { return iso; }
  }
  // Bandeau en haut de la fiche : tâche en retard (rouge) ou à rendre aujourd'hui (orange)
  const reqStar = (f) => (String(S.config.reqFields || '').split(',').includes(f) ? '<span class="req">*</span>' : '');
  function dueBanner(task) {
    const info = dueInfo(task);
    if (!info || (info.state !== 'over' && info.state !== 'today' && info.state !== 'grace')) return '';
    const date = fmtDay(task.due, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const txt = info.state === 'over' ? t(info.days === -1 ? 'due.bannerOver1' : 'due.bannerOver', { n: -info.days, date })
      : info.state === 'grace' ? t('due.bannerGrace', { n: -info.days, date, g: cfgN('lateGrace', 0) }) : t('due.bannerToday', { date });
    return '<div class="due-banner ' + (info.state === 'grace' ? 'today' : info.state) + '">' + I(info.state === 'over' ? 'alert' : 'calendar') + '<span>' + esc(txt) + '</span></div>';
  }
  function dueChip(task) {
    if (!task.due) return '';
    const info = dueInfo(task);
    const full = t('due.on', { date: fmtDay(task.due, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) });
    let txt = fmtDay(task.due);
    if (info) {
      if (info.state === 'over') txt = t('due.late', { n: -info.days });
      else if (info.state === 'grace') txt = t('due.passed', { n: -info.days });
      else if (info.days === 0) txt = t('due.today');
      else if (info.days === 1) txt = t('due.tomorrow');
    }
    return '<span class="chip due ' + (info ? info.state : 'past') + '" title="' + esc(full) + '">' + I('calendar') + '<span>' + esc(txt) + '</span></span>';
  }
  // ---- durées saisies : « 2h30 », « 2 h », « 90 min », « 1:30 », « 2,5 » (heures)
  function parseDuration(s) {
    s = String(s || '').trim().toLowerCase().replace(',', '.');
    if (!s) return 0;
    let m = s.match(/^(\d+):(\d{1,2})$/);
    if (m) return (+m[1] * 60 + +m[2]) * 60;
    m = s.match(/^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|heures?|hours?|std|ore?|horas?|stunden?)\s*)?(?:(\d+)\s*(?:m|min|mn|minutes?|minuti|minutos|minuten)?)?$/);
    if (m && (m[1] || m[2])) {
      if (!m[1] && m[2] && !/[a-z]/.test(s)) return Math.round(parseFloat(s) * 3600);   // nombre seul = heures
      return Math.round((parseFloat(m[1] || 0) * 60 + parseInt(m[2] || 0, 10)) * 60);
    }
    return /^\d+(\.\d+)?$/.test(s) ? Math.round(parseFloat(s) * 3600) : NaN;
  }
  function fmtEst(sec) {
    if (!sec) return '';
    const min = Math.round(sec / 60), h = Math.floor(min / 60), m = min % 60;
    return h ? (m ? h + ' h ' + String(m).padStart(2, '0') : h + ' h') : m + ' min';
  }

  // Frise chronologique des étapes (Kanban, éditeur) et des archivages.
  // Temps travaillé : sessions de chrono regroupées par jour (la plus récente d'abord)
  const capFirst = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  function workLogHTML(task) {
    const sessions = (task.sessions || []).map((s) => ({ start: Date.parse(s.start), end: Date.parse(s.end), sec: s.seconds || 0 }));
    if (task.timerStart) sessions.push({ start: Date.parse(task.timerStart), end: null, sec: Math.max(0, Math.floor((Date.now() - Date.parse(task.timerStart)) / 1000)) });
    if (!sessions.length) return '<p class="hint">' + esc(t('work.none')) + '</p>';
    const clock = (ms) => { try { return new Intl.DateTimeFormat(S.langCode, { hour: '2-digit', minute: '2-digit' }).format(new Date(ms)); } catch { return ''; } };
    const days = new Map();
    for (const s of sessions) {
      const k = isoDay(new Date(s.start));
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(s);
    }
    const keys = [...days.keys()].sort().reverse();
    const row = (k, i) => {
      const list = days.get(k).sort((a, b) => a.start - b.start), total = list.reduce((a, s) => a + s.sec, 0);
      return '<li class="wl-day' + (i >= 7 ? ' wl-more' : '') + '"><div class="wl-head"><b>' + esc(capFirst(fmtDay(k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))) + '</b>' +
        '<span class="wl-total">' + esc(fmtEst(total) || '0 min') + '</span></div>' +
        '<div class="wl-sess">' + list.map((s) => '<span class="' + (s.end ? '' : 'live') + '">' + esc(clock(s.start) + ' – ' + (s.end ? clock(s.end) : t('work.running'))) + ' · ' + esc(fmtEst(s.sec) || '< 1 min') + '</span>').join('') + '</div></li>';
    };
    return '<ul class="worklog">' + keys.map(row).join('') + '</ul>' +
      (keys.length > 7 ? '<button type="button" class="btn sm ghost wl-toggle" onclick="this.previousElementSibling.classList.toggle(\'all\');this.textContent=this.previousElementSibling.classList.contains(\'all\')?this.dataset.less:this.dataset.more" data-more="' + esc(t('work.showAll', { n: keys.length })) + '" data-less="' + esc(t('work.showLess')) + '">' + esc(t('work.showAll', { n: keys.length })) + '</button>' : '');
  }
  // Dernière activité : chrono, changement d'étape, clôture ou modification, la plus récente
  function lastActivity(task) {
    let m = Date.parse(task.updated) || 0;
    for (const s of task.sessions || []) m = Math.max(m, Date.parse(s.end) || 0);
    for (const h of task.history || []) m = Math.max(m, Date.parse(h.at) || 0);
    if (task.timerStart) m = Date.now();
    return m;
  }
  function historyHTML(task) {
    const hist = task.history || [];
    if (!hist.length) return '<span class="hint">' + esc(t('history.none')) + '</span>';
    const stages = hist.filter((h) => h.stage);
    const lastStage = stages[stages.length - 1];
    const archivedEnd = task.archivedAt ? Date.parse(task.archivedAt) : null;
    let prevPipe = null;
    const rows = hist.map((h, i) => {
      const at = Date.parse(h.at);
      if (h.event) {
        const icon = { archived: 'archive', closed: 'check' }[h.event] || 'restore';
        return '<li class="hist-item ev' + (h.event === 'closed' ? ' closed' : '') + '"><span class="hist-dot ev">' + I(icon) + '</span><div class="hist-txt"><b>' + esc(t('history.' + h.event)) + '</b>' +
          '<span class="hist-meta">' + I('calendar') + esc(fmtDate(h.at)) + '</span></div></li>';
      }
      const p = S.pipelines.find((x) => x.id === h.pipeline);
      const st = p && p.stages.find((x) => x.id === h.stage);
      const nextStage = hist.slice(i + 1).find((x) => x.stage);
      const isLast = h === lastStage;
      // fin de l'étape : étape suivante, sinon clôture survenue pendant l'étape, archivage ou maintenant
      const upto = nextStage ? hist.indexOf(nextStage) : hist.length;
      const closedEv = isLast && task.closedAt ? hist.slice(i + 1, upto).filter((x) => x.event === 'closed').pop() : null;
      const end = nextStage ? Date.parse(nextStage.at) : closedEv ? Date.parse(closedEv.at) : (archivedEnd || nowMs());
      const open = isLast && !task.archivedAt && !task.closedAt;
      const span = fmtSpan(Math.max(0, end - at));
      const pipeLabel = h.pipeline !== prevPipe && (i > 0 || h.pipeline !== task.pipeline) ? '<span class="hist-pipe">' + esc(p ? pipelineName(p) : h.pipeline) + '</span>' : '';
      prevPipe = h.pipeline;
      return '<li class="hist-item' + (open ? ' current' : '') + '"><span class="hist-dot" style="--c:' + esc(st ? st.color : '#8a94a6') + '"></span>' +
        '<div class="hist-txt"><b>' + esc(st ? stageName(st) : h.stage) + '</b>' + pipeLabel + (i === 0 ? '<span class="tag">' + esc(t('history.created')) + '</span>' : '') +
        '<span class="hist-meta">' + I('calendar') + esc(fmtDate(h.at)) + '<span class="hist-span">' + I('clock') +
          esc(open ? t('history.since', { d: span }) : t('history.during', { d: span })) + '</span></span></div></li>';
    });
    return '<ol class="history">' + rows.join('') + '</ol>';
  }

  function upsertTask(task) {
    const i = S.tasks.findIndex((x) => x.id === task.id);
    const before = i >= 0 ? S.tasks[i] : null;
    if (i >= 0) S.tasks[i] = task; else S.tasks.push(task);
    // le chrono a été arrêté par un changement d'étape : on propose de le relancer tout de suite
    const stageMoves = (x) => (x.history || []).filter((h) => h.stage).length;
    if (before && before.timerStart && !task.timerStart && stageMoves(task) > stageMoves(before) && !task.closedAt && window.TD.nudge) {
      setTimeout(render, 0);      // le bouton du chrono de la carte/ligne repasse sur « lecture »
      const stage = stageName(stageOf(task));
      window.TD.nudge('<b>' + I('pause') + esc(t('move.timerStopped')) + '</b><span>' + esc(t('move.timerText', { title: task.title, stage })) + '</span>', [
        { label: t('move.restart'), icon: 'play', primary: true, action: () => actTimer(task.id) },
        { label: t('move.noRestart'), ghost: true },
      ], 'move');
    }
  }
  function taskText(task) {
    const lines = [task.title, task.short];
    if (task.long) lines.push('', task.long);
    const ref = task.reference || {};
    if (ref.text || ref.url) lines.push('', t('task.reference') + ' : ' + [ref.text, ref.url].filter(Boolean).join(' — '));
    return lines.join('\n');
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast(t('toast.copied'));
  }

  // ------------------------------------------------------------------ petits composants
  function difficultyHTML(level, extra = '') {
    const icon = S.config.difficultyIcon || 'star';
    let out = '<span class="difficulty ' + extra + '" title="' + esc(t('task.difficulty') + ' ' + level + '/5') + '">';
    for (let i = 1; i <= 5; i++) out += window.difficultyIcon(icon, i <= level);
    return out + '</span>';
  }
  function stageChip(task) {
    const st = stageOf(task), p = pipelineById(task.pipeline);
    return '<span class="chip" title="' + esc(pipelineName(p)) + '"><span class="dot" style="background:' + esc(st.color) + '"></span><span class="ell">' + esc(stageName(st)) + '</span></span>';
  }
  function refChip(task) {
    const ref = task.reference || {};
    if (!ref.text && !ref.url) return '';
    const label = esc(ref.text || ref.url);
    if (ref.url) return '<a class="chip ref" href="' + esc(ref.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(ref.url) + '">' + I('external') + '<span class="ell">' + label + '</span></a>';
    return '<span class="chip ref">' + I('link') + '<span class="ell">' + label + '</span></span>';
  }
  function timeChip(task, force) {
    const sec = spentSeconds(task);
    if (!sec && !task.timerStart && !force) return '';
    return '<span class="chip time' + (task.timerStart ? ' running' : '') + '" data-timer="' + esc(task.id) + '" title="' + esc(t('task.timeSpent')) + '">' + I('clock') + '<span>' + fmtDuration(sec) + '</span></span>';
  }
  // La tâche est-elle sur la dernière étape de son pipeline ?
  const isFinalStage = (task) => { const p = pipelineById(task.pipeline); return p.stages[p.stages.length - 1].id === task.stage; };
  // Chrono + clôture : lecture/pause ; sur la dernière étape, bouton ■ pour déclarer la tâche terminée ;
  // une fois clôturée, une pastille « Terminée » remplace le chrono.
  function timerCtl(task, extra = '') {
    if (task.closedAt) {
      return '<span class="timer-ctl ' + extra + '"><span class="done-badge" title="' + esc(t('task.closedOn', { date: fmtDate(task.closedAt) })) + '">' + I('check') + '</span></span>';
    }
    let h = playBtn(task);
    if (isFinalStage(task)) h += '<button class="close-btn" data-act="close" data-id="' + esc(task.id) + '" title="' + esc(t('action.closeTask')) + '"><i></i></button>';
    return '<span class="timer-ctl ' + extra + '">' + h + '</span>';
  }
  function closedChip(task) {
    return task.closedAt ? '<span class="chip done" title="' + esc(t('task.closedOn', { date: fmtDate(task.closedAt) })) + '">' + I('check') + '<span class="ell">' + esc(t('task.closed')) + '</span></span>' : '';
  }
  function playBtn(task, extra = '') {
    const on = !!task.timerStart;
    return '<button class="play-btn ' + extra + (on ? ' running' : '') + '" data-act="timer" data-id="' + esc(task.id) + '" title="' + esc(on ? t('action.pause') : t('action.start')) + '">' + I(on ? 'pause' : 'play') + '</button>';
  }

  // ------------------------------------------------------------------ notifications / dialogues
  // Messages : un même message déjà affiché n'est pas répété, il reste simplement visible plus longtemps
  const liveToasts = new Map();
  function toast(msg, type = '') {
    const key = type + '|' + msg;
    const hide = (el) => setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => { el.remove(); if (liveToasts.get(key) && liveToasts.get(key).el === el) liveToasts.delete(key); }, 260);
    }, 2300);
    const live = liveToasts.get(key);
    if (live && live.el.isConnected && !live.el.classList.contains('out')) {
      clearTimeout(live.timer);
      live.timer = hide(live.el);
      return;
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = (type === 'error' ? '' : I('check')) + '<span>' + esc(msg) + '</span>';
    $('#toasts').append(el);
    liveToasts.set(key, { el, timer: hide(el) });
  }
  const modalStack = [];
  function confirmDialog({ title, text = '', ok, danger = false }) {
    return new Promise((resolve) => {
      const root = $('#overlay-root');
      const bd = document.createElement('div'); bd.className = 'backdrop top';
      const dlg = document.createElement('div'); dlg.className = 'dialog'; dlg.setAttribute('role', 'alertdialog');
      dlg.innerHTML = '<h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '<p></p>') +
        '<div class="actions"><button class="btn ghost" data-r="0">' + esc(t('action.cancel')) + '</button>' +
        '<button class="btn ' + (danger ? 'danger solid' : 'primary') + '" data-r="1">' + esc(ok || t('action.confirm')) + '</button></div>';
      root.append(bd, dlg);
      const me = {};
      modalStack.push(me);
      const close = (v) => {
        modalStack.splice(modalStack.indexOf(me), 1);
        document.removeEventListener('keydown', onKey, true);
        bd.classList.add('out'); dlg.classList.add('out');
        setTimeout(() => { bd.remove(); dlg.remove(); }, 160);
        resolve(v);
      };
      const onKey = (e) => {
        if (modalStack[modalStack.length - 1] !== me) return;
        if (e.key === 'Escape') { e.stopPropagation(); close(false); }
        if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); close(true); }
      };
      document.addEventListener('keydown', onKey, true);
      bd.onclick = () => close(false);
      dlg.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) close(b.dataset.r === '1'); };
      setTimeout(() => $('[data-r="1"]', dlg).focus(), 30);
    });
  }

  // ------------------------------------------------------------------ actions sur les tâches
  async function actTimer(id) {
    const task = S.tasks.find((x) => x.id === id);
    if (!task) return;
    try {
      await api('POST', '/api/tasks/' + id + '/timer', { action: task.timerStart ? 'stop' : 'start' });
      await refresh();
    } catch (e) { fail(e); }
  }
  async function actClose(id) {
    const task = S.tasks.find((x) => x.id === id);
    if (!task) return false;
    const ok = S.config.confirmClose === false || await confirmDialog({ title: t('close.title'), text: t('close.text', { title: task.title }), ok: t('close.ok') });
    if (!ok) return false;
    try {
      upsertTask(await api('POST', '/api/tasks/' + id + '/close', { action: 'close' }));
      render(); toast(t('toast.closed'));
      return true;
    } catch (e) { fail(e); return false; }
  }
  async function actReopen(id) {
    const task = S.tasks.find((x) => x.id === id);
    if (!task) return false;
    const ok = await confirmDialog({ title: t('reopen.title'), text: t('reopen.text'), ok: t('reopen.ok') });
    if (!ok) return false;
    try {
      upsertTask(await api('POST', '/api/tasks/' + id + '/close', { action: 'reopen' }));
      render(); toast(t('toast.reopened'));
      return true;
    } catch (e) { fail(e); return false; }
  }
  async function actDuplicate(id) {
    try {
      const copy = await api('POST', '/api/tasks/' + id + '/duplicate', { suffix: t('task.copySuffix') });
      upsertTask(copy); render(); toast(t('toast.duplicated'));
      return copy;
    } catch (e) { fail(e); }
  }
  async function actArchive(id) {
    if (S.config.confirmArchive) {
      const task = S.tasks.find((x) => x.id === id);
      if (!(await confirmDialog({ title: t('confirm.archiveTask', { title: task ? task.title : id }), ok: t('action.archive') }))) return false;
    }
    try {
      const task = await api('POST', '/api/tasks/' + id + '/archive');
      S.tasks = S.tasks.filter((x) => x.id !== id); S.archives.push(task);
      render(); toast(t('toast.archived'));
      return true;
    } catch (e) { fail(e); }
  }
  async function actDelete(id, archived = false) {
    const list = archived ? S.archives : S.tasks;
    const task = list.find((x) => x.id === id);
    if (!task) return;
    const ok = S.config.confirmDelete === false || await confirmDialog({ title: t('confirm.deleteTask', { title: task.title }), text: t('confirm.deleteTaskText'), ok: t('action.delete'), danger: true });
    if (!ok) return false;
    try {
      await api('DELETE', (archived ? '/api/archives/' : '/api/tasks/') + id);
      if (archived) S.archives = S.archives.filter((x) => x.id !== id); else S.tasks = S.tasks.filter((x) => x.id !== id);
      render(); toast(t('toast.deleted'));
      return true;
    } catch (e) { fail(e); }
  }
  async function actRestore(id) {
    try {
      const task = await api('POST', '/api/archives/' + id + '/restore');
      S.archives = S.archives.filter((x) => x.id !== id); S.tasks.push(task);
      render(); toast(t('toast.unarchived'));
    } catch (e) { fail(e); }
  }

  // ------------------------------------------------------------------ structure générale
  const NAV = [
    { id: 'tasks', icon: 'list', key: 'nav.tasks' },
    { id: 'kanban', icon: 'kanban', key: 'nav.kanban' },
    { id: 'calendar', icon: 'calendar', key: 'nav.calendar' },
    { id: 'notes', icon: 'note', key: 'nav.notes' },
    { id: 'kbase', icon: 'book', key: 'nav.kbase' },
    { id: 'files', icon: 'folders', key: 'nav.files' },
    { id: 'reports', icon: 'chart', key: 'nav.reports' },
    { id: 'archives', icon: 'archive', key: 'nav.archives' },
    { id: 'map', icon: 'graph', key: 'nav.map' },
  ];

  function renderShell() {
    const app = $('#app');
    app.innerHTML =
      '<header class="topbar">' +
        '<a class="app-logo" href="' + SITE_URL + '" target="_blank" rel="noopener" title="' + esc(t('about.siteTitle')) + '">' + sealSVG(38) + '</a>' +
        '<button class="btn-new" id="btn-new" title="' + esc(t('task.new')) + ' (N)">' + I('plus') + '</button>' +
        '<div class="app-title" id="app-title"></div>' +
        '<nav class="nav" id="nav"><span class="pill"></span>' +
          NAV.map((n, i) => '<button data-view="' + n.id + '" title="' + esc(t(n.key)) + ' (' + (i + 1) + ')">' + I(n.icon) + '<span class="lbl">' + esc(t(n.key)) + '</span>' + (n.id === 'archives' ? '<span class="badge" id="arch-n"></span>' : '') + '</button>').join('') +
        '</nav>' +
        '<div class="spacer"></div>' +
        '<button class="broken-btn" id="btn-broken" hidden>' + I('alert') + '<span></span></button>' +
        '<button class="pal-btn" id="btn-pal" title="' + esc(t('pal.tip')) + '">' + I('search') + '<span>' + esc(t('pal.short')) + '</span><kbd>Ctrl K</kbd></button>' +
        (S.testdataEnabled ? '<button class="testdata-btn" id="btn-testdata" title="' + esc(t('test.tip')) + '">' + esc(t('test.button')) + '</button>' : '') +
        '<button class="icon-btn" id="btn-settings" data-view="settings" title="' + esc(t('nav.settings')) + '">' + I('settings') + '</button>' +
      '</header>' +
      '<main class="view" id="view"></main>';
    $('#btn-new').onclick = () => openEditor(null);
    $('#btn-pal').onclick = () => window.TD.openPalette && window.TD.openPalette();
    $('#btn-broken').onclick = () => window.TD.showBroken();
    $$('[data-view]', app).forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  }

  function updateShell() {
    $('#app-title').textContent = S.config.appTitle || 'Harmos';
    document.title = (S.config.appTitle || 'Harmos');
    const bb = $('#btn-broken'), nb = (S.brokenLinks || []).length;
    bb.hidden = !nb;
    $('span', bb).textContent = nb;
    bb.title = t('broken.title', { n: nb });
    $('#arch-n').textContent = S.archives.length || '';
    $('#arch-n').style.display = S.archives.length ? '' : 'none';
    $$('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === S.view));
    $('#btn-settings').classList.toggle('active', S.view === 'settings');
    movePill();
  }
  function movePill() {
    const pill = $('#nav .pill'), active = $('#nav button.active');
    if (!pill) return;
    if (!active) { pill.style.opacity = '0'; return; }
    pill.style.opacity = '1';
    pill.style.left = active.offsetLeft + 'px';
    pill.style.width = active.offsetWidth + 'px';
  }

  async function setView(v) {
    if (S.view === v) return;
    if (window.TD.flushSaves) await window.TD.flushSaves();
    S.view = v;
    render(true);
  }

  function render(animate) {
    if (!S.config.setupDone) return renderSetup();
    if (!$('#nav')) renderShell();
    updateShell();
    const view = $('#view');
    const scroll = animate ? 0 : view.scrollTop;
    if (animate) { view.style.animation = 'none'; void view.offsetWidth; view.style.animation = ''; }
    view.classList.toggle('static', !animate);
    if (S.view === 'tasks') renderTasks(view);
    else if (S.view === 'kanban') renderKanban(view);
    else if (S.view === 'archives') renderArchives(view);
    else if (window.TD.views[S.view]) window.TD.views[S.view](view);
    else renderSettings(view);
    view.scrollTop = scroll;
  }

  // ------------------------------------------------------------------ vue Tâches
  function sortedFilteredTasks() {
    const f = S.filters;
    if (!f.cfgApplied) { f.sort = S.config.listSort || f.sort; f.dir = S.config.listDir || f.dir; f.cfgApplied = true; }
    const q = f.q.trim().toLowerCase();
    let list = S.tasks.filter((task) => {
      if (S.config.showClosed === false && task.closedAt) return false;
      if (f.pipeline && task.pipeline !== f.pipeline) return false;
      if (f.pipeline && f.stage && task.stage !== f.stage) return false;
      if (f.difficulty !== '' && String(task.difficulty || 0) !== f.difficulty) return false;
      if (q) {
        const hay = [task.id, task.title, task.short, task.long, task.reference && task.reference.text].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const stageIndex = (task) => {
      const p = pipelineById(task.pipeline);
      return S.pipelines.indexOf(p) * 100 + p.stages.findIndex((s) => s.id === task.stage);
    };
    const key = {
      updated: (x) => x.updated, created: (x) => x.created,
      title: (x) => x.title.toLowerCase(), difficulty: (x) => x.difficulty || 0,
      time: spentSeconds, stage: stageIndex,
      // sans échéance : toujours en fin de liste, quel que soit le sens
      due: (x) => (x.due ? x.due : f.dir === 'asc' ? '9999-99-99' : '0000-00-00'),
    }[f.sort] || ((x) => x.updated);
    list.sort((a, b) => {
      const ka = key(a), kb = key(b);
      const c = typeof ka === 'string' ? ka.localeCompare(kb, S.langCode) : ka - kb;
      return f.dir === 'asc' ? c : -c;
    });
    return list;
  }

  function renderTasks(view) {
    const f = S.filters;
    // à l'ouverture : le pipeline par défaut (« Tous les pipelines » reste disponible dans la liste)
    if (f.pipeline == null || (f.pipeline && !S.pipelines.some((p) => p.id === f.pipeline))) { f.pipeline = S.config.defaultPipeline || ''; f.stage = ''; }
    const pipeOpts = S.pipelines.map((p) => '<option value="' + esc(p.id) + '"' + (f.pipeline === p.id ? ' selected' : '') + '>' + esc(pipelineName(p)) + (p.id === S.config.defaultPipeline ? ' · ' + esc(t('pipelines.default')) : '') + '</option>').join('');
    const curPipe = f.pipeline ? pipelineById(f.pipeline) : null;
    const stageOpts = curPipe ? curPipe.stages.map((s) => '<option value="' + esc(s.id) + '"' + (f.stage === s.id ? ' selected' : '') + '>' + esc(stageName(s)) + '</option>').join('') : '';
    const sorts = ['updated', 'created', 'due', 'title', 'difficulty', 'time', 'stage'];

    view.innerHTML =
      '<div class="page">' +
        '<div class="toolbar">' +
          '<div class="search">' + I('search') + '<input class="input" id="f-q" type="search" placeholder="' + esc(t('list.search')) + '" value="' + esc(f.q) + '"></div>' +
          '<select class="select" id="f-pipe"><option value="">' + esc(t('list.allPipelines')) + '</option>' + pipeOpts + '</select>' +
          (curPipe ? '<select class="select" id="f-stage"><option value="">' + esc(t('list.allStages')) + '</option>' + stageOpts + '</select>' : '') +
          '<select class="select" id="f-dif"><option value="">' + esc(t('list.anyDifficulty')) + '</option>' +
            [0, 1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (f.difficulty === String(n) ? ' selected' : '') + '>' + (n ? '★'.repeat(n) : esc(t('difficulty.none'))) + '</option>').join('') +
          '</select>' +
          '<select class="select" id="f-sort" title="' + esc(t('list.sortBy')) + '">' + sorts.map((s) => '<option value="' + s + '"' + (f.sort === s ? ' selected' : '') + '>' + esc(t('sort.' + s)) + '</option>').join('') + '</select>' +
          '<button class="icon-btn" id="f-dir" title="' + esc(t(f.dir === 'asc' ? 'list.ascending' : 'list.descending')) + '">' + I(f.dir === 'asc' ? 'sortAsc' : 'sortDesc') + '</button>' +
        '</div>' +
        '<div id="list"></div>' +
      '</div>';

    const q = $('#f-q');
    q.oninput = () => { f.q = q.value; renderTaskList(); };
    $('#f-pipe').onchange = (e) => { f.pipeline = e.target.value; f.stage = ''; render(); };
    if ($('#f-stage')) $('#f-stage').onchange = (e) => { f.stage = e.target.value; renderTaskList(); };
    $('#f-dif').onchange = (e) => { f.difficulty = e.target.value; renderTaskList(); };
    $('#f-sort').onchange = (e) => { f.sort = e.target.value; renderTaskList(); };
    $('#f-dir').onclick = () => { f.dir = f.dir === 'asc' ? 'desc' : 'asc'; render(); };
    renderTaskList();
  }

  function countersHTML(task, hideZero) {
    if (!window.TD.taskLinks) return '';
    const L = window.TD.taskLinks(task);
    const c = (icon, n, key, kind) => (hideZero && !n ? '' : '<button type="button" class="counter' + (n ? '' : ' zero') + '" data-act="links" data-kind="' + kind + '" data-id="' + esc(task.id) + '" title="' + esc(t(key) + ' : ' + n + ' — ' + t('pop.open')) + '">' + I(icon) + n + '</button>');
    const h = c('note', L.notes.length, 'links.notes', 'note') + c('book', L.articles.length, 'links.articles', 'article') + c('paperclip', L.files.length, 'links.files', 'file');
    return h ? '<span class="counters">' + h + '</span>' : '';
  }

  const expBtn = (id, cls, label) => (window.TD.exportBtn ? window.TD.exportBtn(id, cls, label) : '');
  function taskRowHTML(task, i, archived) {
    const st = stageOf(task);
    const actions = archived
      ? '<button class="icon-btn sm" data-act="restore" data-id="' + esc(task.id) + '" title="' + esc(t('action.unarchive')) + '">' + I('restore') + '</button>' +
        '<button class="icon-btn sm" data-act="copy" data-id="' + esc(task.id) + '" title="' + esc(t('action.copy')) + '">' + I('copy') + '</button>' +
        expBtn(task.id) +
        '<button class="icon-btn sm danger" data-act="delete-arch" data-id="' + esc(task.id) + '" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>'
      : timerCtl(task) +
        '<button class="icon-btn sm" data-act="copy" data-id="' + esc(task.id) + '" title="' + esc(t('action.copy')) + '">' + I('copy') + '</button>' +
        expBtn(task.id) +
        '<button class="icon-btn sm" data-act="duplicate" data-id="' + esc(task.id) + '" title="' + esc(t('action.duplicate')) + '">' + I('duplicate') + '</button>' +
        '<button class="icon-btn sm" data-act="archive" data-id="' + esc(task.id) + '" title="' + esc(t('action.archive')) + '">' + I('archive') + '</button>' +
        '<button class="icon-btn sm danger" data-act="delete" data-id="' + esc(task.id) + '" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>';
    return '<div class="task-row" data-id="' + esc(task.id) + '"' + (archived ? ' data-archived="1"' : '') + ' style="animation-delay:' + Math.min(i, 14) * 22 + 'ms">' +
      '<div class="stage-bar" style="background:' + esc(st.color) + '"></div>' +
      '<div class="task-main">' +
        '<div class="task-head"><span class="task-title">' + esc(task.title) + '</span><span class="task-id">' + esc(task.id) + '</span>' +
          '<span class="task-date" title="' + esc(t('task.created') + ' ' + fmtDate(task.created)) + '">' + I('calendar') + esc(fmtDate(task.created)) + '</span></div>' +
        '<div class="task-short">' + esc(task.short) + '</div>' +
        '<div class="task-meta">' + (task.difficulty ? difficultyHTML(task.difficulty) : '') + stageChip(task) + closedChip(task) + dueChip(task) + refChip(task) + countersHTML(task) +
          (archived ? '<span class="chip">' + I('archive') + esc(t('archives.archivedOn', { date: fmtDate(task.archivedAt) })) + '</span>' : timeChip(task)) +
        '</div>' +
      '</div>' +
      '<div class="task-actions">' + actions + '</div>' +
    '</div>';
  }

  function renderTaskList() {
    const box = $('#list');
    if (!box) return;
    if (!S.tasks.length) {
      box.innerHTML = '<div class="empty"><div class="big">' + I('list') + '</div><h3>' + esc(t('list.empty')) + '</h3><p>' + esc(t('list.emptyHint')) + '</p>' +
        '<button class="btn primary" data-act="new">' + I('plus') + esc(t('task.new')) + '</button></div>';
      return;
    }
    const list = sortedFilteredTasks();
    const hiddenClosed = S.config.showClosed === false ? S.tasks.filter((x) => x.closedAt).length : 0;
    box.innerHTML = '<div class="count">' + esc(t('list.count', { n: list.length, total: S.tasks.length })) +
        (hiddenClosed ? ' · <span class="hint">' + esc(t('list.closedHidden', { n: hiddenClosed })) + '</span>' : '') + '</div>' +
      (list.length ? '<div class="task-list' + (S.config.compactRows ? ' compact' : '') + '">' + list.map((x, i) => taskRowHTML(x, i)).join('') + '</div>'
        : '<div class="empty"><div class="big">' + I('search') + '</div><h3>' + esc(t('list.noResults')) + '</h3></div>');
  }

  // ------------------------------------------------------------------ vue Archives
  function renderArchives(view) {
    const list = [...S.archives].sort((a, b) => (b.archivedAt || '').localeCompare(a.archivedAt || ''));
    view.innerHTML = '<div class="page">' +
      (list.length
        ? '<div class="count">' + esc(t('archives.count', { n: list.length })) + '</div><div class="task-list">' + list.map((x, i) => taskRowHTML(x, i, true)).join('') + '</div>'
        : '<div class="empty"><div class="big">' + I('archive') + '</div><h3>' + esc(t('archives.empty')) + '</h3><p>' + esc(t('archives.emptyHint')) + '</p></div>') +
      '</div>';
  }

  // ------------------------------------------------------------------ vue Kanban
  function renderKanban(view) {
    let pid = S.kanbanPipeline || S.config.defaultPipeline;
    if (!S.pipelines.some((p) => p.id === pid)) pid = S.config.defaultPipeline;
    S.kanbanPipeline = pid;
    const p = pipelineById(pid);
    const tasks = S.tasks.filter((x) => x.pipeline === p.id && (S.config.showClosed !== false || !x.closedAt)).sort((a, b) => (a.order || 0) - (b.order || 0));
    // Tâches présentes dans d'autres pipelines : on le signale, avec un clic pour y aller
    const others = S.pipelines.filter((x) => x.id !== p.id)
      .map((x) => ({ p: x, n: S.tasks.filter((y) => y.pipeline === x.id).length })).filter((o) => o.n);

    view.innerHTML =
      '<div class="kanban-wrap">' +
        '<div class="kanban-head"><span class="label">' + esc(t('kanban.pipeline')) + '</span>' +
          '<select class="select" id="k-pipe">' + S.pipelines.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === p.id ? ' selected' : '') + '>' + esc(pipelineName(x)) + (x.id === S.config.defaultPipeline ? ' · ' + esc(t('pipelines.default')) : '') + '</option>').join('') + '</select>' +
          (others.length ? '<div class="k-others' + (tasks.length ? '' : ' alert') + '">' + I(tasks.length ? 'kanban' : 'alert') + '<span>' + esc(t(tasks.length ? 'kanban.othersHint' : 'kanban.emptyHere')) + '</span>' +
            others.map((o) => '<button type="button" class="chip k-go" data-kpipe="' + esc(o.p.id) + '">' + esc(pipelineName(o.p)) + ' <b>' + o.n + '</b>' + I('arrowRight') + '</button>').join('') + '</div>' : '') +
        '</div>' +
        '<div class="board" id="board">' +
          p.stages.map((s, ci) => {
            const cards = tasks.filter((x) => (p.stages.some((st) => st.id === x.stage) ? x.stage : p.stages[0].id) === s.id);
            return '<section class="column' + (cards.length ? ' has-cards' : '') + '" data-stage="' + esc(s.id) + '" style="--col:' + esc(s.color) + ';animation-delay:' + ci * 50 + 'ms">' +
              '<div class="column-head"><span class="dot"></span><span class="name">' + esc(stageName(s)) + '</span><span class="n">' + cards.length + '</span></div>' +
              '<div class="column-body"><div class="column-empty">' + esc(t('kanban.emptyColumn')) + '</div>' +
                cards.map((x, i) => cardHTML(x, i)).join('') +
              '</div>' +
              '<button class="col-add" data-act="new-in" data-stage="' + esc(s.id) + '">' + I('plus') + esc(t('kanban.addHere')) + '</button>' +
            '</section>';
          }).join('') +
        '</div>' +
      '</div>';
    $('#k-pipe').onchange = (e) => { S.kanbanPipeline = e.target.value; render(true); };
    $$('[data-kpipe]', view).forEach((b) => (b.onclick = () => { S.kanbanPipeline = b.dataset.kpipe; render(true); }));
  }
  function cardHTML(task, i) {
    return '<article class="card' + (task.closedAt ? ' closed' : isFinalStage(task) ? ' to-close' : '') + '" data-id="' + esc(task.id) + '" style="animation-delay:' + (120 + Math.min(i, 10) * 35) + 'ms">' +
      timerCtl(task, 'c-ctl') +
      '<div class="c-title">' + esc(task.title) + '</div>' +
      '<div class="c-short">' + esc(task.short) + '</div>' +
      '<div class="c-foot">' + (task.difficulty ? difficultyHTML(task.difficulty) : '') + dueChip(task) + refChip(task) + timeChip(task) + countersHTML(task, true) +
        '<span class="spacer"></span><span class="c-id" title="' + esc(t('task.created') + ' ' + fmtDate(task.created)) + '">' + esc(task.id) + '</span></div>' +
    '</article>';
  }

  // Glisser-déposer du Kanban : fantôme qui suit le pointeur avec inertie,
  // inclinaison selon la vitesse, réorganisation animée (technique FLIP).
  const Drag = {
    active: false, pending: null, suppressClick: false,

    down(e) {
      const card = e.target.closest('.card');
      if (!card || e.button !== 0 || e.target.closest('button, a')) return;
      const r = card.getBoundingClientRect();
      this.pending = { card, id: card.dataset.id, sx: e.clientX, sy: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, r };
    },

    move(e) {
      if (!this.pending && !this.active) return;
      if (!this.active) {
        const p = this.pending;
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 5) return;
        this.start(p);
      }
      e.preventDefault();
      this.px = e.clientX; this.py = e.clientY;
    },

    start(p) {
      Object.assign(this, p);
      this.pending = null; this.active = true;
      const col = p.card.closest('.column');
      this.fromStage = col.dataset.stage;
      this.fromIndex = $$('.card', col).indexOf(p.card);
      const ghost = p.card.cloneNode(true);
      ghost.classList.add('drag-ghost');
      ghost.style.width = p.r.width + 'px';
      ghost.style.left = '0px'; ghost.style.top = '0px';
      ghost.style.setProperty('--col', getComputedStyle(col).getPropertyValue('--col'));
      // Placé tout de suite à l'endroit exact de la carte (sinon il apparaît une image en haut à gauche).
      ghost.style.transform = 'translate3d(' + p.r.left + 'px,' + p.r.top + 'px,0)';
      document.body.append(ghost);
      this.ghost = ghost;
      this.gx = p.r.left; this.gy = p.r.top; this.vx = 0; this.rot = 0; this.scale = 1;
      this.px = p.sx; this.py = p.sy;
      p.card.style.height = p.r.height + 'px';
      p.card.classList.add('placeholder');
      document.body.classList.add('dragging');
      this.raf = requestAnimationFrame(() => this.frame());
    },

    frame() {
      if (!this.active) return;
      const tx = this.px - this.offX, ty = this.py - this.offY;
      const nx = this.gx + (tx - this.gx) * 0.38, ny = this.gy + (ty - this.gy) * 0.38;
      this.vx = nx - this.gx;
      this.gx = nx; this.gy = ny;
      this.rot += (Math.max(-7, Math.min(7, this.vx * 0.55)) - this.rot) * 0.2;
      this.scale += (1.035 - this.scale) * 0.25;
      this.ghost.style.transform = 'translate3d(' + nx + 'px,' + ny + 'px,0) rotate(' + this.rot.toFixed(2) + 'deg) scale(' + this.scale.toFixed(3) + ')';
      this.place();
      this.autoscroll();
      this.raf = requestAnimationFrame(() => this.frame());
    },

    place() {
      const under = document.elementFromPoint(this.px, this.py);
      const col = under && under.closest('.column');
      $$('.column').forEach((c) => c.classList.toggle('drop-target', c === col && col.dataset.stage !== this.fromStage));
      if (!col) return;
      const body = $('.column-body', col);
      const cards = $$('.card:not(.placeholder)', body);
      let before = null;
      for (const c of cards) {
        const r = c.getBoundingClientRect();
        if (this.py < r.top + r.height / 2) { before = c; break; }
      }
      const ph = this.card;
      if (ph.parentNode === body && (before ? ph.nextElementSibling === before : !ph.nextElementSibling)) return;
      const affected = $$('.card:not(.placeholder)', $('#board'));
      flip(affected.concat(ph), () => {
        const oldCol = ph.closest('.column');
        if (before) body.insertBefore(ph, before); else body.append(ph);
        [oldCol, col].forEach((c) => c.classList.toggle('has-cards', !!$('.card', c)));
      });
      this.ghost.style.setProperty('--col', getComputedStyle(col).getPropertyValue('--col'));
    },

    autoscroll() {
      const board = $('#board');
      if (!board) return;
      const br = board.getBoundingClientRect(), edge = 70;
      if (this.px < br.left + edge) board.scrollLeft -= Math.ceil((br.left + edge - this.px) / 5);
      else if (this.px > br.right - edge) board.scrollLeft += Math.ceil((this.px - (br.right - edge)) / 5);
      const under = document.elementFromPoint(this.px, this.py);
      const body = under && under.closest('.column') && $('.column-body', under.closest('.column'));
      if (body) {
        const r = body.getBoundingClientRect();
        if (this.py < r.top + 40) body.scrollTop -= 8;
        else if (this.py > r.bottom - 40) body.scrollTop += 8;
      }
    },

    async up() {
      if (this.pending) { this.pending = null; return; }
      if (!this.active) return;
      this.active = false;
      cancelAnimationFrame(this.raf);
      this.suppressClick = true;
      setTimeout(() => (this.suppressClick = false), 50);
      document.body.classList.remove('dragging');
      $$('.column').forEach((c) => c.classList.remove('drop-target'));

      const ph = this.card, ghost = this.ghost;
      const target = ph.getBoundingClientRect();
      ghost.style.transition = 'transform .26s cubic-bezier(.2,.8,.2,1), box-shadow .26s';
      ghost.style.transform = 'translate3d(' + target.left + 'px,' + target.top + 'px,0) rotate(0deg) scale(1)';
      ghost.style.boxShadow = '0 1px 2px rgba(0,0,0,.1)';
      await sleep(270);
      ghost.remove();
      ph.classList.remove('placeholder');
      ph.style.height = '';
      ph.style.animation = 'none';

      const col = ph.closest('.column');
      const stage = col.dataset.stage;
      const order = $$('.card', col).map((c) => c.dataset.id);
      const index = order.indexOf(this.id);
      if (stage === this.fromStage && index === this.fromIndex) return;

      // Mise à jour locale immédiate, puis enregistrement.
      const task = S.tasks.find((x) => x.id === this.id);
      if (task) task.stage = stage;
      order.forEach((id, i) => { const x = S.tasks.find((y) => y.id === id); if (x) x.order = Date.now() + i; });
      $$('.column').forEach((c) => {
        const n = $('.n', c), count = $$('.card', c).length;
        if (n.textContent !== String(count)) { n.textContent = count; n.classList.add('bump'); setTimeout(() => n.classList.remove('bump'), 260); }
      });
      try {
        const saved = await api('POST', '/api/tasks/' + this.id + '/move', { pipeline: S.kanbanPipeline, stage, order });
        upsertTask(saved);
      } catch (e) { fail(e); refresh(); }
    },
  };

  function flip(elements, mutate) {
    const first = new Map(elements.map((el) => [el, el.getBoundingClientRect()]));
    mutate();
    for (const el of elements) {
      const f = first.get(el);
      el.style.transition = 'none';
      el.style.transform = '';
      const l = el.getBoundingClientRect();
      const dx = f.left - l.left, dy = f.top - l.top;
      if (!dx && !dy) continue;
      el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      void el.offsetWidth;
      el.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)';
      el.style.transform = '';
    }
  }

  // ------------------------------------------------------------------ éditeur de tâche
  let editorOpen = null;

  function openEditor(id, preset = {}) {
    if (editorOpen) return;
    const task = id ? S.tasks.find((x) => x.id === id) : null;
    const data = task ? JSON.parse(JSON.stringify(task)) : {
      title: '', short: '', long: '', difficulty: 0, reference: { text: '', url: '' },
      pipeline: preset.pipeline || S.config.defaultPipeline, stage: preset.stage || '',
      due: preset.due || (cfgN('defDueDays', 0) > 0 ? isoDay(new Date(Date.now() + cfgN('defDueDays', 0) * 86400000)) : ''),
      estimate: cfgN('defEstimateMin', 0) * 60,
    };
    if (!task) { data.difficulty = cfgN('defDifficulty', 0); data.long = S.config.longTemplate || ''; }
    let dirty = false;

    const root = $('#overlay-root');
    const bd = document.createElement('div'); bd.className = 'backdrop';
    const dr = document.createElement('aside'); dr.className = 'drawer'; dr.setAttribute('role', 'dialog');
    root.append(bd, dr);

    const pipeOptions = () => S.pipelines.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === data.pipeline ? ' selected' : '') + '>' + esc(pipelineName(p)) + '</option>').join('');
    const stageOptions = () => {
      const p = pipelineById(data.pipeline);
      if (!p.stages.some((s) => s.id === data.stage)) data.stage = p.stages[0].id;
      return p.stages.map((s) => '<option value="' + esc(s.id) + '"' + (s.id === data.stage ? ' selected' : '') + '>' + esc(stageName(s)) + '</option>').join('');
    };
    const picker = () => {
      const icon = S.config.difficultyIcon || 'star';
      let h = '';
      for (let i = 1; i <= 5; i++) h += '<button type="button" data-lvl="' + i + '" title="' + i + '/5">' + window.difficultyIcon(icon, i <= data.difficulty) + '</button>';
      return h;
    };

    dr.innerHTML =
      '<div class="drawer-head"><h2>' + esc(task ? t('task.edit') : t('task.new')) + '</h2>' + (task ? '<span class="task-id">' + esc(task.id) + '</span>' : '') +
        '<button class="icon-btn" data-x="close" title="' + esc(t('action.close')) + ' (Esc)">' + I('close') + '</button></div>' +
      '<form class="drawer-body" id="ed-form" novalidate>' +
        (task ? '<div class="info-line"><span>' + esc(t('task.created')) + ' : ' + esc(fmtDate(task.created)) + '</span><span>' + esc(t('task.updated')) + ' : ' + esc(fmtDate(task.updated)) + '</span>' +
          '<span title="' + esc(t('task.lastActivityHint')) + '">' + esc(t('task.lastActivity')) + ' : <b>' + esc(fmtDate(new Date(lastActivity(task)).toISOString())) + '</b></span><span>' + esc(t('task.timeSpent')) + ' : <b data-timer="' + esc(task.id) + '">' + fmtDuration(spentSeconds(task)) + '</b></span>' +
          (task.closedAt ? '<span class="closed-info">' + I('check') + esc(t('task.closedOn', { date: fmtDate(task.closedAt) })) + '</span>' : '') + '</div>' : '') +
        (task ? dueBanner(task) : '') +
        '<div class="field"><label for="ed-title">' + esc(t('task.title')) + '<span class="req">*</span></label><input class="input" id="ed-title" maxlength="200" value="' + esc(data.title) + '" autocomplete="off"><div class="error-text" data-err="title"></div></div>' +
        '<div class="field"><label for="ed-short">' + esc(t('task.short')) + '<span class="req">*</span></label><input class="input" id="ed-short" maxlength="300" value="' + esc(data.short) + '" autocomplete="off"><div class="error-text" data-err="short"></div></div>' +
        '<div class="field"><span class="label">' + esc(t('task.long')) + '</span><div id="ed-long-host"></div></div>' +
        '<div class="field"><span class="label">' + esc(t('task.difficulty')) + '</span><div style="display:flex;align-items:center;gap:12px"><span class="difficulty lg picker" id="ed-dif">' + picker() + '</span><span class="hint" id="ed-dif-lbl"></span></div></div>' +
        '<div class="row"><div class="field"><label for="ed-ref">' + esc(t('task.referenceText')) + reqStar('reference') + '</label><input class="input" id="ed-ref" maxlength="200" value="' + esc(data.reference.text) + '" placeholder="JIRA-1234"><div class="error-text" data-err="ref"></div></div>' +
        '<div class="field"><label for="ed-url">' + esc(t('task.referenceUrl')) + '</label><input class="input" id="ed-url" value="' + esc(data.reference.url) + '" placeholder="https://…"></div></div>' +
        '<div class="row"><div class="field"><label for="ed-due">' + esc(t('task.due')) + reqStar('due') + '</label><input class="input" type="date" id="ed-due" value="' + esc(data.due || '') + '"><div class="error-text" data-err="due"></div><div class="due-hint" id="ed-due-hint"></div></div>' +
        '<div class="field"><label for="ed-est">' + esc(t('task.estimate')) + reqStar('estimate') + '</label><input class="input" id="ed-est" maxlength="20" autocomplete="off" value="' + esc(fmtEst(data.estimate)) + '" placeholder="' + esc(t('task.estimatePh')) + '">' +
          '<div class="error-text" data-err="est"></div><div class="est-hint" id="ed-est-hint"></div></div></div>' +
        '<div class="row"><div class="field"><label for="ed-pipe">' + esc(t('task.pipeline')) + '</label><select class="select" id="ed-pipe">' + pipeOptions() + '</select></div>' +
        '<div class="field"><label for="ed-stage">' + esc(t('task.stage')) + '</label><select class="select" id="ed-stage">' + stageOptions() + '</select></div></div>' +
        '<div class="field ed-links"><span class="label">' + esc(t('links.title')) + '</span>' + (task ? '<div id="ed-links" class="doc-links"></div>' : '<span class="hint">' + esc(t('links.afterCreate')) + '</span>') + '</div>' +
        (task ? '<div class="field ed-history"><span class="label">' + esc(t('history.title')) + '</span>' + historyHTML(task) + '</div>' +
          '<div class="field ed-work"><span class="label">' + esc(t('work.title')) + '</span>' + workLogHTML(task) + '</div>' : '') +
      '</form>' +
      '<div class="drawer-foot">' +
        (task
          ? '<button class="icon-btn danger" data-x="delete" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>' +
            '<button class="icon-btn" data-x="archive" title="' + esc(t('action.archive')) + '">' + I('archive') + '</button>' +
            '<button class="icon-btn" data-x="duplicate" title="' + esc(t('action.duplicate')) + '">' + I('duplicate') + '</button>' +
            '<button class="icon-btn" data-x="copy" title="' + esc(t('action.copy')) + '">' + I('copy') + '</button>' +
            expBtn(task.id, 'icon-btn') +
            (task.closedAt ? '<button class="btn sm" data-x="reopen" title="' + esc(t('reopen.hint')) + '">' + I('restore') + esc(t('reopen.ok')) + '</button>'
              : isFinalStage(task) ? '<button class="btn sm close-act" data-x="closetask" title="' + esc(t('action.closeTask')) + '"><i class="sq"></i>' + esc(t('close.ok')) + '</button>' : '')
          : '') +
        '<span class="spacer"></span>' +
        '<button class="btn ghost" data-x="close">' + esc(t('action.cancel')) + '</button>' +
        '<button class="btn primary" data-x="save">' + I('check') + esc(task ? t('action.save') : t('action.create')) + '</button>' +
      '</div>';

    const form = $('#ed-form', dr);
    const longEd = window.TD.mdEditor($('#ed-long-host', dr), {
      value: data.long, minHeight: 150, preview: !!task,
      onFileLinked: (paths) => { if (task && window.TD.taskFileLinked) window.TD.taskFileLinked(paths); },
    });
    if (task) window.TD.renderTaskLinks($('#ed-links', dr), task);
    const difBox = $('#ed-dif', dr), difLbl = $('#ed-dif-lbl', dr);
    const showDif = () => { difLbl.textContent = data.difficulty ? data.difficulty + '/5' : t('difficulty.none'); };
    showDif();
    difBox.onclick = (e) => {
      const b = e.target.closest('[data-lvl]'); if (!b) return;
      const lvl = +b.dataset.lvl;
      data.difficulty = data.difficulty === lvl ? 0 : lvl;
      difBox.innerHTML = picker(); showDif(); dirty = true;
    };
    difBox.onmouseover = (e) => {
      const b = e.target.closest('[data-lvl]'); if (!b) return;
      difBox.classList.add('preview');
      $$('.dif-ic', difBox).forEach((ic, i) => ic.classList.toggle('hl', i < +b.dataset.lvl));
    };
    difBox.onmouseleave = () => difBox.classList.remove('preview');

    // Estimation : avancement (temps passé / estimé) et calibrage d'après l'historique
    const A = window.TD.analytics, cal = A ? A.calibration() : null;
    const estHint = () => {
      const box = $('#ed-est-hint', dr); if (!box) return;
      const v = parseDuration($('#ed-est', dr).value), est = Number.isNaN(v) ? 0 : v;
      const stars = '★'.repeat(data.difficulty || 0);
      let h = '';
      if (task && est) {
        const spent = spentSeconds(task), pct = Math.round((spent / est) * 100);
        h += '<div class="est-bar' + (pct > 100 ? ' over' : '') + '"><i style="width:' + Math.min(100, pct) + '%"></i></div>' +
          '<div>' + esc(t('est.progress', { spent: fmtEst(spent) || '0 min', est: fmtEst(est), pct })) + (pct > 100 ? ' · <b>' + esc(t('est.over', { pct: pct - 100 })) + '</b>' : '') + '</div>';
      }
      if (cal && est) {
        const c = A.correction({ difficulty: data.difficulty, short: $('#ed-short', dr).value }, cal);
        if (c && Math.abs(c.factor - 1) >= 0.1) {
          const sugg = Math.max(900, Math.round((est * c.factor) / 900) * 900);
          const cmp = t(c.factor > 1 ? 'est.more' : 'est.less', { pct: Math.round(Math.abs(c.factor - 1) * 100) });
          h += '<div>' + esc(t('est.basis_' + c.basis, { d: stars, th: c.theme || '', n: c.n, cmp })) +
            (sugg !== est ? ' <span class="sugg" data-sugg="' + sugg + '">' + esc(t('est.suggest', { d: fmtEst(sugg) })) + '</span>' : '') + '</div>';
        }
      } else if (cal && data.difficulty) {
        const m = cal.medianByDiff.get(data.difficulty);
        if (m) {
          const sec = Math.max(900, Math.round(m.sec / 900) * 900);
          h += '<div>' + esc(t('est.median', { d: stars, dur: fmtEst(sec), n: m.n })) + ' <span class="sugg" data-sugg="' + sec + '">' + esc(t('est.use')) + '</span></div>';
        }
      }
      box.innerHTML = h;
    };
    // nouvelle tâche : estimation pré-remplie avec la durée habituelle pour sa difficulté (si activé)
    let autoEst = !task && S.config.estAutoFill && !data.estimate;
    const autoFill = () => {
      if (!autoEst || !cal) return;
      const m = cal.medianByDiff.get(data.difficulty);
      const inp = $('#ed-est', dr);
      if (m && (!inp.value || inp.dataset.auto === '1')) { inp.value = fmtEst(Math.max(900, Math.round(m.sec / 900) * 900)); inp.dataset.auto = '1'; }
    };
    autoFill();
    difBox.addEventListener('click', () => { autoFill(); estHint(); });
    $('#ed-est', dr).addEventListener('input', () => { $('#ed-est', dr).dataset.auto = ''; autoEst = false; });
    estHint();
    // Échéance : état en direct sous le champ (retard, aujourd'hui, dans N jours, terminée à temps ou non)
    const dueHint = () => {
      const v = $('#ed-due', dr).value, box = $('#ed-due-hint', dr);
      $('#ed-due', dr).classList.remove('due-over', 'due-today');
      if (!v) { box.innerHTML = ''; return; }
      const today = new Date(); today.setHours(0, 0, 0, 0);
      if (task && task.closedAt) {
        const late = Math.round((new Date(task.closedAt).setHours(0, 0, 0, 0) - dayOf(v)) / 86400000);
        box.className = 'due-hint ' + (late > 0 ? 'over' : 'ok');
        box.innerHTML = I(late > 0 ? 'alert' : 'check') + esc(late > 0 ? t(late === 1 ? 'due.doneLate1' : 'due.doneLate', { n: late }) : t('due.doneOnTime'));
        return;
      }
      const n = Math.round((dayOf(v) - today) / 86400000), grace = cfgN('lateGrace', 0);
      const cls = n < -grace ? 'over' : n < 0 ? 'today' : n === 0 ? 'today' : n <= cfgN('soonDays', 3) ? 'soon' : 'later';
      let txt = n < -grace ? t(n === -1 ? 'due.lateDays1' : 'due.lateDays', { n: -n }) : n < 0 ? t('due.passed', { n: -n }) : n === 0 ? t('due.today') : n === 1 ? t('due.tomorrow') : t('due.inDays', { n });
      if (!isWorkDay(dayOf(v))) txt += ' · ' + t('due.offDay');
      box.className = 'due-hint ' + cls;
      box.innerHTML = I(n < -grace ? 'alert' : 'calendar') + esc(txt);
      if (n < -grace) $('#ed-due', dr).classList.add('due-over');
      else if (n === 0) $('#ed-due', dr).classList.add('due-today');
    };
    dueHint();
    $('#ed-due', dr).addEventListener('input', dueHint);
    $('#ed-due', dr).addEventListener('change', dueHint);
    $('#ed-est', dr).addEventListener('input', estHint);
    $('#ed-short', dr).addEventListener('input', estHint);
    difBox.addEventListener('click', estHint);
    $('#ed-est-hint', dr).onclick = (e) => {
      const s = e.target.closest('[data-sugg]'); if (!s) return;
      $('#ed-est', dr).value = fmtEst(+s.dataset.sugg);
      $('#ed-est', dr).classList.remove('invalid'); $('[data-err="est"]', dr).textContent = '';
      dirty = true; estHint();
    };

    $('#ed-pipe', dr).onchange = (e) => { data.pipeline = e.target.value; data.stage = ''; $('#ed-stage', dr).innerHTML = stageOptions(); dirty = true; };
    $('#ed-stage', dr).onchange = (e) => { data.stage = e.target.value; dirty = true; };
    form.addEventListener('input', (e) => {
      dirty = true;
      if (e.target.classList.contains('invalid') && e.target.value.trim()) {
        e.target.classList.remove('invalid');
        const err = $('[data-err="' + e.target.id.replace('ed-', '') + '"]', dr);
        if (err) err.textContent = '';
      }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); save(); });

    const collect = () => {
      data.title = $('#ed-title', dr).value.trim();
      data.short = $('#ed-short', dr).value.trim();
      data.long = longEd.value;
      data.reference = { text: $('#ed-ref', dr).value.trim(), url: $('#ed-url', dr).value.trim() };
      data.due = $('#ed-due', dr).value || '';
      const est = parseDuration($('#ed-est', dr).value);
      data.estimate = Number.isNaN(est) ? data.estimate : est;
      return { title: data.title, short: data.short, long: data.long, difficulty: data.difficulty, reference: data.reference, pipeline: data.pipeline, stage: data.stage, due: data.due, estimate: data.estimate };
    };
    const validate = () => {
      let ok = true;
      for (const [k, key] of [['title', 'task.titleRequired'], ['short', 'task.shortRequired']]) {
        const input = $('#ed-' + k, dr), err = $('[data-err="' + k + '"]', dr);
        const bad = !input.value.trim();
        input.classList.toggle('invalid', bad);
        err.textContent = bad ? t(key) : '';
        if (bad && ok) { input.focus(); ok = false; }
      }
      const estIn = $('#ed-est', dr), estVal = parseDuration(estIn.value), req = String(S.config.reqFields || '').split(',');
      const estBad = Number.isNaN(estVal), estMissing = !estBad && req.includes('estimate') && !estVal;
      estIn.classList.toggle('invalid', estBad || estMissing);
      $('[data-err="est"]', dr).textContent = estBad ? t('task.estimateBad') : estMissing ? t('task.required') : '';
      if ((estBad || estMissing) && ok) { estIn.focus(); ok = false; }
      const dueIn = $('#ed-due', dr), dueMissing = req.includes('due') && !dueIn.value;
      dueIn.classList.toggle('invalid', dueMissing);
      $('[data-err="due"]', dr).textContent = dueMissing ? t('task.required') : '';
      if (dueMissing && ok) { dueIn.focus(); ok = false; }
      const refIn = $('#ed-ref', dr), refMissing = req.includes('reference') && !refIn.value.trim();
      refIn.classList.toggle('invalid', refMissing);
      $('[data-err="ref"]', dr).textContent = refMissing ? t('task.required') : '';
      if (refMissing && ok) { refIn.focus(); ok = false; }
      return ok;
    };

    async function save() {
      if (!validate()) return;
      const body = collect();
      try {
        const saved = task ? await api('PUT', '/api/tasks/' + task.id, body) : await api('POST', '/api/tasks', body);
        upsertTask(saved);
        dirty = false;
        close(true);
        render();
        toast(task ? t('toast.saved') : t('toast.created'));
      } catch (e) { fail(e); }
    }

    async function close(force) {
      if (!force && dirty) {
        const ok = await confirmDialog({ title: t('confirm.discard'), ok: t('action.discard'), danger: true });
        if (!ok) return false;
      }
      window.TD.taskFileLinked = null;
      document.removeEventListener('keydown', onKey);
      bd.classList.add('out'); dr.classList.add('out');
      setTimeout(() => { bd.remove(); dr.remove(); }, 210);
      editorOpen = null;
      return true;
    }

    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    };
    document.addEventListener('keydown', onKey);
    bd.onclick = () => close();

    $('.drawer-foot', dr).onclick = $('.drawer-head', dr).onclick = async (e) => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      const x = b.dataset.x;
      if (x === 'close') close();
      else if (x === 'save') save();
      else if (x === 'copy') copyText(taskText(Object.assign({}, task, collect())));
      else if (x === 'duplicate') { const c = await actDuplicate(task.id); if (c) { await close(true); openEditor(c.id); } }
      else if (x === 'archive') { if (await actArchive(task.id)) close(true); }
      else if (x === 'delete') { if (await actDelete(task.id)) close(true); }
      else if (x === 'closetask' || x === 'reopen') {
        if (dirty) return toast(t('close.saveFirst'), 'error');
        if (await (x === 'closetask' ? actClose(task.id) : actReopen(task.id))) { await close(true); openEditor(task.id); }
      }
    };

    editorOpen = { close };
    setTimeout(() => $('#ed-title', dr).focus(), 60);
  }

  // Lecture seule pour une tâche archivée.
  function openViewer(id) {
    const task = S.archives.find((x) => x.id === id);
    if (!task || editorOpen) return;
    const root = $('#overlay-root');
    const bd = document.createElement('div'); bd.className = 'backdrop';
    const dr = document.createElement('aside'); dr.className = 'drawer';
    root.append(bd, dr);
    const ref = refChip(task);
    dr.innerHTML =
      '<div class="drawer-head"><h2>' + esc(task.title) + '</h2><span class="task-id">' + esc(task.id) + '</span><button class="icon-btn" data-x="close">' + I('close') + '</button></div>' +
      '<div class="drawer-body">' +
        '<div class="info-line"><span>' + esc(t('archives.archivedOn', { date: fmtDate(task.archivedAt) })) + '</span>' +
          (task.closedAt ? '<span class="closed-info">' + I('check') + esc(t('task.closedOn', { date: fmtDate(task.closedAt) })) + '</span>' : '') + '<span>' + esc(t('task.timeSpent')) + ' : ' + fmtDuration(spentSeconds(task)) + '</span></div>' +
        '<div class="field"><span class="label">' + esc(t('task.short')) + '</span><div>' + esc(task.short) + '</div></div>' +
        (task.long ? '<div class="field"><span class="label">' + esc(t('task.long')) + '</span><div class="md">' + window.TD.md(task.long) + '</div></div>' : '') +
        '<div class="task-meta">' + (task.difficulty ? difficultyHTML(task.difficulty) : '') + stageChip(task) + ref + '</div>' +
        '<div class="field ed-history" style="margin-top:22px"><span class="label">' + esc(t('history.title')) + '</span>' + historyHTML(task) + '</div>' +
        '<div class="field ed-work"><span class="label">' + esc(t('work.title')) + '</span>' + workLogHTML(task) + '</div>' +
      '</div>' +
      '<div class="drawer-foot"><button class="btn danger" data-x="delete">' + I('trash') + esc(t('action.delete')) + '</button><span class="spacer"></span>' +
        '<button class="btn" data-x="copy">' + I('copy') + esc(t('action.copy')) + '</button>' +
        expBtn(task.id, 'icon-btn') +
        '<button class="btn primary" data-x="restore">' + I('restore') + esc(t('action.unarchive')) + '</button></div>';
    const close = () => {
      document.removeEventListener('keydown', onKey);
      bd.classList.add('out'); dr.classList.add('out');
      setTimeout(() => { bd.remove(); dr.remove(); }, 210);
      editorOpen = null;
      return true;
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bd.onclick = close;
    dr.onclick = async (e) => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      if (b.dataset.x === 'close') close();
      if (b.dataset.x === 'copy') copyText(taskText(task));
      if (b.dataset.x === 'restore') { await actRestore(task.id); close(); }
      if (b.dataset.x === 'delete') { if (await actDelete(task.id, true)) close(); }
    };
    editorOpen = { close };
  }

  // ------------------------------------------------------------------ paramètres
  const SETTINGS_TABS = [
    { id: 'general', icon: 'settings' }, { id: 'appearance', icon: 'star_o' },
    { id: 'tasks', icon: 'list' }, { id: 'timer', icon: 'clock' }, { id: 'pipelines', icon: 'kanban' }, { id: 'network', icon: 'link' }, { id: 'backup', icon: 'download' }, { id: 'about', icon: 'flag' },
  ];

  async function saveConfig(patch, silent) {
    try {
      S.config = await api('PUT', '/api/config', patch);
      if (!silent) toast(t('toast.saved'));
    } catch (e) { fail(e); }
  }

  function renderSettings(view) {
    view.innerHTML =
      '<div class="settings">' +
        '<nav class="settings-nav"><h1>' + esc(t('settings.title')) + '</h1>' +
          SETTINGS_TABS.map((s) => '<button data-tab="' + s.id + '" class="' + (S.settingsTab === s.id ? 'active' : '') + '">' + I(s.icon) + esc(t('settings.' + s.id)) + '</button>').join('') +
        '</nav>' +
        '<section class="settings-panel" id="sp"></section>' +
      '</div>';
    $$('.settings-nav [data-tab]', view).forEach((b) => (b.onclick = () => {
      S.settingsTab = b.dataset.tab;
      $$('.settings-nav [data-tab]', view).forEach((x) => x.classList.toggle('active', x === b));
      renderSettingsPanel();
    }));
    renderSettingsPanel();
  }

  function renderSettingsPanel() {
    const sp = $('#sp');
    sp.style.animation = 'none'; void sp.offsetWidth; sp.style.animation = '';
    sp.onclick = null;
    const tab = S.settingsTab;

    if (tab === 'general') {
      const views = ['tasks', 'kanban', 'calendar', 'notes', 'kbase', 'map', 'files', 'reports', 'archives'];
      sp.innerHTML =
        '<h2>' + esc(t('settings.general')) + '</h2><span class="hint">' + esc(t('settings.generalHint')) + '</span>' +
        '<div class="card-box">' +
          '<div class="field"><label for="s-title">' + esc(t('settings.appTitle')) + '</label><input class="input" id="s-title" maxlength="80" value="' + esc(S.config.appTitle) + '"></div>' +
          '<div class="field"><label for="s-lang">' + esc(t('settings.language')) + '</label><select class="select" id="s-lang">' + S.langs.map((l) => '<option value="' + esc(l.code) + '"' + (l.code === S.langCode ? ' selected' : '') + '>' + esc(l.name) + '</option>').join('') + '</select><span class="hint">' + esc(t('settings.languageHint')) + '</span></div>' +
          '<div class="field"><label for="s-view">' + esc(t('settings.defaultView')) + '</label><select class="select" id="s-view">' + views.map((v) => '<option value="' + v + '"' + (S.config.defaultView === v ? ' selected' : '') + '>' + esc(t('nav.' + v)) + '</option>').join('') + '</select><span class="hint">' + esc(t('settings.defaultViewHint')) + '</span></div>' +
        '</div>' +
        (S.console && S.console.supported
          ? '<div class="card-box cons-box"><label class="toggle"><input type="checkbox" id="s-console"' + (S.config.showConsole !== false ? ' checked' : '') + '><span class="sw-track"><i></i></span>' +
            '<span><b>' + esc(t('settings.showConsole')) + '</b><br><span class="hint">' + esc(t('settings.showConsoleHint')) + '</span></span></label></div>'
          : '');
      $('#s-title').onchange = async (e) => { await saveConfig({ appTitle: e.target.value.trim() || 'Harmos' }); updateShell(); };
      $('#s-lang').onchange = async (e) => {
        await saveConfig({ language: e.target.value }, true);
        await loadLang(e.target.value);
        renderShell(); render(); toast(t('toast.saved'));
      };
      $('#s-view').onchange = (e) => saveConfig({ defaultView: e.target.value });
      const cons = $('#s-console');
      if (cons) cons.onchange = async () => {
        cons.disabled = true;
        try {
          const r = await api('POST', '/api/console', { show: cons.checked });
          S.config.showConsole = cons.checked;
          if (!r.restarting) { cons.disabled = false; return toast(t('toast.saved')); }
          toast(t('settings.consoleRestart'));
          // Harmos se relance dans l'autre mode, sur le même port : on attend qu'il réponde, puis on recharge
          await new Promise((ok) => setTimeout(ok, 1200));
          for (let i = 0; i < 40; i++) {
            try { const s = await fetch('/api/ping', { cache: 'no-store' }); if (s.ok) break; } catch (e) {}
            await new Promise((ok) => setTimeout(ok, 300));
          }
          location.reload();
        } catch (e) { cons.disabled = false; cons.checked = !cons.checked; fail(e); }
      };
    }

    else if (tab === 'appearance') {
      sp.innerHTML =
        '<h2>' + esc(t('settings.appearance')) + '</h2><span class="hint">' + esc(t('settings.themeHint')) + '</span>' +
        '<div class="label" style="margin-bottom:10px">' + esc(t('settings.darkThemes')) + '</div>' +
        '<div class="theme-grid" style="margin-bottom:22px">' + THEMES.filter((x) => x.dark).map(themeCard).join('') + '</div>' +
        '<div class="label" style="margin-bottom:10px">' + esc(t('settings.lightThemes')) + '</div>' +
        '<div class="theme-grid">' + THEMES.filter((x) => !x.dark).map(themeCard).join('') + '</div>' +
        '<div class="label" style="margin:26px 0 10px">' + esc(t('settings.corners')) + '</div>' +
        '<div class="corner-choice">' + ['round', 'square'].map((c) =>
          '<button class="corner-card' + ((S.config.corners || 'round') === c ? ' active' : '') + '" data-corners-id="' + c + '" data-corners="' + c + '">' +
            '<span class="cc-prev"><span class="cc-box"></span><span class="cc-pill"></span><span class="cc-btn"></span></span>' +
            '<span class="cc-name">' + esc(t('settings.corners_' + c)) + '</span></button>').join('') + '</div>' +
        '<div class="label pat-label" style="margin:26px 0 10px">' + esc(t('settings.pattern')) +
          '<div class="seg pat-level">' + ['1', '2', '3'].map((l) => '<button type="button" data-plevel="' + l + '" class="' + ((S.config.patternLevel || '2') === l ? 'on' : '') + '">' + esc(t('settings.patternLevel' + l)) + '</button>').join('') + '</div></div>' +
        '<div class="pattern-grid">' + PATTERNS.map((pt) =>
          '<button class="pattern-card' + ((S.config.pattern || 'none') === pt ? ' active' : '') + '" data-pattern-id="' + pt + '">' +
            '<span class="pat-prev" data-pattern="' + pt + '"></span><span class="cc-name">' + esc(t('pattern.' + pt)) + '</span></button>').join('') + '</div>';
      sp.onclick = (e) => {
        const pb = e.target.closest('[data-pattern-id]');
        if (pb) {
          applyPattern(pb.dataset.patternId, S.config.patternLevel);
          saveConfig({ pattern: pb.dataset.patternId }, true);
          $$('.pattern-card', sp).forEach((c) => c.classList.toggle('active', c === pb));
          return;
        }
        const pl = e.target.closest('[data-plevel]');
        if (pl) {
          applyPattern(S.config.pattern, pl.dataset.plevel);
          saveConfig({ patternLevel: pl.dataset.plevel }, true);
          $$('[data-plevel]', sp).forEach((c) => c.classList.toggle('on', c === pl));
          return;
        }
        const cb = e.target.closest('[data-corners-id]');
        if (cb) {
          applyCorners(cb.dataset.cornersId);
          saveConfig({ corners: cb.dataset.cornersId }, true);
          $$('.corner-card', sp).forEach((c) => c.classList.toggle('active', c === cb));
          return;
        }
        const b = e.target.closest('[data-theme-id]'); if (!b) return;
        applyTheme(b.dataset.themeId);
        saveConfig({ theme: b.dataset.themeId }, true);
        $$('.theme-card', sp).forEach((c) => {
          c.classList.toggle('active', c === b);
          $('.theme-name', c).innerHTML = esc(themeName(c.dataset.themeId)) + (c === b ? I('check') : '');
        });
      };
      return;
    }

    else if (tab === 'tasks') {
      const shapes = window.DIFFICULTY_SHAPES;
      sp.innerHTML =
        '<h2>' + esc(t('settings.tasks')) + '</h2><span class="hint">' + esc(t('settings.tasksHint')) + '</span>' +
        '<div class="card-box"><div class="label" style="margin-bottom:10px">' + esc(t('settings.difficultyIcon')) + '</div>' +
          '<div class="icon-choice">' + shapes.map((s) =>
            '<button data-shape="' + s + '" class="' + (S.config.difficultyIcon === s ? 'active' : '') + '"><span class="difficulty">' +
              [1, 2, 3, 4, 5].map((i) => window.difficultyIcon(s, i <= 3)).join('') + '</span>' + esc(t('icon.' + s)) + '</button>').join('') +
          '</div></div>';
      if (window.TD.renderTaskOptions) window.TD.renderTaskOptions(sp);
      sp.onclick = (e) => {
        const b = e.target.closest('[data-shape]'); if (!b) return;
        saveConfig({ difficultyIcon: b.dataset.shape }, true).then(() => {
          $$('.icon-choice button', sp).forEach((x) => x.classList.toggle('active', x === b));
          toast(t('toast.saved'));
        });
      };
      return;
    }

    else if (tab === 'pipelines') renderPipelineSettings(sp);

    else if (window.TD.settingsPanels && window.TD.settingsPanels[tab]) window.TD.settingsPanels[tab](sp);

    else if (tab === 'backup') renderBackupSettings(sp);
    else if (tab === 'network') renderNetworkSettings(sp);

    else if (tab === 'about') {
      sp.innerHTML =
        '<div class="about-brand">' + sealSVG(96) + '<div><h2>Harmos <span class="tag">v' + esc(S.version) + '</span> <span class="tag beta" title="' + esc(t('about.betaHint')) + '">' + esc(t('about.beta')) + '</span></h2><span class="hint">' + esc(t('about.tagline')) + '</span></div></div>' +
        '<div class="card-box about">' +
          '<p>' + esc(t('about.local')) + '</p>' +
          '<div class="field"><span class="label">' + esc(t('about.designer')) + '</span><span>' + esc(AUTHOR) + ' · <a href="' + AUTHOR_URL + '" target="_blank" rel="noopener">github.com/damballah</a></span></div>' +
          '<div class="field"><span class="label">' + esc(t('about.madeWith')) + '</span><span>Claude Opus 5.5</span></div>' +
          '<div class="field"><span class="label">' + esc(t('about.website')) + '</span><span><a href="' + SITE_URL + '" target="_blank" rel="noopener">damballah.github.io/harmos</a></span></div>' +
          '<div class="field"><span class="label">' + esc(t('about.dataFolder')) + '</span><span class="mono">' + esc(S.dataFolder) + '</span></div>' +
          '<div class="field"><span class="label">' + esc(t('about.license')) + '</span><span>MIT</span>' +
            '<span class="lic-sum">' + esc(t('about.licenseSummary')) + '</span>' +
            '<pre class="lic-text" id="lic-text"></pre><span class="lic-note">' + esc(t('about.licenseNote')) + '</span></div>' +
          '<div class="field"><span class="label">' + esc(t('about.shortcuts')) + '</span><span class="hint">' + esc(t('about.shortcutsText')) + '</span></div>' +
        '</div>';
      api('GET', '/api/license').then((r) => { const el = $('#lic-text', sp); if (el) { el.textContent = (r && r.text || '').trim().split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ')).join('\n\n'); el.hidden = !el.textContent; } }).catch(() => {});
    }
  }

  // ------------------------------------------------------------------ Paramètres › Port
  async function renderNetworkSettings(sp) {
    let N;
    try { N = await api('GET', '/api/network'); } catch (e) { return fail(e); }
    if (S.settingsTab !== 'network') return;
    sp.innerHTML =
      '<h2>' + esc(t('settings.network')) + '</h2><span class="hint">' + esc(t('net.hint')) + '</span>' +
      '<div class="card-box">' +
        '<div class="field"><label for="net-port">' + esc(t('net.port')) + '</label>' +
          '<input class="input" id="net-port" type="number" min="1024" max="65535" step="1" style="max-width:140px" value="' + esc(String(N.activePort || N.port)) + '">' +
          '<span class="hint">' + esc(t('net.portHint')) + '</span></div>' +
        '<div class="field"><span class="label">' + esc(t('net.address')) + '</span><code class="net-addr">' + esc(N.localUrl) + '</code></div>' +
        '<div class="btn-row" style="margin:6px 0 14px"><button class="btn primary" id="net-apply">' + I('check') + esc(t('net.apply')) + '</button><span class="hint" id="net-msg"></span></div>' +
      '</div>';
    const apply = $('#net-apply', sp);
    apply.onclick = async () => {
      const port = Math.round(+$('#net-port', sp).value);
      if (!(port >= 1024 && port <= 65535)) return toast(t('net.badPort'), 'error');
      apply.disabled = true;
      try {
        const r = await api('POST', '/api/network', { port });
        if (!r.moved) { apply.disabled = false; return toast(t('toast.saved')); }
        $('#net-msg', sp).textContent = t('net.moving');
        const target = 'http://127.0.0.1:' + r.activePort + '/';   // le serveur change de port : la page le suit
        for (let i = 0; i < 25; i++) {
          await new Promise((ok) => setTimeout(ok, 400));
          try { await fetch(target + 'api/ping', { mode: 'no-cors', cache: 'no-store' }); break; } catch (e) {}
        }
        location.href = target;
      } catch (e) { apply.disabled = false; fail(e); }
    };
  }

  function renderBackupSettings(sp) {
    const F = S.files.items, size = F.reduce((a, f) => a + f.size, 0);
    const counts = t('backup.dataCount2', { tasks: S.tasks.length, archives: S.archives.length, notes: S.notes.length, tabs: S.kbase.tabs.length, articles: S.kbase.articles.length });
    sp.innerHTML =
      '<h2>' + esc(t('settings.backup')) + '</h2><span class="hint">' + esc(t('backup.hint')) + '</span>' +
      '<div class="card-box bk">' +
        '<div class="label" style="margin-bottom:12px">' + esc(t('backup.create')) + '</div>' +
        '<label class="toggle"><input type="checkbox" id="bk-data" checked><span class="sw-track"><i></i></span><span><b>' + esc(t('backup.data')) + '</b><br><span class="hint">' + esc(t('backup.dataHint2')) + '</span><span class="bk-counts">' + esc(counts) + '</span></span></label>' +
        '<label class="toggle"><input type="checkbox" id="bk-files" checked><span class="sw-track"><i></i></span><span><b>' + esc(t('backup.files')) + '</b><br><span class="hint">' + esc(t('backup.filesHint', { n: F.length, size: window.TD.fmtSize(size) })) + '</span></span></label>' +
        '<div class="warn" id="bk-warn" hidden>' + I('alert') + '<span>' + esc(t('backup.noFilesWarn')) + '</span></div>' +
        '<div class="btn-row" style="margin-top:14px"><a class="btn primary" id="bk-go" href="#">' + I('download') + esc(t('backup.download')) + '</a></div>' +
      '</div>' +
      '<div class="card-box bk">' +
        '<div class="label" style="margin-bottom:8px">' + esc(t('backup.restore')) + '</div>' +
        '<p class="hint" style="margin:0 0 12px">' + esc(t('backup.restoreHint')) + '</p>' +
        '<div class="btn-row"><label class="btn" id="bk-pick">' + I('upload') + esc(t('backup.choose')) + '<input type="file" accept=".zip,application/zip" hidden></label></div>' +
        '<div class="bk-progress" hidden><span class="bar"><i></i></span><span class="hint"></span></div>' +
      '</div>';
    const dataCb = $('#bk-data', sp), filesCb = $('#bk-files', sp), go = $('#bk-go', sp);
    const upd = () => {
      $('#bk-warn', sp).hidden = filesCb.checked || !dataCb.checked;
      const ok = dataCb.checked || filesCb.checked;
      go.classList.toggle('disabled', !ok);
      go.href = ok ? '/api/backup/export?data=' + (dataCb.checked ? 1 : 0) + '&files=' + (filesCb.checked ? 1 : 0) : '#';
    };
    dataCb.onchange = filesCb.onchange = upd;
    upd();
    go.onclick = (e) => {
      if (go.classList.contains('disabled')) { e.preventDefault(); toast(t('backup.nothing'), 'error'); return; }
      toast(t('backup.started'));
    };
    const input = $('#bk-pick input', sp);
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const ok = await confirmDialog({ title: t('backup.confirmTitle', { name: file.name }), text: t('backup.confirmText'), ok: t('backup.restoreBtn'), danger: true });
      if (!ok) return;
      const prog = $('.bk-progress', sp), bar = $('.bar i', prog), lbl = $('.hint', prog);
      prog.hidden = false; lbl.textContent = t('backup.restoring');
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/backup/restore');
      xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) bar.style.width = Math.round(ev.loaded / ev.total * 100) + '%'; };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* vide */ }
        if (xhr.status !== 200) { prog.hidden = true; fail(new Error((data && data.error) || 'restore')); return; }
        bar.style.width = '100%';
        lbl.textContent = t('backup.done', { path: data.safety });
        toast(t('backup.done', { path: data.safety }));
        // Rechargement complet : thème, langue, données — et contrôle des liens au démarrage.
        setTimeout(() => location.reload(), 1600);
      };
      xhr.onerror = () => { prog.hidden = true; toast(t('toast.error'), 'error'); };
      xhr.send(file);
    };
  }

  function themeCard(th) {
    const active = S.config.theme === th.id;
    return '<button class="theme-card' + (active ? ' active' : '') + '" data-theme-id="' + th.id + '" data-theme="' + th.id + '">' +
      '<div class="theme-prev"><div class="tp-col"><div class="tp-card a"></div><div class="tp-card"></div><div class="tp-card j"></div></div>' +
      '<div class="tp-col"><div class="tp-card"></div><div class="tp-card"></div></div>' + TD.sealSVG(26, 'tp-seal') + '</div>' +
      '<div class="theme-name">' + esc(themeName(th.id)) + (active ? I('check') : '') + '</div></button>';
  }

  const PATTERNS = ['none', 'dots', 'dots2', 'grid', 'blueprint', 'lines', 'diagonal', 'crosshatch', 'checker', 'scales', 'rings', 'zigzag'];
  function applyPattern(p, level) {
    const root = document.documentElement;
    root.dataset.pattern = PATTERNS.includes(p) ? p : 'none';
    root.dataset.patternLevel = ['1', '2', '3'].includes(String(level)) ? String(level) : '2';
  }

  function applyCorners(v) {
    document.documentElement.dataset.corners = v === 'square' ? 'square' : 'round';
  }

  // Logo : un h minuscule en piste de circuit imprimé, dans un sceau dont la couleur suit le thème
  // (--logo-disc, et --logo-ring = 1 ajoute un anneau clair quand le sceau se fondrait dans le fond).
  // Pastilles « Tropiques » : article, note, tâche (au centre), fichiers, jambe gauche.
  // En dessous de 32 px : pistes plus épaisses, sans la dérivation de la note.
  const SITE_URL = 'https://damballah.github.io/harmos', AUTHOR = 'Damballah', AUTHOR_URL = 'https://github.com/damballah';
  const LOGO_PADS = { article: '#FEE440', note: '#F15BB5', task: '#00F5A0', files: '#00D4FF', leg: '#FF9E6D' };
  function sealSVG(size, cls, colors) {
    const small = size <= 32;
    const disc = colors ? colors.disc : 'var(--logo-disc)';
    const ringOp = colors ? colors.ring * 0.45 : 'calc(var(--logo-ring, 0) * .45)';
    const P = LOGO_PADS;
    const pad = (x, y, c, r, w) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '" stroke="#fff" stroke-width="' + w + '"/>';
    const g = small
      ? '<path d="M30 16 V84 M30 50 H56 Q68 50 68 62 V84" fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round"/>' +
        pad(30, 12, P.article, 8.5, 4) + pad(30, 88, P.leg, 8.5, 4) + pad(68, 88, P.files, 8.5, 4) + pad(30, 50, P.task, 8.5, 4)
      : '<path d="M30 14 V86 M30 50 H56 Q68 50 68 62 V86" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round"/>' +
        '<path d="M30 30 H44 V20" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>' +
        pad(30, 12, P.article, 5.5, 2.5) + pad(44, 19, P.note, 5.5, 2.5) + pad(30, 88, P.leg, 5.5, 2.5) + pad(68, 88, P.files, 5.5, 2.5) +
        pad(30, 50, P.task, 7.5, 3.5);
    return '<svg ' + (colors ? 'xmlns="http://www.w3.org/2000/svg" ' : '') + 'class="seal' + (cls ? ' ' + cls : '') + '" width="' + size + '" height="' + size +
      '" viewBox="0 0 100 100" aria-hidden="true">' +
      '<circle cx="50" cy="50" r="' + (small ? 48 : 46.5) + '" ' + (colors ? 'fill="' + disc + '" stroke="#fff" stroke-opacity="' + ringOp + '"' : 'style="fill:' + disc + ';stroke:#fff;stroke-opacity:' + ringOp + '"') + ' stroke-width="3"/>' +
      '<g transform="translate(50 50) scale(0.7) translate(-49 -50)">' + g + '</g></svg>';
  }
  // Le logo aux couleurs du thème actif, en SVG autonome (pour la vidéo)
  function logoSVGFile(size) {
    const cs = getComputedStyle(document.documentElement);
    return sealSVG(size, '', { disc: cs.getPropertyValue('--logo-disc').trim() || '#2541B2', ring: +cs.getPropertyValue('--logo-ring').trim() || 0 });
  }

  function applyTheme(id) {
    document.documentElement.dataset.theme = THEMES.some((x) => x.id === id) ? id : (LEGACY_THEMES[id] || DEFAULT_THEME);
  }

  // Glisser-déposer des étapes par la poignée : la ligne suit la souris, les autres s'écartent.
  function enableStageDrag(box, onDrop) {
    box.addEventListener('pointerdown', (e) => {
      const grip = e.target.closest('.grip');
      if (!grip || e.button !== 0) return;
      e.preventDefault();
      const row = grip.closest('.stage-row');
      const startOrder = $$('.stage-row', box).map((r) => r.dataset.i).join(',');
      const grab = e.clientY - row.getBoundingClientRect().top;
      row.classList.add('dragging');
      document.body.classList.add('dragging');
      grip.setPointerCapture(e.pointerId);
      const follow = (y) => {
        row.style.transform = '';
        const top = row.getBoundingClientRect().top;
        row.style.transform = 'translateY(' + (y - grab - top) + 'px)';
      };
      const move = (ev) => {
        const others = $$('.stage-row', box).filter((r) => r !== row);
        let before = null;
        for (const o of others) {
          const r = o.getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) { before = o; break; }
        }
        const inPlace = before ? row.nextElementSibling === before : row === box.lastElementChild;
        if (!inPlace) flip(others, () => (before ? box.insertBefore(row, before) : box.append(row)));
        follow(ev.clientY);
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        document.body.classList.remove('dragging');
        row.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)';
        row.style.transform = '';
        setTimeout(() => { row.style.transition = ''; row.classList.remove('dragging'); }, 210);
        const rows = $$('.stage-row', box);
        rows.forEach((r, k) => { const n = $('.num', r); if (n) n.textContent = k + 1; });
        const order = rows.map((r) => +r.dataset.i);
        if (order.join(',') !== startOrder) onDrop(order);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
  }

  function renderPipelineSettings(sp) {
    if (!S.pipelines.some((p) => p.id === S.settingsPipe)) S.settingsPipe = 'base';
    const p = pipelineById(S.settingsPipe);
    const isDefault = S.config.defaultPipeline === p.id;
    const counts = (pid, sid) => S.tasks.concat(S.archives).filter((x) => x.pipeline === pid && (!sid || x.stage === sid)).length;

    sp.innerHTML =
      '<h2>' + esc(t('settings.pipelines')) + '</h2><span class="hint">' + esc(t('settings.pipelinesHint')) + '</span>' +
      '<div class="pipes">' +
        '<div><div class="pipe-list">' + S.pipelines.map((x) =>
          '<button class="pipe-item' + (x.id === p.id ? ' active' : '') + '" data-pipe="' + esc(x.id) + '">' +
            (x.locked ? I('lock') : '') + '<span class="nm">' + esc(pipelineName(x)) + '</span>' +
            (x.id === S.config.defaultPipeline ? '<span class="tag">' + esc(t('pipelines.default')) + '</span>' : '') +
            '<span class="pipe-dots">' + x.stages.slice(0, 6).map((s) => '<i style="background:' + esc(s.color) + '"></i>').join('') + '</span>' +
          '</button>').join('') +
        '</div><button class="btn" style="margin-top:10px;width:100%" data-pa="new">' + I('plus') + esc(t('pipelines.new')) + '</button></div>' +

        '<div class="card-box">' +
          (p.locked ? '<div class="locked-note">' + I('lock') + esc(t('pipelines.locked')) + '</div>' : '') +
          '<div class="field"><label for="p-name">' + esc(t('pipelines.name')) + '</label><input class="input" id="p-name" maxlength="80" value="' + esc(pipelineName(p)) + '"' + (p.locked ? ' disabled' : '') + '></div>' +
          '<div class="label" style="margin-bottom:10px">' + esc(t('pipelines.stages')) + '</div>' +
          '<div class="stage-rows">' + p.stages.map((s, i) =>
            '<div class="stage-row" data-i="' + i + '" style="animation-delay:' + i * 30 + 'ms">' +
              (p.locked ? '' : '<span class="grip" title="' + esc(t('pipelines.dragHint')) + '">' + I('grip') + '</span>') +
              '<span class="num">' + (i + 1) + '</span>' +
              '<input type="color" value="' + esc(s.color) + '"' + (p.locked ? ' disabled' : '') + ' data-sf="color">' +
              '<input class="input" value="' + esc(stageName(s)) + '" maxlength="60"' + (p.locked ? ' disabled' : '') + ' data-sf="name">' +
              '<span class="hint" title="' + esc(t('pipelines.tasksInStage')) + '">' + counts(p.id, s.id) + '</span>' +
              (p.locked ? '' :
                '<button class="icon-btn sm" data-sa="up" title="' + esc(t('action.moveUp')) + '"' + (i === 0 ? ' disabled' : '') + '>' + I('up') + '</button>' +
                '<button class="icon-btn sm" data-sa="down" title="' + esc(t('action.moveDown')) + '"' + (i === p.stages.length - 1 ? ' disabled' : '') + '>' + I('down') + '</button>' +
                '<button class="icon-btn sm danger" data-sa="del" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>') +
            '</div>').join('') +
          '</div>' +
          (p.locked ? '' : '<button class="btn ghost" data-pa="add-stage">' + I('plus') + esc(t('pipelines.addStage')) + '</button>') +
          '<div class="btn-row" style="margin-top:18px">' +
            (isDefault ? '' : '<button class="btn" data-pa="default">' + I('check') + esc(t('pipelines.setDefault')) + '</button>') +
            '<button class="btn" data-pa="duplicate">' + I('duplicate') + esc(t('action.duplicate')) + '</button>' +
            (p.locked ? '' : '<button class="btn danger" data-pa="delete">' + I('trash') + esc(t('action.delete')) + '</button>') +
          '</div>' +
        '</div>' +
      '</div>';

    const resolvedStages = (src) => src.stages.map((s) => ({ id: s.id, name: stageName(s), color: s.color }));
    const pushStages = async (stages) => {
      try {
        const saved = await api('PUT', '/api/pipelines/' + p.id, { stages });
        Object.assign(p, saved);
        await refresh(false);
        renderPipelineSettings(sp);
      } catch (e) { fail(e); }
    };

    if (!p.locked) enableStageDrag($('.stage-rows', sp), (order) => {
      const cur = resolvedStages(p);
      pushStages(order.map((i) => cur[i]));
    });

    const nameInput = $('#p-name', sp);
    if (!p.locked) nameInput.onchange = async () => {
      try { Object.assign(p, await api('PUT', '/api/pipelines/' + p.id, { name: nameInput.value })); renderPipelineSettings(sp); toast(t('toast.saved')); }
      catch (e) { fail(e); }
    };

    $$('.stage-row', sp).forEach((row) => {
      const i = +row.dataset.i;
      $$('[data-sf]', row).forEach((inp) => (inp.onchange = () => {
        const stages = resolvedStages(p);
        stages[i][inp.dataset.sf] = inp.value.trim() || stages[i][inp.dataset.sf];
        pushStages(stages);
      }));
    });

    sp.onclick = async (e) => {
      const pick = e.target.closest('[data-pipe]');
      if (pick) { S.settingsPipe = pick.dataset.pipe; renderPipelineSettings(sp); return; }

      const sa = e.target.closest('[data-sa]');
      if (sa && !sa.disabled) {
        const i = +sa.closest('.stage-row').dataset.i;
        const stages = resolvedStages(p);
        if (sa.dataset.sa === 'up') [stages[i - 1], stages[i]] = [stages[i], stages[i - 1]];
        if (sa.dataset.sa === 'down') [stages[i + 1], stages[i]] = [stages[i], stages[i + 1]];
        if (sa.dataset.sa === 'del') {
          if (stages.length <= 1) { toast(t('pipelines.minOneStage'), 'error'); return; }
          const n = counts(p.id, stages[i].id);
          const ok = await confirmDialog({ title: t('confirm.deleteStage', { name: stages[i].name }), text: n ? t('confirm.deleteStageText', { n, first: stages[i === 0 ? 1 : 0].name }) : '', ok: t('action.delete'), danger: true });
          if (!ok) return;
          stages.splice(i, 1);
        }
        pushStages(stages);
        return;
      }

      const pa = e.target.closest('[data-pa]');
      if (!pa) return;
      const a = pa.dataset.pa;
      try {
        if (a === 'add-stage') {
          const stages = resolvedStages(p);
          stages.push({ id: 's' + Date.now().toString(36), name: t('pipelines.newStage'), color: STAGE_COLORS[stages.length % STAGE_COLORS.length] });
          await pushStages(stages);
          const inputs = $$('.stage-row [data-sf="name"]', sp);
          if (inputs.length) { inputs[inputs.length - 1].focus(); inputs[inputs.length - 1].select(); }
        } else if (a === 'new' || a === 'duplicate') {
          const src = a === 'new' ? pipelineById('base') : p;
          const name = a === 'new' ? t('pipelines.newPipeline') : pipelineName(p) + ' ' + t('task.copySuffix');
          const created = await api('POST', '/api/pipelines', { name, stages: resolvedStages(src) });
          S.pipelines.push(created);
          S.settingsPipe = created.id;
          renderPipelineSettings(sp);
          $('#p-name', sp).focus(); $('#p-name', sp).select();
          toast(t('toast.pipelineCreated'));
        } else if (a === 'default') {
          await saveConfig({ defaultPipeline: p.id });
          renderPipelineSettings(sp);
        } else if (a === 'delete') {
          const n = counts(p.id);
          const ok = await confirmDialog({ title: t('confirm.deletePipeline', { name: pipelineName(p) }), text: n ? t('confirm.deletePipelineText', { n, target: pipelineName(pipelineById(S.config.defaultPipeline === p.id ? 'base' : S.config.defaultPipeline)) }) : '', ok: t('action.delete'), danger: true });
          if (!ok) return;
          applyState(await api('DELETE', '/api/pipelines/' + p.id));
          S.settingsPipe = 'base';
          renderPipelineSettings(sp);
          toast(t('toast.deleted'));
        }
      } catch (err) { fail(err); }
    };
  }

  // ------------------------------------------------------------------ premier lancement
  function renderSetup() {
    const app = $('#app');
    const prevTitle = $('#su-title') ? $('#su-title').value : '';
    app.innerHTML =
      '<div class="setup"><div class="setup-card">' +
        '<div class="setup-logo">' + sealSVG(56) + '</div>' +
        '<h1>' + esc(t('setup.welcome')) + '</h1><p>' + esc(t('setup.intro')) + '</p>' +
        '<div class="field"><label for="su-title">' + esc(t('setup.titleLabel')) + '</label><input class="input" id="su-title" maxlength="80" placeholder="' + esc(t('setup.titlePlaceholder')) + '" value="' + esc(prevTitle) + '"><span class="hint">' + esc(t('setup.titleHint')) + '</span></div>' +
        '<div class="field"><label for="su-lang">' + esc(t('setup.language')) + '</label><select class="select" id="su-lang">' + S.langs.map((l) => '<option value="' + esc(l.code) + '"' + (l.code === S.langCode ? ' selected' : '') + '>' + esc(l.name) + '</option>').join('') + '</select></div>' +
        '<button class="btn primary" id="su-go">' + esc(t('setup.start')) + '</button>' +
      '</div></div>';
    $('#su-lang').onchange = async (e) => { await loadLang(e.target.value); renderSetup(); };
    const go = async () => {
      const title = $('#su-title').value.trim() || t('setup.titlePlaceholder');
      S.config = await api('PUT', '/api/config', { appTitle: title, language: S.langCode, setupDone: true, theme: S.config.theme || DEFAULT_THEME });
      S.view = S.config.defaultView || 'tasks';
      renderShell(); render(true);
    };
    $('#su-go').onclick = go;
    $('#su-title').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('#su-title').focus(), 50);
  }

  // ------------------------------------------------------------------ événements globaux
  document.addEventListener('click', (e) => {
    if (Drag.suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
    const view = e.target.closest('#view');
    if (!view) return;
    const act = e.target.closest('[data-act]');
    if (act) {
      const id = act.dataset.id;
      const a = act.dataset.act;
      e.stopPropagation();
      if (a === 'timer') actTimer(id);
      else if (a === 'close') actClose(id);
      else if (a === 'links') window.TD.linkBrowser(act, id, act.dataset.kind);
      else if (a === 'copy') copyText(taskText(S.tasks.concat(S.archives).find((x) => x.id === id)));
      else if (a === 'duplicate') actDuplicate(id);
      else if (a === 'archive') actArchive(id);
      else if (a === 'delete') actDelete(id);
      else if (a === 'delete-arch') actDelete(id, true);
      else if (a === 'restore') actRestore(id);
      else if (a === 'new') openEditor(null);
      else if (a === 'new-in') openEditor(null, { pipeline: S.kanbanPipeline, stage: act.dataset.stage });
      return;
    }
    if (e.target.closest('a') || e.target.closest('[data-export]')) return;   // bouton d'export : géré par exportdoc.js
    const row = e.target.closest('.task-row, .card');
    if (row) {
      if (row.dataset.archived) openViewer(row.dataset.id); else openEditor(row.dataset.id);
    }
  }, true);

  document.addEventListener('pointerdown', (e) => { if (e.target.closest('#board')) Drag.down(e); });
  window.addEventListener('pointermove', (e) => Drag.move(e), { passive: false });
  window.addEventListener('pointerup', () => Drag.up());
  window.addEventListener('pointercancel', () => Drag.up());
  window.addEventListener('resize', movePill);

  document.addEventListener('keydown', (e) => {
    if (!S.config.setupDone || editorOpen) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openEditor(null); }
    const navBtns = $$('#nav [data-view]');
    const focusNav = (i) => {                      // le cadre de sélection suit le clavier (chiffres comme flèches)
      const b = navBtns[i]; if (!b) return;
      navBtns.forEach((x) => x.classList.remove('kbd-focus'));
      b.classList.add('kbd-focus'); b.focus({ preventScroll: true });
    };
    const k = +e.key;
    if (k >= 1 && k <= NAV.length) { e.preventDefault(); focusNav(k - 1); setView(NAV[k - 1].id); return; }
    // flèches gauche / droite : d'un onglet du menu à l'autre (quand le focus est dans le menu ou nulle part)
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.defaultPrevented && (e.target.closest('#nav') || (e.target === document.body && S.view !== 'map'))) {
      e.preventDefault();
      const cur = navBtns.findIndex((b) => b === document.activeElement);
      const from = cur >= 0 ? cur : Math.max(0, NAV.findIndex((n) => n.id === S.view));
      const i = (from + (e.key === 'ArrowRight' ? 1 : -1) + navBtns.length) % navBtns.length;
      focusNav(i); setView(NAV[i].id);
    }
  });
  // un clic à la souris retire le cadre de sélection du clavier
  document.addEventListener('pointerdown', () => $$('#nav .kbd-focus').forEach((x) => x.classList.remove('kbd-focus')), true);

  // Chronos en direct
  setInterval(() => {
    for (const el of $$('[data-timer]')) {
      const task = S.tasks.find((x) => x.id === el.dataset.timer);
      if (!task || !task.timerStart) continue;
      const span = el.querySelector('span') || el;
      span.textContent = fmtDuration(spentSeconds(task));
    }
  }, 1000);

  // ------------------------------------------------------------------ signe de vie de l'onglet
  // Utile à Harmos.exe (sans console) : il s'arrête tout seul quand le dernier onglet d'Harmos est fermé.
  {
    const alive = () => fetch('/api/ping?w=1').catch(() => {});
    alive(); setInterval(alive, 4000);   // souvent : si un autre onglet reste ouvert, il se signale avant l'arrêt
    window.addEventListener('pagehide', () => { try { navigator.sendBeacon('/api/bye'); } catch (e) {} });
  }

  // ------------------------------------------------------------------ démarrage
  async function boot() {
    try {
      applyState(await api('GET', '/api/state'));
      S.langs = await api('GET', '/api/langs');
      S.fallback = await api('GET', '/api/langs/en').catch(() => ({}));
      if (LEGACY_THEMES[S.config.theme]) {            // ancien thème : remplacé par le plus proche, et mémorisé
        S.config.theme = LEGACY_THEMES[S.config.theme];
        api('PUT', '/api/config', { theme: S.config.theme }).catch(() => {});
      }
      applyTheme(S.config.theme);
      applyCorners(S.config.corners);
      applyPattern(S.config.pattern, S.config.patternLevel);
      const code = S.config.language && S.langs.some((l) => l.code === S.config.language) ? S.config.language : detectLanguage();
      await loadLang(code);
      S.view = S.config.defaultView || 'tasks';
      render(true);
      // Contrôle des liaisons au lancement : fichiers supprimés ou déplacés à la main dans « Files ».
      if (S.config.setupDone && S.brokenLinks.length) setTimeout(() => window.TD.showBroken(), 500);
    } catch (e) {
      console.error(e);
      $('#app').innerHTML = '<div class="empty"><h3>Harmos</h3><p>Le serveur local ne répond pas. Relancez « lancer » puis rechargez la page.<br>The local server is not responding.</p></div>';
    }
  }
  window.TD = {
    S, t, esc, I, api, refresh, render, toast, fail, confirmDialog, fmtDate, copyText,
    openEditor, openViewer, setView, updateShell, isEditing: () => !!editorOpen || Drag.active, upsertTask, pipelineById, stageOf, stageName,
    saveConfig, pipelineName, dueInfo, isWorkDay, cfgN, dueChip, fmtDay, isoDay, dayOf, parseDuration, fmtEst, spentSeconds, fmtDuration, fmtSpan, isFinalStage, actTimer,
    modalStack, views: {}, themes: THEMES, themeName, applyTheme, sealSVG, logoSVGFile,
    closeEditor: async () => (editorOpen ? editorOpen.close() : true),
  };
  document.addEventListener('DOMContentLoaded', boot);
})();
