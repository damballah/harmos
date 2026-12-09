/* ==========================================================================
   Harmos — vue « Rapports » : tableau de bord (graphiques), résumés rédigés,
   exports (PDF via impression, HTML autonome, PNG par graphique, CSV en .zip, PowerPoint)
   et mode présentation plein écran.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, toast, fail } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const A = TD.analytics, C = TD.charts;

  S.rep = { mode: 'dash', range: '6m', gran: '', pipeline: '', custom: { from: '', to: '' }, sumGran: 'week', sumAnchor: Date.now(), variant: 0, standDay: Date.now() };
  const RANGES = ['7d', '30d', '3m', '6m', '12m', 'year', 'lastyear', 'all', 'custom'];

  // Sonde pour la palette « Paper » (impression et export HTML lisibles sur fond blanc)
  let probe = null;
  function paperPal() {
    if (!probe) { probe = document.createElement('div'); probe.dataset.theme = 'blue-gold-light'; probe.hidden = true; document.body.append(probe); }
    return C.palette(probe);
  }
  const H = (sec) => A.fmtHours(sec);
  const hoursFmt = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString(S.langCode) + ' h';
  const intFmt = (v) => String(Math.round(v));
  const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

  function currentRange() {
    const r = A.rangeFor(S.rep.range, S.rep.custom);
    if (S.rep.gran) r.gran = S.rep.gran;
    // garde-fou : pas plus de ~400 colonnes
    const n = A.buckets(r.from, r.to, r.gran).length;
    if (n > 400) r.gran = 'month';
    return { ...r, pipeline: S.rep.pipeline };
  }
  const rangeLabel = (r) => A.fmt(r.from, { day: 'numeric', month: 'short', year: 'numeric' }) + ' – ' + A.fmt(new Date(r.to - 1), { day: 'numeric', month: 'short', year: 'numeric' });

  // ------------------------------------------------------------------ contenu du tableau de bord
  // Variation d'un indicateur : texte localisé et sens (up = favorable, down = défavorable)
  function deltaOf(k) {
    if (k.delta == null) return null;
    const good = k.invert ? k.delta <= 0 : k.delta >= 0;
    let txt;
    try { txt = new Intl.NumberFormat(S.langCode, { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 0 }).format(k.delta / 100); }
    catch { txt = (k.delta > 0 ? '+' : '') + k.delta + ' %'; }
    return { txt, trend: k.delta === 0 ? '' : good ? 'up' : 'down' };
  }
  function kpiHTML(k) {
    const dl = deltaOf(k);
    const d = dl ? '<span class="kpi-d ' + dl.trend + '">' + esc(dl.txt) + '</span>' : '';
    return '<div class="kpi"><span class="kpi-l">' + esc(k.label) + '</span><span class="kpi-v">' + esc(String(k.value)) + '</span>' + d + '</div>';
  }

  function charts(D, pal, wideW = 1240) {
    const rows = D.rows, labels = rows.map((r) => r.label), titles = rows.map((r) => r.title);
    const multi = new Set(D.dist.filter((d) => !d.done).map((d) => d.pipeline)).size > 1;
    const stageName = (p, s) => (multi ? (TD.pipelineById(p) ? (TD.pipelineById(p).name || t(TD.pipelineById(p).key)) + ' · ' : '') : '') + A.stageLabel(p, s);
    const out = [];
    out.push({ id: 'time', wide: true, title: t('rep.cTime'), sub: t('rep.cTimeSub', { g: t('rep.g_' + D.gran).toLowerCase() }),
      html: C.bar({ pal, width: wideW, height: 260, labels, titles, series: [{ name: t('rep.hours'), values: rows.map((r) => r.time / 3600), color: pal.accent }], fmt: hoursFmt, title: t('rep.cTime') }) });
    out.push({ id: 'flow', title: t('rep.cFlow'), sub: t('rep.cFlowSub'),
      html: C.line({ pal, labels, titles, area: true, integer: true, fmt: intFmt, title: t('rep.cFlow'),
        series: [{ name: t('rep.created'), values: rows.map((r) => r.created), color: pal.series[2] }, { name: t('rep.completed'), values: rows.map((r) => r.completed), color: pal.success }] }) });
    out.push({ id: 'dist', title: t('rep.cDist'), sub: t('rep.cDistSub'),
      html: C.donut({ pal, fmt: intFmt, centerSub: t('rep.tasksLc'), emptyText: t('rep.noData'), title: t('rep.cDist'),
        items: D.dist.map((d) => (d.done ? { label: t('rep.completed'), value: d.count, color: pal.muted } : { label: stageName(d.pipeline, d.stage), value: d.count, color: A.stageColor(d.pipeline, d.stage) })) }) });
    const sd = D.stageDur.slice().sort((a, b) => b.avg - a.avg);
    out.push({ id: 'stages', title: t('rep.cStages'), sub: t('rep.cStagesSub'),
      html: C.hbar({ pal, fmt: (v) => TD.nlg.fmtDays(v), emptyText: t('rep.noData'), title: t('rep.cStages'),
        items: sd.map((d) => ({ label: stageName(d.pipeline, d.stage), value: d.avg, color: A.stageColor(d.pipeline, d.stage), sub: t('rep.passages', { n: d.n }) })) }) });
    out.push({ id: 'top', title: t('rep.cTop'), sub: t('rep.cTopSub'),
      html: C.hbar({ pal, fmt: H, emptyText: t('rep.noData'), title: t('rep.cTop'),
        items: D.perTask.slice(0, 10).map((p) => ({ label: p.task.title, value: p.sec, color: pal.accent, sub: p.task.id })) }) });
    const th = D.themes.slice(0, 8);
    const byTime = th.some((x) => x.time);
    out.push({ id: 'themes', title: t('rep.cThemes'), sub: t('rep.cThemesSub'),
      html: C.hbar({ pal, fmt: byTime ? H : intFmt, emptyText: t('rep.noData'), title: t('rep.cThemes'),
        items: th.map((x, i) => ({ label: x.label, value: byTime ? x.time : x.tasks, color: pal.series[(i + 1) % pal.series.length], sub: t('rep.nTasks', { n: x.tasks }) })) }) });
    out.push({ id: 'diff', title: t('rep.cDiff'), sub: t('rep.cDiffSub'),
      html: C.bar({ pal, labels: D.difficulty.map((d) => '★'.repeat(d.level)), titles: D.difficulty.map((d) => '★'.repeat(d.level) + ' · ' + t('rep.avg') + ' ' + H(d.avg)),
        series: [{ name: t('rep.tasks'), values: D.difficulty.map((d) => d.tasks), color: pal.series[3] }], fmt: intFmt, integer: true, height: 200, title: t('rep.cDiff') }) });
    // calibrage des estimations (depuis le début, toutes les tâches clôturées estimées)
    const cal = A.calibration();
    const estItems = [];
    if (cal.all.n) estItems.push({ label: t('est.all'), value: cal.all.ratio * 100, color: pal.accent, sub: t('rep.nTasks', { n: cal.all.n }) });
    for (let l = 1; l <= 5; l++) {
      const g = cal.byDiff.get(l);
      if (g.n) estItems.push({ label: '★'.repeat(l), value: g.ratio * 100, sub: t('rep.nTasks', { n: g.n }),
        color: g.ratio > 1.1 ? pal.danger : g.ratio < 0.9 ? pal.series[5] : pal.success });
    }
    out.push({ id: 'est', wide: true, title: t('est.cTitle'), sub: t('est.cSub'),
      html: C.hbar({ pal, width: wideW, fmt: (v) => Math.round(v) + ' %', emptyText: t('est.empty'), title: t('est.cTitle'), items: cal.all.n ? estItems : [] }) });
    out.push({ id: 'docs', wide: true, title: t('rep.cDocs'), sub: t('rep.cDocsSub'),
      html: C.bar({ pal, width: wideW, labels, titles, stacked: true, integer: true, fmt: intFmt, height: 200, title: t('rep.cDocs'),
        series: [{ name: t('nav.notes'), values: rows.map((r) => r.notes), color: pal.series[5] }, { name: t('rep.articles'), values: rows.map((r) => r.articles), color: pal.series[4] }] }) });
    const days = [];
    for (let i = 0; i < 7; i++) days.push(A.fmt(new Date(2024, 0, 1 + i), { weekday: 'short' }));
    out.push({ id: 'heat', wide: true, title: t('rep.cHeat'), sub: t('rep.cHeatSub'),
      html: C.heat({ pal, from: new Date(D.from), to: new Date(Math.min(D.to, A.addPeriod(A.startOf(new Date(), 'day'), 'day'))), values: D.daily, fmt: H, dayNames: days, title: t('rep.cHeat') }) });
    return out;
  }

  function dashboardHTML(r, pal, forExport, wideW) {
    const D = A.compute(r), P0 = A.previous(r);
    const kpis = [
      { label: t('rep.kTime'), value: H(D.timeTotal), delta: pct(D.timeTotal, P0.timeTotal) },
      { label: t('rep.kCreated'), value: D.created.length, delta: pct(D.created.length, P0.created.length) },
      { label: t('rep.kCompleted'), value: D.completed.length, delta: pct(D.completed.length, P0.completed.length) },
      { label: t('rep.kMoves'), value: D.moves.length, delta: pct(D.moves.length, P0.moves.length) },
      { label: t('rep.kWip'), value: D.wip.length, delta: null },
      { label: t('rep.kCycle'), value: D.avgCycle != null ? TD.nlg.fmtDays(D.avgCycle) : '—', delta: D.avgCycle != null && P0.avgCycle ? pct(D.avgCycle, P0.avgCycle) : null, invert: true },
    ];
    const hl = TD.nlg.highlights(D, P0);
    // calibrage : une phrase quand l'historique est suffisant
    const cal = A.calibration();
    if (cal.all.n >= cal.MIN_N && Math.abs(cal.all.ratio - 1) >= 0.05) {
      const cmp = (r) => t(r > 1 ? 'est.more' : 'est.less', { pct: Math.round(Math.abs(r - 1) * 100) });
      hl.push(t('est.hl', { cmp: cmp(cal.all.ratio), n: cal.all.n, p: Math.round(cal.within * 100) }));
      let worst = null;
      for (const [lvl, g] of cal.byDiff) if (g.n >= cal.MIN_N && (!worst || Math.abs(g.ratio - 1) > Math.abs(worst.g.ratio - 1))) worst = { lvl, g };
      if (worst && Math.abs(worst.g.ratio - 1) >= 0.15) hl.push(t('est.hlWorst', { d: '★'.repeat(worst.lvl), cmp: cmp(worst.g.ratio) }));
    }
    const cs = charts(D, pal, wideW);
    const html =
      '<div class="kpis">' + kpis.map(kpiHTML).join('') + '</div>' +
      (hl.length ? '<section class="rep-card wide hl"><div class="rc-head"><div><h3>' + I('flag') + esc(t('rep.highlights')) + '</h3><span class="hint">' + esc(t('rep.highlightsSub')) + '</span></div></div><ul>' + hl.map((x) => '<li>' + TD.nlg.toHTML(x) + '</li>').join('') + '</ul></section>' : '') +
      '<div class="rep-grid">' + cs.map((c) =>
        '<section class="rep-card' + (c.wide ? ' wide' : '') + '" data-chart="' + c.id + '">' +
          '<div class="rc-head"><div><h3>' + esc(c.title) + '</h3><span class="hint">' + esc(c.sub) + '</span></div>' +
          (forExport ? '' : '<div class="rc-tools"><button class="icon-btn sm" data-png="' + c.id + '" title="' + esc(t('rep.png')) + '">' + I('download') + '</button>' +
            '<button class="icon-btn sm" data-zoom="' + c.id + '" title="' + esc(t('rep.zoom')) + '">' + I('fullscreen') + '</button></div>') + '</div>' +
          c.html + '</section>').join('') + '</div>';
    return { html, D, P0, kpis, hl, charts: cs };
  }

  // ------------------------------------------------------------------ agrandir un graphique du tableau de bord
  // La carte s'envole de sa place vers le centre de l'écran (animation FLIP), puis y revient.
  function zoomCard(card) {
    if (document.querySelector('.zoom-card')) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const back = document.createElement('div'); back.className = 'zoom-back';
    const z = card.cloneNode(true); z.classList.add('zoom-card'); z.removeAttribute('data-chart');
    z.style.animation = 'none';
    const tools = z.querySelector('.rc-tools');
    if (tools) tools.innerHTML = '<button class="icon-btn sm" data-zpng title="' + esc(t('rep.png')) + '">' + I('download') + '</button>' +
      '<button class="icon-btn sm" data-unzoom title="' + esc(t('rep.unzoom')) + '">' + I('close') + '</button>';
    document.body.append(back, z);
    // taille finale : la plus grande qui tienne dans l'écran (le graphique s'agrandit avec la largeur)
    const vw = innerWidth, vh = innerHeight;
    let w = Math.min(1800, vw * 0.94);                // le plus grand possible : limité par la largeur, puis par la hauteur
    z.style.width = w + 'px';
    for (let i = 0; i < 3; i++) {
      const h = z.offsetHeight;
      if (h <= vh * 0.92) break;
      w = Math.max(320, w * (vh * 0.92) / h);
      z.style.width = w + 'px';
    }
    const h = z.offsetHeight, left = (vw - w) / 2, top = Math.max(12, (vh - h) / 2);
    Object.assign(z.style, { left: left + 'px', top: top + 'px' });
    const from = card.getBoundingClientRect();
    const fromT = 'translate(' + (from.left - left) + 'px,' + (from.top - top) + 'px) scale(' + (from.width / w) + ',' + (from.height / h) + ')';
    card.style.visibility = 'hidden';
    const dur = reduce ? 1 : 420;
    z.animate([{ transform: fromT, borderRadius: '14px' }, { transform: 'none' }], { duration: dur, easing: 'cubic-bezier(.2,.8,.2,1)' });
    back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, fill: 'forwards' });
    let closing = false;
    const close = () => {
      if (closing) return; closing = true;
      document.removeEventListener('keydown', onKey, true);
      const to = card.isConnected ? card.getBoundingClientRect() : from;
      const toT = 'translate(' + (to.left - left) + 'px,' + (to.top - top) + 'px) scale(' + (to.width / w) + ',' + (to.height / h) + ')';
      const a = z.animate([{ transform: 'none' }, { transform: toT }], { duration: reduce ? 1 : 360, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduce ? 1 : 360, fill: 'forwards' });
      a.onfinish = () => { card.style.visibility = ''; z.remove(); back.remove(); };
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    back.onclick = close;
    z.onclick = (e) => {
      if (e.target.closest('[data-unzoom]')) return close();
      if (e.target.closest('[data-zpng]')) C.toPng(card, C.palette(), 'Harmos-' + card.dataset.chart).catch(fail);
    };
  }

  // ------------------------------------------------------------------ résumé
  function summaryHTML(sum, pal) {
    const now = Date.now();
    return '<article class="sum-doc">' +
      '<div class="sum-meta">' + I('calendar') + esc(rangeLabel(sum)) + (sum.isCurrent ? '<span class="tag">' + esc(t('sum.current')) + '</span>' : '') + '</div>' +
      '<h1>' + esc(sum.title) + '</h1>' +
      '<div class="kpis small">' + sum.kpis.map(kpiHTML).join('') + '</div>' +
      (sum.spark && sum.spark.values.some((v) => v) ? '<div class="sum-spark">' + C.spark(sum.spark.values, pal) + '<div class="sum-spark-l"><span>' + esc(sum.spark.labels[0]) + '</span><span>' + esc(t('sum.sparkLabel')) + '</span><span>' + esc(sum.spark.labels[sum.spark.labels.length - 1]) + '</span></div></div>' : '') +
      sum.sections.map((s) => '<h2>' + esc(s.h) + '</h2>' + s.paras.map((p) => '<p>' + TD.nlg.toHTML(p) + '</p>').join('')).join('') +
      '<p class="sum-foot">' + I('lock') + esc(t('sum.generated', { date: A.fmt(new Date(now), { dateStyle: 'long', timeStyle: 'short' }) })) + '</p>' +
    '</article>';
  }

  // ------------------------------------------------------------------ vue
  TD.views.reports = (view) => {
    const R = S.rep;
    const hasData = A.allTasks().length > 0;
    const pipes = S.pipelines.map((p) => '<option value="' + esc(p.id) + '"' + (R.pipeline === p.id ? ' selected' : '') + '>' + esc(p.name || t(p.key)) + '</option>').join('');
    const r = currentRange();
    const grans = A.GRANS.map((g) => '<button type="button" data-g="' + g + '" class="' + (r.gran === g ? 'on' : '') + '">' + esc(t('rep.g_' + g)) + '</button>').join('');
    view.innerHTML =
      '<div class="reports">' +
        '<div class="rep-head">' +
          '<div class="seg rep-mode"><button type="button" data-mode="dash" class="' + (R.mode === 'dash' ? 'on' : '') + '" title="' + esc(t('rep.dashboard')) + '">' + I('chart') + '<span class="lbl">' + esc(t('rep.dashboard')) + '</span></button>' +
            '<button type="button" data-mode="sum" class="' + (R.mode === 'sum' ? 'on' : '') + '" title="' + esc(t('rep.summaries')) + '">' + I('note') + '<span class="lbl">' + esc(t('rep.summaries')) + '</span></button>' +
            '<button type="button" data-mode="stand" class="' + (R.mode === 'stand' ? 'on' : '') + '" title="' + esc(t('su.hint')) + '">' + I('present') + '<span class="lbl">' + esc(t('su.mode')) + '</span></button></div>' +
          (R.mode === 'stand'
            ? '<div class="sum-nav"><button class="icon-btn sm" data-x="sprev" title="' + esc(t('su.prevDay')) + '">' + I('left') + '</button><span id="su-label"></span><button class="icon-btn sm" data-x="snext" title="' + esc(t('su.nextDay')) + '">' + I('right') + '</button></div>' +
              '<button class="btn sm ghost" data-x="stoday">' + esc(t('rep.today')) + '</button>' +
              exportGroup()
          : R.mode === 'dash'
            ? '<select class="select sm" id="rp-range">' + RANGES.map((k) => '<option value="' + k + '"' + (R.range === k ? ' selected' : '') + '>' + esc(t('rep.r_' + k)) + '</option>').join('') + '</select>' +
              (R.range === 'custom' ? '<input type="date" class="input sm" id="rp-from" value="' + esc(R.custom.from) + '"><input type="date" class="input sm" id="rp-to" value="' + esc(R.custom.to) + '">' : '') +
              '<div class="seg" id="rp-gran">' + grans + '</div>' +
              '<select class="select sm" id="rp-pipe"><option value="">' + esc(t('list.allPipelines')) + '</option>' + pipes + '</select>' +
              '<button class="btn sm" data-x="present" title="' + esc(t('rep.present')) + '">' + I('present') + '<span class="lbl">' + esc(t('rep.present')) + '</span></button>' +
              exportGroup('<button type="button" data-x="xcsv" title="' + esc(t('rep.csvHint')) + '">CSV</button>')
            : '<div class="seg" id="sm-gran">' + A.GRANS.map((g) => '<button type="button" data-sg="' + g + '" class="' + (R.sumGran === g ? 'on' : '') + '">' + esc(t('rep.p_' + g)) + '</button>').join('') + '</div>' +
              '<div class="sum-nav"><button class="icon-btn sm" data-x="prev">' + I('left') + '</button><span id="sm-label"></span><button class="icon-btn sm" data-x="next">' + I('right') + '</button></div>' +
              '<button class="btn sm ghost" data-x="today" title="' + esc(t('rep.todayHint')) + '">' + esc(t('rep.today')) + '</button>' +
              '<button class="btn sm" data-x="regen" title="' + esc(t('sum.regenHint')) + '">' + I('restore') + '<span class="lbl">' + esc(t('sum.regen')) + '</span></button>' +
              exportGroup()) +
        '</div>' +
        '<div class="rep-sub hint" id="rp-sub"></div>' +
        '<div class="rep-body" id="rp-body"></div>' +
      '</div>';

    const body = $('#rp-body', view), sub = $('#rp-sub', view);
    let current = null;
    if (!hasData) {
      body.innerHTML = '<div class="empty"><div class="big">' + I('chart') + '</div><h3>' + esc(t('rep.emptyTitle')) + '</h3><p>' + esc(t('rep.emptyHint')) + '</p>' +
        (S.testdataEnabled ? '<button class="btn primary" data-x="testdata">' + I('plus') + esc(t('test.button')) + '</button>' : '') + '</div>';
    } else if (R.mode === 'stand') {
      const su = TD.standup.build(new Date(R.standDay));
      current = su;
      $('#su-label', view).textContent = A.fmt(su.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      $('[data-x="snext"]', view).disabled = su.isToday;
      $('[data-x="stoday"]', view).disabled = su.isToday;
      sub.textContent = t('su.sub');
      body.innerHTML = TD.standup.toHTML(su);
    } else if (R.mode === 'dash') {
      current = dashboardHTML(r, C.palette());
      sub.textContent = rangeLabel(r) + ' · ' + t('rep.groupedBy', { g: t('rep.g_' + r.gran).toLowerCase() }) + ' · ' + t('rep.comparedPrev');
      body.innerHTML = current.html;
    } else {
      const sum = TD.nlg.summary(R.sumGran, new Date(R.sumAnchor), R.variant);
      current = sum;
      $('#sm-label', view).textContent = A.bucketTitle(sum.from, sum.to, R.sumGran);
      $('[data-x="next"]', view).disabled = +sum.to > Date.now();
      $('[data-x="today"]', view).disabled = Date.now() >= +sum.from && Date.now() < +sum.to;   // déjà sur la période en cours
      body.innerHTML = summaryHTML(sum, C.palette());
    }

    // --- événements
    const rerender = () => TD.render();
    $$('[data-mode]', view).forEach((b) => (b.onclick = () => { R.mode = b.dataset.mode; rerender(); }));
    const rg = $('#rp-range', view);
    if (rg) rg.onchange = () => { R.range = rg.value; R.gran = ''; if (R.range === 'custom' && !R.custom.from) { const x = A.rangeFor('30d'); R.custom = { from: isoDay(x.from), to: isoDay(new Date(x.to - 1)) }; } rerender(); };
    ['from', 'to'].forEach((k) => { const el = $('#rp-' + k, view); if (el) el.onchange = () => { R.custom[k] = el.value; R.gran = ''; rerender(); }; });
    $$('[data-g]', view).forEach((b) => (b.onclick = () => { R.gran = b.dataset.g; rerender(); }));
    const pp = $('#rp-pipe', view);
    if (pp) pp.onchange = () => { R.pipeline = pp.value; rerender(); };
    $$('[data-sg]', view).forEach((b) => (b.onclick = () => { R.sumGran = b.dataset.sg; R.variant = 0; rerender(); }));

    view.querySelector('.reports').onclick = async (e) => {
      const zb = e.target.closest('[data-zoom]');
      if (zb) { const card = $('[data-chart="' + zb.dataset.zoom + '"]', view); if (card) zoomCard(card); return; }
      const png = e.target.closest('[data-png]');
      if (png) {
        const card = $('[data-chart="' + png.dataset.png + '"]', view);
        if (card) C.toPng(card, C.palette(), 'Harmos-' + png.dataset.png).catch(fail);
        return;
      }
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const x = b.dataset.x;
      if (x === 'testdata') return TD.openTestData();
      if (x === 'present') return present(r);
      if (x.startsWith('x') && current) {
        if (b.disabled) return;
        b.disabled = true;
        try { await runExport(x.slice(1), R.mode, current, r); }
        catch (err) { fail(err); }
        finally { b.disabled = false; }
        return;
      }
      if (x === 'prev' || x === 'next') { R.sumAnchor = +A.addPeriod(current.from, R.sumGran, x === 'prev' ? -1 : 1); R.variant = 0; return rerender(); }
      if (x === 'today') { R.sumAnchor = Date.now(); R.variant = 0; return rerender(); }
      if (x === 'sprev' || x === 'snext') { const d = new Date(R.standDay); d.setDate(d.getDate() + (x === 'sprev' ? -1 : 1)); R.standDay = +d; return rerender(); }
      if (x === 'stoday') { R.standDay = Date.now(); return rerender(); }
      if (x === 'regen') { R.variant++; return rerender(); }
    };
  };

  // ------------------------------------------------------------------ barre d'export commune aux trois modes
  // Même boutons, même ordre, même aspect : Copier · PDF · Word · PowerPoint · HTML · Markdown · TXT (+ CSV pour le tableau de bord)
  function exportGroup(extra = '') {
    const B = [['pdf', 'PDF'], ['docx', 'DOCX'], ['pptx', 'PPTX'], ['html', 'HTML'], ['md', 'MD'], ['txt', 'TXT']];
    return '<div class="rep-exp"><button class="icon-btn sm" data-x="xcopy" title="' + esc(t('rep.x_copy')) + '">' + I('copy') + '</button>' +
      '<div class="seg rep-fmt" title="">' + I('download') +
      B.map(([k, label]) => '<button type="button" data-x="x' + k + '" title="' + esc(t('rep.x_' + k)) + '">' + label + '</button>').join('') + extra + '</div></div>';
  }
  const kpiLine = (k) => { const d = deltaOf(k); return [k.label, String(k.value) + (d && d.txt ? ' (' + d.txt + ')' : '')]; };
  // Document générique (titre, informations, sections) pour Word, texte, Markdown et copie
  function specFor(mode, cur, r) {
    const app = S.config.appTitle || 'Harmos';
    if (mode === 'dash') {
      const d = dashboardHTML(r, paperPal(), true);
      return { title: t('rep.reportTitle'), subtitle: rangeLabel(r) + ' · ' + t('rep.groupedBy', { g: t('rep.g_' + r.gran).toLowerCase() }),
        meta: d.kpis.map(kpiLine), sections: [{ h: t('rep.highlights'), items: d.hl.map((h) => TD.nlg.toText(h)), empty: '—' }],
        footer: app + ' · ' + t('rep.generatedOn', { date: A.fmt(new Date(), { dateStyle: 'long', timeStyle: 'short' }) }) };
    }
    if (mode === 'sum') {
      return { title: cur.title, subtitle: rangeLabel(cur), meta: cur.kpis.map(kpiLine),
        sections: cur.sections.map((s) => ({ h: s.h, md: s.paras.map((x) => TD.nlg.toText(x)).join('\n\n') })),
        footer: app + ' · ' + t('sum.generated', { date: A.fmt(new Date(), { dateStyle: 'long', timeStyle: 'short' }) }) };
    }
    return { title: cur.title, subtitle: t('su.sub'), meta: [],
      sections: cur.sections.map((s) => ({ h: s.h, items: s.items.map((it) => TD.standup.line(it)).concat(s.more ? [s.more] : []), empty: s.empty })),
      footer: app };
  }
  function specText(sp) {
    const out = [sp.title, sp.subtitle || '', ''];
    sp.meta.forEach(([a, b]) => out.push(a + ' : ' + b));
    if (sp.meta.length) out.push('');
    sp.sections.forEach((s) => { out.push(s.h); if (s.md != null) out.push(s.md); else out.push(...(s.items.length ? s.items.map((x) => '• ' + x) : ['• ' + (s.empty || '—')])); out.push(''); });
    return out.join('\n').trim() + '\n';
  }
  function specMd(sp) {
    const out = ['# ' + sp.title, '', sp.subtitle ? '_' + sp.subtitle + '_' : '', ''];
    if (sp.meta.length) { out.push('| | |', '|---|---|'); sp.meta.forEach(([a, b]) => out.push('| ' + a + ' | ' + b + ' |')); out.push(''); }
    sp.sections.forEach((s) => { out.push('## ' + s.h, ''); if (s.md != null) out.push(s.md); else out.push(...(s.items.length ? s.items.map((x) => '- ' + x) : ['- _' + (s.empty || '—') + '_'])); out.push(''); });
    return out.join('\n');
  }
  const baseName = (mode, cur, r) => (mode === 'dash' ? 'Harmos-rapport-' + isoDay(new Date(r.from)) + '_' + isoDay(new Date(r.to - 1))
    : mode === 'sum' ? fileBase(cur) : 'Harmos-standup-' + isoDay(cur.day));
  // le logo (aux couleurs du thème) en haut à gauche des rapports HTML et PDF, sur sa propre ligne au-dessus du titre
  const logoHTML = () => '<div class="xlogo">' + TD.logoSVGFile(56) + '</div>';
  const pageHTML = (mode, cur, r) => (mode === 'dash' ? reportDoc(r)
    : mode === 'sum' ? standalone(cur.title, summaryHTML(cur, paperPal())) : standalone(cur.title, TD.standup.toHTML(cur)));
  async function runExport(kind, mode, cur, r) {
    const name = baseName(mode, cur, r);
    if (kind === 'csv') return exportCsv(r, cur.D);
    if (kind === 'pdf') return printHTML(pageHTML(mode, cur, r));
    if (kind === 'html') return download(name + '.html', pageHTML(mode, cur, r), 'text/html');
    if (kind === 'pptx') return mode === 'dash' ? pptxDashboard(r) : mode === 'sum' ? pptxSummary(cur) : pptxStandup(cur);
    // copie, Markdown et texte : les rédactions propres aux résumés et au stand-up sont conservées
    const text = mode === 'sum' ? TD.nlg.asText(cur) : mode === 'stand' ? TD.standup.asText(cur) : specText(specFor(mode, cur, r));
    const md = mode === 'sum' ? TD.nlg.asMarkdown(cur) : mode === 'stand' ? TD.standup.asMarkdown(cur) : specMd(specFor(mode, cur, r));
    if (kind === 'copy') return TD.copyText(text);
    if (kind === 'md') return download(name + '.md', md, 'text/markdown');
    if (kind === 'txt') return download(name + '.txt', text, 'text/plain');
    if (kind === 'docx') {
      const doc = { ...specFor(mode, cur, r), lang: S.langCode, logo: await logoPng() };
      const res = await fetch('/api/export/doc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'docx', doc }) });
      if (!res.ok) throw new Error('docx');
      return download(name + '.docx', await res.blob(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    }
  }
  async function pptxStandup(su) {
    const pal = paperPal(), app = S.config.appTitle || 'Harmos';
    const slides = [{ type: 'title', kicker: app, title: su.title, subtitle: t('su.sub') }];
    su.sections.forEach((s) => {
      const items = s.items.map((it) => TD.standup.line(it)).concat(s.more ? [s.more] : []);
      (items.length ? chunks(items) : [[s.empty]]).forEach((c, i) => slides.push({ type: 'bullets', title: withCont(s.h, i), items: c }));
    });
    await sendDeck('Harmos-standup-' + isoDay(su.day) + '.pptx', { title: su.title, lang: S.langCode, footer: app + ' · ' + su.title, colors: deckColors(pal), slides });
  }

  const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fileBase = (sum) => 'Harmos-resume-' + sum.gran + '-' + isoDay(sum.from);

  // ------------------------------------------------------------------ exports
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(t('rep.downloaded', { name }));
  }

  const EXPORT_CSS = `
.xlogo{width:56px;height:56px;margin:0 0 18px}.xlogo svg{display:block;width:56px;height:56px}
*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#1e2329;font:14px/1.55 "Segoe UI",system-ui,-apple-system,Arial,sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:32px 28px 60px}header h1{margin:0 0 4px;font-size:24px}header p{margin:0 0 22px;color:#6b7380}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}.kpi{background:#fff;border:1px solid #e1e4e9;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column}
.kpi-l{font-size:11.5px;color:#6b7380;text-transform:uppercase;letter-spacing:.03em}.kpi-v{font-size:22px;font-weight:700}.kpi-d{font-size:12px;color:#6b7380}.kpi-d.up{color:#3f8f63}.kpi-d.down{color:#c8503d}
.rep-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.rep-card{background:#fff;border:1px solid #e1e4e9;border-radius:12px;padding:14px 16px;break-inside:avoid;margin-bottom:14px}.rep-card.wide{grid-column:1/-1}
.rep-card h3{margin:0;font-size:14px}.rc-head{margin-bottom:8px}.hint{color:#6b7380;font-size:12px}.ch-legend{display:flex;gap:14px;font-size:12px;color:#6b7380;margin-top:4px}.ch-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px}
.ch-empty{color:#6b7380;padding:30px;text-align:center}.hl ul{margin:0;padding-left:18px}.hl li{margin:3px 0}a{color:#4a6fd1;text-decoration:none}.ic{display:none}
.sum-doc{background:#fff;border:1px solid #e1e4e9;border-radius:14px;padding:34px 40px;max-width:860px;margin:0 auto}.sum-doc h1{font-size:24px;margin:6px 0 16px}.sum-doc h2{font-size:16px;margin:22px 0 6px;color:#1f3a66}
.sum-meta{color:#6b7380;font-size:12.5px}.tag{margin-left:8px;font-size:11px;padding:1px 8px;border-radius:20px;background:#e8eefb;color:#4a6fd1}.kpis.small .kpi-v{font-size:17px}.sum-spark-l{display:flex;justify-content:space-between;font-size:11px;color:#6b7380}.sum-foot{margin-top:26px;color:#6b7380;font-size:12px}
.su-doc{background:#fff;border:1px solid #e1e4e9;border-radius:14px;padding:30px 36px;max-width:860px;margin:0 auto}.su-doc h1{font-size:22px;margin:0 0 16px}
.su-sec{margin-top:14px;padding:12px 16px;border:1px solid #e1e4e9;border-left:4px solid #8a94a6;border-radius:10px;break-inside:avoid}.su-sec.su-t{border-left-color:#3f8f63}.su-sec.su-b{border-left-color:#c8503d}
.su-sec h2{font-size:15px;margin:0 0 6px}.su-sec .badge{font-size:11px;color:#6b7380;margin-left:6px}.su-sec ul{margin:0;padding-left:18px}.su-sec li{margin:4px 0}.su-id{font-family:Consolas,monospace;font-size:11px;color:#6b7380;margin-left:6px}
@media print{body{background:#fff}.wrap{padding:0}.rep-card,.kpi{border-color:#ccc}}`;

  function standalone(title, inner) {
    return '<!DOCTYPE html><html lang="' + esc(S.langCode) + '"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + EXPORT_CSS + '</style></head><body><div class="wrap">' + logoHTML() + inner + '</div></body></html>';
  }
  function reportDoc(r) {
    const d = dashboardHTML(r, paperPal(), true);
    const head = '<header><h1>' + esc((S.config.appTitle || 'Harmos') + ' — ' + t('rep.reportTitle')) + '</h1><p>' + esc(rangeLabel(r) + ' · ' + t('rep.groupedBy', { g: t('rep.g_' + r.gran).toLowerCase() }) + ' · ' + t('rep.generatedOn', { date: A.fmt(new Date(), { dateStyle: 'long', timeStyle: 'short' }) })) + '</p></header>';
    return standalone(t('rep.reportTitle'), head + d.html);
  }
  // Impression / PDF : document autonome dans un cadre invisible
  function printHTML(html) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.append(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 300);
    toast(t('rep.printHint'));
  }

  function csv(rows) {
    const cell = (v) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
  }
  async function exportCsv(r, D) {
    const num = (v) => (Math.round(v * 100) / 100).toString().replace('.', S.langCode.startsWith('en') ? '.' : ',');
    const per = [[t('rep.period'), t('rep.start'), t('rep.hours'), t('rep.created'), t('rep.completed'), t('rep.kMoves'), t('nav.notes'), t('rep.articles')]]
      .concat(D.rows.map((x) => [x.title, isoDay(x.start), num(x.time / 3600), x.created, x.completed, x.moves, x.notes, x.articles]));
    const inRange = new Map(D.perTask.map((p) => [p.task.id, p.sec]));
    const tasks = [['ID', t('task.title'), t('task.short'), t('task.pipeline'), t('task.stage'), t('task.difficulty'), t('task.created'), t('rep.hoursPeriod'), t('rep.hoursTotal'), t('rep.completedOn'), t('nav.archives')]]
      .concat(A.allTasks().filter((x) => !r.pipeline || x.pipeline === r.pipeline).map((x) => {
        const done = A.completions(x).pop();
        return [x.id, x.title, x.short, (TD.pipelineById(x.pipeline) || {}).name || t('pipeline.base'), A.stageLabel(x.pipeline, x.stage), x.difficulty || '', isoDay(new Date(x.created)),
          num((inRange.get(x.id) || 0) / 3600), num((x.timeTotal || 0) / 3600), done ? isoDay(new Date(done)) : '', x.archivedAt ? isoDay(new Date(x.archivedAt)) : ''];
      }));
    const stages = [[t('task.pipeline'), t('task.stage'), t('rep.avgDays'), t('rep.passagesH')]].concat(D.stageDur.map((d) => [(TD.pipelineById(d.pipeline) || {}).name || t('pipeline.base'), A.stageLabel(d.pipeline, d.stage), num(d.avg), d.n]));
    const themes = [[t('rep.theme'), t('rep.hours'), t('rep.tasks')]].concat(D.themes.map((x) => [x.label, num(x.time / 3600), x.tasks]));
    const sessions = [['ID', t('task.title'), t('rep.start'), t('rep.end'), t('rep.minutes')]];
    A.allTasks().forEach((x) => (x.sessions || []).forEach((s) => { const st = Date.parse(s.start); if (st >= +r.from && st < +r.to) sessions.push([x.id, x.title, s.start, s.end, Math.round((s.seconds || 0) / 60)]); }));
    try {
      const res = await fetch('/api/export/zip', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: [
          { name: 'periodes.csv', content: csv(per) }, { name: 'taches.csv', content: csv(tasks) }, { name: 'etapes.csv', content: csv(stages) },
          { name: 'themes.csv', content: csv(themes) }, { name: 'sessions-chrono.csv', content: csv(sessions) }] }),
      });
      if (!res.ok) throw new Error('export');
      download('Harmos-donnees-' + isoDay(new Date(r.from)) + '_' + isoDay(new Date(r.to - 1)) + '.zip', await res.blob(), 'application/zip');
    } catch (e) { fail(e); }
  }

  // ------------------------------------------------------------------ PowerPoint
  // Le navigateur décrit les diapositives (textes modifiables + graphiques en PNG),
  // le serveur écrit le .pptx (pptxgen.py, sans dépendance).
  const hex = (c) => { const m = String(c || '').match(/\d+/g); return /^#/.test(String(c).trim()) ? String(c).trim() : m && m.length >= 3 ? '#' + m.slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join('') : ''; };
  function deckColors(pal) { return { accent: hex(pal.accent), text: '#1e2329', muted: '#6b7380', up: '#3f8f63', down: '#c8503d' }; }
  const kpiItems = (list) => list.map((k) => { const d = deltaOf(k); return { label: k.label, value: String(k.value), delta: d ? d.txt : '', trend: d ? d.trend : '' }; });
  // Découpe une liste de textes en diapositives qui ne débordent pas (≈ 650 caractères chacune)
  function chunks(items, max = 650, maxItems = 7) {
    const out = []; let cur = [], len = 0;
    items.forEach((it) => {
      if (cur.length && (len + it.length > max || cur.length >= maxItems)) { out.push(cur); cur = []; len = 0; }
      cur.push(it); len += it.length;
    });
    if (cur.length) out.push(cur);
    return out;
  }
  const withCont = (title, i) => (i ? title + ' (' + t('rep.cont') + ')' : title);
  // le logo en PNG (pour Word et PowerPoint), aux couleurs du thème actif
  async function logoPng(px = 256) {
    try {
      const url = URL.createObjectURL(new Blob([TD.logoSVGFile(px)], { type: 'image/svg+xml' }));
      const img = new Image(); img.src = url; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = px;
      c.getContext('2d').drawImage(img, 0, 0, px, px); URL.revokeObjectURL(url);
      return c.toDataURL('image/png');
    } catch { return ''; }
  }
  async function sendDeck(name, deck) {
    toast(t('rep.pptxWorking'));
    deck.logo = await logoPng();
    const res = await fetch('/api/export/pptx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deck }) });
    if (!res.ok) throw new Error('pptx');
    download(name, await res.blob(), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  }
  async function pptxDashboard(r) {
    const pal = paperPal();
    const d = dashboardHTML(r, pal, true, 760);   // graphiques larges redessinés au format diapositive
    const app = S.config.appTitle || 'Harmos';
    const range = rangeLabel(r);
    const pipe = r.pipeline && TD.pipelineById(r.pipeline);
    const slides = [{ type: 'title', kicker: app, title: t('rep.reportTitle'),
      subtitle: range + (pipe ? ' · ' + (pipe.name || t(pipe.key)) : ''),
      note: t('rep.groupedBy', { g: t('rep.g_' + r.gran).toLowerCase() }) + ' · ' + t('rep.generatedOn', { date: A.fmt(new Date(), { dateStyle: 'long', timeStyle: 'short' }) }) }];
    slides.push({ type: 'kpis', title: t('rep.kpiTitle'), sub: t('rep.comparedPrev'), items: kpiItems(d.kpis) });
    if (d.hl.length) chunks(d.hl.map((h) => TD.nlg.toText(h))).forEach((c, i) => slides.push({ type: 'bullets', title: withCont(t('rep.highlights'), i), sub: t('rep.highlightsSub'), items: c }));
    // rendu des graphiques hors écran, sur fond clair
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-99999px;top:0;width:1300px';
    box.innerHTML = d.html;
    document.body.append(box);
    try {
      for (const c of d.charts) {
        const card = box.querySelector('[data-chart="' + c.id + '"]');
        const img = card && await C.renderCard(card, pal, { header: false, scale: 2.5, pad: 8 });
        if (img) slides.push({ type: 'image', title: c.title, sub: c.sub, png: img.canvas.toDataURL('image/png'), w: img.w, h: img.h });
        else slides.push({ type: 'text', title: c.title, sub: c.sub, items: [t('rep.noData')] });
      }
    } finally { box.remove(); }
    await sendDeck('Harmos-rapport-' + isoDay(new Date(r.from)) + '_' + isoDay(new Date(r.to - 1)) + '.pptx',
      { title: t('rep.reportTitle'), lang: S.langCode, footer: app + ' — ' + t('rep.reportTitle') + ' · ' + range, colors: deckColors(pal), slides });
  }
  async function pptxSummary(sum) {
    const pal = paperPal();
    const app = S.config.appTitle || 'Harmos';
    const range = rangeLabel(sum);
    const slides = [{ type: 'title', kicker: app, title: sum.title, subtitle: range,
      note: t('sum.generated', { date: A.fmt(new Date(), { dateStyle: 'long', timeStyle: 'short' }) }) }];
    if (sum.kpis.length) slides.push({ type: 'kpis', title: t('rep.kpiTitle'), items: kpiItems(sum.kpis) });
    sum.sections.forEach((s) => chunks(s.paras.map((p) => TD.nlg.toText(p))).forEach((c, i) => slides.push({ type: 'text', title: withCont(s.h, i), items: c, size: 20 })));
    await sendDeck(fileBase(sum) + '.pptx', { title: sum.title, lang: S.langCode, footer: app + ' · ' + sum.title + ' · ' + range, colors: deckColors(pal), slides });
  }

  // ------------------------------------------------------------------ présentation
  function present(r) {
    const pal = C.palette();
    const d = dashboardHTML(r, pal, true);
    const slides = [
      '<div class="pres-title"><span class="hint">' + esc(S.config.appTitle || 'Harmos') + '</span><h1>' + esc(t('rep.reportTitle')) + '</h1><p>' + esc(rangeLabel(r)) + '</p></div>',
      '<h2>' + esc(t('rep.kpiTitle')) + '</h2><div class="kpis big">' + d.kpis.map(kpiHTML).join('') + '</div>',
    ];
    if (d.hl.length) slides.push('<h2>' + esc(t('rep.highlights')) + '</h2><ul class="pres-list">' + d.hl.map((x) => '<li>' + TD.nlg.toHTML(x) + '</li>').join('') + '</ul>');
    d.charts.forEach((c) => slides.push('<h2>' + esc(c.title) + '</h2><p class="hint">' + esc(c.sub) + '</p><div class="pres-chart">' + c.html + '</div>'));
    const el = document.createElement('div');
    el.className = 'pres';
    el.innerHTML = '<div class="pres-stage"></div><div class="pres-bar"><button class="icon-btn" data-p="prev">' + I('left') + '</button><span class="pres-n"></span><button class="icon-btn" data-p="next">' + I('right') + '</button>' +
      '<span class="spacer"></span><span class="hint">' + esc(t('rep.presHint')) + '</span><button class="btn sm" data-p="close">' + I('close') + esc(t('viewer.close')) + '</button></div>';
    document.body.append(el);
    let i = 0;
    const stage = $('.pres-stage', el);
    const show = (k) => {
      i = Math.max(0, Math.min(slides.length - 1, k));
      stage.innerHTML = '<div class="pres-slide">' + slides[i] + '</div>';
      $('.pres-n', el).textContent = (i + 1) + ' / ' + slides.length;
    };
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      el.remove();
    };
    const onKey = (e) => {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); show(i + 1); }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); show(i - 1); }
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    };
    document.addEventListener('keydown', onKey, true);
    el.onclick = (e) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      if (b.dataset.p === 'prev') show(i - 1);
      if (b.dataset.p === 'next') show(i + 1);
      if (b.dataset.p === 'close') close();
    };
    document.addEventListener('fullscreenchange', function fc() { if (!document.fullscreenElement && el.isConnected) { document.removeEventListener('fullscreenchange', fc); } });
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    show(0);
  }
})();
