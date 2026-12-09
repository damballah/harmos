/* ==========================================================================
   Harmos — stand-up automatique : « Hier / Aujourd'hui / Points bloquants »,
   rédigé localement à partir des sessions de chrono, des changements d'étape,
   des clôtures, des échéances et des tâches qui stagnent.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc } = TD;
  const DAY = 86400000;

  const q = (s) => {
    const L = TD.NLG_LANGS && TD.NLG_LANGS[(S.langCode || 'en').split('-')[0]];
    return L ? L.q(s) : '“' + s + '”';
  };
  const fmt = (d, o) => { try { return new Intl.DateTimeFormat(S.langCode, o).format(d); } catch { return d.toDateString(); } };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  // Dernier jour ouvré avant `day` (le vendredi pour un lundi)
  function prevWorkday(day) {
    const d = new Date(day);
    let k = 0;
    do { d.setDate(d.getDate() - 1); } while (!TD.isWorkDay(d) && ++k < 7);
    return d;
  }
  const allTasks = () => S.tasks.concat(S.archives);
  const stageLabel = (pid, sid) => TD.analytics.stageLabel(pid, sid);

  // Activité d'une tâche entre deux instants : temps, changements d'étape, création, clôture
  function activity(task, from, to) {
    const inR = (ms) => ms >= from && ms < to;
    let sec = 0;
    for (const s of task.sessions || []) if (inR(Date.parse(s.start))) sec += s.seconds || 0;
    if (task.timerStart && inR(Date.parse(task.timerStart))) sec += Math.max(0, Math.floor((Date.now() - Date.parse(task.timerStart)) / 1000));
    const parts = [];
    const hist = task.history || [];
    let created = inR(Date.parse(task.created));
    const moves = [];
    hist.forEach((h, i) => {
      if (!h.stage || i === 0 || !inR(Date.parse(h.at))) return;
      const prev = hist.slice(0, i).reverse().find((x) => x.stage);
      const back = prev && prev.pipeline === h.pipeline && TD.analytics.stageEntries ? stageIdx(h.pipeline, h.stage) < stageIdx(h.pipeline, prev.stage) : false;
      moves.push({ stage: h.stage, pipeline: h.pipeline || task.pipeline, back });
    });
    const closed = hist.some((h) => h.event === 'closed' && inR(Date.parse(h.at))) && task.closedAt;
    if (sec >= 60) parts.push(t('su.worked', { d: TD.analytics.fmtHours(sec) }));
    if (created) parts.push(t('su.created'));
    const last = moves[moves.length - 1];
    if (last) parts.push(t(last.back ? 'su.movedBack' : 'su.movedTo', { s: stageLabel(last.pipeline, last.stage) }));
    if (closed) parts.push(t('su.closed'));
    return { sec, parts, moves, closed: !!closed };
  }
  function stageIdx(pid, sid) {
    const p = TD.pipelineById(pid);
    return p ? p.stages.findIndex((s) => s.id === sid) : -1;
  }

  function build(dayInput) {
    const day = startOfDay(dayInput || new Date());
    const isToday = +day === +startOfDay(new Date());
    // jour précédent : le dernier jour où il s'est passé quelque chose (jusqu'à 60 jours en arrière) ;
    // un week-end ou un jour sans activité est donc sauté. À défaut, le dernier jour ouvré.
    const tasksAll = allTasks();
    let prev = null;
    for (let k = 1; k <= 60 && !prev; k++) {
      const d = new Date(day); d.setDate(d.getDate() - k);
      const a = +d, b = a + DAY;
      if (tasksAll.some((x) => activity(x, a, b).parts.length)) prev = d;
    }
    if (!prev) prev = prevWorkday(day);
    const from = +prev, to = +prev + DAY, dayEnd = +day + DAY;
    const sections = [];
    const item = (task, parts) => ({ id: task.id, title: task.title, archived: !!task.archivedAt, parts });

    // --- hier (ou depuis le dernier jour ouvré)
    const yesterday = [];
    for (const task of allTasks()) {
      const a = activity(task, from, to);
      if (a.parts.length) yesterday.push({ task, a });
    }
    yesterday.sort((x, y) => Number(y.a.closed) - Number(x.a.closed) || y.a.sec - x.a.sec);
    const yesterday0 = new Date(day); yesterday0.setDate(yesterday0.getDate() - 1);
    const sameAsYesterday = +prev === +yesterday0;
    const prevLabel = fmt(prev, { weekday: 'long', day: 'numeric', month: 'long' });
    sections.push({
      key: 'y',
      h: t(sameAsYesterday ? 'su.yesterdayOn' : 'su.lastDayOn', { date: prevLabel }),
      items: yesterday.slice(0, 10).map((o) => item(o.task, o.a.parts)),
      more: yesterday.length > 10 ? t('su.moreY', { n: yesterday.length - 10, d: TD.analytics.fmtHours(yesterday.slice(10).reduce((s, o) => s + o.a.sec, 0)) }) : '',
      total: yesterday.length,
      empty: t('su.emptyY'),
    });

    // --- aujourd'hui
    const today = [], seen = new Set();
    const push = (task, parts) => { if (seen.has(task.id)) { today.find((x) => x.id === task.id).parts.push(...parts); return; } seen.add(task.id); today.push(item(task, parts)); };
    const open = S.tasks.filter((x) => !x.closedAt);
    for (const task of open) if (task.timerStart && isToday) push(task, [t('su.running', { t: fmt(new Date(task.timerStart), { hour: '2-digit', minute: '2-digit' }) })]);
    for (const task of open) {
      const a = activity(task, +day, dayEnd);
      if (a.sec >= 60 && !task.timerStart) push(task, [t('su.workedToday', { d: TD.analytics.fmtHours(a.sec) })]);
    }
    const dueDays = (task) => Math.round((TD.dayOf(task.due) - day) / DAY);
    for (const task of open.filter((x) => x.due).sort((a, b) => a.due.localeCompare(b.due))) {
      const n = dueDays(task);
      if (n === 0) push(task, [t('su.dueToday')]);
      else if (n > 0 && n <= 2) push(task, [t('su.dueSoon', { date: fmt(TD.dayOf(task.due), { weekday: 'long' }) })]);
    }
    for (const task of open) if (TD.isFinalStage(task)) push(task, [t('su.toClose')]);
    // tâches actives récemment (3 derniers jours ouvrés), à poursuivre
    const recentFrom = +prevWorkday(prevWorkday(prev));
    const recent = open.map((task) => ({ task, a: activity(task, recentFrom, to) })).filter((o) => o.a.sec > 0 && !seen.has(o.task.id))
      .sort((x, y) => y.a.sec - x.a.sec).slice(0, Math.max(0, 6 - today.length));
    for (const o of recent) push(o.task, [t('su.continue', { s: TD.stageName(TD.stageOf(o.task)) })]);
    sections.push({ key: 't', h: t('su.todayOn', { date: fmt(day, { weekday: 'long', day: 'numeric', month: 'long' }) }), items: today.slice(0, 8), empty: t('su.emptyT') });

    // --- points bloquants
    const blockers = [];
    for (const task of open) {
      const parts = [];
      const di = TD.dueInfo(task);
      if (di && di.state === 'over') parts.push(t('su.bOverdue', { n: -dueDays(task) }));
      const entries = TD.analytics.stageEntries(task), cur = entries[entries.length - 1];
      const days = cur ? Math.floor((Date.now() - cur.start) / DAY) : 0;
      if (cur && days >= TD.cfgN('stuckDays', 7) && !TD.isFinalStage(task)) parts.push(t('su.bStuck', { s: stageLabel(cur.pipeline, cur.stage), n: days }));
      if (task.estimate > 0) {
        const pct = Math.round((TD.spentSeconds(task) / task.estimate - 1) * 100);
        if (pct >= 20) parts.push(t('su.bOverEst', { pct }));
      }
      const a = activity(task, from, to);
      const back = a.moves.filter((m) => m.back).pop();
      if (back) parts.push(t('su.bBack', { s: stageLabel(back.pipeline, back.stage) }));
      if (parts.length) blockers.push({ task, parts, w: parts.length * 100 + (task.difficulty || 0) });
    }
    blockers.sort((a, b) => b.w - a.w);
    sections.push({ key: 'b', h: t('su.blockers'), items: blockers.slice(0, 6).map((o) => item(o.task, o.parts)), empty: t('su.emptyB') });

    return { day, isToday, title: t('su.title', { date: fmt(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }), sections };
  }

  const sep = () => t('su.sep');
  const line = (it) => q(it.title) + sep() + it.parts.join(', ');
  function asText(su) {
    return su.title + '\n\n' + su.sections.map((s) => s.h + '\n' + (s.items.length ? s.items.map((it) => '• ' + line(it)).join('\n') + (s.more ? '\n• ' + s.more : '') : '• ' + s.empty)).join('\n\n') + '\n';
  }
  function asMarkdown(su) {
    return '## ' + su.title + '\n\n' + su.sections.map((s) => '**' + s.h + '**\n\n' + (s.items.length ? s.items.map((it) => '- ' + q(it.title) + ' (' + it.id + ')' + sep() + it.parts.join(', ')).join('\n') : '- _' + s.empty + '_') + (s.more ? '\n- _' + s.more + '_' : '')).join('\n\n') + '\n';
  }
  const ICONS = { y: 'restore', t: 'play', b: 'alert' };
  function toHTML(su) {
    return '<article class="su-doc">' +
      '<h1>' + esc(cap(su.title)) + '</h1>' +
      su.sections.map((s) => '<section class="su-sec su-' + s.key + '"><h2>' + TD.I(ICONS[s.key]) + esc(cap(s.h)) + '<span class="badge">' + (s.total || s.items.length) + '</span></h2>' +
        (s.items.length
          ? '<ul>' + s.items.map((it) => '<li><a href="#" class="sum-ref" data-open="task" data-id="' + esc(it.id) + '">' + esc(q(it.title)) + '</a><span class="su-id">' + esc(it.id) + '</span>' + esc(sep()) + esc(it.parts.join(', ')) + '</li>').join('') + (s.more ? '<li class="hint">' + esc(s.more) + '</li>' : '') + '</ul>'
          : '<p class="hint">' + esc(s.empty) + '</p>') +
        '</section>').join('') +
    '</article>';
  }

  TD.standup = { build, asText, asMarkdown, toHTML, line };
})();
