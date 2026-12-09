/* ==========================================================================
   Harmos — chrono intelligent et Pomodoro
   - absence : si l'ordinateur reste inactif (ou en veille) pendant que le chrono
     tourne, on propose au retour de retirer ce temps ;
   - rappel : aucun chrono ne tourne alors qu'on travaille depuis un moment ;
   - Pomodoro (à activer dans Paramètres › Chrono) : cycles travail / pause,
     avec son, notification et mise en pause automatique du chrono.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const { S, t, esc, I, api, toast, fail } = TD;
  const $ = (s, r = document) => r.querySelector(s);
  const cfg = () => S.config || {};
  const running = () => S.tasks.find((x) => x.timerStart);
  const fmtClock = (d) => { try { return new Intl.DateTimeFormat(S.langCode, { hour: '2-digit', minute: '2-digit' }).format(d); } catch { return d.toTimeString().slice(0, 5); } };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('td.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('td.' + k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
  };

  // ------------------------------------------------------------------ son et notifications
  let audio = null;
  function chime(kind) {
    if (!cfg().pomoSound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const notes = kind === 'break' ? [784, 659, 523] : [523, 659, 784];
      notes.forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = f;
        const t0 = audio.currentTime + i * 0.22;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
        o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + 0.55);
      });
    } catch { /* pas de son disponible */ }
  }
  function notify(title, body) {
    if (document.visibilityState === 'visible' && document.hasFocus()) return;
    try { if (window.Notification && Notification.permission === 'granted') new Notification(title, { body, tag: 'harmos' }); } catch { /* ignoré */ }
  }
  function askNotifications() {
    try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignoré */ }
  }

  // ------------------------------------------------------------------ bandeau d'information (non bloquant)
  function nudge(html, buttons, cls = '') {
    const old = $('#nudge'); if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'nudge'; el.className = 'nudge' + (cls ? ' n-' + cls : '');
    el.innerHTML = '<div class="nudge-txt">' + html + '</div><div class="nudge-acts">' +
      buttons.map((b, i) => '<button class="btn sm' + (b.primary ? ' primary' : b.ghost ? ' ghost' : '') + '" data-n="' + i + '">' + (b.icon ? I(b.icon) : '') + esc(b.label) + '</button>').join('') + '</div>';
    document.body.append(el);
    el.onclick = async (e) => {
      const b = e.target.closest('[data-n]'); if (!b) return;
      const fn = buttons[+b.dataset.n].action;
      el.remove();
      if (fn) await fn();
    };
    return el;
  }
  const closeNudge = (cls) => { const n = $('#nudge'); if (n && (!cls || n.classList.contains('n-' + cls))) n.remove(); };

  async function timerCall(id, body) {
    const task = await api('POST', '/api/tasks/' + id + '/timer', body);
    TD.upsertTask(task);
    TD.render();
    return task;
  }

  // ------------------------------------------------------------------ absences
  let lastTick = Date.now();
  let away = null;          // { from: ms, taskId }
  let asking = false;
  let lastActive = Date.now();       // dernière activité connue (système ou page)
  let idleSupported = null;
  ['mousemove', 'keydown', 'mousedown', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));

  async function proposeRemoval(task, from, to) {
    if (asking) return;
    const start = Date.parse(task.timerStart);
    from = Math.max(from, start);
    const minutes = Math.round((to - from) / 60000);
    if (minutes < Math.max(1, (+cfg().idleMinutes || 10) - 1)) return;
    asking = true;
    const label = t('idle.text', { from: fmtClock(new Date(from)), to: fmtClock(new Date(to)), d: TD.fmtSpan(to - from), title: task.title });
    notify(t('idle.title'), label);
    nudge('<b>' + I('clock') + esc(t('idle.title')) + '</b><span>' + esc(label) + '</span>', [
      { label: t('idle.remove'), icon: 'check', primary: true, action: () => split(task, from, false) },
      { label: t('idle.removeStop'), action: () => split(task, from, true) },
      { label: t('idle.keep'), ghost: true },
    ], 'idle');
    asking = false;
  }
  async function split(task, from, stop) {
    try {
      const cur = S.tasks.find((x) => x.id === task.id);
      if (!cur || !cur.timerStart) return;
      await timerCall(task.id, { action: 'split', at: new Date(from).toISOString(), stop });
      toast(t('idle.removed', { d: TD.fmtSpan(Date.now() - from) }));
    } catch (e) { fail(e); }
  }

  async function checkIdle() {
    const now = Date.now(), gap = now - lastTick;
    lastTick = now;
    const task = running();
    if (!task || !S.config.setupDone) { away = null; return; }
    if (!cfg().idleDetect) return;
    // veille de l'ordinateur ou onglet gelé : le minuteur n'a pas tourné pendant un long moment
    if (gap > 3 * 60000 && gap >= (+cfg().idleMinutes || 10) * 60000) { proposeRemoval(task, now - gap, now); return; }
    let idle = null;
    try { const r = await api('GET', '/api/idle'); idleSupported = r.supported; idle = r.idle; } catch { return; }
    if (idle == null) return;
    const limit = (+cfg().idleMinutes || 10) * 60;
    if (idle >= limit && !away) away = { from: now - idle * 1000, taskId: task.id };
    else if (away && idle < 60) {
      const a = away; away = null;
      if (a.taskId === task.id) proposeRemoval(task, a.from, now - idle * 1000);
    }
    if (idle < 60) lastActive = Math.max(lastActive, now - idle * 1000);
  }

  // ------------------------------------------------------------------ rappel « aucun chrono »
  let lastRunning = Date.now(), lastReminder = 0;
  function lastWorkedTask() {
    let best = null, at = 0;
    for (const x of S.tasks) {
      if (x.closedAt) continue;
      const s = (x.sessions || [])[x.sessions ? x.sessions.length - 1 : 0];
      const e = s ? Date.parse(s.end) : 0;
      if (e > at) { at = e; best = x; }
    }
    return best;
  }
  function checkReminder() {
    const now = Date.now();
    if (running()) { lastRunning = now; closeNudge('remind'); return; }
    if (!cfg().timerReminder || !S.config.setupDone || TD.isEditing() || !TD.isWorkDay(new Date())) return;
    const every = (+cfg().reminderMinutes || 20) * 60000;
    const active = now - lastActive < 2 * 60000;
    if (!active || now - lastRunning < every || now - lastReminder < every) return;
    lastReminder = now;
    const last = lastWorkedTask();
    const msg = t('remind.text', { n: Math.round((now - lastRunning) / 60000) });
    notify(t('remind.title'), msg);
    nudge('<b>' + I('clock') + esc(t('remind.title')) + '</b><span>' + esc(msg) + '</span>', [
      ...(last ? [{ label: t('remind.resume', { title: last.title.length > 34 ? last.title.slice(0, 33) + '…' : last.title }), icon: 'play', primary: true, action: () => timerCall(last.id, { action: 'start' }).catch(fail) }] : []),
      { label: t('remind.later'), ghost: true },
    ], 'remind');
  }

  // ------------------------------------------------------------------ Pomodoro
  // état : { phase: 'work' | 'short' | 'long' | null, endsAt, count, taskId }
  let P = store.get('pomo', { phase: null, endsAt: 0, count: 0, taskId: null });
  const saveP = () => store.set('pomo', P);
  let prevRunningId = null;
  const mins = (k, d) => (+cfg()[k] || d) * 60000;

  function startWork(taskId) {
    P = { phase: 'work', endsAt: Date.now() + mins('pomoWork', 25), count: P.phase ? P.count : 0, taskId };
    saveP(); closeNudge('pomo');
  }
  async function endPhase() {
    if (P.phase === 'work') {
      P.count++;
      const long = P.count % (+cfg().pomoEvery || 4) === 0;
      const dur = long ? mins('pomoLong', 15) : mins('pomoShort', 5);
      P = { ...P, phase: long ? 'long' : 'short', endsAt: Date.now() + dur };
      saveP();
      chime('break');
      const task = S.tasks.find((x) => x.id === P.taskId);
      const msg = t(long ? 'pomo.longBreak' : 'pomo.shortBreak', { n: Math.round(dur / 60000) });
      notify(t('pomo.breakTitle'), msg);
      if (cfg().pomoAutoPause && task && task.timerStart) { try { await timerCall(task.id, { action: 'stop' }); } catch (e) { fail(e); } }
      nudge('<b>' + I('pause') + esc(t('pomo.breakTitle')) + '</b><span>' + esc(msg) + '</span>', [
        { label: t('pomo.skipBreak'), icon: 'play', action: () => resume() },
        { label: t('pomo.ok'), ghost: true },
      ], 'pomo');
    } else if (P.phase) {
      chime('work');
      const task = S.tasks.find((x) => x.id === P.taskId);
      notify(t('pomo.workTitle'), task ? t('pomo.resumeTask', { title: task.title }) : t('pomo.workText'));
      P = { ...P, phase: 'ready', endsAt: 0 };
      saveP();
      nudge('<b>' + I('play') + esc(t('pomo.workTitle')) + '</b><span>' + esc(task ? t('pomo.resumeTask', { title: task.title }) : t('pomo.workText')) + '</span>', [
        ...(task && !task.closedAt ? [{ label: t('pomo.resume'), icon: 'play', primary: true, action: () => resume() }] : []),
        { label: t('pomo.stopCycle'), ghost: true, action: () => resetP() },
      ], 'pomo');
    }
  }
  async function resume() {
    const task = S.tasks.find((x) => x.id === P.taskId);
    if (task && !task.timerStart && !task.closedAt) { try { await timerCall(task.id, { action: 'start' }); } catch (e) { fail(e); } }
    startWork(P.taskId);
  }
  function resetP() { P = { phase: null, endsAt: 0, count: 0, taskId: null }; saveP(); closeNudge('pomo'); }

  function tickPomodoro() {
    const widget = $('#pomo');
    const run = running();
    const runId = run ? run.id : null;
    if (!cfg().pomodoro) { if (widget) widget.remove(); if (P.phase) resetP(); prevRunningId = runId; return; }
    // départ ou changement de tâche → nouvelle période de travail
    if (runId && runId !== prevRunningId && (P.phase !== 'work' || P.taskId !== runId)) startWork(runId);
    // chrono arrêté à la main pendant le travail → cycle interrompu
    if (!runId && prevRunningId && P.phase === 'work') resetP();
    prevRunningId = runId;
    if (P.phase && P.phase !== 'ready' && Date.now() >= P.endsAt) endPhase();
    renderWidget();
  }
  function renderWidget() {
    let w = $('#pomo');
    const bar = $('.topbar');
    if (!bar) return;
    if (!P.phase) { if (w) w.remove(); return; }
    if (!w) {
      w = document.createElement('button');
      w.id = 'pomo'; w.className = 'pomo';
      const anchor = $('#btn-testdata') || $('#btn-settings');
      bar.insertBefore(w, anchor);
      w.onclick = () => pomoMenu();
    }
    const total = P.phase === 'work' ? mins('pomoWork', 25) : P.phase === 'long' ? mins('pomoLong', 15) : mins('pomoShort', 5);
    const left = Math.max(0, P.endsAt - Date.now());
    const frac = P.phase === 'ready' ? 1 : 1 - left / total;
    const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
    const C = 2 * Math.PI * 9;
    w.dataset.phase = P.phase;
    w.title = t('pomo.' + P.phase) + ' · ' + t('pomo.count', { n: P.count });
    w.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" class="bg"/><circle cx="12" cy="12" r="9" class="fg" stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="' + (C * (1 - frac)).toFixed(2) + '"/></svg>' +
      '<span>' + (P.phase === 'ready' ? esc(t('pomo.readyShort')) : mm + ':' + String(ss).padStart(2, '0')) + '</span>';
  }
  function pomoMenu() {
    const m = TD.modal('<h3>' + esc(t('pomo.title')) + '</h3><p>' + esc(t('pomo.' + P.phase)) + ' · ' + esc(t('pomo.count', { n: P.count })) + '</p>' +
      '<div class="actions">' +
        '<button class="btn danger" data-a="reset">' + esc(t('pomo.stopCycle')) + '</button>' +
        (P.phase !== 'ready' ? '<button class="btn" data-a="skip">' + esc(t('pomo.skip')) + '</button>' : '') +
        '<button class="btn primary" data-a="close">' + esc(t('viewer.close')) + '</button></div>');
    m.dlg.onclick = (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      m.close();
      if (a.dataset.a === 'reset') resetP();
      if (a.dataset.a === 'skip') { P.endsAt = Date.now(); saveP(); tickPomodoro(); }
    };
  }

  TD.nudge = nudge;
  TD.smartTimer = { checkIdle, proposeRemoval, state: () => P, skip: () => { P.endsAt = Date.now(); saveP(); tickPomodoro(); } };

  // ------------------------------------------------------------------ boucles
  setInterval(() => { try { tickPomodoro(); } catch (e) { console.error(e); } }, 1000);
  setInterval(() => { checkIdle().catch(() => {}); try { checkReminder(); } catch (e) { console.error(e); } }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkIdle().catch(() => {}); });

  // ------------------------------------------------------------------ paramètres › Chrono
  TD.settingsPanels = TD.settingsPanels || {};
  TD.settingsPanels.timer = async (sp) => {
    const c = cfg();
    const sw = (id, on, title, hint) => '<label class="toggle"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="sw-track"><i></i></span><span><b>' + esc(title) + '</b><br><span class="hint">' + esc(hint) + '</span></span></label>';
    const num = (id, val, label, unit) => '<label class="field num-field"><span class="label">' + esc(label) + '</span><span class="num-wrap"><input class="input" type="number" id="' + id + '" value="' + esc(val) + '"><span class="hint">' + esc(unit) + '</span></span></label>';
    sp.innerHTML =
      '<h2>' + esc(t('settings.timer')) + '</h2><span class="hint">' + esc(t('timer.hint')) + '</span>' +
      '<div class="card-box set-stack">' +
        '<h3>' + I('clock') + esc(t('timer.smart')) + '</h3>' +
        sw('st-idle', c.idleDetect, t('timer.idle'), t('timer.idleHint')) +
        '<div class="num-row">' + num('st-idlemin', c.idleMinutes, t('timer.idleMinutes'), t('timer.min')) + '</div>' +
        '<p class="hint" id="st-support"></p>' +
        sw('st-remind', c.timerReminder, t('timer.reminder'), t('timer.reminderHint')) +
        '<div class="num-row">' + num('st-remmin', c.reminderMinutes, t('timer.reminderMinutes'), t('timer.min')) + '</div>' +
      '</div>' +
      '<div class="card-box set-stack">' +
        '<h3>' + I('flame') + esc(t('pomo.title')) + '</h3>' +
        sw('st-pomo', c.pomodoro, t('timer.pomodoro'), t('timer.pomodoroHint')) +
        '<div class="num-row">' + num('st-work', c.pomoWork, t('timer.work'), t('timer.min')) + num('st-short', c.pomoShort, t('timer.short'), t('timer.min')) +
          num('st-long', c.pomoLong, t('timer.long'), t('timer.min')) + num('st-every', c.pomoEvery, t('timer.every'), t('timer.cycles')) + '</div>' +
        sw('st-autopause', c.pomoAutoPause, t('timer.autoPause'), t('timer.autoPauseHint')) +
        sw('st-sound', c.pomoSound, t('timer.sound'), t('timer.soundHint')) +
        '<div><button class="btn sm" id="st-test">' + I('play') + esc(t('timer.testSound')) + '</button></div>' +
      '</div>';
    const bind = (id, key, isBool) => {
      const el = $('#' + id, sp);
      let timer = null;
      el.onchange = () => { clearTimeout(timer); timer = setTimeout(apply, isBool ? 0 : 400); };
      const apply = async () => {
        const v = isBool ? el.checked : Math.round(+el.value);
        if (!isBool && !Number.isFinite(v)) return;
        await TD.saveConfig({ [key]: v });
        if (!isBool && document.activeElement !== el) el.value = S.config[key];
        if (isBool && v && (key === 'pomodoro' || key === 'timerReminder' || key === 'idleDetect')) askNotifications();
      };
    };
    bind('st-idle', 'idleDetect', true); bind('st-idlemin', 'idleMinutes');
    bind('st-remind', 'timerReminder', true); bind('st-remmin', 'reminderMinutes');
    bind('st-pomo', 'pomodoro', true); bind('st-work', 'pomoWork'); bind('st-short', 'pomoShort'); bind('st-long', 'pomoLong'); bind('st-every', 'pomoEvery');
    bind('st-autopause', 'pomoAutoPause', true); bind('st-sound', 'pomoSound', true);
    $('#st-test', sp).onclick = () => { const s = S.config.pomoSound; S.config.pomoSound = true; chime('work'); S.config.pomoSound = s; };
    try {
      const r = await api('GET', '/api/idle');
      const el = $('#st-support', sp);
      if (el) { el.textContent = r.supported ? t('timer.supported') : t('timer.unsupported'); el.classList.toggle('warn', !r.supported); }
    } catch { /* ignoré */ }
  };
})();
