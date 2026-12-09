/* ==========================================================================
   Harmos — carte des connaissances
   Graphe des liens entre tâches, archives, notes, articles du wiki et fichiers :
   liens déclarés (« éléments liés ») et références citées dans les textes
   (T-0001, N-0002, A-0003, liens vers des fichiers). Disposition par forces,
   calculée localement, sans bibliothèque.
   Molette : zoom · glisser le fond : déplacer · glisser un point : l'épingler
   survol : voisins · clic : détails · double-clic : ouvrir.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const NS = 'http://www.w3.org/2000/svg';

  S.map = { show: { task: true, archive: true, note: true, article: true, file: true }, isolated: false, q: '', sel: null, mode: '3d', auto: true, previews: false };
  const KIND_COLOR = { note: '#c9a063', file: '#8a94a6' };
  const REF = /\b([TNA])-(\d{4})\b/g;
  const FILE_REF = /\]\(file:((?:[^()\s]|\([^()\s]*\))+)\)/g;

  // ------------------------------------------------------------------ graphe
  function buildGraph() {
    const nodes = new Map(), edges = new Map();
    const tabs = new Map(S.kbase.tabs.map((x) => [x.id, x]));
    const add = (id, kind, label, extra = {}) => { if (!nodes.has(id)) nodes.set(id, { id, kind, label, deg: 0, ...extra }); };
    for (const x of S.tasks) add(x.id, 'task', x.title, { color: TD.stageOf(x).color, weight: Math.sqrt((x.timeTotal || 0) / 3600), closed: !!x.closedAt, item: x });
    for (const x of S.archives) add(x.id, 'archive', x.title, { color: '#6b7380', weight: Math.sqrt((x.timeTotal || 0) / 3600), item: x });
    for (const x of S.notes) add(x.id, 'note', x.title || t('notes.untitled'), { color: KIND_COLOR.note, item: x });
    for (const x of S.kbase.articles) { const tb = tabs.get(x.tab) || {}; add(x.id, 'article', x.title || t('notes.untitled'), { color: tb.color || '#9c84c4', tab: tb.name, priv: x.private || tb.private, item: x }); }
    for (const f of S.files.items) add('F:' + f.path, 'file', f.name, { color: KIND_COLOR.file, path: f.path, cat: f.category, mod: f.modified });

    const link = (a, b, type) => {
      if (!nodes.has(a) || !nodes.has(b) || a === b) return;
      const k = a < b ? a + '|' + b : b + '|' + a;
      const e = edges.get(k);
      if (e) { if (type === 'link') e.type = 'link'; return; }
      edges.set(k, { a, b, type });
    };
    const refsIn = (src, text) => {
      if (!text) return;
      for (const m of String(text).matchAll(REF)) link(src, m[1] + '-' + m[2], 'ref');
      for (const m of String(text).matchAll(FILE_REF)) { try { link(src, 'F:' + decodeURIComponent(m[1]), 'ref'); } catch { /* lien illisible */ } }
    };
    for (const x of S.tasks.concat(S.archives)) { (x.files || []).forEach((p) => link(x.id, 'F:' + p, 'link')); refsIn(x.id, x.long); }
    for (const x of S.notes) {
      (x.tasks || []).forEach((id) => link(x.id, id, 'link')); (x.files || []).forEach((p) => link(x.id, 'F:' + p, 'link'));
      (x.articles || []).forEach((id) => link(x.id, id, 'link')); refsIn(x.id, x.body);
    }
    for (const x of S.kbase.articles) {
      (x.tasks || []).forEach((id) => link(x.id, id, 'link')); (x.notes || []).forEach((id) => link(x.id, id, 'link'));
      (x.files || []).forEach((p) => link(x.id, 'F:' + p, 'link')); refsIn(x.id, x.body);
    }
    for (const e of edges.values()) { nodes.get(e.a).deg++; nodes.get(e.b).deg++; }
    return { nodes, edges: [...edges.values()] };
  }

  // Rétroliens : éléments qui citent ou lient `id` (pour « Cité dans » du wiki)
  TD.backlinks = (id) => {
    const g = buildGraph(), out = [];
    for (const e of g.edges) {
      const other = e.a === id ? e.b : e.b === id ? e.a : null;
      if (!other) continue;
      const n = g.nodes.get(other);
      if (n.kind !== 'file') out.push({ kind: n.kind === 'archive' ? 'task' : n.kind, id: other, type: e.type });
    }
    return out;
  };

  // ------------------------------------------------------------------ disposition par forces
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  function layout(list, edges, iterations = 420) {
    const idx = new Map(list.map((n, i) => [n.id, i]));
    list.forEach((n) => {
      if (n.x == null) { const a = hash(n.id) * Math.PI * 2, r = 120 + hash(n.id + '*') * 320; n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; }
      n.vx = 0; n.vy = 0;
    });
    const E = edges.map((e) => [idx.get(e.a), idx.get(e.b), e.type === 'link' ? 70 : 95]).filter((e) => e[0] != null && e[1] != null);
    let alpha = 1;
    const step = () => {
      const n = list.length;
      for (let i = 0; i < n; i++) {
        const a = list[i];
        for (let j = i + 1; j < n; j++) {
          const b = list[j];
          let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
          if (d2 > 160000) continue;
          if (d2 < 1) { dx = hash(a.id + b.id) - 0.5; dy = hash(b.id + a.id) - 0.5; d2 = 1; }
          const f = (900 * alpha) / d2;
          a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
        }
      }
      for (const [i, j, len] of E) {
        const a = list[i], b = list[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = ((d - len) / d) * 0.06 * alpha;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      for (const p of list) {
        p.vx -= p.x * 0.004 * alpha; p.vy -= p.y * 0.004 * alpha;
        if (!p.pinned) { p.x += p.vx; p.y += p.vy; }
        p.vx *= 0.55; p.vy *= 0.55;
      }
      alpha = Math.max(0.02, alpha * 0.992);
    };
    for (let k = 0; k < iterations; k++) step();
    return { step, reheat: (a = 0.4) => { alpha = Math.max(alpha, a); } };
  }

  // Plein écran de la scène (carte 3D ou 2D) ; la vue affichée fournit onFull
  let onFull = null;
  document.addEventListener('fullscreenchange', () => { if (onFull) onFull(); });
  // Plein écran de la scène (carte 3D ou 2D)
  function goFull(stage) {
    if (!stage || document.fullscreenElement) return;
    const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (req) Promise.resolve(req.call(stage)).catch(() => TD.toast(t('map.fullFail'), 'error'));
  }

  const A_fmt = (ms) => { try { return new Intl.DateTimeFormat(S.langCode, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms)); } catch { return new Date(ms).toDateString(); } };
  // Contenu de l'aperçu animé d'un nœud (carte 3D). Rien de privé n'y est montré.
  const plain = (md) => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ').replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, '').replace(/[#>*_`|]/g, ' ').replace(/\s+/g, ' ').trim();
  function previewOf(n) {
    const x = n.item;
    if (n.kind === 'task' || n.kind === 'archive') {
      const st = TD.stageOf(x), info = TD.dueInfo(x);
      const meta = [TD.stageName(st), x.closedAt ? t('task.closed') : '', x.due ? t('due.on', { date: TD.fmtDay(x.due) }) + (info && info.state === 'over' ? ' ⚠' : '') : '', x.timeTotal ? TD.fmtEst(x.timeTotal) : ''].filter(Boolean).join('  ·  ');
      return { kind: t('map.s_' + n.kind), id: x.id, title: x.title, text: x.short || plain(x.long).slice(0, 220), meta };
    }
    if (n.kind === 'note') return { kind: t('map.s_note'), id: x.id, title: n.label, text: plain(x.body).slice(0, 220), meta: t('task.updated') + ' ' + TD.fmtDay(String(x.updated).slice(0, 10)) };
    if (n.kind === 'article') return { kind: t('map.s_article'), id: x.id, title: n.label, text: n.priv ? '🔒 ' + t('kbase.privateArticle') : plain(x.body).slice(0, 220), meta: n.tab || '' };
    return { kind: t('map.s_file'), id: '', title: n.label, text: n.cat ? '📁 ' + n.cat : '', meta: (n.path.split('.').pop() || '').toUpperCase() };
  }

  // Panneau de détails (commun aux modes 2D et 3D)
  function fillSide(side, n, neighList) {
    if (!n) { side.hidden = true; return; }
    const kindLabel = t('map.k_' + n.kind) + (n.kind === 'article' && n.tab ? ' · ' + n.tab : '');
    const neigh = neighList.slice().sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
    let info = '';
    if (n.kind === 'task' || n.kind === 'archive') {
      const x = n.item;
      info = '<div class="km-meta"><span class="chip"><span class="dot" style="background:' + esc(TD.stageOf(x).color) + '"></span>' + esc(TD.stageName(TD.stageOf(x))) + '</span>' +
        (x.closedAt ? '<span class="chip done">' + I('check') + esc(t('task.closed')) + '</span>' : '') + TD.dueChip(x) +
        (x.timeTotal ? '<span class="chip">' + I('clock') + esc(TD.fmtEst(x.timeTotal)) + '</span>' : '') + '</div>' +
        (x.short ? '<p class="hint">' + esc(x.short) + '</p>' : '');
    }
    side.hidden = false;
    side.innerHTML = '<div class="km-side-head"><i class="km-dot ' + n.kind + '" style="background:' + esc(n.color) + '"></i><span class="hint">' + esc(kindLabel) + '</span>' +
        '<button class="icon-btn sm" data-m="close" title="' + esc(t('action.close')) + '">' + I('close') + '</button></div>' +
      '<h3>' + esc(n.label) + '</h3>' + (n.kind !== 'file' ? '<span class="task-id">' + esc(n.id) + '</span>' : '<span class="hint">' + esc(n.path) + '</span>') + info +
      '<button class="btn sm primary" data-m="open">' + I('external') + esc(t('map.open')) + '</button>' +
      '<div class="label" style="margin-top:14px">' + esc(t('map.neighbours', { n: neigh.length })) + '</div>' +
      '<div class="km-nb">' + neigh.map((x) => '<button data-go="' + esc(x.id) + '"><i class="km-dot ' + x.kind + '" style="background:' + esc(x.color) + '"></i><span class="ell">' + esc(x.label) + '</span></button>').join('') + '</div>';
  }

  // ------------------------------------------------------------------ vue
  let cache = null;   // positions conservées entre deux affichages
  // effets de la carte 3D (mémorisés dans ce navigateur)
  const FX_KEYS = ['live', 'due', 'over', 'nova', 'waves', 'constel', 'trails', 'galaxies', 'dof'];
  const FX_DEFAULT = { live: true, due: true, over: true, nova: true, waves: true, constel: true, trails: true, galaxies: false, dof: false };
  let FX = (() => { try { return Object.assign({}, FX_DEFAULT, JSON.parse(localStorage.getItem('td.mapfx') || '{}')); } catch { return { ...FX_DEFAULT }; } })();
  delete FX.sound;                           // option retirée (0.10.7)
  const saveFx = () => { try { localStorage.setItem('td.mapfx', JSON.stringify(FX)); } catch { /* stockage indisponible */ } };
  let timeLoop = (() => { try { return localStorage.getItem('td.maploop') === '1'; } catch { return false; } })();   // frise : lecture en boucle
  const safeFile = (s) => String(s).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'video';
  let seenClosed = null, fxOpen = false;      // supernovas : tâches clôturées depuis le dernier affichage
  TD.views.map = (view) => {
    const M = S.map;
    const g = buildGraph();
    const visibleKind = (n) => M.show[n.kind];
    let list = [...g.nodes.values()].filter(visibleKind);
    let edges = g.edges.filter((e) => visibleKind(g.nodes.get(e.a)) && visibleKind(g.nodes.get(e.b)));
    if (!M.isolated) {
      const used = new Set(edges.flatMap((e) => [e.a, e.b]));
      list = list.filter((n) => used.has(n.id));
    }
    if (cache) for (const n of list) { const c = cache.get(n.id); if (c) { n.x = c.x; n.y = c.y; n.pinned = c.pinned; } }
    const counts = {};
    for (const n of g.nodes.values()) counts[n.kind] = (counts[n.kind] || 0) + 1;

    view.innerHTML =
      '<div class="kmap">' +
        '<div class="kmap-bar">' +
          '<div class="search">' + I('search') + '<input class="input" type="search" id="km-q" placeholder="' + esc(t('map.search')) + '" value="' + esc(M.q) + '"></div>' +
          ['task', 'archive', 'note', 'article', 'file'].map((k) => '<button class="km-f' + (M.show[k] ? ' on' : '') + '" data-k="' + k + '"><i class="km-dot ' + k + '"></i>' + esc(t('map.k_' + k)) + '<span>' + (counts[k] || 0) + '</span></button>').join('') +
          '<label class="cal-check"><input type="checkbox" id="km-iso"' + (M.isolated ? ' checked' : '') + '>' + esc(t('map.isolated')) + '</label>' +
          '<span class="spacer"></span>' +
          (M.mode === '3d' ? '<label class="cal-check"><input type="checkbox" id="km-auto"' + (M.auto ? ' checked' : '') + '>' + esc(t('map.auto')) + '</label>' : '') +
          '<div class="seg km-mode"><button type="button" data-mode="3d" class="' + (M.mode === '3d' ? 'on' : '') + '">3D</button><button type="button" data-mode="2d" class="' + (M.mode === '2d' ? 'on' : '') + '">2D</button></div>' +
          '<button class="icon-btn" data-m="fit" title="' + esc(t('map.fit')) + '">' + I('focus') + '</button>' +
          '<button class="icon-btn" data-m="relayout" title="' + esc(t('map.relayout')) + '">' + I('restore') + '</button>' +
          '<button class="icon-btn" data-m="full" title="' + esc(t('map.full')) + '">' + I('fullscreen') + '</button>' +
        '</div>' +
        '<div class="kmap-stage' + (M.mode === '3d' ? ' k3' : '') + (TD.map3d && TD.map3d.isLightTheme() ? ' light' : '') + '">' +
          (M.mode === '3d'
            ? '<div class="k3-host" id="k3-host"></div>' +
              '<div class="k3-hud"><i class="br tl"></i><i class="br tr"></i><i class="br bl"></i><i class="br br2"></i><div class="k3-cross"></div>' +
                '<div class="k3-left"><div class="k3-read" id="k3-read"></div>' +
                  '<label class="k3-opt" title="' + esc(t('map.previewsHint')) + '"><input type="checkbox" id="km-prev"' + (M.previews ? ' checked' : '') + '><i></i>' + esc(t('map.previews')) + '</label>' +
                  '<button type="button" class="k3-more' + (fxOpen ? ' open' : '') + '" id="k3-more">' + esc(t('map.fx')) + ' <span>▸</span></button>' +
                  '<div class="k3-fx"' + (fxOpen ? '' : ' hidden') + '>' + FX_KEYS.map((k) => '<label class="k3-opt" title="' + esc(t('map.fxh_' + k)) + '"><input type="checkbox" data-fx="' + k + '"' + (FX[k] ? ' checked' : '') + '><i></i>' + esc(t('map.fx_' + k)) + '</label>').join('') + '</div>' +
                  '<button type="button" class="k3-act" data-fxa="tour">▶ ' + esc(t('map.tour')) + '</button>' +
                  '<button type="button" class="k3-act" data-fxa="time">⟲ ' + esc(t('map.time')) + '</button>' +
                '</div>' +
                '<div class="k3-time" hidden><button type="button" class="k3-play" title="' + esc(t('map.timePlay')) + '">▶</button>' +
                '<button type="button" class="k3-loop' + (timeLoop ? ' on' : '') + '" title="' + esc(t('map.timeLoop')) + '" aria-pressed="' + timeLoop + '">' + I('repeat') + '</button>' +
                '<input type="range" id="k3-range" min="0" max="1000" value="1000"><span id="k3-date"></span>' +
                '<button type="button" class="k3-rec" title="' + esc(t('map.timeVideo')) + '">' + I('video') + '</button>' +
                '<button type="button" class="k3-x" title="' + esc(t('map.timeClose')) + '">✕</button></div></div>'
            : '<svg id="km-svg"><g id="km-world"><g id="km-edges"></g><g id="km-nodes"></g></g></svg>') +
          '<div class="kmap-legend"><span><i class="km-line link"></i>' + esc(t('map.linked')) + '</span><span><i class="km-line ref"></i>' + esc(t('map.cited')) + '</span><span class="hint">' + esc(t(M.mode === '3d' ? 'map.help3d' : 'map.help')) + '</span></div>' +
          '<aside class="kmap-side" id="km-side" hidden></aside>' +
          (list.length ? '' : '<div class="empty kmap-empty"><div class="big">' + I('graph') + '</div><h3>' + esc(t('map.empty')) + '</h3><p>' + esc(t('map.emptyHint')) + '</p></div>') +
        '</div>' +
      '</div>';

    // ---------------------------------------------------------------- mode 3D
    $$('.km-mode [data-mode]', view).forEach((b) => (b.onclick = () => { if (M.mode !== b.dataset.mode) { M.mode = b.dataset.mode; TD.render(true); } }));
    if (M.mode === '3d') {
      const nbr3 = new Map(list.map((n) => [n.id, new Set()]));
      for (const e of edges) { if (nbr3.has(e.a) && nbr3.has(e.b)) { nbr3.get(e.a).add(e.b); nbr3.get(e.b).add(e.a); } }
      const byId3 = new Map(list.map((n) => [n.id, n]));
      const side = $('#km-side', view), read = $('#k3-read', view);
      const openNode = async (n) => {
        if (!n) return;
        if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* déjà sorti */ } }
        if (n.kind === 'file') TD.openFile(n.path); else TD.openItem(n.kind === 'archive' ? 'task' : n.kind, n.id);
      };
      const fmt = (v, d = 0) => Number(v).toLocaleString(S.langCode, { minimumFractionDigits: d, maximumFractionDigits: d });
      let engine = null;
      const select = (id, fly) => {
        M.sel = id && byId3.has(id) ? id : null;
        if (engine) { engine.select(M.sel); if (fly && M.sel) engine.center(M.sel); }
        fillSide(side, M.sel ? byId3.get(M.sel) : null, M.sel ? [...nbr3.get(M.sel)].map((x) => byId3.get(x)).filter(Boolean) : []);
      };
      // informations utilisées par les effets
      const pipes = new Map(S.pipelines.map((p, i) => [p.id, i]));
      const PAL = ['#5fa3e0', '#e0a35f', '#7fc77f', '#c47fd6', '#e07f8f', '#5fc7c0'];
      for (const n of list) {
        const x = n.item;
        n.born = Date.parse((x && x.created) || n.mod || '') || 0;
        if (n.kind === 'task' || n.kind === 'archive') {
          const info = TD.dueInfo(x);
          n.running = !!x.timerStart; n.dueState = info && (info.state === 'over' || info.state === 'today') ? info.state : null;
          n.overEst = x.estimate > 0 && !x.closedAt && TD.spentSeconds(x) > x.estimate;
          const p = TD.pipelineById(x.pipeline);
          n.group = 'p:' + x.pipeline; n.groupLabel = TD.pipelineName(p); n.groupColor = PAL[(pipes.get(x.pipeline) || 0) % PAL.length];
        } else if (n.kind === 'note') { n.group = 'notes'; n.groupLabel = t('map.k_note'); n.groupColor = '#c9a063'; }
        else if (n.kind === 'article') { n.group = 'a:' + (x.tab || ''); n.groupLabel = n.tab || t('map.k_article'); n.groupColor = n.color; }
        else { n.group = 'f:' + (n.cat || ''); n.groupLabel = n.cat || t('map.k_file'); n.groupColor = '#8a94a6'; }
      }
      const closedNow = new Set(S.tasks.filter((x) => x.closedAt).map((x) => x.id));
      const novas = seenClosed ? [...closedNow].filter((id) => !seenClosed.has(id) && byId3.has(id)) : [];
      seenClosed = closedNow;
      if (list.length) engine = TD.map3d.mount($('#k3-host', view), { nodes: list, edges, nbr: nbr3 }, {
        opts: FX, novas,
        onTourEnd: () => { const b = $('[data-fxa="tour"]', view); if (b) { b.classList.remove('on'); b.innerHTML = '▶ ' + esc(t('map.tour')); } },
        onSelect: (id) => select(id, false),
        onOpen: openNode,
        previews: M.previews,
        preview: previewOf,
        onTheme: (l) => { const st = $('.kmap-stage', view); if (st) st.classList.toggle('light', l); },
        onHud: (h) => {
          read.innerHTML = '<b>' + esc(t('map.hudTitle')) + '</b>' +
            '<span>' + esc(t('map.hudNodes')) + ' <em>' + h.n + '</em></span><span>' + esc(t('map.hudLinks')) + ' <em>' + h.e + '</em></span>' +
            '<span>' + esc(t('map.hudZoom')) + ' <em>' + fmt(h.zoom, 2) + '×</em></span><span>' + esc(t('map.hudHeading')) + ' <em>' + fmt(h.yaw) + '°</em></span>' +
            '<span>' + esc(t('map.hudTilt')) + ' <em>' + fmt(h.pitch) + '°</em></span>' +
            '<span>' + esc(t('map.hudTarget')) + ' <em>' + h.target.map((v) => fmt(v)).join(' · ') + '</em></span>' +
            (h.timeT != null ? '<span>' + esc(t('map.hudDate')) + ' <em>' + esc(A_fmt(h.timeT)) + '</em></span>' : '');
        },
      });
      if (engine) engine.setAuto(M.auto);
      if (engine && novas.length === 1) engine.novaAt(novas[0]);
      // panneau « Effets »
      $('#k3-more', view).onclick = (e) => { fxOpen = !fxOpen; e.currentTarget.classList.toggle('open', fxOpen); $('.k3-fx', view).hidden = !fxOpen; };
      $$('[data-fx]', view).forEach((cbx) => (cbx.onchange = () => {
        const k = cbx.dataset.fx; FX[k] = cbx.checked; saveFx();
        if (engine) engine.setOpt(k, FX[k]);
      }));
      // visite guidée
      $('[data-fxa="tour"]', view).onclick = (e) => {
        if (!engine) return;
        const b = e.currentTarget, on = !b.classList.contains('on');
        b.classList.toggle('on', on); b.innerHTML = (on ? '■ ' + esc(t('map.tourStop')) : '▶ ' + esc(t('map.tour')));
        engine.setTour(on);
      };
      // machine à remonter le temps
      const bar = $('.k3-time', view), range = $('#k3-range', view), dateEl = $('#k3-date', view);
      const span = engine ? engine.timeRange() : null;
      let playing = null, rec = null;
      const at = (v) => (span ? span[0] + (span[1] - span[0]) * (v / 1000) : Date.now());
      const showT = (v) => { const T = at(v); dateEl.textContent = A_fmt(T); if (engine) engine.setTime(v >= 1000 ? null : T); };
      const stopPlay = () => { if (playing) cancelAnimationFrame(playing); playing = null; $('.k3-play', view).textContent = '▶'; };
      const restart = () => { select(null); if (engine) { engine.setTour(false); engine.clearPreviews(); engine.overview(); } };
      $('[data-fxa="time"]', view).onclick = (e) => {
        const on = bar.hidden;
        bar.hidden = !on; e.currentTarget.classList.toggle('on', on);
        if (on) { range.value = 0; showT(0); restart(); } else { if (rec) rec.cancel(); stopPlay(); showT(1000); range.value = 1000; }
      };
      range.oninput = () => { if (rec) return; stopPlay(); showT(+range.value); };
      // lecture : 14 s du premier au dernier élément ; en boucle, pause d'1,4 s sur l'image finale puis on recommence
      const startPlay = () => {
        stopPlay();
        if (+range.value >= 1000) range.value = 0;
        if (+range.value === 0) restart();                 // lecture depuis le début : on repart de zéro
        $('.k3-play', view).textContent = '❚❚';
        let last = performance.now(), hold = 0;
        const step = (now) => {
          if (hold) {
            if (now - hold < 1400) { playing = requestAnimationFrame(step); return; }
            hold = 0;
            if (rec) { stopPlay(); rec.finish(); return; }
            if (!timeLoop) { stopPlay(); return; }
            range.value = 0; select(null); if (engine) engine.clearPreviews(); showT(0); last = now;
          }
          const v = Math.min(1000, +range.value + (now - last) * 1000 / 14000); last = now;
          range.value = v; showT(v);
          if (v >= 1000) {
            if (timeLoop || rec) hold = now;
            else { stopPlay(); return; }
          }
          playing = requestAnimationFrame(step);
        };
        playing = requestAnimationFrame(step);
      };
      $('.k3-play', view).onclick = () => { if (rec) return; if (playing) stopPlay(); else startPlay(); };
      $('.k3-loop', view).onclick = (e) => {
        timeLoop = !timeLoop;
        e.currentTarget.classList.toggle('on', timeLoop); e.currentTarget.setAttribute('aria-pressed', timeLoop);
        try { localStorage.setItem('td.maploop', timeLoop ? '1' : '0'); } catch { /* stockage indisponible */ }
      };
      // vidéo : l'image de la carte, la date et une barre de progression, enregistrées pendant une lecture complète
      $('.k3-rec', view).onclick = async () => {
        if (rec) return rec.cancel();
        const src = $('.k3-canvas', view);
        if (!src || !window.MediaRecorder || !src.captureStream) return TD.toast(t('map.videoNo'), 'error');
        const type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x));
        if (!type) return TD.toast(t('map.videoNo'), 'error');
        const k = Math.min(1, 1920 / src.width);
        const off = document.createElement('canvas');
        off.width = Math.round(src.width * k / 2) * 2; off.height = Math.round(src.height * k / 2) * 2;
        const c = off.getContext('2d');
        const cs = getComputedStyle(document.documentElement);
        const hi = cs.getPropertyValue('--map-hi').trim() || '#ffffff', hud = cs.getPropertyValue('--map-hud').trim() || '95,211,255';
        // le logo, aux couleurs du thème, en haut à gauche de la vidéo
        const logo = new Image();
        const logoUrl = URL.createObjectURL(new Blob([TD.logoSVGFile(256)], { type: 'image/svg+xml' }));
        await new Promise((ok) => { logo.onload = ok; logo.onerror = ok; logo.src = logoUrl; });
        const chunks = [];
        const mr = new MediaRecorder(off.captureStream(30), { mimeType: type, videoBitsPerSecond: 8000000 });
        mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        let raf = 0, cancelled = false;
        const draw = () => {
          const W = off.width, H = off.height, u = H / 1080;
          c.drawImage(src, 0, 0, W, H);
          c.fillStyle = hi; c.textBaseline = 'alphabetic';
          if (logo.naturalWidth) c.drawImage(logo, 48 * u, 40 * u, 65 * u, 65 * u);   // environ 6 % de la hauteur
          c.font = '700 ' + Math.round(64 * u) + 'px Inter, "Segoe UI", system-ui, sans-serif';
          c.fillText(dateEl.textContent || '', 48 * u, H - 64 * u);
          c.fillStyle = 'rgba(' + hud + ',0.25)'; c.fillRect(0, H - 8 * u, W, 8 * u);
          c.fillStyle = 'rgb(' + hud + ')'; c.fillRect(0, H - 8 * u, W * (+range.value / 1000), 8 * u);
          raf = requestAnimationFrame(draw);
        };
        const btn = $('.k3-rec', view);
        const end = () => { cancelAnimationFrame(raf); URL.revokeObjectURL(logoUrl); rec = null; btn.classList.remove('on'); btn.title = t('map.timeVideo'); bar.classList.remove('recording'); };
        mr.onstop = async () => {
          end();
          if (cancelled || !chunks.length) return;
          const base = safeFile(t('map.videoName') + ' ' + new Date().toISOString().slice(0, 10));
          let blob = new Blob(chunks, { type: type.split(';')[0] }), ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
          if (ext === 'webm') {                               // navigateur sans MP4 : conversion par le serveur (ffmpeg), sinon WebM
            try {
              TD.toast(t('map.videoConverting'));
              const r = await fetch('/api/video/mp4', { method: 'POST', body: blob });
              if (r.ok) { blob = await r.blob(); ext = 'mp4'; } else TD.toast(t('map.videoWebm'), 'error');
            } catch { TD.toast(t('map.videoWebm'), 'error'); }
          }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = base + '.' + ext;
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          TD.toast(t('exp.done', { name: a.download }));
        };
        rec = {
          finish: () => { setTimeout(() => { if (mr.state !== 'inactive') mr.stop(); }, 200); },
          cancel: () => { cancelled = true; stopPlay(); if (mr.state !== 'inactive') mr.stop(); else end(); TD.toast(t('map.videoCancelled')); },
        };
        btn.classList.add('on'); btn.title = t('map.videoStop'); bar.classList.add('recording');
        stopPlay(); range.value = 0; showT(0); restart();
        draw(); mr.start(250);
        TD.toast(t('map.videoRecording'));
        setTimeout(() => { if (rec) startPlay(); }, 1300);   // laisse la caméra rejoindre la vue d'ensemble
      };
      $('.k3-x', view).onclick = () => $('[data-fxa="time"]', view).click();
      side.onclick = (e) => {
        const m = e.target.closest('[data-m]');
        if (m && m.dataset.m === 'close') select(null);
        if (m && m.dataset.m === 'open') openNode(byId3.get(M.sel));
        const go = e.target.closest('[data-go]');
        if (go) select(go.dataset.go, true);
      };
      const qIn = $('#km-q', view);
      const run = () => (engine ? engine.search(TD.analytics.norm(M.q.trim())) : null);
      qIn.oninput = () => { M.q = qIn.value; run(); };
      qIn.onkeydown = (e) => { if (e.key === 'Enter') { const n = run(); if (n) select(n.id, true); } };
      run();
      if (M.sel && byId3.has(M.sel)) select(M.sel, true);
      $$('.km-f', view).forEach((b) => (b.onclick = () => { M.show[b.dataset.k] = !M.show[b.dataset.k]; TD.render(); }));
      $('#km-iso', view).onchange = (e) => { M.isolated = e.target.checked; TD.render(); };
      $('#km-auto', view).onchange = (e) => { M.auto = e.target.checked; if (engine) engine.setAuto(M.auto); };
      $('#km-prev', view).onchange = (e) => { M.previews = e.target.checked; if (engine) engine.setPreviews(M.previews); };
      $$('[data-m]', view.querySelector('.kmap-bar')).forEach((b) => (b.onclick = () => {
        if (b.dataset.m === 'fit' && engine) engine.fit();
        if (b.dataset.m === 'relayout') { if (engine) engine.relayout(); else TD.render(true); return; }
        if (b.dataset.m === 'full') goFull($('.kmap-stage', view));
      }));
      // plein écran : la carte tourne en continu ; Échap (géré par le navigateur) rend l'affichage d'avant
      onFull = () => {
        const st = $('.kmap-stage', view);
        if (!st || !engine) return;
        const on = document.fullscreenElement === st;
        // recadrage à la nouvelle taille, puis rotation continue en plein écran (réglage d'avant en sortant)
        setTimeout(() => { engine.fit(); engine.setAuto(on ? true : M.auto); }, 120);
      };
      return;
    }

    const svg = $('#km-svg', view), world = $('#km-world', view), gE = $('#km-edges', view), gN = $('#km-nodes', view);
    const sim = layout(list, edges, cache ? 60 : 420);
    const byId = new Map(list.map((n) => [n.id, n]));
    const nbr = new Map(list.map((n) => [n.id, new Set()]));
    for (const e of edges) { if (nbr.has(e.a) && nbr.has(e.b)) { nbr.get(e.a).add(e.b); nbr.get(e.b).add(e.a); } }
    const radius = (n) => (n.kind === 'file' ? 4.5 : n.kind === 'note' || n.kind === 'article' ? 7 : 6 + Math.min(8, n.weight || 0) * 0.9) + Math.min(6, n.deg * 0.6);

    // dessin
    const edgeEls = edges.map((e) => {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('class', 'km-e ' + e.type);
      gE.append(l); return { e, l };
    });
    const nodeEls = list.map((n) => {
      const el = document.createElementNS(NS, 'g');
      el.setAttribute('class', 'km-n ' + n.kind + (n.closed ? ' closed' : '') + (n.priv ? ' priv' : ''));
      el.dataset.id = n.id;
      const r = radius(n);
      let shape;
      if (n.kind === 'note') { shape = document.createElementNS(NS, 'rect'); shape.setAttribute('x', -r); shape.setAttribute('y', -r); shape.setAttribute('width', 2 * r); shape.setAttribute('height', 2 * r); shape.setAttribute('rx', 3); }
      else if (n.kind === 'article') { shape = document.createElementNS(NS, 'path'); shape.setAttribute('d', 'M0 ' + (-r * 1.25) + 'L' + r * 1.25 + ' 0L0 ' + r * 1.25 + 'L' + (-r * 1.25) + ' 0Z'); }
      else { shape = document.createElementNS(NS, 'circle'); shape.setAttribute('r', r); }
      shape.setAttribute('fill', n.color);
      const txt = document.createElementNS(NS, 'text');
      txt.setAttribute('y', r + 12); txt.setAttribute('text-anchor', 'middle');
      txt.textContent = n.label.length > 34 ? n.label.slice(0, 33) + '…' : n.label;
      const tip = document.createElementNS(NS, 'title');
      tip.textContent = (n.kind === 'file' ? n.path : n.id + ' · ' + n.label);
      el.append(shape, txt, tip);
      gN.append(el);
      return { n, el };
    });
    const paint = () => {
      for (const { e, l } of edgeEls) {
        const a = byId.get(e.a), b = byId.get(e.b); if (!a || !b) continue;
        l.setAttribute('x1', a.x.toFixed(1)); l.setAttribute('y1', a.y.toFixed(1)); l.setAttribute('x2', b.x.toFixed(1)); l.setAttribute('y2', b.y.toFixed(1));
      }
      for (const { n, el } of nodeEls) el.setAttribute('transform', 'translate(' + n.x.toFixed(1) + ',' + n.y.toFixed(1) + ')');
    };
    paint();
    const remember = () => { cache = cache || new Map(); for (const n of list) cache.set(n.id, { x: n.x, y: n.y, pinned: n.pinned }); };
    remember();

    // vue : zoom et déplacement
    let tf = { x: 0, y: 0, k: 1 };
    const apply = () => {
      world.setAttribute('transform', 'translate(' + tf.x + ',' + tf.y + ') scale(' + tf.k + ')');
      svg.classList.toggle('zoomed', tf.k >= 1.35);
    };
    const fit = () => {
      if (!list.length) return;
      const r = svg.getBoundingClientRect();
      const xs = list.map((n) => n.x), ys = list.map((n) => n.y);
      const minX = Math.min(...xs) - 40, maxX = Math.max(...xs) + 40, minY = Math.min(...ys) - 40, maxY = Math.max(...ys) + 50;
      const k = Math.min(2.2, Math.max(0.2, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
      tf = { k, x: r.width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k };
      apply();
    };
    fit();
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.min(4, Math.max(0.15, tf.k * Math.exp(-e.deltaY * 0.0015)));
      tf.x = mx - ((mx - tf.x) * k) / tf.k; tf.y = my - ((my - tf.y) * k) / tf.k; tf.k = k;
      apply();
    }, { passive: false });

    // animation courte après un déplacement de point
    let raf = null, frames = 0;
    const animate = (n = 90) => {
      frames = n;
      if (raf) return;
      const loop = () => { sim.step(); paint(); if (--frames > 0) raf = requestAnimationFrame(loop); else { raf = null; remember(); } };
      raf = requestAnimationFrame(loop);
    };

    // glisser : fond = déplacement, point = repositionnement (épinglé)
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      const nEl = e.target.closest('.km-n');
      svg.setPointerCapture(e.pointerId);
      drag = { sx: e.clientX, sy: e.clientY, moved: false, node: nEl ? byId.get(nEl.dataset.id) : null, ox: tf.x, oy: tf.y };
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) { hoverAt(e.target.closest('.km-n')); return; }
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.node) {
        const r = svg.getBoundingClientRect();
        drag.node.x = (e.clientX - r.left - tf.x) / tf.k; drag.node.y = (e.clientY - r.top - tf.y) / tf.k;
        drag.node.pinned = true; sim.reheat(0.25); animate(40);
      } else { tf.x = drag.ox + dx; tf.y = drag.oy + dy; apply(); }
    });
    svg.addEventListener('pointerup', (e) => {
      const d = drag; drag = null;
      if (!d || d.moved) return;
      if (d.node) select(d.node.id); else select(null);
    });
    svg.addEventListener('dblclick', (e) => { const nEl = e.target.closest('.km-n'); if (nEl) openNode(byId.get(nEl.dataset.id)); });

    // survol, sélection, recherche
    let hovered = null;
    const focusOn = (id) => {
      const keep = id ? new Set([id, ...(nbr.get(id) || [])]) : null;
      svg.classList.toggle('focus', !!keep);
      for (const { n, el } of nodeEls) el.classList.toggle('hl', !!keep && keep.has(n.id));
      for (const { e, l } of edgeEls) l.classList.toggle('hl', !!keep && (e.a === id || e.b === id));
    };
    function hoverAt(el) {
      const id = el ? el.dataset.id : null;
      if (id === hovered) return;
      hovered = id;
      focusOn(id || M.sel);
    }
    async function openNode(n) {
      if (!n) return;
      if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* déjà sorti */ } }
      if (n.kind === 'file') TD.openFile(n.path);
      else TD.openItem(n.kind === 'archive' ? 'task' : n.kind, n.id);
    }
    const side = $('#km-side', view);
    function select(id) {
      M.sel = id && byId.has(id) ? id : null;
      focusOn(M.sel);
      nodeEls.forEach(({ n, el }) => el.classList.toggle('sel', n.id === M.sel));
      fillSide(side, M.sel ? byId.get(M.sel) : null, M.sel ? [...(nbr.get(M.sel) || [])].map((x) => byId.get(x)).filter(Boolean) : []);
    }
    side.onclick = (e) => {
      const m = e.target.closest('[data-m]');
      if (m && m.dataset.m === 'close') select(null);
      if (m && m.dataset.m === 'open') openNode(byId.get(M.sel));
      const go = e.target.closest('[data-go]');
      if (go) { select(go.dataset.go); centerOn(byId.get(go.dataset.go)); }
    };
    const centerOn = (n) => {
      if (!n) return;
      const r = svg.getBoundingClientRect();
      tf.k = Math.max(tf.k, 1.2); tf.x = r.width / 2 - n.x * tf.k; tf.y = r.height / 2 - n.y * tf.k; apply();
    };
    const search = () => {
      const q = TD.analytics.norm(M.q.trim());
      svg.classList.toggle('searching', !!q);
      let first = null;
      for (const { n, el } of nodeEls) {
        const hit = !!q && TD.analytics.norm(n.label + ' ' + n.id).includes(q);
        el.classList.toggle('found', hit);
        if (hit && !first) first = n;
      }
      return first;
    };
    const qIn = $('#km-q', view);
    qIn.oninput = () => { M.q = qIn.value; search(); };
    qIn.onkeydown = (e) => { if (e.key === 'Enter') { const n = search(); if (n) { select(n.id); centerOn(n); } } };
    search();
    if (M.sel) select(M.sel);

    // barre d'outils
    $$('.km-f', view).forEach((b) => (b.onclick = () => { M.show[b.dataset.k] = !M.show[b.dataset.k]; TD.render(); }));
    $('#km-iso', view).onchange = (e) => { M.isolated = e.target.checked; TD.render(); };
    $$('[data-m]', view.querySelector('.kmap-bar')).forEach((b) => (b.onclick = () => {
      if (b.dataset.m === 'fit') fit();
      if (b.dataset.m === 'full') goFull($('.kmap-stage', view));
      if (b.dataset.m === 'relayout') { cache = null; TD.render(true); }
    }));
    onFull = () => setTimeout(fit, 120);
  };
})();
