/* ==========================================================================
   Harmos — moteur 3D de la carte des connaissances (canvas 2D + perspective,
   aucune bibliothèque, fonctionne hors ligne).
   Navigation : glisser = tourner · Maj+glisser ou clic droit = déplacer ·
   molette = zoom vers le pointeur · clic = viser et entrer · double-clic = ouvrir
   Clavier (carte survolée) : flèches = tourner · + / − = zoom · F = tout voir.
   Effets : grille polaire, halos lumineux,
   particules qui circulent le long des liens, anneaux d'impulsion, HUD.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const POS = new Map();          // positions 3D conservées entre deux affichages
  const POSG = new Map();         // idem, en mode « galaxies »
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  // ------------------------------------------------------------------ disposition par forces en 3D
  let SEED = '';                      // change à chaque « Réorganiser » : nouvelle disposition de départ
  function layout3d(nodes, edges, iterations, galaxies) {
    const store = galaxies ? POSG : POS;
    const idx = new Map(nodes.map((n, i) => [n.id, i]));
    // galaxies : un centre par groupe, répartis sur un anneau
    let centers = null;
    if (galaxies) {
      const keys = [...new Set(nodes.map((n) => n.group || ''))];
      const R = 260 + keys.length * 30;
      centers = new Map(keys.map((k, i) => { const a = (i / keys.length) * Math.PI * 2; return [k, { x: Math.cos(a) * R, y: (i % 2 ? 70 : -70), z: Math.sin(a) * R }]; }));
    }
    for (const n of nodes) {
      const p = store.get(n.id);
      if (p) { n.x = p.x; n.y = p.y; n.z = p.z; continue; }
      const k = n.id + SEED;
      const u = hash(k) * 2 - 1, th = hash(k + '#') * Math.PI * 2, r = (galaxies ? 60 : 160) + hash(k + '*') * (galaxies ? 90 : 260), s = Math.sqrt(1 - u * u);
      const c = centers ? centers.get(n.group || '') : { x: 0, y: 0, z: 0 };
      n.x = c.x + r * s * Math.cos(th); n.y = c.y + r * u * 0.8; n.z = c.z + r * s * Math.sin(th);
    }
    const E = edges.map((e) => [idx.get(e.a), idx.get(e.b), e.type === 'link' ? 70 : 100]).filter((e) => e[0] != null && e[1] != null);
    const N = nodes.length;
    const vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
    let alpha = 1;
    for (let k = 0; k < iterations; k++) {
      for (let i = 0; i < N; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < N; j++) {
          const b = nodes[j];
          let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 250000) continue;
          if (d2 < 1) { dx = hash(a.id + b.id) - 0.5; dy = 0.3; dz = hash(b.id + a.id) - 0.5; d2 = 1; }
          const f = (1400 * alpha) / d2;
          vx[i] += dx * f; vy[i] += dy * f; vz[i] += dz * f; vx[j] -= dx * f; vy[j] -= dy * f; vz[j] -= dz * f;
        }
      }
      for (const [i, j, len] of E) {
        const a = nodes[i], b = nodes[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const f = ((d - len) / d) * 0.06 * alpha;
        vx[i] += dx * f; vy[i] += dy * f; vz[i] += dz * f; vx[j] -= dx * f; vy[j] -= dy * f; vz[j] -= dz * f;
      }
      for (let i = 0; i < N; i++) {
        const p = nodes[i];
        const gk = Math.max(alpha, 0.35);     // gravité : les petits groupes isolés ne s'éloignent pas
        vx[i] -= p.x * 0.004 * gk; vy[i] -= p.y * 0.006 * gk; vz[i] -= p.z * 0.004 * gk;
        if (centers) { const c = centers.get(p.group || ''); vx[i] += (c.x - p.x) * 0.02 * gk; vy[i] += (c.y - p.y) * 0.02 * gk; vz[i] += (c.z - p.z) * 0.02 * gk; }
        p.x += vx[i]; p.y += vy[i]; p.z += vz[i];
        vx[i] *= 0.55; vy[i] *= 0.55; vz[i] *= 0.55;
      }
      alpha = Math.max(0.03, alpha * 0.99);
    }
    for (const n of nodes) store.set(n.id, { x: n.x, y: n.y, z: n.z });
  }

  // ------------------------------------------------------------------ halos pré-rendus (rapides à dessiner)
  const SPRITES = new Map();
  function glow(color) {
    if (SPRITES.has(color)) return SPRITES.get(color);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color); gr.addColorStop(0.18, color + 'cc'); gr.addColorStop(0.45, color + '33'); gr.addColorStop(1, color + '00');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    SPRITES.set(color, c);
    return c;
  }
  const hex = (c) => {   // couleur CSS → #rrggbb (pour les halos)
    if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map((x) => x + x).join('').toLowerCase();
    const m = String(c).match(/\d+/g);
    return m && m.length >= 3 ? '#' + m.slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join('') : '#7d8fb3';
  };

  // ------------------------------------------------------------------ palettes : carte claire sur thème sombre, plus sombre sur thème clair
  const darken = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('');
  function isLightTheme() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const c = hex(v || '#000000');
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
  }
  const PAL = {
    dark: { bg: ['#0c1626', '#070c16', '#03050a'], grid: '80,190,255', gridK: 1, link: '95,211,255', ref: '186,140,255', linkHex: '#5fd3ff', refHex: '#ba8cff',
      blend: 'lighter', glowK: 0.8, lineK: 1, closed: '111,226,160', found: '255,214,102', sel: '95,211,255',
      labelBg: 'rgba(6,14,26,0.82)', labelText: '#e8f6ff', labelSub: 'rgba(95,211,255,0.8)', label: '#bcd7ee' },
    light: { bg: ['#d9e1ec', '#cbd5e3', '#b9c5d6'], grid: '40,90,150', gridK: 2.2, link: '25,96,160', ref: '112,72,196', linkHex: '#1e6fb8', refHex: '#7048c4',
      blend: 'source-over', glowK: 0.32, lineK: 1.9, closed: '28,140,78', found: '205,120,0', sel: '25,96,160',
      labelBg: 'rgba(255,255,255,0.94)', labelText: '#13202e', labelSub: 'rgba(25,96,160,0.95)', label: '#22303f' },
  };

  // couleurs du thème actif (variables --map-* de chaque thème) posées sur la palette claire ou sombre
  function themePal(light) {
    const base = light ? PAL.light : PAL.dark;
    const cs = getComputedStyle(document.documentElement);
    const v = (k) => cs.getPropertyValue(k).trim();
    const rgbOk = (s) => /^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(s);
    const toHex = (s) => '#' + s.split(',').map((x) => (+x).toString(16).padStart(2, '0')).join('');
    const hud = rgbOk(v('--map-hud')) ? v('--map-hud').replace(/\s/g, '') : base.link;
    const ref = rgbOk(v('--map-ref')) ? v('--map-ref').replace(/\s/g, '') : base.ref;
    const bgs = ['--map-bg1', '--map-bg2', '--map-bg3'].map(v);
    return Object.assign({}, base, {
      bg: bgs.every(Boolean) ? bgs : base.bg, grid: hud, link: hud, ref, sel: hud,
      linkHex: toHex(hud), refHex: toHex(ref), labelSub: 'rgba(' + hud + ',' + (light ? 0.95 : 0.8) + ')',
    });
  }

  // ------------------------------------------------------------------ moteur
  function mount(host, data, cb) {
    const { nodes, edges, nbr } = data;
    const OPT = Object.assign({ live: true, due: true, over: true, nova: true, waves: true, constel: true, trails: true, galaxies: false, dof: false }, cb.opts || {});
    const store = OPT.galaxies ? POSG : POS;
    layout3d(nodes, edges, nodes.some((n) => !store.has(n.id)) ? 320 : 0, OPT.galaxies);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let floor = -280, gcx = 0, gcz = 0, morph = null;
    function recenter() {
      if (!nodes.length) return;
      floor = Math.min(...nodes.map((n) => n.y)) - 90;
      gcx = nodes.reduce((s, n) => s + n.x, 0) / nodes.length; gcz = nodes.reduce((s, n) => s + n.z, 0) / nodes.length;
    }
    recenter();
    function setGalaxies(on) { rearrange(on); }
    function rearrange(on) {
      const from = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y, z: n.z }]));
      const clones = nodes.map((n) => ({ id: n.id, group: n.group }));
      const st2 = on ? POSG : POS;
      layout3d(clones, edges, clones.some((n) => !st2.has(n.id)) ? 320 : 0, on);
      morph = { from, to: new Map(clones.map((n) => [n.id, { x: n.x, y: n.y, z: n.z }])), t0: performance.now() };
      // recadrage sur la future disposition
      let mx = 0, my = 0, mz = 0; clones.forEach((n) => { mx += n.x; my += n.y; mz += n.z; });
      const L = clones.length || 1; mx /= L; my /= L; mz /= L;
      let R = 0; clones.forEach((n) => { R = Math.max(R, Math.hypot(n.x - mx, n.y - my, n.z - mz)); });
      flyTo({ tx: mx, ty: my, tz: mz, dist: Math.max(260, R * 2.3) }, 1400);
    }
    nodes.forEach((n) => { n.col = hex(n.color); n.dark = darken(n.col, 0.35); n.r = (n.kind === 'file' ? 3.5 : n.kind === 'note' || n.kind === 'article' ? 5.5 : 5 + Math.min(7, n.weight || 0) * 0.7) + Math.min(5, n.deg * 0.5); n.ph = hash(n.id) * 6.28; });
    const E = edges.map((e) => ({ ...e, A: byId.get(e.a), B: byId.get(e.b), off: hash(e.a + e.b), sp: 0.12 + hash(e.b + e.a) * 0.18 })).filter((e) => e.A && e.B);
    E.forEach((e, i) => { e.i = i; });
    // aperçus : quand une particule arrive sur un nœud, une fiche holographique s'ouvre puis s'efface
    const prevT = new Float32Array(E.length).fill(-1);
    // flottants : textes sans cadre qui apparaissent quand une particule atteint un nœud, puis s'effacent
    let floaters = [], previewsOn = cb.previews !== false;
    const shownAt = new Map();                 // nœud → dernier affichage (pour ne pas le répéter tout de suite)
    const FL = { max: 14, cooldown: 2600, startAfter: performance.now() + 900 };

    const canvas = document.createElement('canvas');
    canvas.className = 'k3-canvas'; canvas.tabIndex = 0;
    host.append(canvas);
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, DPR = 1;
    const resize = () => { DPR = Math.min(2, window.devicePixelRatio || 1); W = host.clientWidth; H = host.clientHeight; canvas.width = W * DPR; canvas.height = H * DPR; };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);

    // caméra en orbite autour d'une cible
    const cam = { yaw: 0.6, pitch: 0.32, dist: 900, tx: 0, ty: 0, tz: 0 };
    let fly = null;               // animation vers une cible
    let auto = true, lastInput = performance.now();
    const st = { sel: null, hover: null, keep: null, found: null, t0: performance.now(), wave: null, novas: [] };
    let timeT = null, tour = null;
    const rgbaOf = (h, a) => 'rgba(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ',' + a + ')';
    // supernovas des tâches clôturées depuis le dernier affichage de la carte
    if (OPT.nova) (cb.novas || []).forEach((id, i) => {
      const SC = ['#ffffff', '#ffe08a', '#8ff0b0', '#5fd3ff'];
      st.novas.push({ id, t0: performance.now() + 1500 + i * 700,
        sparks: Array.from({ length: 44 }, () => ({ a: Math.random() * 6.283, d: 45 + Math.random() * 85, s: 1.6 + Math.random() * 3, c: SC[Math.floor(Math.random() * SC.length)] })) });
    });
    // ondes : niveaux de voisinage (jusqu'à 4 sauts) depuis l'élément cliqué
    function startWave(n) {
      const levels = new Map([[n.id, 0]]); let front = [n.id];
      for (let L = 1; L <= 4 && front.length; L++) {
        const nextF = [];
        for (const id of front) for (const m of nbr.get(id) || []) if (!levels.has(m) && byId.get(m) && byId.get(m).vis !== false) { levels.set(m, L); nextF.push(m); }
        front = nextF;
      }
      st.wave = { t0: performance.now(), levels, col: n.col };
    }
    const fov = () => Math.min(W, H) * 0.95;
    let rot = null;
    const updRot = () => { rot = { cy: Math.cos(cam.yaw), sy: Math.sin(cam.yaw), cp: Math.cos(cam.pitch), sp: Math.sin(cam.pitch) }; };
    // monde → caméra
    function toCam(x, y, z) {
      x -= cam.tx; y -= cam.ty; z -= cam.tz;
      const x1 = x * rot.cy - z * rot.sy, z1 = x * rot.sy + z * rot.cy;
      const y2 = y * rot.cp - z1 * rot.sp, z2 = y * rot.sp + z1 * rot.cp;
      return [x1, y2, z2 + cam.dist];
    }
    function project(x, y, z) {
      const [cx, cy, cz] = toCam(x, y, z);
      if (cz < 12) return null;
      const f = fov() / cz;
      return { x: W / 2 + cx * f, y: H / 2 - cy * f, s: f, z: cz };
    }
    // vue d'ensemble = vue de départ de la carte : centrée, dézoomée, inclinaison d'origine
    function overview() { fit(true, 0.32); }
    function fit(animate = true, pitch) {
      if (!nodes.length) return;
      let mx = 0, my = 0, mz = 0;
      nodes.forEach((n) => { mx += n.x; my += n.y; mz += n.z; });
      mx /= nodes.length; my /= nodes.length; mz /= nodes.length;
      let R = 0; nodes.forEach((n) => { R = Math.max(R, Math.hypot(n.x - mx, n.y - my, n.z - mz)); });
      const to = { tx: mx, ty: my, tz: mz, dist: Math.max(260, R * 2.3) };
      if (pitch != null) to.pitch = pitch;
      flyTo(to, animate ? 1100 : 0);
    }
    function flyTo(to, ms = 1000) {
      if (!ms) { Object.assign(cam, to); return; }
      fly = { from: { tx: cam.tx, ty: cam.ty, tz: cam.tz, dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch }, to: { ...cam, ...to }, t0: performance.now(), ms };
    }
    function enter(n) { if (n) flyTo({ tx: n.x, ty: n.y, tz: n.z, dist: 260 }, 1100); }

    // ---------------------------------------------------------------- dessin
    let raf = 0, frame = 0, projected = [], light = isLightTheme(), themeId = document.documentElement.dataset.theme, P = themePal(light);
    function draw(now) {
      if (!canvas.isConnected) { stop(); return; }
      raf = requestAnimationFrame(draw);
      frame++;
      if (morph) {                             // passage animé entre disposition normale et galaxies
        const k = Math.min(1, (now - morph.t0) / 1400), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        for (const n of nodes) { const a = morph.from.get(n.id), b = morph.to.get(n.id); n.x = a.x + (b.x - a.x) * e; n.y = a.y + (b.y - a.y) * e; n.z = a.z + (b.z - a.z) * e; }
        if (k >= 1) { morph = null; recenter(); }
      }
      if (frame % 30 === 1 && document.documentElement.dataset.theme !== themeId) {     // changement de thème : nouvelles couleurs
        themeId = document.documentElement.dataset.theme;
        const l = isLightTheme(); P = themePal(l);
        if (l !== light) { light = l; if (cb.onTheme) cb.onTheme(l); }
      }
      const time = (now - st.t0) / 1000;
      if (fly) {
        const k = Math.min(1, (now - fly.t0) / fly.ms), e = ease(k);
        for (const key of ['tx', 'ty', 'tz', 'yaw', 'pitch']) cam[key] = fly.from[key] + (fly.to[key] - fly.from[key]) * e;
        cam.dist = Math.exp(Math.log(fly.from.dist) + (Math.log(fly.to.dist) - Math.log(fly.from.dist)) * e);
        if (k >= 1) fly = null;
      } else if (auto && now - lastInput > 5000) cam.yaw += 0.0012;
      updRot();
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      // fond : nébuleuse sombre
      const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
      bg.addColorStop(0, P.bg[0]); bg.addColorStop(0.55, P.bg[1]); bg.addColorStop(1, P.bg[2]);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

      // grille polaire sous le graphe
      ctx.lineWidth = 1;
      const near = (x, y, z) => { const p = project(x, y, z); return p && p.z > 80 ? p : null; };
      const ring = (r, a) => {
        ctx.beginPath(); let prev = null;
        for (let i = 0; i <= 72; i++) {
          const th = (i / 72) * Math.PI * 2, p = near(gcx + r * Math.cos(th), floor, gcz + r * Math.sin(th));
          if (p && prev && Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) < W) ctx.lineTo(p.x, p.y); else if (p) ctx.moveTo(p.x, p.y);
          prev = p;
        }
        ctx.strokeStyle = 'rgba(' + P.grid + ',' + Math.min(1, a * P.gridK) + ')'; ctx.stroke();
      };
      for (let r = 120; r <= 720; r += 120) ring(r, 0.07);
      const sweep = (time * 140) % 840;      // onde de balayage
      ring(sweep, 0.22 * (1 - sweep / 840));
      for (let i = 0; i < 12; i++) {
        const th = (i / 12) * Math.PI * 2, a = near(gcx, floor, gcz), b = near(gcx + 720 * Math.cos(th), floor, gcz + 720 * Math.sin(th));
        if (a && b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 2 * W) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = 'rgba(' + P.grid + ',' + 0.05 * P.gridK + ')'; ctx.stroke(); }
      }

      // projection des nœuds
      projected = [];
      for (const n of nodes) {
        n.vis = timeT == null || (n.born || 0) <= timeT;
        if (n.vis && !n.wasVis) n.appear = now;
        n.wasVis = n.vis;
        const p = n.vis ? project(n.x, n.y, n.z) : null; n.p = p; if (p) projected.push(n);
      }
      projected.sort((a, b) => b.p.z - a.p.z);
      const fog = (z) => clamp(1.25 - z / (cam.dist * 2.2), 0.12, 1);
      const keep = st.keep;

      // liens
      ctx.globalCompositeOperation = P.blend;
      const arrivals = [];
      for (const e of E) {
        const t0 = (time * e.sp + e.off) % 1;
        if (prevT[e.i] >= 0 && t0 < prevT[e.i]) arrivals.push(e.B);
        prevT[e.i] = t0;
        const a = e.A.p, b = e.B.p; if (!a || !b) continue;
        const hl = keep && (keep.has(e.a) && keep.has(e.b)) && (e.a === (st.hover || st.sel) || e.b === (st.hover || st.sel));
        let al = fog((a.z + b.z) / 2) * (e.type === 'link' ? 0.32 : 0.2);
        if (keep && !hl) al *= 0.12;
        al = Math.min(1, al * P.lineK);
        if (hl) al = 0.9;
        // onde : le lien s'illumine quand l'onde passe d'un niveau au suivant
        let waveLit = false;
        if (st.wave) {
          const la = st.wave.levels.get(e.a), lb = st.wave.levels.get(e.b);
          if (la != null && lb != null && Math.abs(la - lb) === 1) { const dt = now - st.wave.t0 - Math.max(la, lb) * 260; if (dt > -260 && dt < 500) { waveLit = true; al = Math.max(al, 0.9 * (1 - Math.max(0, dt) / 500)); } }
        }
        ctx.strokeStyle = waveLit ? rgbaOf(st.wave.col, al) : 'rgba(' + (e.type === 'link' ? P.link : P.ref) + ',' + al + ')';
        ctx.lineWidth = hl || waveLit ? 1.6 : 1;
        if (e.type === 'ref') ctx.setLineDash([4, 5]); else ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        // particule qui circule le long du lien
        if (!keep || hl) {
          const live = OPT.live && (e.A.running || e.B.running);
          const count = hl || live ? 3 : 1, speed = live ? 2.4 : 1;
          const g = glow(live ? '#ff6b81' : e.type === 'link' ? P.linkHex : P.refHex);
          for (let k = 0; k < count; k++) {
            const base = (time * e.sp * speed + e.off + k / count) % 1;
            const sz0 = clamp((a.s + (b.s - a.s) * base) * 9, 1.2, 5) * (hl || live ? 1.4 : 1);
            const a0 = hl ? 0.95 : (live ? 0.85 : 0.55) * fog((a.z + b.z) / 2);
            // traînée de comète : quelques échos derrière la particule
            const trail = OPT.trails ? 5 : 0;
            for (let j = trail; j >= 0; j--) {
              const tt = base - j * 0.016;
              if (tt < 0) continue;
              const x = a.x + (b.x - a.x) * tt, y = a.y + (b.y - a.y) * tt, sz = sz0 * (1 - j * 0.13);
              ctx.globalAlpha = a0 * (1 - j / (trail + 1)) * (j ? 0.6 : 1);
              ctx.drawImage(g, x - sz, y - sz, sz * 2, sz * 2);
            }
            ctx.globalAlpha = 1;
          }
        }
      }
      ctx.setLineDash([]);

      // nœuds (du plus loin au plus proche)
      for (const n of projected) {
        const p = n.p, r = n.r * Math.min(p.s, 2.4) * 1.35, dim = keep && !keep.has(n.id);
        let a = fog(p.z) * (dim ? 0.15 : 1);
        if (st.found && !st.found.has(n.id)) a *= 0.25;
        const appear = n.appear ? ease(clamp((now - n.appear) / 600, 0, 1)) : 1;
        const heart = OPT.live && n.running ? 1 + 0.38 * Math.pow(Math.abs(Math.sin(time * 3.1)), 3) : 1;
        const pulse = (1 + 0.08 * Math.sin(time * 2 + n.ph)) * heart * appear;
        const blur = OPT.dof ? clamp(Math.abs(p.z - cam.dist) / (cam.dist * 0.85), 0, 1) : 0;
        const gr = Math.max(4, r * 4.2 * pulse * (1 + blur * 0.9));
        ctx.globalCompositeOperation = P.blend;
        // échéances : halo rouge (en retard) ou orange (aujourd'hui) qui palpite
        if (OPT.due && n.dueState) {
          const k = 0.5 + 0.5 * Math.sin(time * (n.dueState === 'over' ? 5 : 3) + n.ph);
          ctx.globalAlpha = a * (0.35 + 0.45 * k) * (light ? 0.7 : 1);
          const R2 = gr * (1.5 + 0.4 * k);
          ctx.drawImage(glow(n.dueState === 'over' ? '#ff3b3b' : '#ff9f40'), p.x - R2, p.y - R2, R2 * 2, R2 * 2);
        }
        ctx.globalAlpha = a * (n.kind === 'file' ? 0.45 : 1) * P.glowK * (1 - blur * 0.3);
        ctx.drawImage(glow(n.col), p.x - gr, p.y - gr, gr * 2, gr * 2);
        if (OPT.live && n.running) { ctx.globalAlpha = a * 0.6 * (heart - 1) * 2.4; ctx.drawImage(glow('#ff6b81'), p.x - gr * 1.4, p.y - gr * 1.4, gr * 2.8, gr * 2.8); }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = a * (1 - blur * 0.8) * appear;
        // cœur : blanc sur fond sombre, couleur foncée de l'élément sur fond clair
        ctx.fillStyle = light ? (n.kind === 'archive' ? '#5d6675' : n.dark) : (n.kind === 'archive' ? '#8b93a3' : '#ffffff');
        const core = Math.max(1.4, r * 0.55);
        ctx.beginPath();
        if (n.kind === 'note') ctx.rect(p.x - core, p.y - core, core * 2, core * 2);
        else if (n.kind === 'article') { ctx.moveTo(p.x, p.y - core * 1.35); ctx.lineTo(p.x + core * 1.35, p.y); ctx.lineTo(p.x, p.y + core * 1.35); ctx.lineTo(p.x - core * 1.35, p.y); ctx.closePath(); }
        else ctx.arc(p.x, p.y, core, 0, 6.283);
        ctx.fill();
        // dépassement d'estimation : petites étincelles qui tournent autour du point
        if (OPT.over && n.overEst && !blur) {
          ctx.strokeStyle = 'rgba(255,209,102,' + (a * 0.9) + ')'; ctx.lineWidth = 1.2;
          for (let k = 0; k < 4; k++) {
            const ang = time * 1.6 + n.ph + k * Math.PI / 2, r1 = core * 2.2, r2 = core * 2.2 + 4 + 2 * Math.sin(time * 6 + k);
            ctx.beginPath(); ctx.moveTo(p.x + Math.cos(ang) * r1, p.y + Math.sin(ang) * r1); ctx.lineTo(p.x + Math.cos(ang) * r2, p.y + Math.sin(ang) * r2); ctx.stroke();
          }
        }
        if (OPT.live && n.running) { ctx.strokeStyle = 'rgba(255,107,129,' + (a * 0.9) + ')'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(p.x, p.y, core * 2.2 * heart, 0, 6.283); ctx.stroke(); }
        if (n.closed) { ctx.strokeStyle = 'rgba(' + P.closed + ',' + a + ')'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(p.x, p.y, core * 1.9, 0, 6.283); ctx.stroke(); }
        if (st.found && st.found.has(n.id)) { ctx.strokeStyle = 'rgba(' + P.found + ',0.95)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, core * 2.6 + 2 * Math.sin(time * 4), 0, 6.283); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;

      // ondes : propagation de proche en proche depuis l'élément cliqué
      if (st.wave) {
        let alive = false;
        for (const [id, L] of st.wave.levels) {
          const n = byId.get(id), dt = now - st.wave.t0 - L * 260;
          if (dt < 900) alive = true;
          if (!n || !n.p || dt < 0 || dt > 900) continue;
          const w = dt / 900;
          ctx.globalAlpha = (1 - w) * 0.9; ctx.strokeStyle = st.wave.col; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(n.p.x, n.p.y, 5 + w * 34, 0, 6.283); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (!alive) st.wave = null;
      }
      // constellations : les résultats de recherche reliés par un tracé d'étoiles
      if (OPT.constel && st.found && st.found.size > 1) {
        const pts = [...st.found].map((id) => byId.get(id)).filter((n) => n && n.p);
        if (pts.length > 1) {
          const order = [pts.shift()];
          while (pts.length) {
            const last = order[order.length - 1];
            let bi = 0, bd = Infinity;
            pts.forEach((q, i) => { const d = (q.x - last.x) ** 2 + (q.y - last.y) ** 2 + (q.z - last.z) ** 2; if (d < bd) { bd = d; bi = i; } });
            order.push(pts.splice(bi, 1)[0]);
          }
          ctx.save();
          ctx.strokeStyle = 'rgba(' + P.found + ',0.75)'; ctx.lineWidth = 1.2; ctx.setLineDash([2, 6]); ctx.lineDashOffset = -time * 14;
          ctx.beginPath(); order.forEach((n, i) => (i ? ctx.lineTo(n.p.x, n.p.y) : ctx.moveTo(n.p.x, n.p.y))); ctx.stroke();
          ctx.setLineDash([]); ctx.fillStyle = 'rgba(' + P.found + ',0.95)';
          for (const n of order) { const k = 3 + 1.5 * Math.sin(time * 4 + n.ph); ctx.beginPath(); ctx.moveTo(n.p.x, n.p.y - k * 2); ctx.lineTo(n.p.x + k * 0.5, n.p.y - k * 0.5); ctx.lineTo(n.p.x + k * 2, n.p.y); ctx.lineTo(n.p.x + k * 0.5, n.p.y + k * 0.5); ctx.lineTo(n.p.x, n.p.y + k * 2); ctx.lineTo(n.p.x - k * 0.5, n.p.y + k * 0.5); ctx.lineTo(n.p.x - k * 2, n.p.y); ctx.lineTo(n.p.x - k * 0.5, n.p.y - k * 0.5); ctx.closePath(); ctx.fill(); }
          ctx.restore();
        }
      }
      // supernovas : une tâche tout juste clôturée explose en gerbe, puis se calme en vert
      if (st.novas.length) {
        st.novas = st.novas.filter((nv) => now - nv.t0 < 2600);
        for (const nv of st.novas) {
          const n = byId.get(nv.id), dt = now - nv.t0;
          if (!n || !n.p || dt < 0) continue;
          const p = n.p, k = clamp(dt / 1500, 0, 1), e2 = ease(k);
          ctx.globalCompositeOperation = P.blend;
          ctx.globalAlpha = clamp(1 - dt / 700, 0, 1);
          ctx.drawImage(glow('#fff3c4'), p.x - 70, p.y - 70, 140, 140);
          for (const sp of nv.sparks) {
            const d = e2 * sp.d, x = p.x + Math.cos(sp.a) * d, y = p.y + Math.sin(sp.a) * d * 0.85;
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.drawImage(glow(sp.c), x - sp.s, y - sp.s, sp.s * 2, sp.s * 2);
          }
          ctx.globalCompositeOperation = 'source-over';
          const g = clamp((dt - 1100) / 1500, 0, 1);
          if (g > 0) { ctx.globalAlpha = (1 - g) * 0.9; ctx.strokeStyle = 'rgba(' + P.closed + ',1)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 8 + g * 40, 0, 6.283); ctx.stroke(); }
        }
        ctx.globalAlpha = 1;
      }
      // galaxies : nom de chaque amas au-dessus de son centre
      if (OPT.galaxies) {
        const groups = new Map();
        for (const n of nodes) {
          if (!n.vis) continue;
          const g = groups.get(n.group) || { x: 0, y: 0, z: 0, c: 0, label: n.groupLabel, col: n.groupColor, top: Infinity };
          g.x += n.x; g.y += n.y; g.z += n.z; g.c++; g.top = Math.min(g.top, n.y); groups.set(n.group, g);
        }
        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const g of groups.values()) {
          if (g.c < 2) continue;
          let maxY = -Infinity;
          for (const n of nodes) if (n.vis && n.groupLabel === g.label) maxY = Math.max(maxY, n.y);
          const pc = project(g.x / g.c, maxY + 60, g.z / g.c);
          if (!pc) continue;
          ctx.globalCompositeOperation = P.blend; ctx.globalAlpha = light ? 0.18 : 0.22;
          const R3 = clamp(pc.s * 160, 40, 260);
          const gc = project(g.x / g.c, g.y / g.c, g.z / g.c);
          if (gc) ctx.drawImage(glow(hex(g.col || '#7d8fb3')), gc.x - R3, gc.y - R3, R3 * 2, R3 * 2);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 0.85; ctx.font = '700 ' + Math.round(clamp(pc.s * 15, 10, 18)) + 'px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
          ctx.fillStyle = P.labelText; ctx.fillText(String(g.label || '').toUpperCase(), pc.x, pc.y);
        }
        ctx.restore();
      }

      // visite guidée : d'un élément à l'autre en suivant les liens
      if (tour && !fly && now > tour.next) {
        const cur = tour.cur && byId.get(tour.cur);
        const pool = (ids) => ids.map((id) => byId.get(id)).filter((n) => n && n.vis && !tour.seen.has(n.id));
        let cand = cur ? pool([...(nbr.get(cur.id) || [])]) : [];
        if (!cand.length) cand = pool(nodes.map((n) => n.id)).sort((a, b) => b.deg - a.deg).slice(0, 8);
        if (!cand.length) { tour.seen.clear(); cand = nodes.filter((n) => n.vis).sort((a, b) => b.deg - a.deg).slice(0, 5); }
        const nx = cand[Math.floor(Math.random() * Math.min(3, cand.length))];
        if (nx) { tour.cur = nx.id; tour.seen.add(nx.id); cb.onSelect(nx.id); enter(nx); }
        tour.next = now + 4300;
      }

      // cible sélectionnée : anneaux tournants et ondes
      const sel = st.sel && byId.get(st.sel);
      if (sel && sel.p) {
        const p = sel.p, R = Math.max(14, sel.r * Math.min(p.s, 2.4) * 3.2);
        ctx.strokeStyle = 'rgba(' + P.sel + ',0.9)'; ctx.lineWidth = 1.4;
        for (let k = 0; k < 3; k++) {
          const a0 = time * (k % 2 ? -1.4 : 1.1) + k * 2.1;
          ctx.beginPath(); ctx.arc(p.x, p.y, R + k * 6, a0, a0 + 1.3); ctx.stroke();
        }
        const w = (time % 1.6) / 1.6;
        ctx.strokeStyle = 'rgba(' + P.sel + ',' + (0.6 * (1 - w)) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, R + w * 46, 0, 6.283); ctx.stroke();
        // repères de visée
        ctx.strokeStyle = 'rgba(' + P.sel + ',0.55)';
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(p.x + dx * (R + 22), p.y + dy * (R + 22)); ctx.lineTo(p.x + dx * (R + 34), p.y + dy * (R + 34)); ctx.stroke(); }
      }

      // étiquettes : proches, survolées, voisines de la sélection, trouvées
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (const n of projected) {
        const p = n.p, isSel = n.id === st.sel, isHov = n.id === st.hover;
        const show = isSel || isHov || (keep && keep.has(n.id)) || (st.found && st.found.has(n.id)) || (!keep && p.s > 1.25 && n.kind !== 'file') || (!keep && p.s > 2.2);
        if (!show || (keep && !keep.has(n.id) && !isHov)) continue;
        const label = n.label.length > 38 ? n.label.slice(0, 37) + '…' : n.label;
        const x = p.x + 12 + n.r * p.s, y = p.y - 10;
        const a = isSel || isHov ? 1 : fog(p.z) * 0.9;
        if (isSel || isHov) {
          const w = ctx.measureText(label).width + 16;
          ctx.strokeStyle = 'rgba(' + P.sel + ',0.7)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x + n.r * p.s * 0.6, p.y - 2); ctx.lineTo(x - 4, y); ctx.stroke();
          ctx.fillStyle = P.labelBg; ctx.fillRect(x - 4, y - 10, w, 20);
          ctx.strokeRect(x - 4, y - 10, w, 20);
          ctx.fillStyle = P.labelText; ctx.fillText(label, x + 4, y);
          ctx.fillStyle = P.labelSub; ctx.font = '500 9.5px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillText((n.kind === 'file' ? 'FILE' : n.id) + '  ·  x ' + n.x.toFixed(0) + '  y ' + n.y.toFixed(0) + '  z ' + n.z.toFixed(0), x + 4, y + 18);
          ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        } else {
          ctx.globalAlpha = a; ctx.fillStyle = P.label; ctx.fillText(label, x, y); ctx.globalAlpha = 1;
        }
      }

      // flottants : chaque arrivée de particule sur un nœud visible peut faire apparaître son contenu
      if (previewsOn && !drag && now > FL.startAfter) {
        for (const n of arrivals) {
          if (floaters.length >= FL.max) break;
          const p = n.p;
          if (!p || p.x < 20 || p.x > W - 20 || p.y < 20 || p.y > H - 20) continue;
          if (st.keep && !st.keep.has(n.id)) continue;
          if (now - (shownAt.get(n.id) || -1e9) < FL.cooldown) continue;
          if (floaters.some((f) => f.node.p && Math.abs(f.node.p.y - p.y) < 26 && Math.abs(f.node.p.x - p.x) < 150)) continue;
          if (!n.pv && cb.preview) n.pv = cb.preview(n) || { title: n.label };
          shownAt.set(n.id, now);
          floaters.push({ node: n, t0: now, life: 1300 + Math.random() * 1100 });
        }
      }
      if (floaters.length) drawFloaters(now, P);

      if (cb.onHud && frame % 6 === 0) cb.onHud({ timeT, zoom: 900 / cam.dist, yaw: ((cam.yaw * 180 / Math.PI) % 360 + 360) % 360, pitch: cam.pitch * 180 / Math.PI, n: nodes.length, e: E.length, target: [cam.tx, cam.ty, cam.tz] });
    }
    // ---------------------------------------------------------------- flottants (aperçus sans cadre)
    const F_T = '600 12px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
    const F_S = '400 10.5px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
    const F_M = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    function drawFloaters(now, P) {
      floaters = floaters.filter((f) => now - f.t0 < f.life && f.node.p);
      ctx.save();
      ctx.textBaseline = 'middle';
      for (const f of floaters) {
        const n = f.node, p = n.p, age = now - f.t0, k = age / f.life;
        const a = Math.min(1, age / 140) * (k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1);
        const rise = 6 + k * 14;                                   // léger glissement vers le haut
        const left = p.x > W - 230;
        const x = p.x + (left ? -12 : 12), y = p.y - rise;
        ctx.textAlign = left ? 'right' : 'left';
        // étincelle au point d'arrivée
        if (age < 420) {
          const w = age / 420;
          ctx.globalAlpha = (1 - w) * 0.9; ctx.strokeStyle = n.col; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(p.x, p.y, 4 + w * 18, 0, 6.283); ctx.stroke();
        }
        // petit trait qui relie le texte au point
        ctx.globalAlpha = a * 0.55; ctx.strokeStyle = n.col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x + (left ? -3 : 3), p.y - 3); ctx.lineTo(x + (left ? 4 : -4), y + 4); ctx.stroke();
        // textes avec un halo doux (couleur de l'élément sur fond sombre, clair sur fond clair)
        ctx.shadowColor = light ? 'rgba(255,255,255,0.95)' : n.col; ctx.shadowBlur = light ? 6 : 10;
        const d = n.pv || { title: n.label };
        ctx.globalAlpha = a * 0.85; ctx.font = F_M; ctx.fillStyle = P.labelSub;
        ctx.fillText(cut((d.kind ? d.kind + (d.id ? ' · ' + d.id : '') : ''), 40).toUpperCase(), x, y - 13);
        ctx.globalAlpha = a; ctx.font = F_T; ctx.fillStyle = P.labelText;
        ctx.fillText(cut(d.title, 38), x, y);
        if (d.text) { ctx.globalAlpha = a * 0.7; ctx.font = F_S; ctx.fillStyle = P.label; ctx.fillText(cut(d.text, 52), x, y + 14); }
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }

    raf = requestAnimationFrame(draw);
    function stop() { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('keydown', onKey); }

    // ---------------------------------------------------------------- interactions
    const pick = (mx, my) => {
      let best = null, bd = 1e9;
      for (let i = projected.length - 1; i >= 0; i--) {      // les plus proches d'abord
        const n = projected[i], p = n.p, r = Math.max(7, n.r * p.s * 1.2) + 3, d = Math.hypot(mx - p.x, my - p.y);
        if (d < r && d < bd) { best = n; bd = d; }
      }
      return best;
    };
    const touch = () => { lastInput = performance.now(); fly = null; if (tour) { tour = null; if (cb.onTourEnd) cb.onTourEnd(); } };
    let drag = null;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId); canvas.focus();
      drag = { x: e.clientX, y: e.clientY, moved: false, pan: e.shiftKey || e.button === 2 || e.button === 1 };
    });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      if (!drag) {
        const n = pick(mx, my), id = n ? n.id : null;
        if (id !== st.hover) { st.hover = id; refreshKeep(); canvas.style.cursor = id ? 'pointer' : 'grab'; }
        return;
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      if (!drag.moved) return;
      touch();
      canvas.style.cursor = 'grabbing';
      if (drag.pan) {
        // déplacement de la cible dans le plan de l'écran (axes droite / haut de la caméra)
        const k = cam.dist / fov();
        const rx = [rot.cy, 0, -rot.sy], ry = [-rot.sy * rot.sp, rot.cp, -rot.cy * rot.sp];
        cam.tx += (-dx * rx[0] + dy * ry[0]) * k;
        cam.ty += (-dx * rx[1] + dy * ry[1]) * k;
        cam.tz += (-dx * rx[2] + dy * ry[2]) * k;
      } else {
        cam.yaw += dx * 0.006;
        cam.pitch = clamp(cam.pitch + dy * 0.005, -1.35, 1.35);
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = drag; drag = null; canvas.style.cursor = st.hover ? 'pointer' : 'grab';
      if (!d || d.moved) return;
      const r = canvas.getBoundingClientRect(), n = pick(e.clientX - r.left, e.clientY - r.top);
      touch();
      if (n) { cb.onSelect(n.id); enter(n); if (OPT.waves) startWave(n); } else cb.onSelect(null);
    });
    canvas.addEventListener('dblclick', (e) => {
      const r = canvas.getBoundingClientRect(), n = pick(e.clientX - r.left, e.clientY - r.top);
      if (n) cb.onOpen(n);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault(); touch();
      const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const factor = Math.exp(e.deltaY * 0.0014);
      const nd = clamp(cam.dist * factor, 60, 4000);
      // zoom vers le pointeur : la cible glisse vers le point visé
      if (factor < 1) {
        const k = cam.dist / fov(), ox = (mx - W / 2) * k, oy = -(my - H / 2) * k;
        const rx = [rot.cy, 0, -rot.sy], ry = [-rot.sy * rot.sp, rot.cp, -rot.cy * rot.sp];
        const s = 1 - nd / cam.dist;
        cam.tx += (ox * rx[0] + oy * ry[0]) * s; cam.ty += (ox * rx[1] + oy * ry[1]) * s; cam.tz += (ox * rx[2] + oy * ry[2]) * s;
      }
      cam.dist = nd;
    }, { passive: false });
    function onKey(e) {
      if (!canvas.isConnected) return;
      if (!canvas.matches(':hover') && document.activeElement !== canvas) return;
      const k = e.key;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', '=', 'f', 'F'].includes(k)) { e.preventDefault(); touch(); }
      if (k === 'ArrowLeft') cam.yaw -= 0.08;
      if (k === 'ArrowRight') cam.yaw += 0.08;
      if (k === 'ArrowUp') cam.pitch = clamp(cam.pitch - 0.06, -1.35, 1.35);
      if (k === 'ArrowDown') cam.pitch = clamp(cam.pitch + 0.06, -1.35, 1.35);
      if (k === '+' || k === '=') cam.dist = clamp(cam.dist * 0.85, 60, 4000);
      if (k === '-') cam.dist = clamp(cam.dist * 1.18, 60, 4000);
      if (k === 'f' || k === 'F') fit();
    }
    window.addEventListener('keydown', onKey);

    function refreshKeep() {
      const id = st.hover || st.sel;
      st.keep = id ? new Set([id, ...(nbr.get(id) || [])]) : null;
    }
    fit(false);
    cam.dist *= 1.6;                 // arrivée : léger travelling avant
    fit(true);

    return {
      select(id) { st.sel = id && byId.has(id) ? id : null; refreshKeep(); },
      center(id) { const n = byId.get(id); if (n) { touch(); enter(n); } },
      search(q) {
        if (!q) { st.found = null; return null; }
        const norm = TD.analytics.norm, hits = nodes.filter((n) => norm(n.label + ' ' + n.id).includes(q));
        st.found = new Set(hits.map((n) => n.id));
        return hits[0] || null;
      },
      fit: () => { touch(); fit(); },
      overview,
      setAuto(v) { auto = v; lastInput = -1e9; },   // démarre tout de suite
      setPreviews(v) { previewsOn = v; if (!v) floaters = []; },
      clearPreviews() { floaters = []; st.wave = null; },
      setOpt(k, v) { if (k === 'galaxies' && OPT.galaxies !== !!v) { OPT.galaxies = !!v; setGalaxies(!!v); return; } OPT[k] = v; if (k === 'waves' && !v) st.wave = null; if (k === 'nova' && !v) st.novas = []; },
      setTime(T) { timeT = T; },
      timeRange() { const b = nodes.map((n) => n.born || 0).filter(Boolean); return b.length ? [Math.min(...b), Date.now()] : null; },
      setTour(on) {
        if (on) { tour = { seen: new Set(), next: 0, cur: st.sel }; auto = true; } else { if (tour && cb.onTourEnd) cb.onTourEnd(); tour = null; }
      },
      novaAt(id) { const n = byId.get(id); if (n) setTimeout(() => enter(n), 1200); },
      relayout() {                     // nouvelle disposition, animée, sans recharger la vue
        SEED = '~' + Math.random().toString(36).slice(2, 8);
        const st = OPT.galaxies ? POSG : POS;
        nodes.forEach((n) => st.delete(n.id));
        rearrange(OPT.galaxies);
      },
      destroy: stop,
    };
  }

  TD.map3d = { mount, isLightTheme, forget: () => POS.clear() };
})();
