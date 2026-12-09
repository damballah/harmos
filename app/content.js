/* ==========================================================================
   Harmos — vues Notes, MyKBase et Fichiers, liens entre éléments
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, toast, fail, confirmDialog, fmtDate, copyText } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  let creating = false;
  S.sel = { note: null, noteQ: '', noteFilter: '', tab: null, article: null, articleQ: '', kbQ: '', fileCat: '', fileQ: '' };

  const TAB_COLORS = ['#6b9bd8', '#5fa3b3', '#6fae8c', '#8fb996', '#c9a063', '#d0925e', '#c97b7b', '#d9788a', '#b39ddb', '#9c84c4', '#7d8fb3', '#8a9a90'];

  // ------------------------------------------------------------------ outils communs
  const byUpdated = (a, b) => (b.updated || '').localeCompare(a.updated || '');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const plainText = (s) => String(s || '').replace(/!?\[([^\]]*)\]\([^)]*\)(\{width=\d+\})?/g, '$1').replace(/[#>*`_~]/g, ' ').replace(/\s+/g, ' ').trim();
  const ACCENTS = { a: 'aàáâäãå', c: 'cç', e: 'eéèêë', i: 'iìíîï', n: 'nñ', o: 'oòóôöõ', u: 'uùúûü', y: 'yýÿ' };
  const termRe = (terms) => new RegExp('(' + terms.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[aceinouy]/g, (c) => '[' + ACCENTS[c] + ']')).join('|') + ')', 'gi');
  function highlight(text, terms) {
    if (!terms.length) return esc(text);
    return String(text).split(termRe(terms)).map((part, i) => (i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('');
  }
  function snippet(plain, terms) {
    const m = terms.length ? termRe(terms).exec(plain) : null;
    if (!m) return plain.slice(0, 110) || '—';
    const start = Math.max(0, m.index - 40);
    return (start ? '…' : '') + plain.slice(start, m.index + 110) + (m.index + 110 < plain.length ? '…' : '');
  }
  const excerpt = (s, n = 90) => String(s || '').replace(/[#>*`_~\[\]()-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const allTasks = () => S.tasks.concat(S.archives);
  const taskItems = (ids = []) => S.tasks.concat(S.archives.filter((x) => ids.includes(x.id)))
    .map((x) => ({ id: x.id, label: x.title, sub: x.id + ' · ' + x.short + (S.archives.includes(x) ? ' · ' + t('nav.archives') : ''), color: TD.stageOf(x).color }));
  const noteItems = () => [...S.notes].sort(byUpdated).map((n) => ({ id: n.id, label: n.title || t('notes.untitled'), sub: n.id + ' · ' + excerpt(n.body, 60), icon: 'note' }));
  const articleItems = () => [...S.kbase.articles].sort(byUpdated).map((a) => ({
    id: a.id, label: a.title || t('notes.untitled'), sub: a.id + (a.private ? ' · ' + t('kbase.privateArticle') : ''), icon: a.private ? 'lock' : 'book', group: a.tab,
  }));
  const articleGroups = () => S.kbase.tabs.map((x) => ({ id: x.id, label: x.name, color: x.color, locked: x.private }));

  // Ce qui est lié à une tâche (utilisé pour les compteurs et l'éditeur de tâche).
  TD.taskLinks = (task) => ({
    notes: S.notes.filter((n) => (n.tasks || []).includes(task.id)),
    articles: S.kbase.articles.filter((a) => (a.tasks || []).includes(task.id)),
    files: task.files || [],
  });

  function fileUsers(path) {
    const out = [];
    allTasks().forEach((x) => (x.files || []).includes(path) && out.push({ kind: 'task', id: x.id, label: x.title }));
    S.notes.forEach((x) => (x.files || []).includes(path) && out.push({ kind: 'note', id: x.id, label: x.title || t('notes.untitled') }));
    S.kbase.articles.forEach((x) => (x.files || []).includes(path) && out.push({ kind: 'article', id: x.id, label: x.title || t('notes.untitled') }));
    return out;
  }

  // Enregistrement différé (titre / texte) avec indicateur d'état.
  let currentSaver = null;
  function autosaver(saveFn, stateEl) {
    let timer = null, pending = null, fade = null;
    const show = (text, cls) => { clearTimeout(fade); stateEl.textContent = text; stateEl.className = 'save-state' + (cls ? ' ' + cls : ''); };
    const saver = {
      queue(patch) {
        pending = Object.assign(pending || {}, patch);
        show(t('save.pending'));
        clearTimeout(timer); timer = setTimeout(saver.flush, 650);
      },
      async flush(keepalive) {
        clearTimeout(timer);
        if (!pending) return;
        const p = pending; pending = null;
        show(t('save.saving'));
        try {
          await saveFn(p, keepalive);
          if (pending) return;                       // une autre modification attend déjà : l'état reste « en cours »
          show(t('save.saved'), 'ok');
          fade = setTimeout(() => stateEl.classList.add('gone'), 2500);   // puis le message s'efface
        } catch (e) { fail(e); show(t('save.error'), 'err'); }
      },
    };
    currentSaver = saver;
    return saver;
  }
  TD.flushSaves = () => currentSaver && currentSaver.flush();
  window.addEventListener('pagehide', () => currentSaver && currentSaver.flush(true));

  // ------------------------------------------------------------------ navigation vers un élément
  TD.openItem = async (kind, id) => {
    await TD.flushSaves();
    if (TD.closeEditor && !(await TD.closeEditor())) return;
    if (kind === 'task') {
      if (S.tasks.some((x) => x.id === id)) TD.openEditor(id);
      else if (S.archives.some((x) => x.id === id)) TD.openViewer(id);
      else toast(t('links.missing'), 'error');
    } else if (kind === 'note') {
      if (!S.notes.some((x) => x.id === id)) return toast(t('links.missing'), 'error');
      S.sel.note = id; S.sel.noteQ = ''; S.sel.noteFilter = '';
      S.view === 'notes' ? TD.render() : TD.setView('notes');
    } else if (kind === 'article') {
      const a = S.kbase.articles.find((x) => x.id === id);
      if (!a) return toast(t('links.missing'), 'error');
      S.sel.tab = a.tab; S.sel.article = id; S.sel.articleQ = '';
      S.view === 'kbase' ? TD.render() : TD.setView('kbase');
    }
  };
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { e.preventDefault(); e.stopPropagation(); TD.openItem(o.dataset.open, o.dataset.id); return; }
    const r = e.target.closest('a.ref-link[data-ref]');
    if (r) {
      e.preventDefault(); e.stopPropagation();
      const id = r.dataset.ref;
      TD.openItem(id[0] === 'T' ? 'task' : id[0] === 'N' ? 'note' : 'article', id);
    }
  }, true);

  // ------------------------------------------------------------------ bloc « éléments liés »
  // groups : [{kind, title, icon, ids, add(), remove(id), readonly, extra:[{label, icon, action}]}]
  function renderLinks(host, groups) {
    host.innerHTML = groups.map((g, gi) =>
      '<div class="link-group">' +
        '<div class="link-head">' + I(g.icon) + '<span>' + esc(g.title) + '</span><span class="n">' + g.ids.length + '</span><span class="spacer"></span>' +
          (g.extra || []).map((x, xi) => '<button type="button" class="btn ghost sm" data-g="' + gi + '" data-x="' + xi + '">' + I(x.icon || 'plus') + esc(x.label) + '</button>').join('') +
          (g.add ? '<button type="button" class="btn ghost sm" data-g="' + gi + '" data-add="1">' + I('link') + esc(t('links.link')) + '</button>' : '') +
        '</div>' +
        '<div class="link-chips">' + (g.ids.length ? g.ids.map((id) => TD.linkChip(g.kind, id, !g.readonly)).join('') : '<span class="hint">' + esc(g.empty || t('links.none')) + '</span>') + '</div>' +
      '</div>').join('');
    host.onclick = async (e) => {
      const un = e.target.closest('[data-unlink]');
      if (un) {
        e.preventDefault(); e.stopPropagation();
        const g = groups.find((x) => x.kind === un.dataset.unlink && !x.readonly);
        if (g) await g.remove(un.dataset.id);
        return;
      }
      const b = e.target.closest('[data-g]');
      if (!b) return;
      const g = groups[+b.dataset.g];
      if (b.dataset.add) await g.add();
      else await g.extra[+b.dataset.x].action();
    };
  }

  // Met à jour la liste de tâches d'un ensemble de notes ou d'articles.
  async function syncReverse(kind, itemsList, taskId, wantedIds) {
    const url = kind === 'note' ? '/api/notes/' : '/api/kbase/articles/';
    for (const it of itemsList) {
      const has = (it.tasks || []).includes(taskId), want = wantedIds.includes(it.id);
      if (has === want) continue;
      const tasks = want ? (it.tasks || []).concat(taskId) : it.tasks.filter((x) => x !== taskId);
      Object.assign(it, await api('PUT', url + it.id, { tasks }));
    }
  }

  // Section « Éléments liés » de l'éditeur de tâche (appelée par app.js).
  TD.renderTaskLinks = (host, task) => {
    const draw = () => {
      const L = TD.taskLinks(task);
      renderLinks(host, [
        { kind: 'note', title: t('links.notes'), icon: 'note', ids: L.notes.map((x) => x.id),
          extra: [{ label: t('notes.new'), icon: 'plus', action: async () => {
            try {
              const n = await api('POST', '/api/notes', { title: task.title, tasks: [task.id] });
              S.notes.push(n); TD.openItem('note', n.id);
            } catch (e) { fail(e); }
          } }],
          add: async () => {
            const res = await TD.pick({ title: t('pick.notes'), items: noteItems, selected: L.notes.map((x) => x.id), empty: t('notes.empty') });
            if (!res) return;
            try { await syncReverse('note', S.notes, task.id, res); draw(); TD.render(); } catch (e) { fail(e); }
          },
          remove: async (id) => { try { await syncReverse('note', S.notes.filter((x) => x.id === id), task.id, []); draw(); TD.render(); } catch (e) { fail(e); } } },
        { kind: 'article', title: t('links.articles'), icon: 'book', ids: L.articles.map((x) => x.id),
          add: async () => {
            const res = await TD.pick({ title: t('pick.articles'), items: articleItems, groups: articleGroups, selected: L.articles.map((x) => x.id), empty: t('kbase.noArticles') });
            if (!res) return;
            try { await syncReverse('article', S.kbase.articles, task.id, res); draw(); TD.render(); } catch (e) { fail(e); }
          },
          remove: async (id) => { try { await syncReverse('article', S.kbase.articles.filter((x) => x.id === id), task.id, []); draw(); TD.render(); } catch (e) { fail(e); } } },
        { kind: 'file', title: t('links.files'), icon: 'paperclip', ids: L.files,
          add: async () => {
            const res = await TD.pickFiles(L.files);
            if (!res) return;
            await setTaskFiles(res);
          },
          remove: async (id) => setTaskFiles(L.files.filter((x) => x !== id)) },
      ]);
    };
    async function setTaskFiles(files) {
      try { Object.assign(task, await api('PUT', '/api/tasks/' + task.id, { files })); TD.upsertTask(task); draw(); TD.render(); }
      catch (e) { fail(e); }
    }
    TD.taskFileLinked = (paths) => { const all = [...new Set((task.files || []).concat(paths))]; if (all.length !== (task.files || []).length) setTaskFiles(all); };
    draw();
  };

  // ------------------------------------------------------------------ éditeur de document (note / article)
  function docEditor(host, cfg) {
    const it = cfg.item;
    host.innerHTML =
      '<div class="doc">' +
        '<div class="doc-head">' +
          '<input class="doc-title" maxlength="200" placeholder="' + esc(t('notes.untitled')) + '" value="' + esc(it.title) + '">' +
          '<span class="save-state gone"></span>' +
          (cfg.headExtra || '') +
          '<button class="icon-btn" data-d="copy" title="' + esc(t('action.copy')) + '">' + I('copy') + '</button>' +
          (TD.exportBtn ? TD.exportBtn(it.id, 'icon-btn') : '') +
          '<button class="icon-btn danger" data-d="delete" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>' +
        '</div>' +
        '<div class="doc-meta"><span class="task-id">' + esc(it.id) + '</span>' + (cfg.metaExtra || '') + '<span>' + esc(t('task.created')) + ' ' + esc(fmtDate(it.created)) + '</span><span>' + esc(t('task.updated')) + ' ' + esc(fmtDate(it.updated)) + '</span></div>' +
        '<div class="doc-body"></div>' +
        '<div class="doc-links"></div>' +
      '</div>';
    const stateEl = $('.save-state', host);
    const saver = autosaver(async (patch, keepalive) => {
      if (keepalive) { fetch(cfg.url, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); return; }
      Object.assign(it, await api('PUT', cfg.url, patch));
    }, stateEl);
    const titleIn = $('.doc-title', host);
    titleIn.oninput = () => { it.title = titleIn.value; saver.queue({ title: titleIn.value }); cfg.onChange(); };
    const editor = TD.mdEditor($('.doc-body', host), {
      value: it.body, minHeight: 260, preview: true,
      onInput: (v) => { it.body = v; saver.queue({ body: v }); cfg.onChange(); },
      onFileLinked: (paths) => cfg.linkFile && cfg.linkFile(paths),
    });
    $('.doc-head', host).addEventListener('click', async (e) => {
      const b = e.target.closest('[data-d]');
      if (!b) return;
      if (b.dataset.d === 'copy') copyText((it.title ? it.title + '\n\n' : '') + (it.body || ''));
      else if (b.dataset.d === 'delete') cfg.onDelete();
      else if (cfg.onHead) cfg.onHead(b.dataset.d, b);
    });
    return { saver, editor, titleIn, links: $('.doc-links', host) };
  }

  function listItem(kind, it, active, extra = '') {
    return '<button class="item' + (active ? ' active' : '') + '" data-' + kind + '="' + esc(it.id) + '">' +
      '<span class="item-title">' + (it.private ? I('lock') : '') + esc(it.title || t('notes.untitled')) + '</span>' +
      '<span class="item-sub">' + esc(excerpt(it.body) || '—') + '</span>' +
      '<span class="item-meta">' + esc(fmtDate(it.updated)) + extra + '</span>' +
      (TD.canExport && TD.canExport(it.id) ? '<span class="item-exp" role="button" tabindex="-1" data-export="' + esc(it.id) + '" title="' + esc(t('exp.hint')) + '">' + I('download') + '</span>' : '') +
    '</button>';
  }
  const miniCount = (icon, n) => (n ? '<span class="mini">' + I(icon) + n + '</span>' : '');

  // ------------------------------------------------------------------ vue Notes
  TD.views.notes = (view) => {
    const sel = S.sel;
    if (sel.note && !S.notes.some((n) => n.id === sel.note)) sel.note = null;
    const linkedTasks = [...new Set(S.notes.flatMap((n) => n.tasks || []))].map((id) => allTasks().find((x) => x.id === id)).filter(Boolean);
    view.innerHTML =
      '<div class="split">' +
        '<aside class="split-list">' +
          '<div class="split-tools"><div class="search">' + I('search') + '<input class="input" id="n-q" placeholder="' + esc(t('notes.search')) + '" value="' + esc(sel.noteQ) + '"></div>' +
          '<button class="btn primary icon-only" id="n-new" title="' + esc(t('notes.new')) + '">' + I('plus') + '</button></div>' +
          '<select class="select" id="n-filter"><option value="">' + esc(t('notes.all')) + '</option><option value="_none"' + (sel.noteFilter === '_none' ? ' selected' : '') + '>' + esc(t('notes.unlinked')) + '</option>' +
            linkedTasks.map((x) => '<option value="' + esc(x.id) + '"' + (sel.noteFilter === x.id ? ' selected' : '') + '>' + esc(x.id + ' · ' + x.title) + '</option>').join('') + '</select>' +
          '<div class="items" id="n-items"></div>' +
        '</aside>' +
        '<section class="split-main" id="n-main"></section>' +
      '</div>';
    const drawList = () => {
      const q = sel.noteQ.trim().toLowerCase();
      const list = [...S.notes].sort(byUpdated).filter((n) => {
        if (sel.noteFilter === '_none' && (n.tasks || []).length) return false;
        if (sel.noteFilter && sel.noteFilter !== '_none' && !(n.tasks || []).includes(sel.noteFilter)) return false;
        return !q || (n.id + ' ' + n.title + ' ' + n.body).toLowerCase().includes(q);
      });
      $('#n-items').innerHTML = list.length
        ? list.map((n) => listItem('note', n, n.id === sel.note, miniCount('list', (n.tasks || []).length) + miniCount('paperclip', (n.files || []).length))).join('')
        : '<div class="hint list-empty">' + esc(S.notes.length ? t('list.noResults') : t('notes.empty')) + '</div>';
    };
    const drawMain = () => {
      const main = $('#n-main');
      const note = S.notes.find((n) => n.id === sel.note);
      if (!note) {
        main.innerHTML = '<div class="empty"><div class="big">' + I('note') + '</div><h3>' + esc(t(S.notes.length ? 'notes.pick' : 'notes.empty')) + '</h3><p>' + esc(t('notes.emptyHint')) + '</p><button class="btn primary" data-n="new">' + I('plus') + esc(t('notes.new')) + '</button></div>';
        return;
      }
      const ed = docEditor(main, {
        item: note, url: '/api/notes/' + note.id,
        onChange: drawList,
        linkFile: (paths) => setLinks({ files: [...new Set((note.files || []).concat(paths))] }),
        onDelete: async () => {
          if (!(await confirmDialog({ title: t('confirm.deleteNote', { title: note.title || t('notes.untitled') }), text: t('confirm.irreversible'), ok: t('action.delete'), danger: true }))) return;
          try { await api('DELETE', '/api/notes/' + note.id); S.notes = S.notes.filter((x) => x !== note); sel.note = null; await TD.refresh(false); TD.render(); toast(t('toast.deleted')); }
          catch (e) { fail(e); }
        },
      });
      async function setLinks(patch) {
        try { Object.assign(note, await api('PUT', '/api/notes/' + note.id, patch)); drawLinks(); drawList(); }
        catch (e) { fail(e); }
      }
      const drawLinks = () => renderLinks(ed.links, [
        { kind: 'task', title: t('links.tasks'), icon: 'list', ids: note.tasks || [],
          add: async () => { const r = await TD.pick({ title: t('pick.tasks'), items: () => taskItems(note.tasks), selected: note.tasks || [], empty: t('list.empty') }); if (r) setLinks({ tasks: r }); },
          remove: (id) => setLinks({ tasks: note.tasks.filter((x) => x !== id) }) },
        { kind: 'file', title: t('links.files'), icon: 'paperclip', ids: note.files || [],
          add: async () => { const r = await TD.pickFiles(note.files || []); if (r) setLinks({ files: r }); },
          remove: (id) => setLinks({ files: note.files.filter((x) => x !== id) }) },
        { kind: 'article', title: t('links.citedBy'), icon: 'book', readonly: true, empty: t('links.notCited'),
          ids: S.kbase.articles.filter((a) => (a.notes || []).includes(note.id)).map((a) => a.id) },
      ]);
      drawLinks();
      if (sel.focusTitle) { ed.titleIn.focus(); sel.focusTitle = false; }
    };
    async function newNote() {
      if (creating) return;
      creating = true;
      if (document.activeElement) document.activeElement.blur();
      await TD.flushSaves();
      try {
        const body = sel.noteFilter && sel.noteFilter !== '_none' ? { tasks: [sel.noteFilter] } : {};
        const n = await api('POST', '/api/notes', body);
        S.notes.push(n); sel.note = n.id; sel.focusTitle = true; drawList(); drawMain();
      } catch (e) { fail(e); }
      creating = false;
    }
    $('#n-q').oninput = (e) => { sel.noteQ = e.target.value; drawList(); };
    $('#n-filter').onchange = (e) => { sel.noteFilter = e.target.value; drawList(); };
    $('#n-new').onclick = newNote;
    view.querySelector('.split').addEventListener('click', async (e) => {
      const it = e.target.closest('[data-note]');
      if (it && it.dataset.note !== sel.note) { await TD.flushSaves(); sel.note = it.dataset.note; drawList(); drawMain(); }
      if (e.target.closest('[data-n="new"]')) newNote();
    });
    drawList(); drawMain();
  };

  // ------------------------------------------------------------------ vue MyKBase
  function tabDialog(tab) {
    const editing = !!tab;
    const data = tab ? { ...tab } : { name: '', color: TAB_COLORS[S.kbase.tabs.length % TAB_COLORS.length], private: false };
    const m = TD.modal(
      '<h3>' + esc(t(editing ? 'kbase.editTab' : 'kbase.newTab')) + '</h3>' +
      '<div class="field"><label for="tb-name">' + esc(t('kbase.tabName')) + '</label><input class="input" id="tb-name" maxlength="60" value="' + esc(data.name) + '"></div>' +
      '<div class="field"><span class="label">' + esc(t('kbase.tabColor')) + '</span><div class="swatches">' +
        TAB_COLORS.map((c) => '<button type="button" class="sw' + (c === data.color ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '"></button>').join('') +
        '<input type="color" id="tb-color" value="' + esc(data.color) + '" title="' + esc(t('kbase.customColor')) + '"></div></div>' +
      '<label class="toggle"><input type="checkbox" id="tb-priv"' + (data.private ? ' checked' : '') + '><span class="sw-track"><i></i></span><span><b>' + esc(t('kbase.private')) + '</b><br><span class="hint">' + esc(t('kbase.privateTabHint')) + '</span></span></label>' +
      (editing ? '<div class="btn-row" style="margin-top:16px"><button class="btn sm" data-a="left">' + I('left') + esc(t('kbase.moveLeft')) + '</button><button class="btn sm" data-a="right">' + esc(t('kbase.moveRight')) + I('right') + '</button></div>' : '') +
      '<div class="actions tb-actions">' + (editing ? '<button class="btn danger" data-a="delete" style="margin-right:auto">' + I('trash') + esc(t('action.delete')) + '</button>' : '') +
        '<button class="btn ghost" data-a="cancel">' + esc(t('action.cancel')) + '</button><button class="btn primary" data-a="ok">' + I('check') + esc(t('action.validate')) + '</button></div>');
    const nameIn = $('#tb-name', m.dlg);
    setTimeout(() => { nameIn.focus(); nameIn.select(); }, 40);
    const pickColor = (c) => { data.color = c; $$('.sw', m.dlg).forEach((s) => s.classList.toggle('on', s.dataset.c === c)); $('#tb-color', m.dlg).value = c; };
    $('#tb-color', m.dlg).oninput = (e) => pickColor(e.target.value);
    const save = async () => {
      const body = { name: nameIn.value.trim() || t('kbase.newTab'), color: data.color, private: $('#tb-priv', m.dlg).checked };
      try {
        if (editing) Object.assign(tab, await api('PUT', '/api/kbase/tabs/' + tab.id, body));
        else { const nt = await api('POST', '/api/kbase/tabs', body); S.kbase.tabs.push(nt); S.sel.tab = nt.id; S.sel.article = null; }
        m.close(true); TD.render();
      } catch (e) { fail(e); }
    };
    nameIn.onkeydown = (e) => { if (e.key === 'Enter') save(); };
    m.dlg.addEventListener('click', async (e) => {
      const sw = e.target.closest('.sw');
      if (sw) return pickColor(sw.dataset.c);
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'cancel') m.close(null);
      if (act === 'ok') save();
      if (act === 'left' || act === 'right') {
        const tabs = S.kbase.tabs, i = tabs.indexOf(tab), j = act === 'left' ? i - 1 : i + 1;
        if (j < 0 || j >= tabs.length) return;
        [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
        tabs.forEach((x, k) => (x.order = k));
        try { await api('PUT', '/api/kbase/tabs/order', { ids: tabs.map((x) => x.id) }); TD.render(); } catch (err) { fail(err); }
      }
      if (act === 'delete') {
        const n = S.kbase.articles.filter((x) => x.tab === tab.id).length;
        if (!(await confirmDialog({ title: t('confirm.deleteTab', { name: tab.name }), text: n ? t('confirm.deleteTabText', { n }) : t('confirm.irreversible'), ok: t('action.delete'), danger: true }))) return;
        try {
          await api('DELETE', '/api/kbase/tabs/' + tab.id);
          S.sel.tab = null; S.sel.article = null; m.close(true);
          await TD.refresh(false); TD.render(); toast(t('toast.deleted'));
        } catch (err) { fail(err); }
      }
    });
  }

  TD.views.kbase = (view) => {
    const sel = S.sel, tabs = S.kbase.tabs;
    if (!tabs.some((x) => x.id === sel.tab)) sel.tab = tabs.length ? tabs[0].id : null;
    const tab = tabs.find((x) => x.id === sel.tab);
    if (sel.article && !S.kbase.articles.some((a) => a.id === sel.article && a.tab === sel.tab)) sel.article = null;

    if (!tab) {
      view.innerHTML = '<div class="page"><div class="empty"><div class="big">' + I('book') + '</div><h3>' + esc(t('kbase.welcome')) + '</h3><p>' + esc(t('kbase.welcomeHint')) + '</p><button class="btn primary" id="kb-first">' + I('plus') + esc(t('kbase.newTab')) + '</button></div></div>';
      $('#kb-first').onclick = () => tabDialog(null);
      return;
    }
    view.innerHTML =
      '<div class="kb">' +
        '<div class="kb-tabs">' +
          tabs.map((x) => {
            const n = S.kbase.articles.filter((a) => a.tab === x.id).length;
            return '<button class="kb-tab' + (x.id === tab.id ? ' active' : '') + '" data-tab="' + esc(x.id) + '" style="--tab:' + esc(x.color) + '">' +
              (x.private ? I('lock') : '') + '<span class="nm">' + esc(x.name) + '</span><span class="n">' + n + '</span>' +
              (x.id === tab.id ? '<span class="kb-more" data-tabedit="1" title="' + esc(t('kbase.editTab')) + '">' + I('more') + '</span>' : '') + '</button>';
          }).join('') +
          '<button class="kb-add" id="kb-add" title="' + esc(t('kbase.newTab')) + '">' + I('plus') + '</button>' +
          '<button type="button" class="btn sm kb-book" data-export="@wiki" title="' + esc(t('exp.bookHint')) + '">' + I('download') + '<span>' + esc(t('exp.wikiBtn')) + '</span></button>' +
          '<div class="search kb-global">' + I('search') + '<input class="input" id="kb-gq" placeholder="' + esc(t('kbase.globalSearch')) + '" value="' + esc(sel.kbQ) + '"></div>' +
        '</div>' +
        '<div class="split" style="--tab:' + esc(tab.color) + '">' +
          '<aside class="split-list">' +
            '<div class="global-head" id="kb-ghead"></div>' +
            '<div class="split-tools"><div class="search">' + I('search') + '<input class="input" id="a-q" placeholder="' + esc(t('kbase.search')) + '" value="' + esc(sel.articleQ) + '"></div>' +
            '<button class="btn primary icon-only" id="a-new" title="' + esc(t('kbase.newArticle')) + '">' + I('plus') + '</button></div>' +
            (tab.private ? '<div class="private-note">' + I('lock') + esc(t('kbase.privateTabNote')) + '</div>' : '') +
            '<div class="items" id="a-items"></div>' +
          '</aside>' +
          '<section class="split-main" id="a-main"></section>' +
        '</div>' +
      '</div>';

    const drawList = () => {
      const aside = $('.kb .split-list');
      const global = !!sel.kbQ.trim();
      aside.classList.toggle('global', global);
      if (global) return drawGlobal();
      const q = sel.articleQ.trim().toLowerCase();
      const list = S.kbase.articles.filter((a) => a.tab === tab.id).sort((a, b) => (a.order || 0) - (b.order || 0))
        .filter((a) => !q || (a.id + ' ' + a.title + ' ' + a.body).toLowerCase().includes(q));
      $('#a-items').innerHTML = list.length
        ? list.map((a) => listItem('article', a, a.id === sel.article, miniCount('list', (a.tasks || []).length) + miniCount('note', (a.notes || []).length) + miniCount('paperclip', (a.files || []).length))).join('')
        : '<div class="hint list-empty">' + esc(q ? t('list.noResults') : t('kbase.noArticles')) + '</div>';
      const cnt = $('.kb-tab.active .n'); if (cnt) cnt.textContent = S.kbase.articles.filter((a) => a.tab === tab.id).length;
    };
    // Recherche dans tous les onglets : tous les mots doivent figurer (titre ou texte),
    // sans tenir compte des majuscules ni des accents.
    const drawGlobal = () => {
      const terms = norm(sel.kbQ).split(/\s+/).filter(Boolean);
      const res = [];
      for (const a of S.kbase.articles) {
        const plain = plainText(a.body);
        const hay = norm(a.id + ' ' + a.title + ' ' + plain);
        if (!terms.every((w) => hay.includes(w))) continue;
        const inTitle = terms.filter((w) => norm(a.title).includes(w)).length;
        res.push({ a, plain, score: inTitle });
      }
      res.sort((x, y) => y.score - x.score || (y.a.updated || '').localeCompare(x.a.updated || ''));
      const tabsN = new Set(res.map((r) => r.a.tab)).size;
      $('#kb-ghead').innerHTML = I('search') + '<span>' + esc(t('kbase.globalResults', { n: res.length, tabs: tabsN })) + '</span>';
      $('#a-items').innerHTML = res.length ? res.map(({ a, plain }) => {
        const tb = tabs.find((x) => x.id === a.tab) || { name: '?', color: '#888' };
        return '<button class="item gres' + (a.id === sel.article ? ' active' : '') + '" data-gart="' + esc(a.id) + '" style="--tab:' + esc(tb.color) + '">' +
          '<span class="g-tab"><i></i>' + (tb.private ? I('lock') : '') + esc(tb.name) + '</span>' +
          '<span class="item-title">' + (a.private ? I('lock') : '') + highlight(a.title || t('notes.untitled'), terms) + '</span>' +
          '<span class="item-sub g-snip">' + highlight(snippet(plain, terms), terms) + '</span></button>';
      }).join('') : '<div class="hint list-empty">' + esc(t('list.noResults')) + '</div>';
    };

    const drawMain = () => {
      const main = $('#a-main');
      const art = S.kbase.articles.find((a) => a.id === sel.article);
      if (!art) {
        main.innerHTML = '<div class="empty"><div class="big">' + I('book') + '</div><h3>' + esc(t('kbase.pick')) + '</h3><p>' + esc(t('kbase.pickHint')) + '</p><button class="btn primary" data-k="new">' + I('plus') + esc(t('kbase.newArticle')) + '</button></div>';
        return;
      }
      const priv = art.private || tab.private;
      const ed = docEditor(main, {
        item: art, url: '/api/kbase/articles/' + art.id,
        headExtra:
          '<select class="select sm" data-d="tab" title="' + esc(t('kbase.moveTo')) + '">' + tabs.map((x) => '<option value="' + esc(x.id) + '"' + (x.id === art.tab ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' +
          '<button class="icon-btn' + (art.private ? ' active' : '') + '" data-d="private" title="' + esc(t(art.private ? 'kbase.makePublic' : 'kbase.makePrivate')) + '">' + I(art.private ? 'lock' : 'unlock') + '</button>',
        metaExtra: priv ? '<span class="tag priv">' + I('lock') + esc(t(art.private ? 'kbase.privateArticle' : 'kbase.inPrivateTab')) + '</span>' : '',
        onChange: drawList,
        linkFile: (paths) => setLinks({ files: [...new Set((art.files || []).concat(paths))] }),
        onDelete: async () => {
          if (!(await confirmDialog({ title: t('confirm.deleteArticle', { title: art.title || t('notes.untitled') }), text: t('confirm.irreversible'), ok: t('action.delete'), danger: true }))) return;
          try { await api('DELETE', '/api/kbase/articles/' + art.id); S.kbase.articles = S.kbase.articles.filter((x) => x !== art); sel.article = null; TD.render(); toast(t('toast.deleted')); }
          catch (e) { fail(e); }
        },
        onHead: async (d) => {
          if (d === 'private') {
            await ed.saver.flush();
            await setLinks({ private: !art.private });
            toast(t(art.private ? 'kbase.nowPrivate' : 'kbase.nowPublic'));
            drawMain();
          }
        },
      });
      $('[data-d="tab"]', main).onchange = async (e) => {
        await ed.saver.flush();
        try { Object.assign(art, await api('PUT', '/api/kbase/articles/' + art.id, { tab: e.target.value })); sel.tab = art.tab; TD.render(); toast(t('kbase.moved')); }
        catch (err) { fail(err); }
      };
      async function setLinks(patch) {
        try { Object.assign(art, await api('PUT', '/api/kbase/articles/' + art.id, patch)); drawLinks(); drawList(); }
        catch (e) { fail(e); }
      }
      const drawLinks = () => (renderLinks(ed.links, [
        { kind: 'task', title: t('links.tasks'), icon: 'list', ids: art.tasks || [],
          add: async () => { const r = await TD.pick({ title: t('pick.tasks'), items: () => taskItems(art.tasks), selected: art.tasks || [], empty: t('list.empty') }); if (r) setLinks({ tasks: r }); },
          remove: (id) => setLinks({ tasks: art.tasks.filter((x) => x !== id) }) },
        { kind: 'note', title: t('links.notes'), icon: 'note', ids: art.notes || [],
          add: async () => { const r = await TD.pick({ title: t('pick.notes'), items: noteItems, selected: art.notes || [], empty: t('notes.empty') }); if (r) setLinks({ notes: r }); },
          remove: (id) => setLinks({ notes: art.notes.filter((x) => x !== id) }) },
        { kind: 'file', title: t('links.files'), icon: 'paperclip', ids: art.files || [],
          add: async () => { const r = await TD.pickFiles(art.files || []); if (r) setLinks({ files: r }); },
          remove: (id) => setLinks({ files: art.files.filter((x) => x !== id) }) },
      ]), drawCited());
      // « Cité dans » : éléments qui citent l'article dans leur texte ou le lient de leur côté
      function drawCited() {
        if (!TD.backlinks) return;
        const own = new Set([...(art.tasks || []), ...(art.notes || [])]);
        const cited = TD.backlinks(art.id).filter((x) => !own.has(x.id));
        ed.links.insertAdjacentHTML('beforeend', '<div class="link-group cited"><div class="link-head">' + I('graph') + '<span>' + esc(t('kbase.citedIn')) + '</span><span class="n">' + cited.length + '</span></div>' +
          (cited.length ? '<div class="link-chips">' + cited.map((x) => TD.linkChip(x.kind, x.id, false)).join('') + '</div>' : '<p class="hint" style="margin:4px 0 0">' + esc(t('kbase.citedNone')) + '</p>') + '</div>');
      }
      drawLinks();
      if (sel.focusTitle) { ed.titleIn.focus(); sel.focusTitle = false; }
    };
    async function newArticle() {
      if (creating) return;
      creating = true;
      if (document.activeElement) document.activeElement.blur();
      await TD.flushSaves();
      try {
        const a = await api('POST', '/api/kbase/articles', { tab: tab.id });
        S.kbase.articles.push(a); sel.article = a.id; sel.focusTitle = true; drawList(); drawMain();
      } catch (e) { fail(e); }
      creating = false;
    }
    $('#a-q').oninput = (e) => { sel.articleQ = e.target.value; drawList(); };
    const gq = $('#kb-gq');
    gq.oninput = () => { sel.kbQ = gq.value; drawList(); };
    gq.onkeydown = (e) => { if (e.key === 'Enter') { const first = $('[data-gart]'); if (first) first.click(); } };
    $('#a-new').onclick = newArticle;
    $('#kb-add').onclick = () => tabDialog(null);
    view.querySelector('.kb').addEventListener('click', async (e) => {
      if (e.target.closest('[data-tabedit]')) { e.stopPropagation(); tabDialog(tab); return; }
      const tb = e.target.closest('[data-tab]');
      if (tb && tb.dataset.tab !== sel.tab) { await TD.flushSaves(); sel.tab = tb.dataset.tab; sel.article = null; sel.articleQ = ''; TD.render(); return; }
      const g = e.target.closest('[data-gart]');
      if (g) {
        const a = S.kbase.articles.find((x) => x.id === g.dataset.gart);
        if (a && a.id !== sel.article) { await TD.flushSaves(); sel.tab = a.tab; sel.article = a.id; TD.render(); }
        return;
      }
      const it = e.target.closest('[data-article]');
      if (it && it.dataset.article !== sel.article) { await TD.flushSaves(); sel.article = it.dataset.article; drawList(); drawMain(); }
      if (e.target.closest('[data-k="new"]')) newArticle();
    });
    view.querySelector('.kb-tabs').addEventListener('dblclick', (e) => { const tb = e.target.closest('[data-tab]'); if (tb) tabDialog(tabs.find((x) => x.id === tb.dataset.tab)); });
    drawList(); drawMain();
  };

  // ------------------------------------------------------------------ vue Fichiers
  function promptDialog(title, value, okLabel) {
    return new Promise((resolve) => {
      const m = TD.modal('<h3>' + esc(title) + '</h3><div class="field"><input class="input" id="pr-in" maxlength="80" value="' + esc(value || '') + '"></div>' +
        '<div class="actions"><button class="btn ghost" data-a="cancel">' + esc(t('action.cancel')) + '</button><button class="btn primary" data-a="ok">' + I('check') + esc(okLabel || t('action.validate')) + '</button></div>');
      m.onClose = resolve;
      const inp = $('#pr-in', m.dlg);
      setTimeout(() => { inp.focus(); inp.select(); }, 40);
      inp.onkeydown = (e) => { if (e.key === 'Enter') m.close(inp.value.trim() || null); };
      m.dlg.addEventListener('click', (e) => { const a = e.target.closest('[data-a]'); if (a) m.close(a.dataset.a === 'ok' ? inp.value.trim() || null : null); });
    });
  }

  TD.views.files = (view) => {
    const sel = S.sel, F = S.files;
    if (sel.fileCat && sel.fileCat !== '_none' && !F.categories.includes(sel.fileCat)) sel.fileCat = '';
    const count = (c) => F.items.filter((f) => f.category === c).length;
    const loose = count('');
    view.innerHTML =
      '<div class="split files-view">' +
        '<aside class="split-list">' +
          '<div class="label" style="padding:4px 6px 8px">' + esc(t('files.categories')) + '</div>' +
          '<div class="items cats">' +
            '<button class="cat' + (!sel.fileCat ? ' active' : '') + '" data-cat="">' + I('folders') + '<span class="nm">' + esc(t('files.all')) + '</span><span class="n">' + F.items.length + '</span></button>' +
            F.categories.map((c) => '<button class="cat' + (sel.fileCat === c ? ' active' : '') + '" data-cat="' + esc(c) + '">' + I('folder') + '<span class="nm">' + esc(c) + '</span><span class="n">' + count(c) + '</span>' +
              (sel.fileCat === c ? '<span class="cat-act"><span class="icon-btn sm" data-ca="rename" title="' + esc(t('action.rename')) + '">' + I('edit') + '</span><span class="icon-btn sm danger" data-ca="delete" title="' + esc(t('action.delete')) + '">' + I('trash') + '</span></span>' : '') + '</button>').join('') +
            (loose ? '<button class="cat' + (sel.fileCat === '_none' ? ' active' : '') + '" data-cat="_none">' + I('file') + '<span class="nm">' + esc(t('files.uncategorized')) + '</span><span class="n">' + loose + '</span></button>' : '') +
          '</div>' +
          '<button class="btn ghost" id="f-newcat" style="margin-top:8px;width:100%">' + I('plus') + esc(t('files.newCategory')) + '</button>' +
        '</aside>' +
        '<section class="split-main">' +
          '<div class="files-main">' +
            '<div class="toolbar"><div class="search">' + I('search') + '<input class="input" id="f-q" placeholder="' + esc(t('files.search')) + '" value="' + esc(sel.fileQ) + '"></div>' +
            '<button class="btn primary" id="f-add">' + I('upload') + esc(t('files.add')) + '</button></div>' +
            '<div id="f-list"></div>' +
            '<div id="f-content"></div>' +
          '</div>' +
          '<div class="drop-overlay">' + I('upload') + '<span>' + esc(t('files.dropToAdd')) + '</span></div>' +
        '</section>' +
      '</div>';

    const drawList = () => {
      const q = sel.fileQ.trim().toLowerCase();
      const list = F.items.filter((f) => (!sel.fileCat || (sel.fileCat === '_none' ? !f.category : f.category === sel.fileCat)) && (!q || f.name.toLowerCase().includes(q)))
        .sort((a, b) => b.modified.localeCompare(a.modified));
      const box = $('#f-list');
      if (!F.items.length) {
        box.innerHTML = '<div class="empty"><div class="big">' + I('folders') + '</div><h3>' + esc(t('files.empty')) + '</h3><p>' + esc(t('files.emptyHint')) + '</p></div>';
        return;
      }
      box.innerHTML = list.length
        ? '<div class="file-table">' + list.map((f, i) => {
          const users = fileUsers(f.path);
          return '<div class="file-row" style="animation-delay:' + Math.min(i, 14) * 18 + 'ms">' +
            '<span class="f-ic">' + I(TD.fileIcon(f.name)) + '</span>' +
            '<a class="f-name" href="#" data-file="' + esc(f.path) + '" title="' + esc(t('files.open')) + '">' + esc(f.name) + '</a>' +
            (sel.fileCat ? '' : '<span class="chip">' + I('folder') + '<span class="ell">' + esc(f.category || t('files.uncategorized')) + '</span></span>') +
            '<span class="f-size">' + TD.fmtSize(f.size) + '</span>' +
            '<span class="f-date">' + esc(fmtDate(f.modified)) + '</span>' +
            '<span class="chip f-used' + (users.length ? '' : ' zero') + '" title="' + esc(users.map((u) => u.id + ' · ' + u.label).join('\n') || t('files.unused')) + '">' + I('link') + users.length + '</span>' +
            '<span class="task-actions">' +
              '<a class="icon-btn sm" href="' + esc(TD.fileUrl(f.path)) + '?download=1" download="' + esc(f.name) + '" title="' + esc(t('viewer.download')) + '">' + I('download') + '</a>' +
              '<button class="icon-btn sm" data-fa="copy" data-p="' + esc(f.path) + '" title="' + esc(t('files.copyLink')) + '">' + I('copy') + '</button>' +
              '<button class="icon-btn sm" data-fa="move" data-p="' + esc(f.path) + '" title="' + esc(t('files.move')) + '">' + I('folder') + '</button>' +
              '<button class="icon-btn sm danger" data-fa="delete" data-p="' + esc(f.path) + '" title="' + esc(t('action.delete')) + '">' + I('trash') + '</button>' +
            '</span></div>';
        }).join('') + '</div>'
        : '<p class="hint fc-noname">' + I('search') + esc(t('files.noName')) + '</p>';
    };
    const reload = async () => { await TD.refresh(false); TD.render(); };
    const upload = (files) => TD.uploadDialog(files, sel.fileCat && sel.fileCat !== '_none' ? sel.fileCat : '');

    // --- recherche dans le contenu des fichiers (serveur, insensible aux accents)
    const ACC = { a: 'aàáâãäå', e: 'eéèêë', i: 'iìíîï', o: 'oòóôõö', u: 'uùúûü', c: 'cç', n: 'nñ', y: 'yÿý' };
    const accentRe = (w) => w.split('').map((ch) => { const k = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return ACC[k] ? '[' + ACC[k] + ACC[k].toUpperCase() + ']' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('');
    const mark = (text, q) => {
      let h = esc(text);
      const words = q.trim().split(/\s+/).filter((w) => w.length >= 2);
      if (!words.length) return h;
      const re = new RegExp('(' + words.map((w) => accentRe(esc(w))).join('|') + ')', 'gi');
      return h.replace(re, '<mark>$1</mark>');
    };
    let cTimer = null, cSeq = 0;
    const drawContent = () => {
      clearTimeout(cTimer);
      const box = $('#f-content'); if (!box) return;
      const q = sel.fileQ.trim();
      if (q.length < 2) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="fc-head">' + I('search') + esc(t('files.inContent')) + '<span class="hint">' + esc(t('files.searching')) + '</span></div>';
      const seq = ++cSeq;
      cTimer = setTimeout(async () => {
        let r;
        try { r = await api('GET', '/api/files/search?q=' + encodeURIComponent(q)); } catch (e) { return; }
        if (seq !== cSeq || !$('#f-content')) return;
        const res = r.results.filter((x) => { const cat = x.path.includes('/') ? x.path.split('/')[0] : ''; return !sel.fileCat || (sel.fileCat === '_none' ? !cat : cat === sel.fileCat); });
        $('#f-content').innerHTML = '<div class="fc-head">' + I('search') + esc(t('files.inContent')) + '<span class="badge">' + res.length + '</span><span class="hint">' + esc(t('files.indexed', { n: r.withText })) + '</span></div>' +
          (res.length ? '<div class="fc-list">' + res.map((x) => {
            const name = x.path.split('/').pop(), cat = x.path.includes('/') ? x.path.split('/')[0] : '';
            return '<div class="fc-row"><span class="f-ic">' + I(TD.fileIcon(name)) + '</span><div class="fc-body">' +
              '<div class="fc-title"><a class="f-name" href="#" data-file="' + esc(x.path) + '">' + mark(name, q) + '</a>' +
                (cat ? '<span class="chip">' + I('folder') + '<span class="ell">' + esc(cat) + '</span></span>' : '') +
                '<span class="hint">' + esc(t('files.hits', { n: x.hits })) + '</span></div>' +
              '<div class="fc-snip">' + mark(x.snippet, q) + '</div></div></div>';
          }).join('') + '</div>' : '<p class="hint fc-none">' + esc(t('files.noContent')) + '</p>');
      }, 280);
    };
    $('#f-q').oninput = (e) => { sel.fileQ = e.target.value; drawList(); drawContent(); };
    $('#f-add').onclick = () => upload();
    $('#f-newcat').onclick = async () => {
      const name = await promptDialog(t('files.newCategory'), '', t('action.validate'));
      if (!name) return;
      try { const r = await api('POST', '/api/files/category-create', { name }); sel.fileCat = r.category; await reload(); } catch (e) { fail(e); }
    };
    view.querySelector('.split').addEventListener('click', async (e) => {
      const ca = e.target.closest('[data-ca]');
      if (ca) {
        e.stopPropagation();
        const cat = sel.fileCat;
        if (ca.dataset.ca === 'rename') {
          const name = await promptDialog(t('files.renameCategory'), cat);
          if (!name || name === cat) return;
          try { const r = await api('POST', '/api/files/category-rename', { from: cat, to: name }); sel.fileCat = r.category; await reload(); toast(t('toast.saved')); } catch (err) { fail(err); }
        } else {
          if (count(cat)) return toast(t('files.categoryNotEmpty'), 'error');
          if (!(await confirmDialog({ title: t('confirm.deleteCategory', { name: cat }), ok: t('action.delete'), danger: true }))) return;
          try { await api('POST', '/api/files/category-delete', { name: cat }); sel.fileCat = ''; await reload(); toast(t('toast.deleted')); } catch (err) { fail(err); }
        }
        return;
      }
      const c = e.target.closest('[data-cat]');
      if (c) { sel.fileCat = c.dataset.cat; TD.render(); return; }
      const fa = e.target.closest('[data-fa]');
      if (!fa) return;
      const path = fa.dataset.p;
      if (fa.dataset.fa === 'copy') copyText('[' + TD.fileName(path) + '](file:' + TD.encodePath(path) + ')');
      if (fa.dataset.fa === 'move') {
        const r = await TD.pick({ title: t('files.moveTo'), multi: false, items: F.categories.map((x) => ({ id: x, label: x, icon: 'folder' })),
          extra: { label: t('files.newCategory'), icon: 'plus', action: async () => { const n = await promptDialog(t('files.newCategory'), '', t('action.validate')); return n ? [n] : []; } } });
        if (!r) return;
        try { await api('POST', '/api/files/move', { path, category: r[0] }); await reload(); toast(t('files.moved')); } catch (err) { fail(err); }
      }
      if (fa.dataset.fa === 'delete') {
        const users = fileUsers(path);
        if (!(await confirmDialog({ title: t('confirm.deleteFile', { name: TD.fileName(path) }), text: users.length ? t('confirm.deleteFileUsed', { n: users.length }) : t('confirm.irreversible'), ok: t('action.delete'), danger: true }))) return;
        try { await api('POST', '/api/files/delete', { path }); await reload(); toast(t('toast.deleted')); } catch (err) { fail(err); }
      }
    });

    // Glisser des fichiers depuis l'ordinateur
    const main = $('.split-main', view);
    let depth = 0;
    main.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); depth++; main.classList.add('dropping'); } });
    main.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    main.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; main.classList.remove('dropping'); } });
    main.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; main.classList.remove('dropping'); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); });
    drawList(); drawContent();
  };

  // ------------------------------------------------------------------ liste des éléments liés (compteurs des tâches)
  let pop = null;
  function closePopover() {
    if (!pop) return;
    const p = pop; pop = null;
    p.cleanup();
    p.el.classList.add('out');
    setTimeout(() => p.el.remove(), 150);
  }
  TD.closePopover = closePopover;

  TD.linkBrowser = (anchor, taskId, kind) => {
    const same = pop && pop.taskId === taskId && pop.kind === kind;
    closePopover();
    if (same) return;
    const task = allTasks().find((x) => x.id === taskId);
    if (!task) return;
    const readonly = S.archives.includes(task);
    const cfg = {
      note: { title: t('links.notes'), icon: 'note', items: noteItems, groups: () => null, linked: () => TD.taskLinks(task).notes.map((x) => x.id) },
      article: { title: t('pop.articles'), icon: 'book', items: articleItems, groups: articleGroups, linked: () => TD.taskLinks(task).articles.map((x) => x.id) },
      file: { title: t('links.files'), icon: 'paperclip', items: TD.fileItems, groups: TD.fileGroups, linked: () => task.files || [] },
    }[kind];
    const st = { q: '', chosen: new Set(cfg.linked()), multi: !readonly, openBtn: true, onlyLinked: cfg.linked().length > 0 };
    // Bulle d'aide sur la case : « Lier la note à la tâche » / « Délier la note de la tâche »
    st.boxTip = (it) => t((st.chosen.has(it.id) ? 'pop.unlink_' : 'pop.link_') + kind);
    st.collapsedAll = TD.defaultCollapsed(cfg.items(), cfg.groups());
    st.collapsedLinked = new Set();

    const el = document.createElement('div');
    el.className = 'popover';
    el.innerHTML =
      '<div class="pop-head">' + I(cfg.icon) + '<b>' + esc(cfg.title) + '</b><span class="spacer"></span>' +
        '<button class="icon-btn sm" data-p="close" title="' + esc(t('action.close')) + '">' + I('close') + '</button></div>' +
      '<div class="pop-sub hint">' + esc(task.title) + '</div>' +
      '<div class="seg pop-seg"><button type="button" data-f="linked"></button><button type="button" data-f="all">' + esc(t('pop.all')) + '</button></div>' +
      '<div class="search">' + I('search') + '<input class="input" placeholder="' + esc(t('pick.search')) + '"></div>' +
      '<div class="pick-list pop-list"></div>' +
      '<div class="pop-foot">' +
        (kind === 'note' && !readonly ? '<button class="btn ghost sm" data-p="new">' + I('plus') + esc(t('notes.new')) + '</button>' : '') +
        (kind === 'file' && !readonly ? '<button class="btn ghost sm" data-p="upload">' + I('upload') + esc(t('files.add')) + '</button>' : '') +
        (kind === 'article' ? '<button class="btn ghost sm" data-p="kbase">' + I('book') + esc(t('pop.goKbase')) + '</button>' : '') +
        '<span class="spacer"></span><span class="hint">' + esc(t(readonly ? 'pop.readonly' : 'pop.hint2')) + '</span></div>';
    document.body.append(el);
    const list = $('.pop-list', el), input = $('input', el);

    const draw = () => {
      const linkedN = cfg.linked().length;
      $('[data-f="linked"]', el).textContent = t('pop.linked', { n: linkedN });
      $$('[data-f]', el).forEach((b) => b.classList.toggle('on', (b.dataset.f === 'linked') === st.onlyLinked));
      st.collapsed = st.onlyLinked ? st.collapsedLinked : st.collapsedAll;
      let items = cfg.items();
      if (st.onlyLinked) items = items.filter((it) => st.chosen.has(it.id));
      const groups = cfg.groups();
      const h = TD.treeHTML(items, st.onlyLinked && groups ? groups.filter((g) => items.some((it) => it.group === g.id)) : groups, st);
      list.innerHTML = h || '<div class="hint pick-empty">' + esc(st.onlyLinked ? t('links.none') : t('pick.empty')) + '</div>';
    };
    const place = () => {
      const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
      let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      el.style.left = left + 'px'; el.style.top = top + 'px';
    };
    draw(); place();
    setTimeout(() => input.focus(), 30);

    async function toggle(id) {
      const want = !st.chosen.has(id);
      try {
        if (kind === 'file') {
          const files = want ? (task.files || []).concat(id) : (task.files || []).filter((x) => x !== id);
          Object.assign(task, await api('PUT', '/api/tasks/' + task.id, { files }));
          TD.upsertTask(task);
        } else {
          const coll = kind === 'note' ? S.notes : S.kbase.articles;
          await syncReverse(kind, coll.filter((x) => x.id === id), task.id, want ? [id] : []);
        }
        want ? st.chosen.add(id) : st.chosen.delete(id);
        draw();
        TD.render();
      } catch (e) { fail(e); }
    }
    function openId(id) {
      closePopover();
      if (kind === 'file') TD.openFile(id); else TD.openItem(kind, id);
    }

    input.oninput = () => { st.q = input.value; draw(); };
    el.addEventListener('click', async (e) => {
      const ob = e.target.closest('[data-openid]');
      if (ob) { e.stopPropagation(); return openId(ob.dataset.openid); }
      const g = e.target.closest('[data-grp]');
      if (g) { st.collapsed.has(g.dataset.grp) ? st.collapsed.delete(g.dataset.grp) : st.collapsed.add(g.dataset.grp); draw(); return; }
      const f = e.target.closest('[data-f]');
      if (f) { st.onlyLinked = f.dataset.f === 'linked'; draw(); return; }
      // La case lie / délie ; le reste de la ligne ouvre l'élément (comme l'œil).
      const it = e.target.closest('.pick-item');
      if (it) {
        if (!readonly && e.target.closest('.box')) toggle(it.dataset.id);
        else openId(it.dataset.id);
        return;
      }
      const b = e.target.closest('[data-p]');
      if (!b) return;
      if (b.dataset.p === 'close') closePopover();
      if (b.dataset.p === 'kbase') { closePopover(); TD.setView('kbase'); }
      if (b.dataset.p === 'new') {
        closePopover();
        try { const n = await api('POST', '/api/notes', { title: task.title, tasks: [task.id] }); S.notes.push(n); TD.openItem('note', n.id); }
        catch (err) { fail(err); }
      }
      if (b.dataset.p === 'upload') {
        const added = await TD.uploadDialog();
        if (added && added.length) for (const pth of added) if (!st.chosen.has(pth)) await toggle(pth);
        draw();
      }
    });
    const me = {};
    TD.modalStack.push(me);
    const onKey = (e) => { if (e.key === 'Escape' && TD.modalStack[TD.modalStack.length - 1] === me) { e.stopPropagation(); closePopover(); } };
    const onDown = (e) => {
      if (el.contains(e.target) || e.target.closest('.dialog, .backdrop, .toast') || anchor.contains(e.target)) return;
      closePopover();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', closePopover);
    pop = {
      el, taskId, kind,
      cleanup() {
        const i = TD.modalStack.indexOf(me); if (i >= 0) TD.modalStack.splice(i, 1);
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('resize', closePopover);
      },
    };
  };

  // ------------------------------------------------------------------ contrôle des liens vers des fichiers disparus
  TD.showBroken = () => {
    const list = S.brokenLinks || [];
    if (!list.length) return;
    const kindIcon = { task: 'list', archive: 'archive', note: 'note', article: 'book' };
    const rows = list.map((b) =>
      '<button class="broken-row" data-kind="' + esc(b.kind === 'archive' ? 'task' : b.kind) + '" data-id="' + esc(b.id) + '">' +
        I(kindIcon[b.kind] || 'file') + '<span class="br-txt"><b>' + esc(b.title || t('notes.untitled')) + '</b> <span class="task-id">' + esc(b.id) + '</span>' +
        '<span class="br-path">' + I('file') + esc(b.path) + '</span></span>' + I('arrowRight') + '</button>').join('');
    const m = TD.modal(
      '<h3 class="broken-title">' + I('alert') + esc(t('broken.title', { n: list.length })) + '</h3>' +
      '<p class="hint">' + esc(t('broken.hint')) + '</p>' +
      '<div class="broken-list">' + rows + '</div>' +
      '<div class="actions"><button class="btn primary" data-a="close">' + esc(t('viewer.close')) + '</button></div>', 'wide');
    m.dlg.addEventListener('click', (e) => {
      const r = e.target.closest('.broken-row');
      if (r) { m.close(); TD.openItem(r.dataset.kind, r.dataset.id); return; }
      if (e.target.closest('[data-a]')) m.close();
    });
  };

  // ------------------------------------------------------------------ contrôle régulier et léger des liens
  // Le serveur renvoie une empreinte du dossier Files (dates des dossiers) ; le contrôle complet
  // n'est refait que si elle a changé. Déclenché au retour sur la fenêtre et toutes les 45 s
  // quand l'onglet est visible. Jamais de fenêtre surgissante en cours de travail.
  let checking = false, lastCheck = 0;
  async function checkLinks(force) {
    if (checking || document.hidden || !S.config.setupDone) return;
    if (!force && Date.now() - lastCheck < 5000) return;
    checking = true; lastCheck = Date.now();
    try {
      const r = await api('GET', '/api/files/check?fp=' + encodeURIComponent(S.filesFp || ''));
      if (!r.changed) return;
      const key = (b) => b.kind + '|' + b.id + '|' + b.path;
      const before = new Set((S.brokenLinks || []).map(key));
      S.filesFp = r.fp; S.files = r.files; S.brokenLinks = r.brokenLinks;
      const fresh = r.brokenLinks.filter((b) => !before.has(key(b)));
      TD.updateShell();
      const busy = TD.isEditing() || TD.modalStack.length || ['notes', 'kbase'].includes(S.view) || $('.popover');
      if (!busy) TD.render();
      if (fresh.length) {
        toast(t('broken.new', { n: fresh.length }), 'error');
        const bb = $('#btn-broken');
        if (bb) { bb.classList.remove('pulse'); void bb.offsetWidth; bb.classList.add('pulse'); }
      }
    } catch (e) { /* serveur momentanément indisponible : on réessaiera */ }
    finally { checking = false; }
  }
  TD.checkLinks = checkLinks;
  window.addEventListener('focus', () => checkLinks());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkLinks(); });
  setInterval(() => checkLinks(true), 45000);
})();
