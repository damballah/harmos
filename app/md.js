/* ==========================================================================
   Harmos — Markdown, éditeur de texte, fichiers (insertion, aperçu, envoi),
   sélecteurs. Utilise window.TD (exposé par app.js).
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { esc, I, t } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ------------------------------------------------------------------ chemins et types de fichiers
  // Les parenthèses sont encodées : « (2) » dans un nom de fichier ne doit pas fermer le lien Markdown.
  const encodePath = (p) => String(p).split('/').map((s) => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
  // Chemin de fichier dans un lien : accepte aussi des parenthèses non encodées (liens écrits avant la v0.7.1)
  const FP = '((?:[^()\\s]|\\([^()\\s]*\\))+)';
  const decodePath = (enc) => { try { return String(enc).split('/').map(decodeURIComponent).join('/'); } catch { return enc; } };
  const fileUrl = (p) => '/files/' + encodePath(p);
  const fileName = (p) => String(p).split('/').pop();
  const baseName = (p) => fileName(p).replace(/\.[^.]+$/, '');
  const fileByPath = (p) => TD.S.files.items.find((f) => f.path === p);
  const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
  const PDF_RE = /\.pdf$/i;
  const OFFICE_RE = /\.(docx|docm|xlsx|xlsm|pptx|pptm)$/i;
  const TABLE_RE = /\.(csv|tsv)$/i;
  const TEXT_RE = /\.(txt|md|markdown|log|json|xml|ya?ml|ini|cfg|conf|toml|sql|js|ts|py|java|c|cpp|h|hpp|cs|go|rs|rb|php|html?|css|sh|bat|ps1|properties|env|rst|tex|srt|vtt)$/i;
  const EXEC_RE = /\.(exe|msi|cmd|com|scr|vbs|vbe|jse|wsf|wsh|hta|jar|app|command|reg|lnk|pif|cpl|appimage|run|deb|rpm|dmg|pkg)$/i;
  const isImage = (p) => IMAGE_RE.test(p);

  function fileIcon(name) {
    const ext = (String(name).split('.').pop() || '').toLowerCase();
    if (/^(png|jpe?g|gif|webp|svg|bmp|ico|avif|tiff?)$/.test(ext)) return 'fileImg';
    if (/^(zip|rar|7z|gz|tar|bz2|xz)$/.test(ext)) return 'fileArchive';
    if (/^(xlsx?|xlsm|ods|csv|tsv)$/.test(ext)) return 'fileSheet';
    if (/^(js|ts|py|java|c|cpp|h|cs|go|rs|rb|php|html?|css|json|xml|ya?ml|sql|sh|bat|ps1)$/.test(ext)) return 'fileCode';
    if (/^(txt|md|pdf|docx?|docm|odt|rtf|pptx?|pptm|odp)$/.test(ext)) return 'fileText';
    return 'file';
  }
  function fmtSize(n) {
    if (n < 1024) return n + ' o';
    const u = ['Ko', 'Mo', 'Go', 'To'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return (n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i];
  }

  // ------------------------------------------------------------------ rendu Markdown (sûr)
  // Fichiers :  [étiquette](file:Cat/nom.pdf)          → étiquette cliquable
  //             ![étiquette](file:Cat/img.png){width=360} → image affichée, redimensionnable
  const brokenMsg = () => t('files.brokenLink');
  function brokenHTML(label) {
    return '<span class="file-broken">' + I('file') + '<b>' + esc(label) + '</b> <span>' + esc(brokenMsg()) + '</span></span>';
  }
  function fileTag(label, path) {
    if (!fileByPath(path)) return brokenHTML(label || fileName(path));
    return '<a href="#" class="file-tag" data-file="' + esc(path) + '" title="' + esc(path) + '">' + I(fileIcon(path)) + '<span>' + esc(label || fileName(path)) + '</span></a>';
  }
  function imageHTML(label, path, width, raw, ctx) {
    if (!fileByPath(path)) return brokenHTML(label || fileName(path));
    const n = (ctx.imgs[raw] = (ctx.imgs[raw] || 0) + 1) - 1;
    return '<span class="md-img" data-raw="' + esc(raw) + '" data-n="' + n + '"' + (width ? ' style="width:' + width + 'px"' : '') + '>' +
      '<img src="' + esc(fileUrl(path)) + '" alt="' + esc(label) + '" data-file="' + esc(path) + '" draggable="false" title="' + esc(t('viewer.openImage')) + '">' +
      (label ? '<span class="md-cap">' + esc(label) + '</span>' : '') +
      '<span class="rs" title="' + esc(t('md.resize')) + '"></span></span>';
  }
  function link(text, url) {
    if (/^(https?:|mailto:)/i.test(url)) return '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(text) + '</a>';
    return esc(text);
  }
  function inline(src, ctx) {
    const toks = [];
    const keep = (h) => '\u0000' + (toks.push(h) - 1) + '\u0000';
    let s = String(src);
    s = s.replace(/`([^`\n]+)`/g, (m, c) => keep('<code>' + esc(c) + '</code>'));
    s = s.replace(new RegExp('!\\[([^\\]\\n]*)\\]\\(file:' + FP + '\\)(?:\\{width=(\\d+)\\})?', 'g'), (m, label, enc, w) =>
      keep(imageHTML(label, decodePath(enc), w ? Math.max(40, Math.min(2400, +w)) : 0, m, ctx)));
    s = s.replace(/!\[([^\]\n]*)\]\((https?:[^)\s]+)\)(?:\{width=(\d+)\})?/g, (m, label, url, w) =>
      keep('<img class="ext-img" src="' + esc(url) + '" alt="' + esc(label) + '"' + (w ? ' style="width:' + (+w) + 'px"' : '') + '>'));
    s = s.replace(new RegExp('\\[([^\\]\\n]+)\\]\\(file:' + FP + '\\)', 'g'), (m, txt, enc) => keep(fileTag(txt, decodePath(enc))));
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, txt, url) => keep(link(txt, url)));
    s = s.replace(/\bhttps?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]']/g, (u) => keep(link(u, u)));
    s = s.replace(/\b([TNA]-\d{4})\b/g, (m, id) => keep('<a href="#" class="ref-link" data-ref="' + id + '">' + id + '</a>'));
    s = esc(s)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => toks[+i]);
  }
  function md(src, ctx = { imgs: {} }) {
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let out = '', i = 0, para = [];
    const il = (x) => inline(x, ctx);
    const flush = () => { if (para.length) { out += '<p>' + para.map(il).join('<br>') + '</p>'; para = []; } };
    const LIST = /^\s*([-*+]|\d+[.)])\s+/;
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if (/^```/.test(l)) {
        flush(); const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++; out += '<pre><code>' + esc(buf.join('\n')) + '</code></pre>'; continue;
      }
      if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { flush(); const n = m[1].length; out += '<h' + n + '>' + il(m[2]) + '</h' + n + '>'; i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { flush(); out += '<hr>'; i++; continue; }
      if (/^>\s?/.test(l)) {
        flush(); const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        out += '<blockquote>' + md(buf.join('\n'), ctx) + '</blockquote>'; continue;
      }
      if (LIST.test(l)) {
        flush(); const ordered = /^\s*\d/.test(l); const items = [];
        while (i < lines.length && LIST.test(lines[i])) items.push(lines[i++].replace(LIST, ''));
        out += (ordered ? '<ol>' : '<ul>') + items.map((it) => {
          const c = it.match(/^\[([ xX])\]\s+(.*)$/);
          return c ? '<li class="check' + (c[1] !== ' ' ? ' done' : '') + '"><span class="box">' + (c[1] !== ' ' ? I('check') : '') + '</span><span>' + il(c[2]) + '</span></li>' : '<li>' + il(it) + '</li>';
        }).join('') + (ordered ? '</ol>' : '</ul>');
        continue;
      }
      if (!l.trim()) { flush(); i++; continue; }
      para.push(l); i++;
    }
    flush();
    return out;
  }

  // Remplace la n-ième occurrence exacte de `raw` dans `text`.
  function replaceNth(text, raw, n, repl) {
    let idx = -1;
    for (let k = 0; k <= n; k++) {
      idx = text.indexOf(raw, idx + 1);
      if (idx < 0) return text;
    }
    return text.slice(0, idx) + repl + text.slice(idx + raw.length);
  }

  // Poignée de redimensionnement des images dans un aperçu modifiable.
  function enableResize(pv, onWidth) {
    $$('.md-img .rs', pv).forEach((h) => h.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const fig = h.closest('.md-img');
      const startX = e.clientX, startW = fig.getBoundingClientRect().width;
      const maxW = Math.max(80, pv.clientWidth - 28);
      fig.classList.add('resizing');
      h.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const w = Math.round(Math.max(60, Math.min(maxW, startW + ev.clientX - startX)));
        fig.style.width = w + 'px'; fig.dataset.w = w;
      };
      const up = () => {
        h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up);
        fig.classList.remove('resizing');
        if (fig.dataset.w) onWidth(fig.dataset.raw, +fig.dataset.n, +fig.dataset.w);
      };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
    }));
  }

  // ------------------------------------------------------------------ insertion d'un fichier dans un texte
  // Un ou plusieurs fichiers : une étiquette par fichier, et pour les images, affichage ou étiquette.
  function insertFileDialog(paths) {
    return new Promise((resolve) => {
      const rows = paths.map((p) => ({ path: p, image: isImage(p), mode: isImage(p) ? 'image' : 'tag' }));
      const imgs = rows.filter((r) => r.image).length;
      const m = modal(
        '<h3>' + esc(t(paths.length > 1 ? 'md.insertTitleN' : 'md.insertTitle', { n: paths.length })) + '</h3>' +
        (imgs > 1 ? '<div class="ins-all"><span class="hint">' + esc(t('md.allImages')) + '</span><div class="seg"><button type="button" data-all="image">' + I('fileImg') + esc(t('md.asImageShort')) + '</button><button type="button" data-all="tag">' + I('link') + esc(t('md.asTagShort')) + '</button></div></div>' : '') +
        '<div class="ins-rows">' + rows.map((r, i) => {
          const f = fileByPath(r.path) || { category: '', size: 0 };
          return '<div class="ins-row" data-i="' + i + '">' +
            '<span class="ins-ic">' + I(fileIcon(r.path)) + '</span>' +
            '<div class="ins-main"><div class="ins-name"><b>' + esc(fileName(r.path)) + '</b><span class="hint">' + esc((f.category || t('files.uncategorized')) + ' · ' + fmtSize(f.size)) + '</span></div>' +
              '<input class="input" data-label="' + i + '" maxlength="120" value="' + esc(baseName(r.path)) + '" placeholder="' + esc(t('md.tagLabel')) + '"></div>' +
            (r.image ? '<div class="seg ins-seg"><button type="button" class="on" data-mode="image" data-i="' + i + '" title="' + esc(t('md.asImageHint')) + '">' + I('fileImg') + esc(t('md.asImageShort')) + '</button>' +
              '<button type="button" data-mode="tag" data-i="' + i + '" title="' + esc(t('md.asTagHint')) + '">' + I('link') + esc(t('md.asTagShort')) + '</button></div>' : '<span class="ins-tagnote hint">' + esc(t('md.asTagShort')) + '</span>') +
          '</div>';
        }).join('') + '</div>' +
        '<p class="hint" style="margin:10px 0 18px">' + esc(t('md.tagLabelHint')) + (imgs ? ' ' + t('md.asImageHint') : '') + '</p>' +
        '<div class="actions"><button class="btn ghost" data-a="cancel">' + esc(t('action.cancel')) + '</button><button class="btn primary" data-a="ok">' + I('check') + esc(t('md.insert')) + '</button></div>',
        'wide');
      m.onClose = resolve;
      setTimeout(() => { const i = $('[data-label="0"]', m.dlg); i.focus(); i.select(); }, 40);
      const setMode = (i, mode) => {
        rows[i].mode = mode;
        $$('[data-mode][data-i="' + i + '"]', m.dlg).forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
      };
      const done = () => {
        const out = rows.map((r, i) => {
          const label = ($('[data-label="' + i + '"]', m.dlg).value.trim() || baseName(r.path)).replace(/[[\]\n]/g, '');
          const target = 'file:' + encodePath(r.path);
          return r.mode === 'image' ? '![' + label + '](' + target + '){width=360}' : '[' + label + '](' + target + ')';
        });
        m.close(out.join('\n'));
      };
      m.dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); done(); } });
      m.dlg.addEventListener('click', (e) => {
        const all = e.target.closest('[data-all]');
        if (all) { rows.forEach((r, i) => r.image && setMode(i, all.dataset.all)); $$('[data-all]', m.dlg).forEach((b) => b.classList.toggle('on', b === all)); return; }
        const mb = e.target.closest('[data-mode]');
        if (mb) return setMode(+mb.dataset.i, mb.dataset.mode);
        const a = e.target.closest('[data-a]');
        if (a) a.dataset.a === 'ok' ? done() : m.close(null);
      });
    });
  }

  // ------------------------------------------------------------------ éditeur Markdown
  // opts : value, placeholder, onInput(value), onFileLinked(path), minHeight, preview (ouvrir en lecture si non vide)
  function mdEditor(host, opts = {}) {
    const tools = [
      ['bold', 'md.bold', 'Ctrl+B'], ['italic', 'md.italic', 'Ctrl+I'], ['heading', 'md.heading'],
      ['listUl', 'md.list'], ['checkbox', 'md.checklist'], ['code', 'md.code'], ['link', 'md.link'], ['paperclip', 'md.file'],
    ];
    host.innerHTML =
      '<div class="mde">' +
        '<div class="mde-bar">' +
          '<div class="seg"><button type="button" data-m="write" class="on">' + I('pen') + esc(t('md.write')) + '</button>' +
          '<button type="button" data-m="preview">' + I('eye') + esc(t('md.preview')) + '</button></div>' +
          '<span class="mde-tools">' + tools.map(([ic, key, sc]) => '<button type="button" class="icon-btn sm" data-tool="' + ic + '" title="' + esc(t(key) + (sc ? ' (' + sc + ')' : '')) + '">' + I(ic) + '</button>').join('') + '</span>' +
          '<span class="mde-hint hint"></span>' +
        '</div>' +
        '<textarea class="textarea mde-text" spellcheck="true" placeholder="' + esc(opts.placeholder || t('md.placeholder')) + '"></textarea>' +
        '<div class="mde-preview md" hidden></div>' +
      '</div>';
    const ta = $('.mde-text', host), pv = $('.mde-preview', host), hint = $('.mde-hint', host);
    ta.value = opts.value || '';
    if (opts.minHeight) { ta.style.minHeight = opts.minHeight + 'px'; pv.style.minHeight = opts.minHeight + 'px'; }
    const fire = () => ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.addEventListener('input', () => opts.onInput && opts.onInput(ta.value));

    function renderPreview() {
      pv.innerHTML = md(ta.value) || '<p class="hint">' + esc(t('md.empty')) + '</p>';
      enableResize(pv, (raw, n, w) => {
        const repl = raw.replace(/\{width=\d+\}$/, '') + '{width=' + w + '}';
        ta.value = replaceNth(ta.value, raw, n, repl);
        fire();
        renderPreview();
      });
    }
    function setMode(preview) {
      $$('[data-m]', host).forEach((b) => b.classList.toggle('on', (b.dataset.m === 'preview') === preview));
      if (preview) renderPreview();
      pv.hidden = !preview; ta.hidden = preview;
      $('.mde-tools', host).classList.toggle('off', preview);
      hint.textContent = preview ? t('md.previewHint') : '';
      if (!preview) ta.focus();
    }

    function wrap(before, after = before, placeholder = '') {
      const { selectionStart: a, selectionEnd: b, value } = ta;
      const sel = value.slice(a, b) || placeholder;
      ta.setRangeText(before + sel + after, a, b, 'end');
      ta.selectionStart = a + before.length; ta.selectionEnd = a + before.length + sel.length;
      ta.focus(); fire();
    }
    function prefix(p) {
      const { selectionStart: a, selectionEnd: b, value } = ta;
      const start = value.lastIndexOf('\n', a - 1) + 1;
      const lines = value.slice(start, b).split('\n');
      const all = lines.every((l) => l.startsWith(p));
      ta.setRangeText(lines.map((l) => (all ? l.slice(p.length) : p + l)).join('\n'), start, b, 'select');
      ta.focus(); fire();
    }
    function insert(text) {
      const { selectionStart: a, selectionEnd: b } = ta;
      ta.setRangeText(text, a, b, 'end');
      ta.focus(); fire();
    }
    async function tool(name) {
      if (name === 'bold') wrap('**', '**', t('md.bold'));
      else if (name === 'italic') wrap('*', '*', t('md.italic'));
      else if (name === 'heading') prefix('## ');
      else if (name === 'listUl') prefix('- ');
      else if (name === 'checkbox') prefix('- [ ] ');
      else if (name === 'code') wrap('`', '`', 'code');
      else if (name === 'link') wrap('[', '](https://)', t('md.linkText'));
      else if (name === 'paperclip') {
        const sel = { start: ta.selectionStart, end: ta.selectionEnd };
        const paths = await pickFiles([], true, 'pick.filesToInsert');
        if (!paths || !paths.length) return;
        const snippet = await insertFileDialog(paths);
        if (!snippet) return;
        ta.focus(); ta.selectionStart = sel.start; ta.selectionEnd = sel.end;
        insert(snippet);
        if (opts.onFileLinked) opts.onFileLinked(paths);
      }
    }
    $('.mde-bar', host).addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]');
      if (m) return setMode(m.dataset.m === 'preview');
      const b = e.target.closest('[data-tool]');
      if (b) tool(b.dataset.tool);
    });
    pv.addEventListener('dblclick', (e) => { if (!e.target.closest('a, img, .md-img')) setMode(false); });
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'b' || e.key === 'i')) { e.preventDefault(); tool(e.key === 'b' ? 'bold' : 'italic'); }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const v = ta.value, a = ta.selectionStart;
        const line = v.slice(v.lastIndexOf('\n', a - 1) + 1, a);
        const m = line.match(/^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)[.)] )/);
        if (m) {
          e.preventDefault();
          if (line.trim() === m[2].trim()) { ta.setRangeText('', a - line.length, a, 'end'); fire(); return; }
          let next = m[1] + m[2].replace(/\[[xX]\]/, '[ ]');
          if (m[3]) next = m[1] + (+m[3] + 1) + m[2].slice(m[3].length);
          insert('\n' + next);
        }
      }
    });
    if (opts.preview && ta.value.trim()) setMode(true);
    return {
      get value() { return ta.value; },
      set value(v) { ta.value = v; },
      focus() { ta.focus(); },
      textarea: ta,
    };
  }

  // ------------------------------------------------------------------ boîte de dialogue générique
  function modal(html, cls = '') {
    const root = $('#overlay-root');
    const bd = document.createElement('div'); bd.className = 'backdrop top';
    const dlg = document.createElement('div'); dlg.className = 'dialog ' + cls; dlg.setAttribute('role', 'dialog');
    dlg.innerHTML = html;
    root.append(bd, dlg);
    let onClose = null;
    const stack = TD.modalStack;
    const me = {};
    stack.push(me);
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      const i = stack.indexOf(me);
      if (i >= 0) stack.splice(i, 1);
      document.removeEventListener('keydown', onKey, true);
      bd.classList.add('out'); dlg.classList.add('out');
      setTimeout(() => { bd.remove(); dlg.remove(); }, 160);
      if (onClose) onClose(v);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== me) return;
      e.stopPropagation(); close(null);
    };
    document.addEventListener('keydown', onKey, true);
    bd.onclick = () => close(null);
    return { dlg, close, set onClose(fn) { onClose = fn; } };
  }

  // ------------------------------------------------------------------ liste arborescente (groupes repliables)
  // items : [{id, label, sub, icon, color, group}] — groups : [{id, label, color, icon}]
  // state : {q, collapsed:Set, chosen:Set, multi, openBtn}
  function treeHTML(items, groups, st) {
    const q = (st.q || '').trim().toLowerCase();
    const match = (it) => !q || (it.label + ' ' + (it.sub || '') + ' ' + it.id).toLowerCase().includes(q);
    const row = (it) =>
      '<div class="pick-item' + (st.chosen.has(it.id) ? ' on' : '') + '" data-id="' + esc(it.id) + '" role="option" tabindex="0">' +
        (st.multi ? '<span class="box"' + (st.boxTip ? ' data-tip="' + esc(st.boxTip(it)) + '"' : '') + '>' + I('check') + '</span>' : '') +
        (it.color ? '<span class="dot" style="background:' + esc(it.color) + '"></span>' : '') +
        (it.icon ? I(it.icon) : '') +
        '<span class="pick-txt"><span class="pick-label">' + esc(it.label) + '</span>' + (it.sub ? '<span class="pick-sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
        (st.openBtn ? '<button type="button" class="icon-btn sm pick-open" data-openid="' + esc(it.id) + '" title="' + esc(t('pick.open')) + '">' + I('eye') + '</button>' : '') +
      '</div>';
    const loose = items.filter((it) => !it.group && match(it));
    let h = loose.map(row).join('');
    for (const g of groups || []) {
      const all = items.filter((it) => it.group === g.id);
      const shown = all.filter(match);
      if (q && !shown.length) continue;
      const open = !!q || !st.collapsed.has(g.id);
      const chosenN = all.filter((it) => st.chosen.has(it.id)).length;
      h += '<button type="button" class="tree-group' + (open ? ' open' : '') + '" data-grp="' + esc(g.id) + '">' +
        '<span class="chev">' + I('right') + '</span>' +
        (g.color ? '<span class="dot" style="background:' + esc(g.color) + '"></span>' : I(g.icon || 'folder')) +
        '<span class="tg-label">' + esc(g.label) + '</span>' + (g.locked ? I('lock') : '') +
        '<span class="n">' + (st.multi && chosenN ? chosenN + ' / ' : '') + all.length + '</span></button>';
      if (open) h += '<div class="tree-items">' + (shown.length ? shown.map(row).join('') : '<div class="hint tree-empty">' + esc(t('pick.emptyGroup')) + '</div>') + '</div>';
    }
    return h;
  }
  // Groupes repliés par défaut : ceux qui ne contiennent aucun élément choisi, quand la liste est longue.
  // Tous les dossiers sont fermés au départ : on les ouvre, ou on cherche directement.
  function defaultCollapsed(items, groups) {
    return new Set((groups || []).map((g) => g.id));
  }

  // Sélecteur avec recherche (et arborescence si `groups`).
  function pick({ title, items, groups = null, selected = [], multi = true, extra = null, empty }) {
    return new Promise((resolve) => {
      const getItems = () => (typeof items === 'function' ? items() : items);
      const getGroups = () => (typeof groups === 'function' ? groups() : groups);
      const st = { q: '', chosen: new Set(selected), multi, collapsed: defaultCollapsed(getItems(), getGroups(), new Set(selected)) };
      const m = modal(
        '<h3>' + esc(title) + '</h3>' +
        '<div class="search pick-search">' + I('search') + '<input class="input" placeholder="' + esc(t('pick.search')) + '"></div>' +
        '<div class="pick-list"></div>' +
        '<div class="actions">' + (extra ? '<button class="btn ghost" data-a="extra" style="margin-right:auto">' + I(extra.icon || 'plus') + esc(extra.label) + '</button>' : '') +
          '<button class="btn ghost" data-a="cancel">' + esc(t('action.cancel')) + '</button>' +
          (multi ? '<button class="btn primary" data-a="ok">' + I('check') + esc(t('action.confirm')) + '</button>' : '') + '</div>',
        'wide');
      const list = $('.pick-list', m.dlg), q = $('input', m.dlg);
      const draw = () => {
        const its = getItems();
        const h = treeHTML(its, getGroups(), st);
        list.innerHTML = h || '<div class="hint pick-empty">' + esc(empty || t('pick.empty')) + '</div>';
      };
      draw();
      q.oninput = () => { st.q = q.value; draw(); };
      setTimeout(() => q.focus(), 40);
      m.onClose = resolve;
      m.dlg.addEventListener('click', async (e) => {
        const g = e.target.closest('[data-grp]');
        if (g) { st.collapsed.has(g.dataset.grp) ? st.collapsed.delete(g.dataset.grp) : st.collapsed.add(g.dataset.grp); draw(); return; }
        const it = e.target.closest('.pick-item');
        if (it) {
          if (!multi) return m.close([it.dataset.id]);
          st.chosen.has(it.dataset.id) ? st.chosen.delete(it.dataset.id) : st.chosen.add(it.dataset.id);
          it.classList.toggle('on');
          return;
        }
        const a = e.target.closest('[data-a]');
        if (!a) return;
        if (a.dataset.a === 'cancel') m.close(null);
        if (a.dataset.a === 'ok') m.close([...st.chosen]);
        if (a.dataset.a === 'extra') {
          const added = await extra.action();
          if (added && added.length) {
            if (!multi) return m.close(added.slice(0, 1));
            added.forEach((id) => st.chosen.add(id));
            draw();
          }
        }
      });
    });
  }

  // ------------------------------------------------------------------ envoi de fichiers
  function uploadOne(file, category, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files/upload?category=' + encodeURIComponent(category) + '&name=' + encodeURIComponent(file.name));
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* vide */ }
        xhr.status === 200 ? resolve(data) : reject(new Error((data && data.error) || 'upload'));
      };
      xhr.onerror = () => reject(new Error('upload'));
      xhr.send(file);
    });
  }

  // Ouvre la boîte d'envoi. Renvoie la liste des chemins enregistrés (ou null).
  function uploadDialog(initialFiles, initialCategory) {
    return new Promise((resolve) => {
      let files = initialFiles ? Array.from(initialFiles) : [];
      const cats = TD.S.files.categories;
      const m = modal(
        '<h3>' + esc(t('files.addTitle')) + '</h3>' +
        '<label class="drop-zone" id="up-drop">' + I('upload') + '<span>' + esc(t('files.dropHere')) + '</span><input type="file" multiple hidden></label>' +
        '<div class="up-list"></div>' +
        '<div class="field" style="margin-top:14px"><label for="up-cat">' + esc(t('files.category')) + '<span class="req">*</span></label>' +
          '<input class="input" id="up-cat" list="up-cats" autocomplete="off" placeholder="' + esc(t('files.categoryPlaceholder')) + '" value="' + esc(initialCategory || '') + '">' +
          '<datalist id="up-cats">' + cats.map((c) => '<option value="' + esc(c) + '">').join('') + '</datalist>' +
          '<span class="hint">' + esc(t('files.categoryHint')) + '</span><div class="error-text" id="up-err"></div></div>' +
        (cats.length ? '<div class="cat-chips">' + cats.map((c) => '<button type="button" class="chip" data-cat="' + esc(c) + '">' + I('folder') + esc(c) + '</button>').join('') + '</div>' : '') +
        '<div class="actions"><button class="btn ghost" data-a="cancel">' + esc(t('action.cancel')) + '</button>' +
        '<button class="btn primary" data-a="go">' + I('upload') + esc(t('files.send')) + '</button></div>',
        'wide');
      m.onClose = resolve;
      const input = $('input[type=file]', m.dlg), listEl = $('.up-list', m.dlg), drop = $('#up-drop', m.dlg), catIn = $('#up-cat', m.dlg);
      const draw = () => {
        listEl.innerHTML = files.map((f, i) => '<div class="up-item" data-i="' + i + '">' + I(fileIcon(f.name)) + '<span class="nm">' + esc(f.name) + '</span><span class="hint">' + fmtSize(f.size) + '</span><span class="bar"><i></i></span>' +
          '<button class="icon-btn sm" data-rm="' + i + '">' + I('close') + '</button></div>').join('');
      };
      draw();
      input.onchange = () => { files = files.concat(Array.from(input.files)); input.value = ''; draw(); };
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', (e) => { files = files.concat(Array.from(e.dataTransfer.files)); draw(); });
      setTimeout(() => (files.length ? catIn : drop).focus(), 40);
      m.dlg.addEventListener('click', async (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) { files.splice(+rm.dataset.rm, 1); draw(); return; }
        const c = e.target.closest('[data-cat]');
        if (c) { catIn.value = c.dataset.cat; $('#up-err', m.dlg).textContent = ''; return; }
        const a = e.target.closest('[data-a]');
        if (!a) return;
        if (a.dataset.a === 'cancel') return m.close(null);
        const cat = catIn.value.trim();
        if (!files.length) { $('#up-err', m.dlg).textContent = t('files.noneChosen'); return; }
        if (!cat) { $('#up-err', m.dlg).textContent = t('files.categoryRequired'); catIn.focus(); catIn.classList.add('invalid'); return; }
        a.disabled = true;
        const done = [];
        for (let i = 0; i < files.length; i++) {
          const row = $('.up-item[data-i="' + i + '"]', listEl), bar = row && $('.bar i', row);
          try {
            const r = await uploadOne(files[i], cat, (p) => bar && (bar.style.width = Math.round(p * 100) + '%'));
            done.push(r.path);
            if (bar) { bar.style.width = '100%'; row.classList.add('ok'); }
          } catch (err) { row && row.classList.add('err'); TD.fail(err); }
        }
        await TD.refresh(false);
        TD.toast(t('files.sent', { n: done.length }));
        m.close(done);
        TD.render();
      });
    });
  }

  // ------------------------------------------------------------------ éléments pour les sélecteurs
  const fileItems = () => TD.S.files.items.map((f) => ({ id: f.path, label: f.name, sub: fmtSize(f.size), icon: fileIcon(f.name), group: f.category || '_none' }));
  const fileGroups = () => TD.S.files.categories.map((c) => ({ id: c, label: c, icon: 'folder' }))
    .concat(TD.S.files.items.some((f) => !f.category) ? [{ id: '_none', label: t('files.uncategorized'), icon: 'file' }] : []);

  // Sélection de fichiers existants, rangés par catégorie (avec possibilité d'en ajouter).
  function pickFiles(selected = [], multi = true, titleKey) {
    return pick({
      title: t(titleKey || (multi ? 'pick.files' : 'pick.fileToInsert')),
      multi, selected,
      empty: t('files.empty'),
      items: fileItems, groups: fileGroups,
      extra: { label: t('files.add'), icon: 'upload', action: () => uploadDialog() },
    });
  }

  // ------------------------------------------------------------------ ouverture d'un fichier
  async function copyImage(url) {
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 800; c.height = img.naturalHeight || 600;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      TD.toast(t('viewer.imageCopied'));
    } catch (e) {
      console.error(e);
      TD.toast(t('viewer.copyFailed'), 'error');
    }
  }

  async function launch(path) {
    if (EXEC_RE.test(path)) {
      const ok = await TD.confirmDialog({ title: t('viewer.runProgram', { name: fileName(path) }), text: t('viewer.runProgramText'), ok: t('viewer.run'), danger: true });
      if (!ok) return;
    }
    try {
      await TD.api('POST', '/api/files/launch', { path });
      TD.toast(t('viewer.launched', { name: fileName(path) }));
    } catch (e) { TD.fail(e); }
  }

  // Fenêtre interne d'aperçu.
  function viewer(path, kind) {
    const f = fileByPath(path);
    const copy = kind === 'image' ? 'image' : kind === 'text' ? 'text' : null;
    const m = modal(
      '<div class="viewer-head">' + I(fileIcon(path)) +
        '<div class="vh-txt"><b>' + esc(fileName(path)) + '</b><span class="hint">' + esc((f.category || t('files.uncategorized')) + ' · ' + fmtSize(f.size)) + '</span></div>' +
        '<span class="spacer"></span>' +
        (kind === 'image' ? '<span class="hint vh-zoom">' + esc(t('viewer.zoomHint')) + '</span>' : '') +
        (copy ? '<button class="btn" data-v="copy" disabled>' + I('copy') + esc(t(copy === 'image' ? 'viewer.copyImage' : 'viewer.copyText')) + '</button>' : '') +
        (kind === 'image' || kind === 'pdf' ? '<a class="btn" href="' + esc(fileUrl(path)) + '" target="_blank" rel="noopener noreferrer">' + I('external') + esc(t('viewer.newTab')) + '</a>' : '') +
        '<a class="btn" href="' + esc(fileUrl(path)) + '?download=1" download="' + esc(fileName(path)) + '">' + I('download') + esc(t('viewer.download')) + '</a>' +
        '<button class="btn" data-v="close">' + I('close') + esc(t('viewer.close')) + '</button>' +
      '</div>' +
      '<div class="viewer-body"><div class="viewer-loading">' + esc(t('viewer.loading')) + '</div></div>',
      'viewer');
    const body = $('.viewer-body', m.dlg), copyBtn = $('[data-v="copy"]', m.dlg);
    let text = '';
    m.dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b && b.dataset.v === 'close') m.close();
      if (b && b.dataset.v === 'copy') copy === 'image' ? copyImage(fileUrl(path)) : TD.copyText(text);
      if (b && b.dataset.v === 'launch') { m.close(); launch(path); }
    });
    if (kind === 'image') {
      body.innerHTML = '<div class="viewer-img-wrap"><img class="viewer-img" src="' + esc(fileUrl(path)) + '" alt="" draggable="false"></div>';
      const img = $('img', body);
      img.onload = () => copyBtn && (copyBtn.disabled = false);
      imageZoom(body, $('.viewer-img-wrap', body), img);
      return;
    }
    if (kind === 'pdf') {
      body.innerHTML = '<iframe class="viewer-frame" src="' + esc(fileUrl(path)) + '" title="' + esc(fileName(path)) + '"></iframe>';
      return;
    }
    TD.api('GET', '/api/files/preview?path=' + encodeURIComponent(path)).then((r) => {
      text = r.text || '';
      if (r.kind === 'html') body.innerHTML = '<div class="pv pv-doc-' + esc(r.doc) + '">' + r.html + '</div>';
      else if (r.ext === 'md' || r.ext === 'markdown') body.innerHTML = '<div class="pv md">' + md(r.text) + '</div>';
      else body.innerHTML = '<pre class="pv-text">' + esc(r.text) + '</pre>';
      if (r.truncated) body.insertAdjacentHTML('afterbegin', '<div class="pv-note">' + esc(t('viewer.truncated')) + '</div>');
      if (copyBtn) copyBtn.disabled = false;
    }).catch((e) => {
      body.innerHTML = '<div class="empty"><h3>' + esc(t('viewer.noPreview')) + '</h3><p>' + esc(t('viewer.noPreviewHint')) + '</p>' +
        '<button class="btn primary" data-v="launch">' + I('external') + esc(t('viewer.openWithSystem')) + '</button></div>';
      console.error(e);
    });
  }

  // Un clic agrandit l'image à l'endroit visé ; une fois agrandie, on la fait glisser
  // dans tous les sens (ou molette / barres de défilement) ; un clic sans glisser la réduit.
  function imageZoom(scroller, wrap, img) {
    let zoomed = false, drag = null;
    const zoomIn = (e) => {
      const r = img.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      const w = Math.max(img.naturalWidth || r.width * 2, r.width * 2);
      wrap.classList.add('zoomed');
      img.style.width = w + 'px';
      zoomed = true;
      const ir = img.getBoundingClientRect();
      scroller.scrollLeft += ir.left + fx * ir.width - e.clientX;
      scroller.scrollTop += ir.top + fy * ir.height - e.clientY;
    };
    const zoomOut = () => { wrap.classList.remove('zoomed'); img.style.width = ''; zoomed = false; scroller.scrollLeft = 0; scroller.scrollTop = 0; };
    img.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, sl: scroller.scrollLeft, st: scroller.scrollTop, moved: false };
      img.setPointerCapture(e.pointerId);
      if (zoomed) wrap.classList.add('panning');
    });
    img.addEventListener('pointermove', (e) => {
      if (!drag || !zoomed) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      scroller.scrollLeft = drag.sl - dx;
      scroller.scrollTop = drag.st - dy;
    });
    img.addEventListener('pointerup', (e) => {
      wrap.classList.remove('panning');
      const d = drag; drag = null;
      if (!d || d.moved) return;
      zoomed ? zoomOut() : zoomIn(e);
    });
    img.addEventListener('pointercancel', () => { drag = null; wrap.classList.remove('panning'); });
  }

  function openFile(path) {
    if (!fileByPath(path)) return TD.toast(brokenMsg(), 'error');
    if (isImage(path)) return viewer(path, 'image');
    if (PDF_RE.test(path)) return viewer(path, 'pdf');
    if (OFFICE_RE.test(path)) return viewer(path, 'doc');
    if (TABLE_RE.test(path) || TEXT_RE.test(path)) return viewer(path, 'text');
    return launch(path);
  }
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-file]');
    if (!el || e.target.closest('.rs')) return;
    e.preventDefault(); e.stopPropagation();
    openFile(el.dataset.file);
  }, true);

  // ------------------------------------------------------------------ pastilles de liens
  // kind : 'task' | 'note' | 'article' | 'file'
  function linkChip(kind, id, removable) {
    const S = TD.S;
    let label = id, icon = 'link', title = '';
    const rm = removable ? '<button class="chip-x" data-unlink="' + kind + '" data-id="' + esc(id) + '" title="' + esc(t('links.remove')) + '">' + I('close') + '</button>' : '';
    if (kind === 'file') {
      if (!fileByPath(id)) return '<span class="chip link-chip broken" title="' + esc(id) + '"><span class="lc-in">' + I('file') + '<b>' + esc(fileName(id)) + '</b> <span>' + esc(brokenMsg()) + '</span></span>' + rm + '</span>';
      return '<span class="chip link-chip"><a href="#" data-file="' + esc(id) + '" title="' + esc(id) + '">' + I(fileIcon(id)) + '<span class="ell">' + esc(fileName(id)) + '</span></a>' + rm + '</span>';
    }
    if (kind === 'task') {
      const task = S.tasks.concat(S.archives).find((x) => x.id === id);
      label = task ? task.title : id; icon = 'list'; title = id;
      if (task && S.archives.includes(task)) icon = 'archive';
    } else if (kind === 'note') {
      const n = S.notes.find((x) => x.id === id); label = n ? n.title || t('notes.untitled') : id; icon = 'note';
    } else if (kind === 'article') {
      const a = S.kbase.articles.find((x) => x.id === id); label = a ? a.title || t('notes.untitled') : id; icon = 'book';
    }
    return '<span class="chip link-chip"><a href="#" data-open="' + kind + '" data-id="' + esc(id) + '" title="' + esc(title) + '">' + I(icon) + '<span class="ell">' + esc(label) + '</span></a>' + rm + '</span>';
  }

  function enhanceSearch(box) {
    if (box.querySelector('.search-x')) return;
    const inp = box.querySelector('input');
    if (!inp) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'search-x'; b.tabIndex = -1;
    b.title = t('search.clear'); b.innerHTML = I('close');
    const upd = () => box.classList.toggle('has-value', !!inp.value);
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      upd(); inp.focus();
    });
    inp.addEventListener('input', upd);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); b.click(); } });
    box.append(b);
    upd();
  }
  new MutationObserver((muts) => {
    for (const mu of muts) for (const n of mu.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('.search')) enhanceSearch(n);
      n.querySelectorAll('.search').forEach(enhanceSearch);
    }
  }).observe(document.body, { childList: true, subtree: true });

  Object.assign(TD, {
    md, mdEditor, pick, pickFiles, uploadDialog, modal, linkChip, treeHTML, defaultCollapsed,
    fileUrl, fileName, fileIcon, fmtSize, encodePath, openFile, fileByPath, fileItems, fileGroups,
  });
})();
