/* ==========================================================================
   Harmos — Paramètres › Tâches : options ajoutées sous le choix de l'icône
   de difficulté. Chaque réglage est enregistré dès qu'il change ; les valeurs
   par défaut reproduisent le comportement d'origine.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, toast } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const sw = (id, on, title, hint) => '<label class="toggle"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="sw-track"><i></i></span><span><b>' + esc(title) + '</b>' + (hint ? '<br><span class="hint">' + esc(hint) + '</span>' : '') + '</span></label>';
  const num = (id, val, label, unit, min, max, hint) => '<label class="field num-field ts-num"><span class="label">' + esc(label) + '</span><span class="num-wrap"><input class="input" type="number" id="' + id + '" value="' + esc(val) + '" min="' + min + '" max="' + max + '"><span class="hint">' + esc(unit) + '</span></span>' + (hint ? '<span class="hint ts-h">' + esc(hint) + '</span>' : '') + '</label>';
  const sec = (icon, title, body) => '<div class="card-box set-stack ts-sec"><h3>' + I(icon) + esc(title) + '</h3>' + body + '</div>';

  TD.renderTaskOptions = (sp) => {
    const c = S.config;
    const req = String(c.reqFields || '').split(',');
    const wd = new Set(String(c.workDays || '1,2,3,4,5').split(',').map(Number));
    const dayNames = [1, 2, 3, 4, 5, 6, 0].map((d) => {
      const date = new Date(2026, 0, 4 + d);      // 4 janvier 2026 : un dimanche
      let name = '';
      try { name = new Intl.DateTimeFormat(S.langCode, { weekday: 'short' }).format(date); } catch { name = String(d); }
      return '<button type="button" class="ts-day' + (wd.has(d) ? ' on' : '') + '" data-wd="' + d + '">' + esc(name) + '</button>';
    }).join('');
    const sorts = ['updated', 'created', 'due', 'title', 'difficulty', 'time', 'stage'];
    const box = document.createElement('div');
    box.className = 'ts';
    box.innerHTML =
      sec('plus', t('ts.create'),
        '<div class="num-row">' +
          '<label class="field num-field"><span class="label">' + esc(t('ts.defDifficulty')) + '</span><select class="select" id="ts-dif">' +
            [0, 1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (+c.defDifficulty === n ? ' selected' : '') + '>' + (n ? '★'.repeat(n) + ' (' + n + ')' : esc(t('ts.none'))) + '</option>').join('') + '</select></label>' +
          num('ts-due', c.defDueDays, t('ts.defDue'), t('ts.days'), 0, 365, t('ts.zeroNone')) +
          '<label class="field num-field ts-num"><span class="label">' + esc(t('ts.defEstimate')) + '</span><input class="input" id="ts-est" value="' + esc(TD.fmtEst((+c.defEstimateMin || 0) * 60)) + '" placeholder="' + esc(t('task.estimatePh')) + '" style="width:150px"><span class="hint ts-h">' + esc(t('ts.emptyNone')) + '</span></label>' +
        '</div>' +
        sw('ts-estauto', c.estAutoFill, t('ts.estAuto'), t('ts.estAutoHint')) +
        '<div><div class="label">' + esc(t('ts.required')) + '</div><div class="ts-checks">' +
          [['due', t('task.due')], ['estimate', t('task.estimate')], ['reference', t('task.referenceText')]].map(([k, l]) =>
            '<label class="cal-check"><input type="checkbox" data-req="' + k + '"' + (req.includes(k) ? ' checked' : '') + '>' + esc(l) + '</label>').join('') +
          '<span class="hint">' + esc(t('ts.requiredHint')) + '</span></div></div>' +
        '<label class="field"><span class="label">' + esc(t('ts.template')) + '</span><textarea class="input ts-tpl" id="ts-tpl" rows="6" placeholder="' + esc(t('ts.templatePh')) + '">' + esc(c.longTemplate || '') + '</textarea>' +
          '<span class="hint">' + esc(t('ts.templateHint')) + '</span></label>') +
      sec('calendar', t('ts.follow'),
        '<div class="num-row">' +
          num('ts-soon', c.soonDays, t('ts.soon'), t('ts.days'), 1, 30, t('ts.soonHint')) +
          num('ts-grace', c.lateGrace, t('ts.grace'), t('ts.days'), 0, 30, t('ts.graceHint')) +
          num('ts-stuck', c.stuckDays, t('ts.stuck'), t('ts.daysSameStage'), 2, 90, t('ts.stuckHint')).replace('ts-num', 'ts-num wide') +
          num('ts-stuckr', c.stuckDaysReports, t('ts.stuckReports'), t('ts.daysSameStage'), 2, 180, t('ts.stuckReportsHint')).replace('ts-num', 'ts-num wide') +
        '</div>' +
        '<div><div class="label">' + esc(t('ts.workDays')) + '</div><div class="ts-days">' + dayNames + '</div><span class="hint">' + esc(t('ts.workDaysHint')) + '</span></div>') +
      sec('clock', t('ts.timerClose'),
        sw('ts-stopmove', c.stopTimerOnMove !== false, t('ts.stopMove'), t('ts.stopMoveHint')) +
        sw('ts-autoclose', !!c.autoClose, t('ts.autoClose'), t('ts.autoCloseHint')) +
        '<div class="num-row">' + num('ts-autoarch', c.autoArchiveDays || 0, t('ts.autoArchive'), t('ts.daysAfterClose'), 0, 365, t('ts.autoArchiveHint')).replace('ts-num', 'ts-num wide') + '</div>') +
      sec('list', t('ts.list'),
        '<div class="num-row">' +
          '<label class="field num-field"><span class="label">' + esc(t('ts.sort')) + '</span><select class="select" id="ts-sort">' + sorts.map((s) => '<option value="' + s + '"' + (c.listSort === s ? ' selected' : '') + '>' + esc(t('sort.' + s)) + '</option>').join('') + '</select></label>' +
          '<label class="field num-field"><span class="label">' + esc(t('ts.dir')) + '</span><select class="select" id="ts-dir"><option value="desc"' + (c.listDir !== 'asc' ? ' selected' : '') + '>' + esc(t('list.descending')) + '</option><option value="asc"' + (c.listDir === 'asc' ? ' selected' : '') + '>' + esc(t('list.ascending')) + '</option></select></label>' +
        '</div>' +
        sw('ts-closed', c.showClosed !== false, t('ts.showClosed'), t('ts.showClosedHint')) +
        sw('ts-compact', c.compactRows, t('ts.compact'), t('ts.compactHint'))) +
      sec('alert', t('ts.confirm'),
        sw('ts-cdel', c.confirmDelete !== false, t('ts.confirmDelete')) +
        sw('ts-carch', !!c.confirmArchive, t('ts.confirmArchive')) +
        sw('ts-cclose', c.confirmClose !== false, t('ts.confirmClose')));
    sp.append(box);

    const save = async (patch) => { await TD.saveConfig(patch, true); toast(t('toast.saved')); };
    const bindNum = (id, key) => {
      const el = $('#' + id, box);
      let timer = null;
      el.onchange = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => { await save({ [key]: Math.round(+el.value || 0) }); if (document.activeElement !== el) el.value = S.config[key]; }, 400);
      };
    };
    const bindBool = (id, key) => { $('#' + id, box).onchange = (e) => save({ [key]: e.target.checked }); };
    $('#ts-dif', box).onchange = (e) => save({ defDifficulty: +e.target.value });
    bindNum('ts-due', 'defDueDays'); bindNum('ts-soon', 'soonDays'); bindNum('ts-grace', 'lateGrace'); bindNum('ts-stuck', 'stuckDays'); bindNum('ts-stuckr', 'stuckDaysReports');
    const est = $('#ts-est', box);
    est.onchange = async () => {
      const v = TD.parseDuration(est.value);
      if (Number.isNaN(v)) { est.classList.add('invalid'); toast(t('task.estimateBad'), 'error'); return; }
      est.classList.remove('invalid');
      await save({ defEstimateMin: Math.round(v / 60) });
      est.value = TD.fmtEst((+S.config.defEstimateMin || 0) * 60);
    };
    bindBool('ts-estauto', 'estAutoFill'); bindBool('ts-compact', 'compactRows'); bindBool('ts-closed', 'showClosed');
    bindBool('ts-stopmove', 'stopTimerOnMove'); bindBool('ts-autoclose', 'autoClose'); bindNum('ts-autoarch', 'autoArchiveDays');
    bindBool('ts-cdel', 'confirmDelete'); bindBool('ts-carch', 'confirmArchive'); bindBool('ts-cclose', 'confirmClose');
    $$('[data-req]', box).forEach((cb) => (cb.onchange = () => save({ reqFields: $$('[data-req]', box).filter((x) => x.checked).map((x) => x.dataset.req).join(',') })));
    let tplTimer = null;
    $('#ts-tpl', box).oninput = (e) => { clearTimeout(tplTimer); tplTimer = setTimeout(() => save({ longTemplate: e.target.value }), 600); };
    $$('[data-wd]', box).forEach((b) => (b.onclick = () => {
      b.classList.toggle('on');
      const days = $$('[data-wd].on', box).map((x) => x.dataset.wd);
      if (!days.length) { b.classList.add('on'); return toast(t('ts.workDaysMin'), 'error'); }
      save({ workDays: days.join(',') });
    }));
    $('#ts-sort', box).onchange = (e) => { S.filters.sort = e.target.value; save({ listSort: e.target.value }); };
    $('#ts-dir', box).onchange = (e) => { S.filters.dir = e.target.value; save({ listDir: e.target.value }); };
  };
})();
