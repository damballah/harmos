/* ==========================================================================
   Harmos — graphiques SVG maison (aucune bibliothèque, fonctionne hors ligne)
   barres (groupées / empilées), courbes, barres horizontales, anneau,
   calendrier d'activité. Les couleurs sont résolues depuis le thème, ce qui
   permet aussi l'export en image.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { esc } = TD;
  let W = 640;   // largeur logique du graphique courant (640, ou 1240 pour les cartes larges)

  // Couleurs du thème (lues sur l'élément donné : page, ou sonde « Paper » pour l'impression)
  function palette(el = document.documentElement) {
    const cs = getComputedStyle(el);
    const v = (n) => cs.getPropertyValue(n).trim();
    return {
      text: v('--text'), muted: v('--muted'), border: v('--border'), surface: v('--surface'), surface2: v('--surface2'),
      bg: v('--bg'), accent: v('--accent'), success: v('--success'), danger: v('--danger'),
      series: [v('--accent'), '#6fae8c', '#c9a063', '#9c84c4', '#c97b7b', '#5fa3b3', '#b38f5f', '#8a9a6a', '#7d8fb3', '#d9788a'],
      font: getComputedStyle(document.body).fontFamily,
    };
  }

  // Échelle à 4 graduations rondes ; `integer` : pas entiers (comptages)
  function niceMax(v, integer) {
    if (v <= 0) return integer ? 4 : 1;
    const raw = v / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = 10 * p;
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) { step = m * p; break; }
    if (integer) step = Math.max(1, Math.ceil(step));
    return step * 4;
  }
  const setW = (o) => { W = o.width || 640; };
  const trunc = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
  const svgOpen = (h, pal, label) => '<svg viewBox="0 0 ' + W + ' ' + h + '" width="100%" role="img" aria-label="' + esc(label || '') + '" font-family="' + esc(pal.font) + '" font-size="11">';
  const legend = (series) => (series.length > 1 ? '<div class="ch-legend">' + series.map((s) => '<span><i style="background:' + esc(s.color) + '"></i>' + esc(s.name) + '</span>').join('') + '</div>' : '');
  const tipAttr = (txt) => ' data-tip="' + esc(txt) + '"';

  function yAxis(max, x0, x1, y0, y1, pal, fmt) {
    let h = '';
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i, y = y1 - ((y1 - y0) * i) / 4;
      h += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + y + '" y2="' + y + '" stroke="' + pal.border + '" stroke-width="1"' + (i ? ' stroke-dasharray="3 4"' : '') + '/>';
      h += '<text x="' + (x0 - 6) + '" y="' + (y + 4) + '" text-anchor="end" fill="' + pal.muted + '">' + esc(fmt(v)) + '</text>';
    }
    return h;
  }
  function xLabels(labels, xs, y, pal) {
    const step = Math.max(1, Math.ceil(labels.length / 12));
    return labels.map((l, i) => (i % step ? '' : '<text x="' + xs[i] + '" y="' + y + '" text-anchor="middle" fill="' + pal.muted + '">' + esc(trunc(l, 10)) + '</text>')).join('');
  }

  // Barres verticales — opts : {labels, titles, series:[{name, values, color}], stacked, fmt, height, pal}
  function bar(o) {
    setW(o);
    const pal = o.pal, H = o.height || 240, fmt = o.fmt || String;
    const L = 52, R = 12, T = 14, B = 30, x0 = L, x1 = W - R, y0 = T, y1 = H - B;
    const n = o.labels.length;
    const sums = o.labels.map((_, i) => (o.stacked ? o.series.reduce((a, s) => a + (s.values[i] || 0), 0) : Math.max(...o.series.map((s) => s.values[i] || 0))));
    const max = niceMax(Math.max(0, ...sums), o.integer);
    const band = (x1 - x0) / Math.max(1, n), gap = Math.min(10, band * 0.25);
    const bw = o.stacked ? band - gap : (band - gap) / o.series.length;
    let h = svgOpen(H, pal, o.title) + yAxis(max, x0, x1, y0, y1, pal, fmt);
    const xs = [];
    for (let i = 0; i < n; i++) {
      const bx = x0 + i * band + gap / 2;
      xs.push(bx + (band - gap) / 2);
      let acc = 0;
      o.series.forEach((s, si) => {
        const v = s.values[i] || 0;
        if (!v) return;
        const hh = ((y1 - y0) * v) / max;
        const x = o.stacked ? bx : bx + si * bw;
        const y = o.stacked ? y1 - ((y1 - y0) * (acc + v)) / max : y1 - hh;
        acc += v;
        h += '<rect class="ch-bar" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, bw - (o.stacked ? 0 : 2)).toFixed(1) + '" height="' + Math.max(0.5, hh).toFixed(1) + '" rx="2" fill="' + esc(s.color) + '"' +
          tipAttr((o.titles ? o.titles[i] : o.labels[i]) + (o.series.length > 1 ? ' · ' + s.name : '') + ' : ' + fmt(v)) + '/>';
      });
    }
    h += xLabels(o.labels, xs, H - 10, pal) + '</svg>';
    return '<div class="ch">' + h + legend(o.series) + '</div>';
  }

  // Courbes — opts : {labels, titles, series:[{name, values, color}], area, fmt, height, pal}
  function line(o) {
    setW(o);
    const pal = o.pal, H = o.height || 240, fmt = o.fmt || String;
    const L = 52, R = 14, T = 14, B = 30, x0 = L, x1 = W - R, y0 = T, y1 = H - B;
    const n = o.labels.length;
    const max = niceMax(Math.max(0, ...o.series.flatMap((s) => s.values)), o.integer);
    const xs = o.labels.map((_, i) => (n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1)));
    const Y = (v) => y1 - ((y1 - y0) * v) / max;
    let h = svgOpen(H, pal, o.title) + yAxis(max, x0, x1, y0, y1, pal, fmt);
    o.series.forEach((s) => {
      const pts = s.values.map((v, i) => xs[i].toFixed(1) + ',' + Y(v || 0).toFixed(1));
      if (o.area) h += '<polygon points="' + x0 + ',' + y1 + ' ' + pts.join(' ') + ' ' + xs[n - 1] + ',' + y1 + '" fill="' + esc(s.color) + '" opacity=".12"/>';
      h += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + esc(s.color) + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>';
      if (n <= 60) s.values.forEach((v, i) => { h += '<circle cx="' + xs[i].toFixed(1) + '" cy="' + Y(v || 0).toFixed(1) + '" r="3.2" fill="' + pal.surface + '" stroke="' + esc(s.color) + '" stroke-width="2"' + tipAttr((o.titles ? o.titles[i] : o.labels[i]) + ' · ' + s.name + ' : ' + fmt(v || 0)) + '/>'; });
    });
    h += xLabels(o.labels, xs, H - 10, pal) + '</svg>';
    return '<div class="ch">' + h + legend(o.series) + '</div>';
  }

  // Barres horizontales — opts : {items:[{label, value, color, sub}], fmt, pal, max}
  function hbar(o) {
    setW(o);
    const pal = o.pal, fmt = o.fmt || String, items = o.items;
    if (!items.length) return empty(o);
    const RH = 30, T = 6, H = T * 2 + items.length * RH;
    const LW = 220, VW = 70, x0 = LW, x1 = W - VW;
    const max = o.max || Math.max(...items.map((i) => i.value)) || 1;
    let h = svgOpen(H, pal, o.title);
    items.forEach((it, i) => {
      const y = T + i * RH;
      const w = Math.max(2, ((x1 - x0) * it.value) / max);
      h += '<text x="' + (x0 - 10) + '" y="' + (y + 18) + '" text-anchor="end" fill="' + pal.text + '" font-size="12">' + esc(trunc(it.label, 34)) + '</text>';
      h += '<rect x="' + x0 + '" y="' + (y + 6) + '" width="' + (x1 - x0) + '" height="16" rx="4" fill="' + pal.surface2 + '"/>';
      h += '<rect class="ch-bar" x="' + x0 + '" y="' + (y + 6) + '" width="' + w.toFixed(1) + '" height="16" rx="4" fill="' + esc(it.color || pal.accent) + '"' + tipAttr(it.label + ' : ' + fmt(it.value) + (it.sub ? ' · ' + it.sub : '')) + '/>';
      h += '<text x="' + (x1 + 8) + '" y="' + (y + 18) + '" fill="' + pal.muted + '" font-size="11.5">' + esc(fmt(it.value)) + '</text>';
    });
    return '<div class="ch">' + h + '</svg></div>';
  }

  // Anneau — opts : {items:[{label, value, color}], center, centerSub, fmt, pal}
  function donut(o) {
    setW(o);
    const pal = o.pal, fmt = o.fmt || String, items = o.items.filter((i) => i.value > 0);
    if (!items.length) return empty(o);
    const total = items.reduce((a, i) => a + i.value, 0);
    const H = 220, cx = 120, cy = 110, r = 78, sw = 26, C = 2 * Math.PI * r;
    let h = svgOpen(H, pal, o.title), off = 0;
    h += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + pal.surface2 + '" stroke-width="' + sw + '"/>';
    items.forEach((it) => {
      const len = (C * it.value) / total;
      h += '<circle class="ch-bar" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + esc(it.color) + '" stroke-width="' + sw + '" stroke-dasharray="' + Math.max(0, len - 2).toFixed(2) + ' ' + (C - Math.max(0, len - 2)).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"' +
        tipAttr(it.label + ' : ' + fmt(it.value) + ' (' + Math.round((it.value / total) * 100) + ' %)') + '/>';
      off += len;
    });
    h += '<text x="' + cx + '" y="' + (cy + 4) + '" text-anchor="middle" fill="' + pal.text + '" font-size="26" font-weight="700">' + esc(o.center != null ? o.center : fmt(total)) + '</text>';
    if (o.centerSub) h += '<text x="' + cx + '" y="' + (cy + 24) + '" text-anchor="middle" fill="' + pal.muted + '" font-size="11">' + esc(o.centerSub) + '</text>';
    // légende à droite
    items.slice(0, 9).forEach((it, i) => {
      const y = 30 + i * 22;
      h += '<rect x="270" y="' + (y - 9) + '" width="11" height="11" rx="3" fill="' + esc(it.color) + '"/>';
      h += '<text x="288" y="' + y + '" fill="' + pal.text + '" font-size="12">' + esc(trunc(it.label, 32)) + '</text>';
      h += '<text x="' + (W - 14) + '" y="' + y + '" text-anchor="end" fill="' + pal.muted + '" font-size="12">' + esc(fmt(it.value)) + ' · ' + Math.round((it.value / total) * 100) + ' %</text>';
    });
    return '<div class="ch">' + h + '</svg></div>';
  }

  // Calendrier d'activité — opts : {from, to, values: Map(jour→valeur), fmt, pal, dayNames, monthFmt}
  function heat(o) {
    const pal = o.pal, fmt = o.fmt || String, A = TD.analytics;
    const start = A.startOf(new Date(Math.max(+o.from, +o.to - 371 * A.DAY)), 'week');
    const weeks = Math.ceil((o.to - start) / (7 * A.DAY));
    const cell = 18, gap = 4;
    W = Math.max(300, 40 + weeks * (cell + gap));
    const H = 24 + 7 * (cell + gap) + 6;
    const max = Math.max(1, ...o.values.values());
    // largeur réelle en pixels : le calendrier garde sa taille et se centre
    let h = svgOpen(H, pal, o.title).replace('width="100%"', 'width="' + W + '" style="max-width:100%;height:auto;margin:0 auto"'), lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      for (let d = 0; d < 7; d++) {
        const day = A.addPeriod(start, 'day', w * 7 + d);
        if (day >= o.to) continue;
        const x = 32 + w * (cell + gap), y = 22 + d * (cell + gap);
        if (d === 0 && day.getMonth() !== lastMonth) {
          lastMonth = day.getMonth();
          h += '<text x="' + x + '" y="12" fill="' + pal.muted + '" font-size="10">' + esc(A.fmt(day, { month: 'short' })) + '</text>';
        }
        const v = o.values.get(day.getTime()) || 0;
        const lvl = v ? Math.min(4, 1 + Math.floor((v / max) * 3.999)) : 0;
        const op = [0, 0.28, 0.5, 0.75, 1][lvl];
        const outside = day < o.from;
        h += '<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" rx="3" fill="' + (lvl ? pal.accent : pal.surface2) + '"' + (lvl ? ' fill-opacity="' + op + '"' : '') + (outside ? ' opacity=".35"' : '') +
          tipAttr(A.fmt(day, { weekday: 'short', day: 'numeric', month: 'short' }) + ' : ' + (v ? fmt(v) : '—')) + '/>';
      }
    }
    (o.dayNames || []).forEach((n, d) => { if (d % 2 === 0) h += '<text x="0" y="' + (22 + d * (cell + gap) + cell - 2) + '" fill="' + pal.muted + '" font-size="9.5">' + esc(n) + '</text>'; });
    return '<div class="ch">' + h + '</svg></div>';
  }

  function empty(o) { return '<div class="ch ch-empty">' + esc(o.emptyText || '—') + '</div>'; }

  // Mini-courbe (dans les résumés)
  function spark(values, pal, color) {
    W = 640;
    const H = 44, max = Math.max(1, ...values), n = values.length;
    const bw = (W - 4) / Math.max(1, n);
    let h = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" preserveAspectRatio="none">';
    values.forEach((v, i) => { const hh = ((H - 4) * v) / max; h += '<rect x="' + (2 + i * bw + 1) + '" y="' + (H - hh) + '" width="' + Math.max(1, bw - 2) + '" height="' + Math.max(v ? 2 : 0, hh) + '" rx="2" fill="' + (color || pal.accent) + '"/>'; });
    return h + '</svg>';
  }

  // Infobulle commune
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  document.body.append(tip);
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest && e.target.closest('.ch [data-tip]');
    if (!el) { tip.style.opacity = 0; return; }
    tip.textContent = el.getAttribute('data-tip');
    tip.style.opacity = 1;
    const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 14);
    tip.style.transform = 'translate(' + x + 'px,' + (e.clientY - 34) + 'px)';
  });

  // Rendu d'une carte de graphique sur un canvas : titre et sous-titre (option), graphique, légende
  async function renderCard(card, pal, opts = {}) {
    const svgEl = card.querySelector('.ch svg');
    if (!svgEl) return null;
    const vb = svgEl.viewBox.baseVal, scale = opts.scale || 2, pad = opts.pad != null ? opts.pad : 24;
    const withHead = opts.header !== false;
    const title = withHead ? (card.querySelector('.rc-head h3') || {}).textContent || '' : '';
    const sub = withHead ? (card.querySelector('.rc-head .hint') || {}).textContent || '' : '';
    const legend = [...card.querySelectorAll('.ch-legend span')].map((s) => ({ name: s.textContent, color: (s.querySelector('i') || {}).style ? s.querySelector('i').style.background : pal.accent }));
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = '11px ' + pal.font;
    const Wt = vb.width + pad * 2;
    let y = pad, head = '';
    if (title) { y += 16; head += '<text x="' + pad + '" y="' + y + '" font-size="15" font-weight="600" fill="' + esc(pal.text) + '">' + esc(title) + '</text>'; }
    if (sub) { y += 18; head += '<text x="' + pad + '" y="' + y + '" font-size="11" fill="' + esc(pal.muted) + '">' + esc(sub) + '</text>'; }
    if (title || sub) y += 14;
    const chartY = y; y += vb.height;
    // légende sur une ou plusieurs lignes
    let leg = '', lx = pad;
    if (legend.length) {
      y += 22;
      legend.forEach((l) => {
        const w = 14 + meas.measureText(l.name).width + 16;
        if (lx + w > Wt - pad && lx > pad) { lx = pad; y += 18; }
        leg += '<rect x="' + lx + '" y="' + (y - 9) + '" width="10" height="10" rx="2" fill="' + esc(l.color) + '"/>' +
               '<text x="' + (lx + 14) + '" y="' + y + '" font-size="11" fill="' + esc(pal.muted) + '">' + esc(l.name) + '</text>';
        lx += w;
      });
    }
    const Ht = y + pad;
    const inner = svgEl.cloneNode(true);
    inner.removeAttribute('width'); inner.removeAttribute('role');
    ['x', 'y', 'width', 'height'].forEach((k, n) => inner.setAttribute(k, [pad, chartY, vb.width, vb.height][n]));
    const src = '<svg xmlns="http://www.w3.org/2000/svg" width="' + Wt + '" height="' + Ht + '" viewBox="0 0 ' + Wt + ' ' + Ht + '" font-family="' + esc(pal.font) + '">' +
      '<rect width="100%" height="100%" fill="' + esc(pal.surface) + '"/>' + head +
      new XMLSerializer().serializeToString(inner) + leg + '</svg>';
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = Wt * scale; c.height = Ht * scale;
    const ctx = c.getContext('2d');
    ctx.fillStyle = pal.surface; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { canvas: c, w: Wt, h: Ht };
  }

  // Export d'une carte de graphique en PNG (2×)
  async function toPng(card, pal, name) {
    const r = await renderCard(card, pal);
    if (!r) throw new Error('no chart');
    const c = r.canvas;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png'); a.download = name + '.png';
    document.body.appendChild(a); a.click(); a.remove();
  }

  TD.charts = { palette, bar, line, hbar, donut, heat, spark, toPng, renderCard, niceMax };
})();
