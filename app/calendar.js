/* ==========================================================================
   Harmos — vue « Calendrier » : échéances des tâches sur un mois.
   Glisser une tâche sur un autre jour change son échéance ; la colonne
   « Sans échéance » permet d'en donner une par glisser-déposer.
   Double-clic sur un jour : nouvelle tâche avec cette échéance.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, toast, fail } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  S.cal = { month: null, pipeline: null, showClosed: true, q: '' };
  const MAX_PER_DAY = 10;

  function monthStart(d) { const x = new Date(d); x.setDate(1); x.setHours(0, 0, 0, 0); return x; }
  const fmt = (d, o) => { try { return new Intl.DateTimeFormat(S.langCode, o).format(d); } catch { return d.toDateString(); } };

  function chip(task) {
    const st = TD.stageOf(task), info = TD.dueInfo(task);
    const cls = task.closedAt ? 'closed' : info ? info.state : '';
    return '<div class="cal-task ' + cls + '" draggable="true" data-id="' + esc(task.id) + '" style="--c:' + esc(st.color) + '" title="' + esc(task.id + ' · ' + task.title + ' — ' + TD.stageName(st)) + '">' +
      (task.closedAt ? I('check') : '') + '<span class="ell">' + esc(task.title) + '</span></div>';
  }

  TD.views.calendar = (view) => {
    const C = S.cal;
    if (!C.month) C.month = monthStart(new Date());
    // par défaut : le pipeline marqué « par défaut » (« Tous les pipelines » reste au choix dans la liste)
    if (C.pipeline == null || (C.pipeline && !S.pipelines.some((p) => p.id === C.pipeline))) C.pipeline = S.config.defaultPipeline || '';
    const tasks = S.tasks.filter((x) => (!C.pipeline || x.pipeline === C.pipeline) && (C.showClosed || !x.closedAt));
    const byDay = new Map();
    tasks.filter((x) => x.due).forEach((x) => { if (!byDay.has(x.due)) byDay.set(x.due, []); byDay.get(x.due).push(x); });
    for (const list of byDay.values()) list.sort((a, b) => (a.closedAt ? 1 : 0) - (b.closedAt ? 1 : 0) || (b.difficulty || 0) - (a.difficulty || 0));

    // grille : 6 semaines commençant le lundi
    const first = new Date(C.month);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const todayIso = TD.isoDay(new Date());
    const days = [];
    for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
    const dayNames = days.slice(0, 7).map((d) => fmt(d, { weekday: 'short' }));

    const overdue = S.tasks.filter((x) => { const i = TD.dueInfo(x); return i && i.state === 'over'; }).length;
    const noDue = tasks.filter((x) => !x.due && !x.closedAt && (!C.q || (x.title + ' ' + x.id).toLowerCase().includes(C.q.toLowerCase())));
    const pipes = S.pipelines.map((p) => '<option value="' + esc(p.id) + '"' + (C.pipeline === p.id ? ' selected' : '') + '>' + esc(TD.pipelineName(p)) + (p.id === S.config.defaultPipeline ? ' · ' + esc(t('pipelines.default')) : '') + '</option>').join('');

    view.innerHTML =
      '<div class="cal">' +
        '<div class="cal-head">' +
          '<button class="icon-btn" data-c="prev" title="' + esc(t('cal.prev')) + '">' + I('left') + '</button>' +
          '<h2 class="cal-title">' + esc(fmt(C.month, { month: 'long', year: 'numeric' })) + '</h2>' +
          '<button class="icon-btn" data-c="next" title="' + esc(t('cal.next')) + '">' + I('right') + '</button>' +
          '<button class="btn sm ghost" data-c="today"' + (+C.month === +monthStart(new Date()) ? ' disabled' : '') + '>' + esc(t('rep.today')) + '</button>' +
          (overdue ? '<button type="button" class="chip due over cal-late" data-c="late" title="' + esc(t('cal.lateHint')) + '">' + I('alert') + '<span>' + esc(t('cal.overdue', { n: overdue })) + '</span></button>' : '') +
          '<span class="spacer"></span>' +
          '<label class="cal-check"><input type="checkbox" id="cal-closed"' + (C.showClosed ? ' checked' : '') + '>' + esc(t('cal.showClosed')) + '</label>' +
          '<select class="select sm" id="cal-pipe"><option value="">' + esc(t('list.allPipelines')) + '</option>' + pipes + '</select>' +
        '</div>' +
        '<div class="cal-body">' +
          '<div class="cal-grid">' +
            dayNames.map((n) => '<div class="cal-dow">' + esc(n) + '</div>').join('') +
            days.map((d) => {
              const iso = TD.isoDay(d), list = byDay.get(iso) || [];
              const out = d.getMonth() !== C.month.getMonth(), we = !TD.isWorkDay(d);
              const more = list.length - MAX_PER_DAY;
              return '<div class="cal-day' + (out ? ' out' : '') + (we ? ' we' : '') + (iso === todayIso ? ' today' : '') + (iso < todayIso ? ' past' : '') + '" data-day="' + iso + '" title="' + esc(t('cal.dblHint')) + '">' +
                '<div class="cal-num">' + d.getDate() + '</div>' +
                '<div class="cal-list">' + list.slice(0, MAX_PER_DAY).map(chip).join('') +
                  (more > 0 ? '<button class="cal-more" data-more="' + iso + '">' + esc(t('cal.more', { n: more })) + '</button>' : '') + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
          '<aside class="cal-side" data-day="">' +
            '<h3>' + I('list') + esc(t('cal.noDue')) + '<span class="badge">' + noDue.length + '</span></h3>' +
            '<p class="hint">' + esc(t('cal.noDueHint')) + '</p>' +
            '<div class="search">' + I('search') + '<input class="input" type="search" id="cal-q" value="' + esc(C.q) + '" placeholder="' + esc(t('list.search')) + '"></div>' +
            '<div class="cal-side-list">' + (noDue.length ? noDue.map(chip).join('') : '<p class="hint">' + esc(t('cal.noneLeft')) + '</p>') + '</div>' +
          '</aside>' +
        '</div>' +
      '</div>';

    // --- navigation et filtres
    const rerender = () => TD.render();
    $$('[data-c]', view).forEach((b) => (b.onclick = () => {
      const c = b.dataset.c;
      if (c === 'late') return showLate();
      if (c === 'today') C.month = monthStart(new Date());
      else { const m = new Date(C.month); m.setMonth(m.getMonth() + (c === 'next' ? 1 : -1)); C.month = m; }
      TD.render(true);
    }));
    $('#cal-pipe', view).onchange = (e) => { C.pipeline = e.target.value; rerender(); };
    $('#cal-closed', view).onchange = (e) => { C.showClosed = e.target.checked; rerender(); };
    const q = $('#cal-q', view);
    q.oninput = () => { C.q = q.value; rerender(); const n = $('#cal-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };

    // --- ouverture, création
    view.querySelector('.cal').onclick = (e) => {
      const more = e.target.closest('[data-more]');
      if (more) return showDay(more.dataset.more, byDay.get(more.dataset.more) || []);
      const tk = e.target.closest('.cal-task');
      if (tk) TD.openEditor(tk.dataset.id);
    };
    view.querySelector('.cal-grid').ondblclick = (e) => {
      if (e.target.closest('.cal-task, .cal-more')) return;
      const day = e.target.closest('[data-day]');
      if (day) TD.openEditor(null, { due: day.dataset.day, pipeline: C.pipeline || undefined });
    };

    // --- glisser-déposer : change l'échéance (ou la retire sur la colonne de droite)
    let dragId = null;
    view.ondragstart = ((e) => {
      const tk = e.target.closest('.cal-task'); if (!tk) return;
      dragId = tk.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
      setTimeout(() => tk.classList.add('dragging'), 0);
    });
    view.ondragend = (() => { dragId = null; $$('.drop', view).forEach((x) => x.classList.remove('drop')); $$('.dragging', view).forEach((x) => x.classList.remove('dragging')); });
    view.ondragover = ((e) => {
      const zone = dragId && e.target.closest('[data-day]'); if (!zone) return;
      e.preventDefault();
      $$('.drop', view).forEach((x) => x !== zone && x.classList.remove('drop'));
      zone.classList.add('drop');
    });
    view.ondrop = (async (e) => {
      const zone = dragId && e.target.closest('[data-day]'); if (!zone) return;
      e.preventDefault();
      const id = dragId, due = zone.dataset.day;
      const task = S.tasks.find((x) => x.id === id);
      if (!task || (task.due || '') === due) return;
      try {
        TD.upsertTask(await api('PUT', '/api/tasks/' + id, { due }));
        toast(due ? t('cal.moved', { date: TD.fmtDay(due, { weekday: 'long', day: 'numeric', month: 'long' }) }) : t('cal.cleared'));
        TD.render();
      } catch (err) { fail(err); }
    });
  };

  // Liste des tâches en retard, de la plus ancienne échéance à la plus récente
  function showLate() {
    const late = S.tasks.filter((x) => { const i = TD.dueInfo(x); return i && i.state === 'over'; }).sort((a, b) => a.due.localeCompare(b.due));
    const m = TD.modal('<h3>' + I('alert') + ' ' + esc(t('cal.lateTitle', { n: late.length })) + '</h3>' +
      '<div class="late-list">' + late.map((x) => {
        const d = -TD.dueInfo(x).days, st = TD.stageOf(x);
        return '<button class="late-row" data-id="' + esc(x.id) + '" style="--c:' + esc(st.color) + '">' +
          '<span class="late-main"><b class="ell">' + esc(x.title) + '</b><span class="hint">' + esc(x.id + ' · ' + TD.stageName(st) + ' · ' + t('due.on', { date: TD.fmtDay(x.due, { weekday: 'long', day: 'numeric', month: 'long' }) })) + '</span></span>' +
          '<span class="chip due over">' + esc(t(d === 1 ? 'due.lateDays1' : 'due.lateDays', { n: d })) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="actions"><button class="btn primary" data-a="close">' + esc(t('viewer.close')) + '</button></div>');
    m.dlg.classList.add('late-dlg');
    m.dlg.onclick = (e) => {
      const r = e.target.closest('.late-row');
      if (r) { m.close(); TD.openEditor(r.dataset.id); }
      if (e.target.closest('[data-a="close"]')) m.close();
    };
  }

  // Toutes les tâches d'un jour (quand elles ne tiennent pas dans la case)
  function showDay(iso, list) {
    const m = TD.modal('<h3>' + esc(TD.fmtDay(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '</h3>' +
      '<div class="cal-daylist">' + list.map(chip).join('') + '</div>' +
      '<div class="actions"><button class="btn" data-a="new">' + I('plus') + esc(t('task.new')) + '</button><button class="btn primary" data-a="close">' + esc(t('viewer.close')) + '</button></div>');
    m.dlg.onclick = (e) => {
      const tk = e.target.closest('.cal-task');
      if (tk) { m.close(); TD.openEditor(tk.dataset.id); }
      const a = e.target.closest('[data-a]');
      if (a && a.dataset.a === 'close') m.close();
      if (a && a.dataset.a === 'new') { m.close(); TD.openEditor(null, { due: iso }); }
    };
  }
})();
