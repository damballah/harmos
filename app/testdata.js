/* ==========================================================================
   Harmos — bouton provisoire « DONNÉES DE TEST » (à retirer plus tard :
   supprimer ce fichier, sa ligne dans index.html et testdata.py).
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, toast, fail } = TD;
  const $ = (s, r = document) => r.querySelector(s);

  TD.openTestData = () => {
    const demo = TD.analytics.allTasks().filter((x) => x.demo).length;
    const m = TD.modal(
      '<h3 class="td-title">' + I('flag') + esc(t('test.title')) + '</h3>' +
      '<p class="hint" style="margin:0 0 16px">' + esc(t('test.hint')) + '</p>' +
      '<div class="td-grid">' +
        ['tasks', 'notes', 'articles'].map((k, i) => '<label class="field"><span class="label">' + esc(t('test.n_' + k)) + '</span><input class="input" type="number" min="0" max="200" id="td-' + k + '" value="' + [20, 10, 10][i] + '"></label>').join('') +
      '</div>' +
      '<p class="hint" style="margin:4px 0 18px">' + esc(t('test.files')) + '</p>' +
      (demo ? '<p class="hint td-count">' + esc(t('test.existing', { n: demo })) + '</p>' : '') +
      '<div class="actions td-actions">' +
        (demo ? '<button class="btn danger" data-a="clear" style="margin-right:auto">' + I('trash') + esc(t('test.clear')) + '</button>' : '') +
        '<button class="btn" data-a="replace">' + I('restore') + esc(t('test.replace')) + '</button>' +
        '<button class="btn primary" data-a="add">' + I('plus') + esc(t('test.add')) + '</button>' +
      '</div>', 'wide');
    m.dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const a = b.dataset.a;
      if (a === 'replace' && !(await TD.confirmDialog({ title: t('test.replaceConfirm'), text: t('test.replaceText'), ok: t('test.replace'), danger: true }))) return;
      if (a === 'clear' && !(await TD.confirmDialog({ title: t('test.clearConfirm'), ok: t('test.clear'), danger: true }))) return;
      m.dlg.querySelectorAll('button').forEach((x) => (x.disabled = true));
      try {
        if (a === 'clear') {
          const r = await api('POST', '/api/testdata/clear');
          toast(t('test.cleared', r.counts));
        } else {
          const n = (k) => +$('#td-' + k, m.dlg).value || 0;
          const r = await api('POST', '/api/testdata/generate', { mode: a, tasks: n('tasks'), notes: n('notes'), articles: n('articles') });
          toast(t('test.done', r.counts));
        }
        m.close();
        await TD.refresh(false);
        TD.render(true);
      } catch (err) { fail(err); m.dlg.querySelectorAll('button').forEach((x) => (x.disabled = false)); }
    });
  };
  document.addEventListener('click', (e) => { if (e.target.closest('#btn-testdata')) TD.openTestData(); });
})();
