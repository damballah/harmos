/* ==========================================================================
   Harmos — moteur d'analyse : périodes, temps passé, avancement, étapes,
   thèmes. Tout est calculé localement à partir des tâches (historique des
   étapes + sessions de chrono), des notes et des articles.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S } = TD;
  const DAY = 86400000;

  // ------------------------------------------------------------------ périodes
  const GRANS = ['day', 'week', 'month', 'quarter', 'year'];
  function startOf(d, gran) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    if (gran === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    else if (gran === 'month') x.setDate(1);
    else if (gran === 'quarter') { x.setDate(1); x.setMonth(Math.floor(x.getMonth() / 3) * 3); }
    else if (gran === 'year') { x.setMonth(0, 1); }
    return x;
  }
  function addPeriod(d, gran, n = 1) {
    const x = new Date(d);
    if (gran === 'day') x.setDate(x.getDate() + n);
    else if (gran === 'week') x.setDate(x.getDate() + 7 * n);
    else if (gran === 'month') x.setMonth(x.getMonth() + n);
    else if (gran === 'quarter') x.setMonth(x.getMonth() + 3 * n);
    else x.setFullYear(x.getFullYear() + n);
    return x;
  }
  function isoWeek(d) {
    const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = x.getUTCDay() || 7;
    x.setUTCDate(x.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
    return Math.ceil(((x - y0) / DAY + 1) / 7);
  }
  const fmt = (d, o) => { try { return new Intl.DateTimeFormat(S.langCode, o).format(d); } catch { return d.toDateString(); } };
  function bucketLabel(start, gran) {
    const fr = S.langCode.startsWith('fr');
    if (gran === 'day') return fmt(start, { day: 'numeric', month: 'short' });
    if (gran === 'week') return (fr ? 'S' : 'W') + isoWeek(start);
    if (gran === 'month') return fmt(start, { month: 'short', year: '2-digit' });
    if (gran === 'quarter') return (fr ? 'T' : 'Q') + (Math.floor(start.getMonth() / 3) + 1) + ' ' + start.getFullYear();
    return String(start.getFullYear());
  }
  const fr1 = (s) => (TD.firstDayFix ? TD.firstDayFix(s, S.langCode.split('-')[0]) : s);
  function bucketTitle(start, end, gran) {
    if (gran === 'day') return fr1(fmt(start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    if (gran === 'week') return fr1(fmt(start, { day: 'numeric', month: 'short' })) + ' – ' + fr1(fmt(new Date(end - 1), { day: 'numeric', month: 'short', year: 'numeric' }));
    if (gran === 'month') return fmt(start, { month: 'long', year: 'numeric' });
    return bucketLabel(start, gran);
  }
  function buckets(from, to, gran) {
    const out = [];
    let s = startOf(from, gran);
    let guard = 0;
    while (s < to && guard++ < 2000) {
      const e = addPeriod(s, gran);
      out.push({ start: s, end: e, label: bucketLabel(s, gran), title: bucketTitle(s, e, gran) });
      s = e;
    }
    return out;
  }
  function makeIndex(bs) {
    return (t) => {
      let lo = 0, hi = bs.length - 1;
      while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (t < bs[m].start) hi = m - 1; else if (t >= bs[m].end) lo = m + 1; else return m;
      }
      return -1;
    };
  }

  // Plages prédéfinies → {from, to, gran}
  function rangeFor(key, custom) {
    const now = new Date();
    const end = addPeriod(startOf(now, 'day'), 'day');
    const r = (days, gran) => ({ from: new Date(end - days * DAY), to: end, gran });
    switch (key) {
      case '7d': return r(7, 'day');
      case '30d': return r(30, 'day');
      case '3m': return { from: addPeriod(end, 'month', -3), to: end, gran: 'week' };
      case '6m': return { from: addPeriod(end, 'month', -6), to: end, gran: 'week' };
      case '12m': return { from: addPeriod(startOf(now, 'month'), 'month', -11), to: end, gran: 'month' };
      case 'year': return { from: startOf(now, 'year'), to: end, gran: 'month' };
      case 'lastyear': { const y = addPeriod(startOf(now, 'year'), 'year', -1); return { from: y, to: addPeriod(y, 'year'), gran: 'month' }; }
      case 'all': {
        const first = Math.min(Date.now(), ...allTasks().map((x) => Date.parse(x.created) || Date.now()));
        const from = startOf(new Date(first), 'month');
        const months = (end - from) / DAY / 30;
        return { from, to: end, gran: months > 30 ? 'quarter' : months > 4 ? 'month' : 'week' };
      }
      case 'custom': {
        const f = custom && custom.from ? new Date(custom.from + 'T00:00:00') : addPeriod(end, 'month', -1);
        const t = custom && custom.to ? addPeriod(new Date(custom.to + 'T00:00:00'), 'day') : end;
        const days = (t - f) / DAY;
        return { from: f, to: t, gran: days <= 31 ? 'day' : days <= 190 ? 'week' : days <= 900 ? 'month' : 'quarter' };
      }
    }
    return r(30, 'day');
  }

  // ------------------------------------------------------------------ tâches
  const allTasks = () => S.tasks.concat(S.archives);
  const pipeOf = (id) => S.pipelines.find((p) => p.id === id) || S.pipelines[0];
  const finalStage = (pid) => { const p = pipeOf(pid); return p.stages[p.stages.length - 1].id; };
  const stageIndex = (pid, sid) => pipeOf(pid).stages.findIndex((s) => s.id === sid);
  function stageLabel(pid, sid) {
    const p = pipeOf(pid), s = p.stages.find((x) => x.id === sid);
    return s ? TD.stageName(s) : sid;
  }
  function stageColor(pid, sid) {
    const s = pipeOf(pid).stages.find((x) => x.id === sid);
    return s ? s.color : '#8a94a6';
  }

  // Articles pris en compte dans les rapports : jamais les articles privés, ni ceux d'un onglet privé
  function publicArticles() {
    const priv = new Set(S.kbase.tabs.filter((x) => x.private).map((x) => x.id));
    return S.kbase.articles.filter((a) => !a.private && !priv.has(a.tab));
  }
  // Entrées d'étape avec leur fin (étape suivante, clôture pendant l'étape, archivage ou maintenant).
  function stageEntries(task) {
    const hist = task.history || [];
    const out = [];
    const archived = task.archivedAt ? Date.parse(task.archivedAt) : null;
    for (let i = 0; i < hist.length; i++) {
      const h = hist[i];
      if (!h.stage) continue;
      let j = i + 1;
      while (j < hist.length && !hist[j].stage) j++;
      const next = hist[j];
      const closed = hist.slice(i + 1, j).find((x) => x.event === 'closed');
      const start = Date.parse(h.at);
      const end = closed ? Date.parse(closed.at) : next ? Date.parse(next.at) : (archived || Date.now());
      out.push({ stage: h.stage, pipeline: h.pipeline || task.pipeline, start, end, prev: out.length ? out[out.length - 1] : null });
    }
    return out;
  }
  // Fin de la tâche : le moment où elle a été clôturée (bouton ■ sur la dernière étape).
  // Une clôture annulée (tâche rouverte) ne compte pas.
  const completions = (task) => (task.closedAt ? [Date.parse(task.closedAt)] : []);
  function isDoneAt(task, t) {
    let done = false;
    for (const h of task.history || []) {
      if (Date.parse(h.at) > t) break;
      if (h.event === 'closed') done = true;
      else if (h.event === 'reopened') done = false;
    }
    return done;
  }
  function stageAt(task, t) {
    const es = stageEntries(task).filter((e) => e.start <= t);
    return es[es.length - 1] || null;
  }

  // ------------------------------------------------------------------ thèmes (descriptions courtes)
  const STOP = new Set(('les des une pour avec dans sur par aux est sont pas plus que qui ses son leurs leur cette ces nos vos the and for with into from that this are was not all our your des du de la le un et en au ou mais donc car tout tous toute faire fait mettre mise jour new add use').split(' '));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function themesOf(task) {
    const short = String(task.short || '');
    const m = short.match(/^\s*([^:—–-]{2,40}?)\s*[:—–]\s+/);
    if (m) return [m[1].trim()];
    return short.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !STOP.has(norm(w)) && !/^\d+$/.test(w)).slice(0, 3)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }

  // ------------------------------------------------------------------ calcul principal
  // opts : {from, to, gran, pipeline}
  function compute(opts) {
    const from = +opts.from, to = +opts.to, gran = opts.gran;
    const pipe = opts.pipeline || '';
    const tasks = allTasks().filter((x) => !pipe || x.pipeline === pipe);
    const bs = buckets(new Date(from), new Date(to), gran);
    const idx = makeIndex(bs);
    const rows = bs.map((b) => ({ ...b, time: 0, created: 0, completed: 0, moves: 0, notes: 0, articles: 0 }));
    const inR = (t) => t >= from && t < to;

    const perTask = new Map();       // temps dans la plage par tâche
    const daily = new Map();         // temps par jour (calendrier)
    const createdList = [], completedList = [], archivedList = [], moves = [];
    const stageDur = new Map();      // pipeline|stage → {sum, n}
    let timeTotal = 0;

    for (const task of tasks) {
      const c = Date.parse(task.created);
      if (inR(c)) { createdList.push(task); const i = idx(c); if (i >= 0) rows[i].created++; }
      for (const s of task.sessions || []) {
        const t = Date.parse(s.start);
        if (!inR(t)) continue;
        const sec = s.seconds || 0;
        timeTotal += sec;
        perTask.set(task, (perTask.get(task) || 0) + sec);
        const i = idx(t); if (i >= 0) rows[i].time += sec;
        const dk = startOf(new Date(t), 'day').getTime();
        daily.set(dk, (daily.get(dk) || 0) + sec);
      }
      // en cours de chrono : le temps courant compte aussi
      if (task.timerStart) {
        const t = Date.parse(task.timerStart);
        if (inR(t)) {
          const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
          timeTotal += sec; perTask.set(task, (perTask.get(task) || 0) + sec);
          const i = idx(t); if (i >= 0) rows[i].time += sec;
        }
      }
      if (task.closedAt) {
        const ct = Date.parse(task.closedAt);
        if (inR(ct)) {
          completedList.push({ task, at: ct });
          const i = idx(ct); if (i >= 0) rows[i].completed++;
        }
      }
      for (const e of stageEntries(task)) {
        if (e.prev && inR(e.start)) {
          moves.push({ task, from: e.prev.stage, to: e.stage, pipeline: e.pipeline, at: e.start,
            back: stageIndex(e.pipeline, e.stage) < stageIndex(e.pipeline, e.prev.stage) });
          const i = idx(e.start); if (i >= 0) rows[i].moves++;
        }
        if (inR(e.start)) {
          const k = e.pipeline + '|' + e.stage;
          const d = stageDur.get(k) || { pipeline: e.pipeline, stage: e.stage, sum: 0, n: 0 };
          d.sum += Math.max(0, e.end - e.start); d.n++;
          stageDur.set(k, d);
        }
      }
      if (task.archivedAt && inR(Date.parse(task.archivedAt))) archivedList.push(task);
    }
    for (const n of S.notes) { const t = Date.parse(n.created); if (inR(t)) { const i = idx(t); if (i >= 0) rows[i].notes++; } }
    for (const a of publicArticles()) { const t = Date.parse(a.created); if (inR(t)) { const i = idx(t); if (i >= 0) rows[i].articles++; } }

    // Situation à la fin de la plage
    const endT = Math.min(to, Date.now());
    const alive = tasks.filter((x) => Date.parse(x.created) < endT && !(x.archivedAt && Date.parse(x.archivedAt) <= endT));
    const wip = alive.filter((x) => !isDoneAt(x, endT));
    // Répartition : tâches en cours par étape, les tâches clôturées à part (« Terminées »)
    const dist = new Map();
    for (const x of alive) {
      const done = isDoneAt(x, endT);
      const e = stageAt(x, endT); if (!e && !done) continue;
      const k = done ? '~done' : e.pipeline + '|' + e.stage;
      const d = dist.get(k) || (done ? { pipeline: '', stage: '', done: true, count: 0 } : { pipeline: e.pipeline, stage: e.stage, count: 0 });
      d.count++; dist.set(k, d);
    }
    // Tâches qui stagnent : même étape (non finale) depuis longtemps
    const stuck = wip.map((x) => ({ task: x, entry: stageAt(x, endT) })).filter((o) => o.entry)
      .map((o) => ({ ...o, days: (endT - o.entry.start) / DAY })).filter((o) => o.days >= ((window.TD.cfgN && window.TD.cfgN('stuckDaysReports', 14)) || 14)).sort((a, b) => b.days - a.days);

    // Cycle : de la création à la livraison, pour les tâches terminées dans la plage
    const cycles = completedList.map((c) => (c.at - Date.parse(c.task.created)) / DAY).filter((d) => d >= 0);
    const avgCycle = cycles.length ? cycles.reduce((a, b) => a + b, 0) / cycles.length : null;

    // Thèmes : temps et nombre de tâches actives sur la plage
    const themes = new Map();
    const touched = new Set([...perTask.keys(), ...createdList, ...completedList.map((c) => c.task), ...moves.map((m) => m.task)]);
    for (const task of touched) {
      for (const th of themesOf(task)) {
        const k = norm(th);
        const o = themes.get(k) || { label: th, time: 0, tasks: 0 };
        o.time += perTask.get(task) || 0; o.tasks++;
        themes.set(k, o);
      }
    }
    // Difficulté
    const diff = [1, 2, 3, 4, 5].map((lvl) => {
      const ts = [...touched].filter((x) => (x.difficulty || 0) === lvl);
      const time = ts.reduce((a, x) => a + (perTask.get(x) || 0), 0);
      return { level: lvl, tasks: ts.length, time, avg: ts.length ? time / ts.length : 0 };
    });

    const notesIn = S.notes.filter((n) => inR(Date.parse(n.created)) || inR(Date.parse(n.updated)));
    const articlesIn = publicArticles().filter((a) => inR(Date.parse(a.created)) || inR(Date.parse(a.updated)));

    return {
      from, to, gran, rows, timeTotal,
      created: createdList, completed: completedList, archived: archivedList, moves,
      backMoves: moves.filter((m) => m.back),
      perTask: [...perTask.entries()].map(([task, sec]) => ({ task, sec })).sort((a, b) => b.sec - a.sec),
      daily, wip, alive, stuck, avgCycle,
      dist: [...dist.values()].sort((a, b) => (a.done ? 1 : b.done ? -1 : a.pipeline === b.pipeline ? stageIndex(a.pipeline, a.stage) - stageIndex(b.pipeline, b.stage) : a.pipeline.localeCompare(b.pipeline))),
      stageDur: [...stageDur.values()].map((d) => ({ ...d, avg: d.sum / d.n / DAY })),
      themes: [...themes.values()].sort((a, b) => b.time - a.time || b.tasks - a.tasks),
      difficulty: diff,
      notes: notesIn, articles: articlesIn,
      activeTasks: perTask.size,
      activeDays: [...daily.values()].filter((v) => v > 0).length,
    };
  }

  // Même calcul sur la période précédente de même durée (pour les comparaisons).
  function previous(opts) {
    const len = opts.to - opts.from;
    return compute({ ...opts, from: new Date(+opts.from - len), to: new Date(+opts.from) });
  }

  // ------------------------------------------------------------------ formats
  function fmtHours(sec, short) {
    const m = Math.round(sec / 60);
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    if (short || h >= 100) return (Math.round(sec / 360) / 10).toLocaleString(S.langCode) + ' h';
    return h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '');
  }
  const fmtDays = (d) => (d < 1 ? Math.max(1, Math.round(d * 24)) + ' h' : (Math.round(d * 10) / 10).toLocaleString(S.langCode) + (S.langCode.startsWith('fr') ? ' j' : ' d'));

  // ------------------------------------------------------------------ calibrage des estimations
  // Sur les tâches clôturées qui avaient une estimation : temps réel ÷ temps estimé.
  // ratio > 1 : la tâche a pris plus que prévu (sous-estimation).
  const MIN_N = 3;
  function calibration() {
    const sample = allTasks().filter((x) => x.closedAt && x.estimate > 0 && (x.timeTotal || 0) > 0)
      .sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt));
    const group = (list) => {
      const est = list.reduce((a, x) => a + x.estimate, 0), act = list.reduce((a, x) => a + x.timeTotal, 0);
      return { n: list.length, ratio: est ? act / est : null, est, act };
    };
    const all = group(sample);
    const byDiff = new Map(), byTheme = new Map();
    for (let lvl = 1; lvl <= 5; lvl++) byDiff.set(lvl, group(sample.filter((x) => (x.difficulty || 0) === lvl)));
    const themes = new Map();
    for (const x of sample) for (const th of themesOf(x)) {
      const k = norm(th);
      if (!themes.has(k)) themes.set(k, { label: th, list: [] });
      themes.get(k).list.push(x);
    }
    for (const [k, o] of themes) byTheme.set(k, { label: o.label, ...group(o.list) });
    // précision : part des tâches à ±20 % de leur estimation
    const within = sample.filter((x) => Math.abs(x.timeTotal / x.estimate - 1) <= 0.2).length;
    // tendance : seconde moitié comparée à la première (écart à 1)
    let trend = null;
    if (sample.length >= 2 * MIN_N) {
      const h = Math.floor(sample.length / 2), a = group(sample.slice(0, h)), b = group(sample.slice(h));
      trend = { before: a.ratio, after: b.ratio, better: Math.abs(b.ratio - 1) < Math.abs(a.ratio - 1) };
    }
    // durée médiane réelle par difficulté (point de départ quand aucune estimation n'est saisie)
    const median = (arr) => { const s = arr.slice().sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const medianByDiff = new Map();
    for (let lvl = 1; lvl <= 5; lvl++) {
      const done = allTasks().filter((x) => x.closedAt && (x.difficulty || 0) === lvl && x.timeTotal > 0);
      if (done.length >= MIN_N) medianByDiff.set(lvl, { n: done.length, sec: median(done.map((x) => x.timeTotal)) });
    }
    return { sample, all, byDiff, byTheme, within: sample.length ? within / sample.length : null, trend, medianByDiff, MIN_N };
  }
  // Facteur de correction pour une tâche (difficulté et thème), ou null si pas assez d'historique
  function correction(task, cal = calibration()) {
    const d = cal.byDiff.get(task.difficulty || 0), th = themesOf(task).map((x) => cal.byTheme.get(norm(x))).find((o) => o && o.n >= cal.MIN_N);
    const okD = d && d.n >= cal.MIN_N;
    if (okD && th) return { factor: Math.sqrt(d.ratio * th.ratio), basis: 'both', n: d.n + th.n, theme: th.label };
    if (okD) return { factor: d.ratio, basis: 'difficulty', n: d.n };
    if (th) return { factor: th.ratio, basis: 'theme', n: th.n, theme: th.label };
    if (cal.all.n >= cal.MIN_N) return { factor: cal.all.ratio, basis: 'all', n: cal.all.n };
    return null;
  }

  TD.analytics = {
    calibration, correction, publicArticles,
    GRANS, DAY, startOf, addPeriod, buckets, rangeFor, compute, previous, isoWeek,
    stageEntries, completions, stageLabel, stageColor, finalStage, themesOf, allTasks, norm,
    fmtHours, fmtDays, bucketTitle, fmt,
  };
})();
