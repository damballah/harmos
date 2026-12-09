/* ==========================================================================
   Harmos — export d'une tâche, d'une note ou d'un article en PDF, Word ou texte.
   Tout bouton portant data-export="<identifiant>" ouvre le menu des 3 formats.
   Les articles privés (ou rangés dans un onglet privé) ne sont jamais exportés.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, toast, fail } = TD;
  const fmtDate = (iso) => { try { return new Intl.DateTimeFormat(S.langCode, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso)); } catch { return iso; } };
  const kindOf = (id) => ({ T: 'task', N: 'note', A: 'article' })[String(id).charAt(0)] || null;
  const tabOf = (a) => S.kbase.tabs.find((x) => x.id === a.tab) || {};
  const isPrivate = (a) => !!(a && (a.private || tabOf(a).private));
  const findTask = (id) => S.tasks.find((x) => x.id === id) || S.archives.find((x) => x.id === id);
  const findNote = (id) => S.notes.find((x) => x.id === id);
  const findArt = (id) => S.kbase.articles.find((x) => x.id === id);

  // Un élément peut-il être exporté ? (les articles privés, non)
  TD.canExport = (id) => {
    const k = kindOf(id);
    if (k === 'article') { const a = findArt(id); return !!a && !isPrivate(a); }
    return k === 'task' ? !!findTask(id) : k === 'note' ? !!findNote(id) : false;
  };
  // Petit bouton d'export (icône seule ou avec libellé)
  TD.exportBtn = (id, cls = 'icon-btn sm', label = false) => (TD.canExport(id)
    ? '<button type="button" class="' + cls + ' exp-btn" data-export="' + esc(id) + '" title="' + esc(t('exp.hint')) + '">' + I('download') + (label ? esc(t('exp.export')) : '') + '</button>'
    : '');

  const list = (arr, fmt) => arr.map(fmt);
  const noteLine = (n) => n.id + ' · ' + (n.title || t('notes.untitled'));
  const artLine = (a) => a.id + ' · ' + (a.title || t('notes.untitled')) + (tabOf(a).name ? ' (' + tabOf(a).name + ')' : '');
  const taskLine = (x) => x.id + ' · ' + x.title;
  const fileLine = (p) => p;

  function taskDoc(x) {
    const p = TD.pipelineById(x.pipeline), st = TD.stageOf(x);
    const info = TD.dueInfo(x);
    let due = '';
    if (x.due) {
      due = TD.fmtDay(x.due, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      if (info && info.state === 'over') due += ' — ' + t(info.days === -1 ? 'due.lateDays1' : 'due.lateDays', { n: -info.days });
    }
    const status = x.archivedAt ? t('archives.archivedOn', { date: fmtDate(x.archivedAt) }) : x.closedAt ? t('task.closedOn', { date: fmtDate(x.closedAt) }) : t('exp.inProgress');
    const hist = (x.history || []).map((h) => fmtDate(h.at) + ' — ' + (h.event ? t('history.' + h.event) : TD.analytics.stageLabel(h.pipeline || x.pipeline, h.stage)));
    const notes = S.notes.filter((n) => (n.tasks || []).includes(x.id));
    const arts = S.kbase.articles.filter((a) => (a.tasks || []).includes(x.id) && !isPrivate(a));
    return {
      title: x.title,
      subtitle: x.id + (x.short ? ' · ' + x.short : ''),
      meta: [
        [t('exp.status'), status],
        [t('task.pipeline'), TD.pipelineName(p) + ' — ' + TD.stageName(st)],
        [t('task.difficulty'), x.difficulty ? x.difficulty + ' / 5' : ''],
        [t('task.due'), due],
        [t('task.estimate'), TD.fmtEst(x.estimate)],
        [t('task.timeSpent'), TD.fmtDuration(TD.spentSeconds(x))],
        [t('task.reference'), [x.reference && x.reference.text, x.reference && x.reference.url].filter(Boolean).join(' — ')],
        [t('task.created'), fmtDate(x.created)],
        [t('task.updated'), fmtDate(x.updated)],
      ],
      sections: [
        { h: t('task.long'), md: x.long || '', empty: '—' },
        { h: t('history.title'), items: hist, empty: t('history.none') },
        { h: t('links.notes'), items: list(notes, noteLine), empty: t('links.none') },
        { h: t('links.articles'), items: list(arts, artLine), empty: t('links.none') },
        { h: t('links.files'), items: list(x.files || [], fileLine), empty: t('links.none') },
      ],
    };
  }
  function noteDoc(n) {
    const tasks = (n.tasks || []).map(findTask).filter(Boolean);
    const arts = S.kbase.articles.filter((a) => (a.notes || []).includes(n.id) && !isPrivate(a));
    return {
      title: n.title || t('notes.untitled'),
      subtitle: n.id,
      meta: [[t('task.created'), fmtDate(n.created)], [t('task.updated'), fmtDate(n.updated)]],
      sections: [
        { h: t('exp.content'), md: n.body || '', empty: '—' },
        { h: t('links.tasks'), items: list(tasks, taskLine), empty: t('links.none') },
        { h: t('links.articles'), items: list(arts, artLine), empty: t('links.none') },
        { h: t('links.files'), items: list(n.files || [], fileLine), empty: t('links.none') },
      ],
    };
  }
  function articleDoc(a) {
    const tasks = (a.tasks || []).map(findTask).filter(Boolean);
    const notes = (a.notes || []).map(findNote).filter(Boolean);
    return {
      title: a.title || t('notes.untitled'),
      subtitle: a.id + (tabOf(a).name ? ' · ' + tabOf(a).name : ''),
      meta: [[t('exp.tab'), tabOf(a).name || ''], [t('task.created'), fmtDate(a.created)], [t('task.updated'), fmtDate(a.updated)]],
      sections: [
        { h: t('exp.content'), md: a.body || '', empty: '—' },
        { h: t('links.tasks'), items: list(tasks, taskLine), empty: t('links.none') },
        { h: t('links.notes'), items: list(notes, noteLine), empty: t('links.none') },
        { h: t('links.files'), items: list(a.files || [], fileLine), empty: t('links.none') },
      ],
    };
  }

  const download = async (url, payload, fileName) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      let msg = 'error';
      try { msg = (await res.json()).error || msg; } catch { /* réponse sans JSON */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(t('exp.done', { name: fileName }));
  };
  const nowLabel = () => fmtDate(new Date().toISOString());
  // fichiers cités dans un texte : [x](file:...) et ![x](file:...)
  const fileRefs = (md) => {
    const out = [];
    String(md || '').replace(/\]\(file:((?:[^()\s]|\([^()\s]*\))+)\)/g, (m, enc) => {
      try { out.push(enc.split('/').map(decodeURIComponent).join('/')); } catch { out.push(enc); }
      return m;
    });
    return out;
  };

  // ------------------------------------------------------------------ dossier .zip d'une tâche
  // Fiche de la tâche + notes et articles liés (PDF) + fichiers liés ou cités + sommaire HTML.
  async function exportTaskFolder(id) {
    const x = findTask(id);
    if (!x) return;
    const base = (it) => it.id + ' - ' + safeName(it.title || t('notes.untitled'));
    const name = base(x);
    const stamp = (it) => (S.config.appTitle || 'Harmos') + ' · ' + it.id + ' · ' + t('exp.exportedOn', { date: nowLabel() });
    const prep = (doc, it) => Object.assign(doc, { lang: S.langCode, imageLabel: t('exp.image'), footer: stamp(it) });
    const notes = S.notes.filter((n) => (n.tasks || []).includes(x.id));
    const arts = S.kbase.articles.filter((a) => (a.tasks || []).includes(x.id) && !isPrivate(a));
    const dN = safeName(t('exp.dirNotes')), dA = safeName(t('exp.dirArticles')), dF = safeName(t('exp.dirFiles'));
    const docs = [{ path: name + '.pdf', item: x.id, doc: prep(taskDoc(x), x) }]
      .concat(notes.map((n) => ({ path: dN + '/' + base(n) + '.pdf', item: n.id, doc: prep(noteDoc(n), n) })))
      .concat(arts.map((a) => ({ path: dA + '/' + base(a) + '.pdf', item: a.id, doc: prep(articleDoc(a), a) })));
    const files = [...new Set([].concat(
      x.files || [], fileRefs(x.long),
      ...notes.map((n) => (n.files || []).concat(fileRefs(n.body))),
      ...arts.map((a) => (a.files || []).concat(fileRefs(a.body)))))];
    const index = {
      title: x.id + ' — ' + x.title,
      subtitle: t('exp.folderSub', { date: nowLabel() }),
      lang: S.langCode,
      fileName: t('exp.indexFile'),
      footer: S.config.appTitle || 'Harmos',
      sections: [
        { h: t('exp.secTask'), items: [{ label: x.title, sub: x.id, path: docs[0].path }] },
        { h: t('exp.dirNotes'), items: notes.map((n, i) => ({ label: n.title || t('notes.untitled'), sub: n.id, path: docs[1 + i].path })) },
        { h: t('exp.dirArticles'), items: arts.map((a, i) => ({ label: a.title || t('notes.untitled'), sub: a.id + (tabOf(a).name ? ' · ' + tabOf(a).name : ''), path: docs[1 + notes.length + i].path })) },
        { h: t('exp.dirFiles'), items: files.map((f) => ({ label: f.split('/').pop(), sub: f.split('/').slice(0, -1).join(' / '), path: dF + '/' + f })) },
      ],
    };
    toast(t('exp.preparing'));
    await download('/api/export/task-folder', { task: x.id, name, docs, files, filesDir: dF, index }, name + '.zip');
  }

  // ------------------------------------------------------------------ livre du wiki
  // Un chapitre par onglet (privé exclu), articles par ordre alphabétique, table des matières.
  function wikiBook() {
    const tabs = S.kbase.tabs.filter((x) => !x.private);
    const coll = new Intl.Collator(S.langCode, { sensitivity: 'base', numeric: true });
    let nArt = 0;
    const chapters = tabs.map((tb) => {
      const arts = S.kbase.articles.filter((a) => a.tab === tb.id && !a.private)
        .sort((a, b) => coll.compare(a.title || '', b.title || ''));
      nArt += arts.length;
      return {
        id: tb.id,
        count: t(arts.length === 1 ? 'exp.nArticles1' : 'exp.nArticles', { n: arts.length }),
        articles: arts.map((a) => ({ id: a.id, meta: a.id + ' · ' + t('exp.updatedOn', { date: fmtDate(a.updated || a.created) }) })),
      };
    }).filter((c) => c.articles.length);
    return {
      book: {
        title: t('exp.bookTitle', { name: S.config.appTitle || 'Harmos' }),
        subtitle: new Intl.DateTimeFormat(S.langCode, { dateStyle: 'long' }).format(new Date()),
        footer: t('exp.bookTitle', { name: S.config.appTitle || 'Harmos' }),
        lang: S.langCode,
        imageLabel: t('exp.image'),
        emptyLabel: '—',
        labels: { toc: t('exp.toc'), chapter: t('exp.chapter'), count: t('exp.bookCount', { c: chapters.length, a: nArt }) },
        chapters,
      },
      count: nArt,
    };
  }
  // tous les articles publics : un PDF par article, un dossier par onglet, fichiers cités, sommaire
  async function exportWikiFolder() {
    const { book, count } = wikiBook();
    if (!count) return toast(t('err.wikiEmpty'), 'error');
    const name = safeName(book.title);
    const dF = safeName(t('exp.dirFiles'));
    const byId = new Map(S.kbase.articles.map((a) => [a.id, a]));
    const stamp = (a) => (S.config.appTitle || 'Harmos') + ' · ' + a.id + ' · ' + t('exp.exportedOn', { date: nowLabel() });
    const docs = [], sections = [], files = new Set();
    book.chapters.forEach((ch, i) => {
      const tab = S.kbase.tabs.find((x) => x.id === ch.id) || {};
      const dir = String(i + 1).padStart(2, '0') + ' - ' + safeName(tab.name || ch.id);
      const items = [];
      for (const c of ch.articles) {
        const a = byId.get(c.id);
        const path = dir + '/' + a.id + ' - ' + safeName(a.title || t('notes.untitled')) + '.pdf';
        docs.push({ path, item: a.id, doc: Object.assign(articleDoc(a), { lang: S.langCode, imageLabel: t('exp.image'), footer: stamp(a) }) });
        items.push({ label: a.title || t('notes.untitled'), sub: c.meta, path });
        (a.files || []).concat(fileRefs(a.body)).forEach((f) => files.add(f));
      }
      sections.push({ h: t('exp.chapter', { n: i + 1 }) + ' — ' + (tab.name || ''), items });
    });
    sections.push({ h: t('exp.dirFiles'), items: [...files].map((f) => ({ label: f.split('/').pop(), sub: f.split('/').slice(0, -1).join(' / '), path: dF + '/' + f })) });
    const index = { title: book.title, subtitle: t('exp.folderSub', { date: nowLabel() }), lang: S.langCode, fileName: t('exp.indexFile'), footer: book.labels.count, sections };
    toast(t('exp.preparing'));
    await download('/api/export/wiki-folder', { name, docs, files: [...files], filesDir: dF, index }, name + '.zip');
  }
  async function exportWiki(format) {
    const { book, count } = wikiBook();
    if (!count) return toast(t('err.wikiEmpty'), 'error');
    toast(t('exp.preparing'));
    await download('/api/export/wiki', { format, book }, safeName(book.title) + '.' + format);
  }

  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|#&'()%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  async function exportItem(id, format) {
    const k = kindOf(id);
    if (!TD.canExport(id)) return toast(t('err.privateExport'), 'error');
    const item = k === 'task' ? findTask(id) : k === 'note' ? findNote(id) : findArt(id);
    const doc = k === 'task' ? taskDoc(item) : k === 'note' ? noteDoc(item) : articleDoc(item);
    doc.lang = S.langCode;
    doc.imageLabel = t('exp.image');
    doc.footer = (S.config.appTitle || 'Harmos') + ' · ' + id + ' · ' + t('exp.exportedOn', { date: fmtDate(new Date().toISOString()) });
    const res = await fetch('/api/export/doc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format, item: id, doc }) });
    if (!res.ok) {
      let msg = 'error';
      try { msg = (await res.json()).error || msg; } catch { /* réponse sans JSON */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = id + ' - ' + safeName(item.title || t('notes.untitled')) + '.' + format;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(t('exp.done', { name: a.download }));
  }

  // ------------------------------------------------------------------ menu des formats
  let menu = null;
  const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
  function openMenu(btn) {
    closeMenu();
    const id = btn.dataset.export;
    menu = document.createElement('div');
    menu.className = 'exp-menu';
    const isWiki = id === '@wiki';
    const opts = isWiki ? [['pdf', 'fileText', t('exp.bookPdf')], ['docx', 'fileText', t('exp.bookDocx')], ['wzip', 'archive', t('exp.wikiZip')]]
      : [['pdf', 'fileText', 'PDF'], ['docx', 'fileText', 'Word (.docx)'], ['txt', 'fileCode', t('exp.txt')]]
        .concat(kindOf(id) === 'task' ? [['zip', 'archive', t('exp.folderZip')]] : []);
    menu.innerHTML = '<div class="exp-h">' + esc(isWiki ? t('exp.bookMenu') : t('exp.export') + ' · ' + id) + '</div>' +
      opts.map(([f, ic, label]) => (f === 'zip' || f === 'wzip' ? '<div class="exp-sep"></div>' : '') + '<button type="button" data-f="' + f + '">' + I(ic) + '<span>' + esc(label) +
        (f === 'zip' ? '<small>' + esc(t('exp.folderZipHint')) + '</small>' : f === 'wzip' ? '<small>' + esc(t('exp.wikiZipHint')) + '</small>' : '') + '</span></button>').join('');
    document.body.append(menu);
    const r = btn.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
    let x = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
    let y = r.bottom + 6;
    if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 6);
    menu.style.left = x + 'px'; menu.style.top = y + 'px';
    menu.onclick = async (e) => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      e.stopPropagation();
      const f = b.dataset.f;
      closeMenu();
      try {
        if (isWiki) await (f === 'wzip' ? exportWikiFolder() : exportWiki(f));
        else if (f === 'zip') await exportTaskFolder(id);
        else await exportItem(id, f);
      } catch (err) { fail(err); }
    };
  }
  // capture : le clic ne doit ni ouvrir l'élément de liste, ni cocher quoi que ce soit
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-export]');
    if (b) { e.preventDefault(); e.stopPropagation(); return menu && menu.dataset.for === b.dataset.export ? closeMenu() : (openMenu(b), (menu.dataset.for = b.dataset.export)); }
    if (menu && !e.target.closest('.exp-menu')) closeMenu();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) { e.stopPropagation(); closeMenu(); } }, true);
  window.addEventListener('resize', closeMenu);
  document.addEventListener('scroll', closeMenu, true);

  TD.exportItem = exportItem;
  TD.exportTaskFolder = exportTaskFolder;
  TD.exportWiki = exportWiki;
})();
