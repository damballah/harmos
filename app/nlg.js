/* ==========================================================================
   Harmos — rédaction automatique des résumés, 100 % locale.
   Aucun appel à une IA externe : des faits calculés (analytics.js) sont mis en
   phrases avec les modèles de nlg-langs.js (6 langues), des règles d'accord et
   des variantes choisies par un tirage reproductible (« Autre formulation »
   change le tirage).
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S } = TD;
  const A = () => TD.analytics;

  // ------------------------------------------------------------------ tirage reproductible
  function rngFrom(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }

  // Référence cliquable : [[task:T-0001|Titre]]
  const ref = (kind, it) => '[[' + kind + ':' + it.id + '|' + String(it.title || '').replace(/[[\]|]/g, '') + ']]';
  const REF_RE = /\[\[(task|note|article):([A-Z]-\d+)\|([^\]]*)\]\]/g;

  const code = () => (S.langCode || 'en').toLowerCase().split('-')[0];
  const lang = () => TD.NLG_LANGS[code()] || TD.NLG_LANGS.en;
  // Singulier : 0 et 1 en français, 1 seulement ailleurs.
  const isOne = (n) => (code() === 'fr' ? n < 2 : n === 1);
  const subGran = { day: null, week: 'day', month: 'day', quarter: 'week', year: 'month' };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fillT = (tpl, o) => tpl.replace(/\{(\w)\}/g, (m, k) => (o[k] !== undefined ? o[k] : m));

  function fmtDays(d) {
    const L = lang();
    if (d < 1) return Math.max(1, Math.round(d * 24)) + ' h';
    return (Math.round(d * 10) / 10).toLocaleString(S.langCode) + L.dayUnit;
  }

  // Dans une phrase : « 26,4 jours » plutôt que « 26,4 j »
  function daysLong(d) {
    const L = lang();
    if (d < 1) return Math.max(1, Math.round(d * 24)) + ' h';
    const v = Math.round(d * 10) / 10;
    return L.w.days[isOne(v) ? 0 : 1].replace('{n}', v.toLocaleString(S.langCode));
  }

  // ------------------------------------------------------------------ résumé d'une période
  function summary(gran, anchor, variant = 0) {
    const L = lang(), An = A();
    const from = An.startOf(anchor, gran), to = An.addPeriod(from, gran);
    const sg = subGran[gran];
    const F = An.compute({ from, to, gran: sg || 'day' });
    const P0 = An.compute({ from: An.addPeriod(from, gran, -1), to: from, gran: sg || 'day' });
    const per = L.period(gran, from, to);
    const rnd = rngFrom(gran + from.toISOString() + '#' + variant + code());
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const say = (key, o = {}) => fillT(pick(L.s[key]), o);
    const W = (key, n, extra = {}) => fillT(L.w[key][isOne(n) ? 0 : 1].replace('{n}', n), extra);
    const T = (task) => ref('task', task);
    const H = An.fmtHours;
    const now = Date.now();
    const isCurrent = now >= from && now < to;
    const isFuture = from > now;
    const P = L.P[gran], R = L.R[gran];

    const sections = [];
    const add = (h, paras) => { const p = paras.filter(Boolean); if (p.length) sections.push({ h, paras: p }); };

    // 1. Vue d'ensemble
    const nothing = !F.timeTotal && !F.created.length && !F.completed.length && !F.moves.length;
    const ov = [];
    if (nothing) ov.push(say('nothing', { O: per.open }));
    else {
      let s1 = F.timeTotal ? say('time', { O: per.open, D: H(F.timeTotal), T: W('tasks', F.activeTasks) }) : say('noTime', { O: per.open });
      if (F.timeTotal) {
        if (!P0.timeTotal) s1 += ' ' + say('restart', { P, R });
        else {
          const d = Math.round(((F.timeTotal - P0.timeTotal) / P0.timeTotal) * 100);
          s1 += ' ' + (Math.abs(d) < 5 ? say('stable', { P, R }) : d > 0 ? say('up', { X: d, P, R }) : say('down', { X: -d, P, R }));
        }
      }
      ov.push(s1);
      const nc = F.created.length, nd = F.completed.length;
      if (nc && nd) ov.push(cap(say('bothCount', { C: W('created', nc), F: W('done', nd) })));
      else if (nc) ov.push(cap(say('onlyCreated', { C: W('created', nc) })));
      else if (nd) ov.push(cap(say('onlyDone', { F: W('doneAlone', nd) })));
      else ov.push(say('noCount'));
    }
    if (isCurrent) ov.push(say('current', { E: L.E[gran] }));
    add(L.h.overview, ov);

    // 2. Avancement
    const pr = [];
    if (F.completed.length) {
      pr.push(say('doneList', { L: L.list(F.completed.map((c) => T(c.task)), 4) }));
      if (F.avgCycle != null && F.completed.length > 1) pr.push(say('cycle', { D: daysLong(F.avgCycle) }));
    }
    if (F.moves.length) {
      const byTo = new Map();
      F.moves.filter((m) => !m.back).forEach((m) => { const k = m.pipeline + '|' + m.to; byTo.set(k, (byTo.get(k) || 0) + 1); });
      const parts = [...byTo.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => { const [p, st] = k.split('|'); return W('movesTo', n, { S: An.stageLabel(p, st) }); });
      if (parts.length) pr.push(cap(say('moves', { N: W('movesS', F.moves.length), L: L.list(parts, 3) })));
      if (F.backMoves.length === 1) {
        const m = F.backMoves[0];
        pr.push(say('back1', { T: T(m.task), A: An.stageLabel(m.pipeline, m.from), B: An.stageLabel(m.pipeline, m.to) }));
      } else if (F.backMoves.length > 1) pr.push(say('backN', { N: F.backMoves.length, T: T(F.backMoves[0].task) }));
    }
    if (F.created.length) pr.push(say('createdList', { L: L.list(F.created.map(T), 4) }));
    add(L.h.progress, pr);

    // 3. Temps passé
    const tp = [];
    if (F.timeTotal) {
      const [a, b] = F.perTask;
      if (a && b) tp.push(say('top2', { T: T(a.task), D: H(a.sec), U: T(b.task), E: H(b.sec) }));
      else if (a) tp.push(say('top1', { T: T(a.task), D: H(a.sec) }));
      const share = a ? Math.round((a.sec / F.timeTotal) * 100) : 0;
      if (a && share >= 40 && F.perTask.length > 1) tp.push(say('share', { T: T(a.task), X: share }));
      if (sg) {
        const best = F.rows.reduce((m, r) => (r.time > (m ? m.time : 0) ? r : m), null);
        if (best && F.rows.filter((r) => r.time).length > 1) tp.push(say('busiest', { B: L.bucket[gran], W: best.title, D: H(best.time) }));
      }
      if (gran === 'week' || gran === 'month') {
        const workdays = F.rows.filter((r) => r.start.getDay() % 6 !== 0 && +r.start < now).length;
        if (workdays) tp.push(say('activeDays', { N: W('days', F.activeDays), M: workdays }));
      }
      const th = F.themes[0];
      if (th && th.time) tp.push(say('theme', { T: L.q(th.label), D: H(th.time), X: Math.round((th.time / F.timeTotal) * 100) }));
    }
    add(L.h.time, tp);

    // 4. Points d'attention
    const at = [];
    if (F.stuck.length) {
      const items = F.stuck.slice(0, 3).map((o) => fillT(L.s.stuckItem, { T: T(o.task), S: An.stageLabel(o.entry.pipeline, o.entry.stage), D: Math.floor(o.days) }));
      at.push(cap(say(F.stuck.length === 1 ? 'stuck1' : 'stuck', { L: L.list(items, 3) })));
    }
    const hard = F.wip.filter((x) => (x.difficulty || 0) >= 4).sort((a, b) => b.difficulty - a.difficulty);
    if (hard.length) at.push(cap(say(hard.length === 1 ? 'hard1' : 'hard', { N: W('hard', hard.length), T: T(hard[0]) })));
    if (F.wip.length) {
      const dist = F.dist.filter((d) => !d.done).map((d) => An.stageLabel(d.pipeline, d.stage) + ' ' + d.count);
      at.push(say('wip', { N: W('wip', F.wip.length), L: dist.join(', ') }));
    }
    if (isCurrent && (S.brokenLinks || []).length) at.push(say('broken', { N: W('brokenS', S.brokenLinks.length) }));
    if (!at.length && !nothing) at.push(say('calm'));
    add(L.h.attention, at);

    // 5. Documentation
    const dc = [];
    if (F.notes.length) dc.push(cap(say(F.notes.length === 1 ? 'notes1' : 'notes', { N: W('notesS', F.notes.length), L: L.list(F.notes.map((n) => ref('note', n)), 2) })));
    if (F.articles.length) dc.push(cap(say(F.articles.length === 1 ? 'articles1' : 'articles', { N: W('articlesS', F.articles.length), L: L.list(F.articles.map((a) => ref('article', a)), 2) })));
    if (!dc.length && !nothing) dc.push(say('noDocs'));
    add(L.h.docs, dc);

    // 6. Conclusion
    const en = [];
    const delta = P0.timeTotal ? F.timeTotal - P0.timeTotal : 0;
    if (nothing) en.push(say('endNone'));
    else if (F.completed.length) en.push(delta >= 0 ? say('endGood') : say('endLess'));
    else en.push(say('endWork'));
    if (F.stuck.length) { const o = F.stuck[0]; en.push(say('prioStuck', { T: T(o.task), S: An.stageLabel(o.entry.pipeline, o.entry.stage), D: Math.floor(o.days) })); }
    else if (hard.length) en.push(say('prioWip', { T: T(hard[0]) }));
    add(L.h.end, en);

    const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
    const kpis = [
      { label: L.kpi.time, value: H(F.timeTotal), delta: pct(F.timeTotal, P0.timeTotal) },
      { label: L.kpi.created, value: F.created.length, delta: pct(F.created.length, P0.created.length) },
      { label: L.kpi.completed, value: F.completed.length, delta: pct(F.completed.length, P0.completed.length) },
      { label: L.kpi.moves, value: F.moves.length, delta: pct(F.moves.length, P0.moves.length) },
      { label: L.kpi.wip, value: F.wip.length, delta: null },
    ];
    return {
      title: per.title, from, to, gran, isCurrent, isFuture, kpis, sections,
      spark: sg ? { values: F.rows.map((r) => r.time / 3600), labels: F.rows.map((r) => r.title) } : null,
      facts: F,
    };
  }

  // ------------------------------------------------------------------ faits marquants (tableau de bord)
  function highlights(F, P0) {
    const L = lang(), An = A(), out = [];
    const T = (task) => ref('task', task);
    const W = (key, n) => L.w[key][isOne(n) ? 0 : 1].replace('{n}', n);
    if (!F.timeTotal && !F.created.length && !F.completed.length) return [];
    if (F.timeTotal) {
      const d = P0.timeTotal ? Math.round(((F.timeTotal - P0.timeTotal) / P0.timeTotal) * 100) : null;
      out.push(cap(fillT(L.hl.logged, { D: An.fmtHours(F.timeTotal), T: W('tasks', F.activeTasks) })) + (d == null ? '' : fillT(L.hl.delta, { S: d >= 0 ? '+' : '−', X: Math.abs(d) })) + '.');
    }
    if (F.completed.length) {
      const n = F.completed.length;
      out.push(fillT(n === 1 ? L.hl.incl1 : L.hl.incl, { F: cap(W('doneAlone', n)), T: T(F.completed[0].task) }));
    }
    if (F.perTask[0]) out.push(fillT(L.hl.most, { T: T(F.perTask[0].task), D: An.fmtHours(F.perTask[0].sec) }));
    if (F.themes[0] && F.themes[0].time) out.push(fillT(L.hl.theme, { T: L.q(F.themes[0].label) }));
    if (F.stuck[0]) out.push(fillT(L.hl.watch, { T: T(F.stuck[0].task), N: Math.floor(F.stuck[0].days) }));
    return out;
  }

  // ------------------------------------------------------------------ rendus
  function toHTML(text) {
    const q = lang().q;
    return TD.esc(text).replace(REF_RE, (m, kind, id, title) => '<a href="#" class="sum-ref" data-open="' + kind + '" data-id="' + id + '">' + q(title) + '</a>');
  }
  const toText = (text) => text.replace(REF_RE, (m, kind, id, title) => lang().q(title));
  const toMd = (text) => text.replace(REF_RE, (m, kind, id, title) => lang().q(title) + ' (' + id + ')');
  function asMarkdown(sum) {
    return '# ' + sum.title + '\n\n' + sum.kpis.map((k) => '- **' + k.label + '** : ' + k.value).join('\n') + '\n\n' +
      sum.sections.map((s) => '## ' + s.h + '\n\n' + s.paras.map(toMd).join('\n\n')).join('\n\n') + '\n';
  }
  function asText(sum) {
    return sum.title + '\n' + '='.repeat(Math.min(80, sum.title.length)) + '\n\n' + sum.kpis.map((k) => k.label + ' : ' + k.value).join(' · ') + '\n\n' +
      sum.sections.map((s) => s.h.toUpperCase() + '\n' + s.paras.map(toText).join('\n')).join('\n\n') + '\n';
  }

  TD.nlg = { summary, highlights, toHTML, toText, asMarkdown, asText, fmtDays, langCode: code, hasLang: (c) => !!TD.NLG_LANGS[c] };
})();
