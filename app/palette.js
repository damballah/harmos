/* ==========================================================================
   Harmos — palette de commandes (Ctrl+K / ⌘K)
   Une seule barre pour tout trouver (tâches, archives, notes, articles,
   fichiers et contenu des fichiers) et tout faire au clavier.
   ↑ ↓ : se déplacer · Entrée : ouvrir · Ctrl+Entrée : chrono d'une tâche · Échap : fermer
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, fail } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const VIEWS = [['tasks', 'list'], ['kanban', 'kanban'], ['calendar', 'calendar'], ['notes', 'note'], ['kbase', 'book'], ['files', 'folders'], ['reports', 'chart'], ['archives', 'archive'], ['map', 'graph']];
  let open = null;

  // ------------------------------------------------------------------ sources
  function actions() {
    const run = S.tasks.find((x) => x.timerStart);
    const after = (view, sel) => async () => { await TD.setView(view); setTimeout(() => { const b = $(sel); if (b) b.click(); }, 80); };
    const list = [
      { icon: 'plus', label: t('task.new'), kw: 'nouvelle new tache task creer create', key: 'N', run: () => TD.openEditor(null) },
      { icon: 'note', label: t('notes.new'), kw: 'note creer create', run: after('notes', '#n-new') },
      { icon: 'book', label: t('kbase.newArticle'), kw: 'article wiki kbase creer create', run: after('kbase', '#a-new') },
      { icon: 'upload', label: t('files.add'), kw: 'fichier file upload ajouter', run: () => TD.uploadDialog() },
      { icon: 'present', label: t('pal.standup'), kw: 'standup stand-up reunion meeting daily', run: () => { S.rep.mode = 'stand'; S.rep.standDay = Date.now(); S.view === 'reports' ? TD.render(true) : TD.setView('reports'); } },
    ];
    if (run) list.unshift({ icon: 'pause', label: t('pal.stopTimer', { title: run.title }), kw: 'stop pause chrono timer arreter', run: () => TD.actTimer(run.id) });
    for (const [v, icon] of VIEWS) if (v !== 'map' || TD.views.map) list.push({ icon, label: t('pal.goto', { view: t('nav.' + v) }), kw: 'aller go vue view ' + v, run: () => TD.setView(v) });
    list.push({ icon: 'settings', label: t('pal.goto', { view: t('nav.settings') }), kw: 'parametres settings reglages', run: () => TD.setView('settings') });
    for (const th of TD.themes) {
      const name = TD.themeName(th.id) + ' · ' + t(th.dark ? 'theme.dark' : 'theme.light');
      list.push({ icon: 'star_o', label: t('pal.theme', { name }), kw: 'theme apparence couleur ' + th.id.replace(/-/g, ' '), lowPrio: true,
        run: () => { TD.applyTheme(th.id); TD.saveConfig({ theme: th.id }, true); } });
    }
    return list.map((a) => ({ ...a, kind: 'action', hay: norm(a.label + ' ' + a.kw) }));
  }
  function items() {
    const out = [];
    for (const x of S.tasks) out.push({ kind: 'task', id: x.id, icon: x.timerStart ? 'play' : x.closedAt ? 'check' : 'list', label: x.title, sub: x.id + ' · ' + TD.stageName(TD.stageOf(x)) + (x.short ? ' · ' + x.short : ''), hay: norm(x.id + ' ' + x.title + ' ' + x.short + ' ' + (x.reference && x.reference.text || '')), time: x.updated, task: x });
    for (const x of S.archives) out.push({ kind: 'archive', id: x.id, icon: 'archive', label: x.title, sub: x.id + ' · ' + t('nav.archives'), hay: norm(x.id + ' ' + x.title + ' ' + x.short), time: x.archivedAt });
    for (const x of S.notes) out.push({ kind: 'note', id: x.id, icon: 'note', label: x.title || t('notes.untitled'), sub: x.id, hay: norm(x.id + ' ' + x.title + ' ' + (x.body || '').slice(0, 2000)), time: x.updated });
    const tabs = new Map(S.kbase.tabs.map((x) => [x.id, x]));
    for (const x of S.kbase.articles) {
      const tab = tabs.get(x.tab) || {};
      out.push({ kind: 'article', id: x.id, icon: x.private || tab.private ? 'lock' : 'book', label: x.title || t('notes.untitled'), sub: x.id + ' · ' + (tab.name || ''), hay: norm(x.id + ' ' + x.title + ' ' + (tab.name || '') + ' ' + (x.body || '').slice(0, 2000)), time: x.updated });
    }
    for (const f of S.files.items) out.push({ kind: 'file', id: f.path, icon: TD.fileIcon(f.name), label: f.name, sub: f.category || t('files.uncategorized'), hay: norm(f.name + ' ' + f.category), time: f.modified });
    return out;
  }
  const GROUPS = ['action', 'task', 'archive', 'note', 'article', 'file', 'content'];

  function score(it, words, q) {
    if (!words.every((w) => it.hay.includes(w))) return -1;
    const lbl = norm(it.label);
    let s = 0;
    if (lbl === q) s += 100;
    if (lbl.startsWith(q)) s += 50;
    if (it.id && norm(it.id) === q) s += 120;
    s += words.filter((w) => lbl.includes(w)).length * 10;
    if (it.lowPrio) s -= 15;
    return s;
  }

  // ------------------------------------------------------------------ fenêtre
  function openPalette() {
    if (open) return;
    const root = $('#overlay-root');
    const bd = document.createElement('div'); bd.className = 'backdrop top pal-bd';
    const el = document.createElement('div'); el.className = 'palette'; el.setAttribute('role', 'dialog');
    el.innerHTML = '<div class="pal-in">' + I('search') + '<input id="pal-q" autocomplete="off" spellcheck="false" placeholder="' + esc(t('pal.placeholder')) + '"><kbd>Esc</kbd></div>' +
      '<div class="pal-list" id="pal-list"></div>' +
      '<div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ' + esc(t('pal.move')) + '</span><span><kbd>↵</kbd> ' + esc(t('pal.open')) + '</span><span><kbd>Ctrl</kbd><kbd>↵</kbd> ' + esc(t('pal.timer')) + '</span></div>';
    root.append(bd, el);
    const input = $('#pal-q', el), listEl = $('#pal-list', el);
    const ACT = actions(), ITEMS = items();
    let flat = [], sel = 0, seq = 0, contentTimer = null, contentRes = [];

    const draw = () => {
      const q = norm(input.value.trim()), words = q.split(/\s+/).filter(Boolean);
      let res;
      if (!q) {
        const recent = ITEMS.filter((x) => x.kind === 'task').sort((a, b) => String(b.time).localeCompare(String(a.time))).slice(0, 6);
        res = ACT.filter((a) => !a.lowPrio && !a.label.startsWith(t('pal.goto', { view: '' }).trim())).slice(0, 6).concat(recent);
      } else {
        res = ACT.concat(ITEMS).map((it) => ({ it, s: score(it, words, q) })).filter((o) => o.s >= 0)
          .sort((a, b) => b.s - a.s || GROUPS.indexOf(a.it.kind) - GROUPS.indexOf(b.it.kind)).map((o) => o.it);
        const seenFiles = new Set(res.filter((x) => x.kind === 'file').map((x) => x.id));
        res = res.concat(contentRes.filter((c) => !seenFiles.has(c.id)));
      }
      // regroupement par type, 8 lignes max par groupe
      const by = new Map();
      for (const it of res) { const g = it.kind; if (!by.has(g)) by.set(g, []); if (by.get(g).length < 8) by.get(g).push(it); }
      flat = [];
      let h = '';
      for (const g of GROUPS) {
        const arr = by.get(g); if (!arr || !arr.length) continue;
        h += '<div class="pal-g">' + esc(t('pal.g_' + g)) + '</div>';
        for (const it of arr) {
          const i = flat.length; flat.push(it);
          h += '<div class="pal-it' + (i === sel ? ' on' : '') + '" data-i="' + i + '">' + I(it.icon) +
            '<span class="pal-l"><span class="ell">' + esc(it.label) + '</span>' + (it.sub ? '<span class="pal-s ell">' + esc(it.sub) + '</span>' : '') + '</span>' +
            (it.key ? '<kbd>' + esc(it.key) + '</kbd>' : '') + '</div>';
        }
      }
      if (sel >= flat.length) sel = Math.max(0, flat.length - 1);
      listEl.innerHTML = h || '<div class="pal-empty">' + esc(t('pal.none')) + '</div>';
      const on = $('.pal-it.on', listEl); if (on) on.scrollIntoView({ block: 'nearest' });
    };
    const searchContent = () => {
      clearTimeout(contentTimer);
      const q = input.value.trim();
      contentRes = [];
      if (q.length < 3) return;
      const my = ++seq;
      contentTimer = setTimeout(async () => {
        try {
          const r = await api('GET', '/api/files/search?q=' + encodeURIComponent(q));
          if (my !== seq || !open) return;
          contentRes = r.results.slice(0, 6).map((x) => ({ kind: 'content', id: x.path, icon: TD.fileIcon(x.path), label: x.path.split('/').pop(), sub: x.snippet.slice(0, 120) }));
          draw();
        } catch { /* recherche facultative */ }
      }, 250);
    };
    const close = () => { open = null; bd.classList.add('out'); el.classList.add('out'); setTimeout(() => { bd.remove(); el.remove(); }, 140); document.removeEventListener('keydown', onKey, true); };
    const exec = async (it, alt) => {
      if (!it) return;
      close();
      try {
        if (it.kind === 'action') return it.run();
        if (it.kind === 'task') return alt && !it.task.closedAt ? TD.actTimer(it.id) : TD.openItem('task', it.id);
        if (it.kind === 'archive') return TD.openItem('task', it.id);
        if (it.kind === 'note' || it.kind === 'article') return TD.openItem(it.kind, it.id);
        if (it.kind === 'file' || it.kind === 'content') return TD.openFile(it.id);
      } catch (e) { fail(e); }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(flat.length - 1, sel + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); exec(flat[sel], e.ctrlKey || e.metaKey); }
    };
    document.addEventListener('keydown', onKey, true);
    input.oninput = () => { sel = 0; searchContent(); draw(); };
    listEl.onmousemove = (e) => { const r = e.target.closest('[data-i]'); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; listEl.querySelectorAll('.pal-it').forEach((x) => x.classList.toggle('on', +x.dataset.i === sel)); } };
    listEl.onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) exec(flat[+r.dataset.i], e.ctrlKey || e.metaKey); };
    bd.onclick = close;
    open = { close };
    draw();
    setTimeout(() => input.focus(), 20);
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      if (!S.config.setupDone) return;
      e.preventDefault();
      open ? open.close() : openPalette();
    }
  });
  TD.openPalette = openPalette;
})();
