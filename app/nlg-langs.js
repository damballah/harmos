/* ==========================================================================
   Harmos — modèles de phrases des résumés, une entrée par langue.
   Règles d'écriture :
   - une phrase dont l'accord dépend d'un nombre existe en deux versions
     complètes (w.* : [singulier, pluriel]) ; on n'assemble jamais de morceaux
     qui pourraient mal s'accorder ;
   - les prépositions contractées (al, alla, zum, ao…) font partie des
     expressions de période (P, R, E), jamais des modèles ;
   - {O} début de phrase, {P}/{R} période précédente, {E} fin de période,
     {D} durée, {T}/{U} tâches, {L} liste, {N}/{M} nombres déjà accordés,
     {X} pourcentage, {S} étape, {B}/{W} libellés.
   Pour ajouter une langue : copier le bloc « en », traduire, et ajouter son
   code dans NLG_LANGS. Une langue absente utilise l'anglais.
   ========================================================================== */
(() => {
  'use strict';
  const TD = window.TD;
  const fmt = (d, o) => TD.analytics.fmt(d, o);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const lastDay = (to) => new Date(to - 1);
  const listWith = (and) => (items, max = 3, more) => {
    if (!items.length) return '';
    if (items.length > max) return items.slice(0, max).join(', ') + ' ' + and + ' ' + more(items.length - max);
    return items.length === 1 ? items[0] : items.slice(0, -1).join(', ') + ' ' + and + ' ' + items[items.length - 1];
  };
  const GRAN = ['day', 'week', 'month', 'quarter', 'year'];
  // Français : « 1 octobre » → « 1er octobre »
  const fr1 = (s) => String(s).replace(/(^|[\s(])1(?=\s+[a-zéû])/g, '$11er');
  // Italien : « 1 dicembre » → « 1º dicembre »
  const it1 = (s) => String(s).replace(/(^|[\s(])1(?=\s+[a-z])/g, '$11º');
  // Allemand : le jour seul doit garder son point (« 23. »)
  const deDay = (s) => (/^\d+$/.test(s) ? s + '.' : s);

  const NLG_LANGS = {
    // ---------------------------------------------------------------- français
    fr: {
      q: (s) => '« ' + s + ' »',
      list: (it, max = 3) => listWith('et')(it, max, (n) => n + (n > 1 ? ' autres' : ' autre')),
      dayUnit: ' j',
      P: { day: 'la veille', week: 'la semaine précédente', month: 'le mois précédent', quarter: 'le trimestre précédent', year: "l'année précédente" },
      R: { day: 'à la veille', week: 'à la semaine précédente', month: 'au mois précédent', quarter: 'au trimestre précédent', year: "à l'année précédente" },
      E: { day: 'la fin de la journée', week: 'dimanche', month: 'la fin du mois', quarter: 'la fin du trimestre', year: "la fin de l'année" },
      period(g, from, to) {
        const L = lastDay(to), de = (s) => (/^[aeiouyéèh]/i.test(s) ? "d'" : 'de ') + s;
        if (g === 'day') { const d = fr1(fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })); return { title: 'Résumé du ' + d, open: 'Le ' + d }; }
        if (g === 'week') {
          const o = from.getFullYear() !== L.getFullYear() ? { day: 'numeric', month: 'long', year: 'numeric' } : from.getMonth() !== L.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' };
          const r = 'du ' + fr1(fmt(from, o)).replace(/^1$/, '1er') + ' au ' + fr1(fmt(L, { day: 'numeric', month: 'long', year: 'numeric' }));
          return { title: 'Résumé de la semaine ' + r, open: 'Sur la semaine ' + r };
        }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Résumé ' + de(m), open: 'En ' + m }; }
        if (g === 'quarter') { const k = Math.floor(from.getMonth() / 3) + 1, q = (k === 1 ? '1er' : k + 'e') + ' trimestre ' + from.getFullYear(); return { title: 'Résumé du ' + q, open: 'Au ' + q }; }
        return { title: "Résumé de l'année " + from.getFullYear(), open: 'En ' + from.getFullYear() };
      },
      h: { overview: "Vue d'ensemble", progress: 'Avancement', time: 'Temps passé', attention: "Points d'attention", docs: 'Documentation', end: 'En résumé' },
      kpi: { time: 'Temps saisi', created: 'Créées', completed: 'Terminées', moves: "Changements d'étape", wip: 'En cours' },
      bucket: { week: 'La journée la plus chargée', month: 'La journée la plus chargée', quarter: 'La semaine la plus active', year: 'Le mois le plus actif' },
      s: {
        nothing: ['{O}, aucune activité n’a été enregistrée.', '{O}, rien n’a bougé : aucun temps saisi, aucune tâche créée ni terminée.'],
        time: ['{O}, le temps de travail saisi s’élève à {D}, réparti sur {T}.', '{O}, vous avez consacré {D} à {T}.', '{O}, le chrono a tourné pendant {D} au total, sur {T}.'],
        noTime: ['{O}, aucun temps n’a été saisi au chrono.'],
        restart: ['C’est une reprise d’activité : aucun temps n’avait été saisi {P}.'],
        stable: ['C’est un volume comparable à celui de {P}.', 'Le rythme est stable par rapport {R}.'],
        up: ['C’est {X} % de plus que {P}.', 'L’activité progresse de {X} % par rapport {R}.'],
        down: ['C’est {X} % de moins que {P}.', 'L’activité recule de {X} % par rapport {R}.'],
        bothCount: ['{C} et {F}.'],
        onlyCreated: ['{C}, mais aucune n’a été terminée.'],
        onlyDone: ['Aucune nouvelle tâche n’a été créée, mais {F}.'],
        noCount: ['Aucune tâche n’a été créée ni terminée : le travail a porté sur l’existant.'],
        current: ['La période n’est pas terminée : ces chiffres évolueront d’ici {E}.'],
        doneList: ['Tâches terminées : {L}.', 'Ont été menées à terme : {L}.'],
        cycle: ['Il a fallu en moyenne {D} entre leur création et leur livraison.'],
        moves: ['{N} : {L}.'],
        back1: ['La tâche {T} est revenue de l’étape {A} à l’étape {B} : un point a dû être repris.'],
        backN: ['{N} tâches sont revenues à une étape précédente, notamment {T}.'],
        createdList: ['Nouvelles tâches : {L}.'],
        top1: ['La tâche la plus prenante a été {T} ({D}).'],
        top2: ['La tâche la plus prenante a été {T} ({D}), suivie de {U} ({E}).', 'En tête du temps passé : {T} ({D}), puis {U} ({E}).'],
        share: ['{T} concentre à elle seule {X} % du temps.'],
        busiest: ['{B} : {W}, avec {D}.'],
        activeDays: ['Du temps a été saisi {N} sur {M}.'],
        theme: ['Le thème dominant est {T}, avec {D} ({X} % du temps).'],
        stuck1: ['La tâche {L} n’avance plus depuis un moment.'],
        stuck: ['Plusieurs tâches stagnent : {L}.', 'À surveiller, sans changement d’étape depuis au moins deux semaines : {L}.'],
        stuckItem: '{T} ({S}, {D} j)',
        hard1: ['{N} encore en cours : {T}.'],
        hard: ['{N} encore en cours, dont {T}.'],
        wip: ['À la fin de la période, {N} en cours. Répartition : {L}.'],
        broken: ['{N}.'],
        calm: ['Rien de particulier à signaler.'],
        notes1: ['{N} : {L}.'], notes: ['{N}, dont {L}.'],
        articles1: ['{N} : {L}.'], articles: ['{N}, dont {L}.'],
        noDocs: ['Aucune note ni aucun article n’a été modifié.'],
        endGood: ['Bonne dynamique : du temps investi et des livraisons au rendez-vous.'],
        endLess: ['Moins de temps saisi, mais des tâches menées à terme.'],
        endWork: ['Du travail de fond, sans livraison sur la période.'],
        endNone: ['Une période calme, à mettre à profit pour planifier la suite.'],
        prioStuck: ['Priorité suggérée : débloquer {T}, à l’étape {S} depuis {D} jours.'],
        prioWip: ['Priorité suggérée : faire avancer {T}, la tâche en cours la plus difficile.'],
      },
      w: {
        tasks: ['{n} tâche', '{n} tâches'],
        created: ['{n} nouvelle tâche a été créée', '{n} nouvelles tâches ont été créées'],
        done: ['{n} a été terminée', '{n} ont été terminées'],
        doneAlone: ['{n} tâche a été terminée', '{n} tâches ont été terminées'],
        movesS: ['{n} changement d’étape a été enregistré', '{n} changements d’étape ont été enregistrés'],
        movesTo: ['{n} passage à l’étape {S}', '{n} passages à l’étape {S}'],
        hard: ['{n} tâche difficile (4 ou 5 étoiles) est', '{n} tâches difficiles (4 ou 5 étoiles) sont'],
        wip: ['{n} tâche reste', '{n} tâches restent'],
        days: ['{n} jour', '{n} jours'],
        brokenS: ['Attention : {n} lien vers un fichier est corrompu', 'Attention : {n} liens vers des fichiers sont corrompus'],
        notesS: ['{n} note a été rédigée ou modifiée', '{n} notes ont été rédigées ou modifiées'],
        articlesS: ['côté MyKBase, {n} article a été créé ou mis à jour', 'côté MyKBase, {n} articles ont été créés ou mis à jour'],
      },
      hl: { logged: '{D} de travail sur {T}', delta: ' ({S}{X} % par rapport à la période précédente)', incl1: '{F} : {T}.', incl: '{F}, dont {T}.', most: 'Tâche la plus prenante : {T} ({D}).', theme: 'Thème dominant : {T}.', watch: 'À surveiller : {T}, sans changement d’étape depuis {N} jours.' },
    },

    // ---------------------------------------------------------------- English
    en: {
      q: (s) => '“' + s + '”',
      list: (it, max = 3) => listWith('and')(it, max, (n) => n + ' more'),
      dayUnit: ' d',
      P: { day: 'the previous day', week: 'the previous week', month: 'the previous month', quarter: 'the previous quarter', year: 'the previous year' },
      R: { day: 'the previous day', week: 'the previous week', month: 'the previous month', quarter: 'the previous quarter', year: 'the previous year' },
      E: { day: 'the end of the day', week: 'Sunday', month: 'the end of the month', quarter: 'the end of the quarter', year: 'the end of the year' },
      period(g, from, to) {
        const L = lastDay(to);
        if (g === 'day') { const d = fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return { title: 'Summary for ' + d, open: 'On ' + d }; }
        if (g === 'week') { const r = fmt(from, { day: 'numeric', month: 'long' }) + ' – ' + fmt(L, { day: 'numeric', month: 'long', year: 'numeric' }); return { title: 'Summary for the week of ' + r, open: 'During the week of ' + r }; }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Summary for ' + m, open: 'In ' + m }; }
        if (g === 'quarter') { const q = 'Q' + (Math.floor(from.getMonth() / 3) + 1) + ' ' + from.getFullYear(); return { title: 'Summary for ' + q, open: 'In ' + q }; }
        return { title: 'Summary for ' + from.getFullYear(), open: 'In ' + from.getFullYear() };
      },
      h: { overview: 'Overview', progress: 'Progress', time: 'Time spent', attention: 'Watch points', docs: 'Documentation', end: 'In short' },
      kpi: { time: 'Time logged', created: 'Created', completed: 'Completed', moves: 'Stage changes', wip: 'In progress' },
      bucket: { week: 'The busiest day', month: 'The busiest day', quarter: 'The busiest week', year: 'The busiest month' },
      s: {
        nothing: ['{O}, no activity was recorded.', '{O}, things stayed quiet: no time logged, no task created or completed.'],
        time: ['{O}, {D} of work was logged across {T}.', '{O}, you spent {D} on {T}.', '{O}, the timer ran for {D} in total, across {T}.'],
        noTime: ['{O}, no time was logged with the timer.'],
        restart: ['Activity is picking up again: no time had been logged {P}.'],
        stable: ['That is about the same as {P}.', 'The pace is steady compared with {R}.'],
        up: ['That is {X}% more than {P}.', 'Activity is up {X}% on {R}.'],
        down: ['That is {X}% less than {P}.', 'Activity is down {X}% on {R}.'],
        bothCount: ['{C} and {F}.'],
        onlyCreated: ['{C}, but none was completed.'],
        onlyDone: ['No new task was created, but {F}.'],
        noCount: ['No task was created or completed: the work focused on existing items.'],
        current: ['This period is not over yet: figures will keep changing until {E}.'],
        doneList: ['Completed: {L}.', 'Delivered during the period: {L}.'],
        cycle: ['On average it took {D} from creation to delivery.'],
        moves: ['{N}: {L}.'],
        back1: ['The task {T} went back from {A} to {B}: something had to be reworked.'],
        backN: ['{N} tasks went back to an earlier stage, including {T}.'],
        createdList: ['New tasks: {L}.'],
        top1: ['The most time-consuming task was {T} ({D}).'],
        top2: ['The most time-consuming task was {T} ({D}), followed by {U} ({E}).'],
        share: ['{T} alone accounts for {X}% of the time.'],
        busiest: ['{B}: {W}, with {D}.'],
        activeDays: ['Time was logged on {N} out of {M}.'],
        theme: ['The main theme is {T}, with {D} ({X}% of the time).'],
        stuck1: ['The task {L} has not moved for a while.'],
        stuck: ['Several tasks are stalling: {L}.', 'Worth watching, with no stage change for at least two weeks: {L}.'],
        stuckItem: '{T} ({S}, {D} d)',
        hard1: ['{N} still in progress: {T}.'],
        hard: ['{N} still in progress, including {T}.'],
        wip: ['At the end of the period, {N} in progress. Breakdown: {L}.'],
        broken: ['{N}.'],
        calm: ['Nothing in particular to report.'],
        notes1: ['{N}: {L}.'], notes: ['{N}, including {L}.'],
        articles1: ['{N}: {L}.'], articles: ['{N}, including {L}.'],
        noDocs: ['No note or article was changed.'],
        endGood: ['Good momentum: time invested and tasks delivered.'],
        endLess: ['Less time logged, but tasks were completed.'],
        endWork: ['Groundwork, with no delivery during the period.'],
        endNone: ['A quiet period — a good moment to plan what comes next.'],
        prioStuck: ['Suggested priority: unblock {T}, in {S} for {D} days.'],
        prioWip: ['Suggested priority: move {T} forward, the hardest task in progress.'],
      },
      w: {
        tasks: ['{n} task', '{n} tasks'],
        created: ['{n} new task was created', '{n} new tasks were created'],
        done: ['{n} was completed', '{n} were completed'],
        doneAlone: ['{n} task was completed', '{n} tasks were completed'],
        movesS: ['{n} stage change was recorded', '{n} stage changes were recorded'],
        movesTo: ['{n} move to {S}', '{n} moves to {S}'],
        hard: ['{n} hard task (4 or 5 stars) is', '{n} hard tasks (4 or 5 stars) are'],
        wip: ['{n} task remains', '{n} tasks remain'],
        days: ['{n} day', '{n} days'],
        brokenS: ['Warning: {n} link to a file is broken', 'Warning: {n} links to files are broken'],
        notesS: ['{n} note was written or edited', '{n} notes were written or edited'],
        articlesS: ['in MyKBase, {n} article was created or updated', 'in MyKBase, {n} articles were created or updated'],
      },
      hl: { logged: '{D} of work across {T}', delta: ' ({S}{X}% vs the previous period)', incl1: '{F}: {T}.', incl: '{F}, including {T}.', most: 'Most time-consuming task: {T} ({D}).', theme: 'Main theme: {T}.', watch: 'Watch: {T}, no stage change for {N} days.' },
    },

    // ---------------------------------------------------------------- español
    es: {
      q: (s) => '«' + s + '»',
      list: (it, max = 3) => listWith('y')(it, max, (n) => n + (n > 1 ? ' más' : ' más')),
      dayUnit: ' d',
      P: { day: 'el día anterior', week: 'la semana anterior', month: 'el mes anterior', quarter: 'el trimestre anterior', year: 'el año anterior' },
      R: { day: 'al día anterior', week: 'a la semana anterior', month: 'al mes anterior', quarter: 'al trimestre anterior', year: 'al año anterior' },
      E: { day: 'el final del día', week: 'el domingo', month: 'el final del mes', quarter: 'el final del trimestre', year: 'el final del año' },
      period(g, from, to) {
        const L = lastDay(to);
        if (g === 'day') { const d = fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return { title: 'Resumen del ' + d, open: 'El ' + d }; }
        if (g === 'week') {
          const o = from.getFullYear() !== L.getFullYear() ? { day: 'numeric', month: 'long', year: 'numeric' } : from.getMonth() !== L.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' };
          const r = 'del ' + fmt(from, o) + ' al ' + fmt(L, { day: 'numeric', month: 'long', year: 'numeric' });
          return { title: 'Resumen de la semana ' + r, open: 'En la semana ' + r };
        }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Resumen de ' + m, open: 'En ' + m }; }
        if (g === 'quarter') { const q = (Math.floor(from.getMonth() / 3) + 1) + '.º trimestre de ' + from.getFullYear(); return { title: 'Resumen del ' + q, open: 'En el ' + q }; }
        return { title: 'Resumen de ' + from.getFullYear(), open: 'En ' + from.getFullYear() };
      },
      h: { overview: 'Visión general', progress: 'Avance', time: 'Tiempo dedicado', attention: 'Puntos de atención', docs: 'Documentación', end: 'En resumen' },
      kpi: { time: 'Tiempo registrado', created: 'Creadas', completed: 'Terminadas', moves: 'Cambios de etapa', wip: 'En curso' },
      bucket: { week: 'El día más intenso', month: 'El día más intenso', quarter: 'La semana más activa', year: 'El mes más activo' },
      s: {
        nothing: ['{O}, no se registró ninguna actividad.'],
        time: ['{O}, el tiempo de trabajo registrado asciende a {D}, repartido en {T}.', '{O}, dedicó {D} a {T}.', '{O}, el cronómetro contó {D} en total, en {T}.'],
        noTime: ['{O}, no se registró tiempo con el cronómetro.'],
        restart: ['Es una reanudación de la actividad: no se había registrado tiempo {P}.'],
        stable: ['El ritmo es estable respecto {R}.'],
        up: ['Es un {X} % más que {P}.', 'La actividad aumenta un {X} % respecto {R}.'],
        down: ['Es un {X} % menos que {P}.', 'La actividad baja un {X} % respecto {R}.'],
        bothCount: ['{C} y {F}.'],
        onlyCreated: ['{C}, pero no se terminó ninguna.'],
        onlyDone: ['No se creó ninguna tarea nueva, pero {F}.'],
        noCount: ['No se creó ni se terminó ninguna tarea: el trabajo se centró en lo existente.'],
        current: ['El periodo aún no ha terminado: las cifras cambiarán hasta {E}.'],
        doneList: ['Tareas terminadas: {L}.'],
        cycle: ['De media, pasaron {D} entre su creación y su entrega.'],
        moves: ['{N}: {L}.'],
        back1: ['La tarea {T} volvió de {A} a {B}: hubo que rehacer algo.'],
        backN: ['{N} tareas volvieron a una etapa anterior, entre ellas {T}.'],
        createdList: ['Nuevas tareas: {L}.'],
        top1: ['La tarea que más tiempo requirió fue {T} ({D}).'],
        top2: ['La tarea que más tiempo requirió fue {T} ({D}), seguida de {U} ({E}).'],
        share: ['{T} concentra por sí sola el {X} % del tiempo.'],
        busiest: ['{B}: {W}, con {D}.'],
        activeDays: ['Se registró tiempo {N} de {M}.'],
        theme: ['El tema principal es {T}, con {D} (el {X} % del tiempo).'],
        stuck1: ['La tarea {L} no avanza desde hace tiempo.'],
        stuck: ['Varias tareas están estancadas: {L}.'],
        stuckItem: '{T} ({S}, {D} d)',
        hard1: ['{N} en curso: {T}.'],
        hard: ['{N} en curso, entre ellas {T}.'],
        wip: ['Al final del periodo, {N} en curso. Reparto: {L}.'],
        broken: ['{N}.'],
        calm: ['Nada especial que señalar.'],
        notes1: ['{N}: {L}.'], notes: ['{N}, entre ellas {L}.'],
        articles1: ['{N}: {L}.'], articles: ['{N}, entre ellos {L}.'],
        noDocs: ['No se modificó ninguna nota ni ningún artículo.'],
        endGood: ['Buena dinámica: tiempo invertido y entregas realizadas.'],
        endLess: ['Menos tiempo registrado, pero con tareas terminadas.'],
        endWork: ['Trabajo de fondo, sin entregas en el periodo.'],
        endNone: ['Un periodo tranquilo, ideal para planificar lo siguiente.'],
        prioStuck: ['Prioridad sugerida: desbloquear {T}, en {S} desde hace {D} días.'],
        prioWip: ['Prioridad sugerida: hacer avanzar {T}, la tarea en curso más difícil.'],
      },
      w: {
        tasks: ['{n} tarea', '{n} tareas'],
        created: ['se creó {n} nueva tarea', 'se crearon {n} nuevas tareas'],
        done: ['se terminó {n}', 'se terminaron {n}'],
        doneAlone: ['se terminó {n} tarea', 'se terminaron {n} tareas'],
        movesS: ['se registró {n} cambio de etapa', 'se registraron {n} cambios de etapa'],
        movesTo: ['{n} paso a {S}', '{n} pasos a {S}'],
        hard: ['{n} tarea difícil (4 o 5 estrellas) sigue', '{n} tareas difíciles (4 o 5 estrellas) siguen'],
        wip: ['queda {n} tarea', 'quedan {n} tareas'],
        days: ['{n} día', '{n} días'],
        brokenS: ['Atención: {n} enlace a un archivo está dañado', 'Atención: {n} enlaces a archivos están dañados'],
        notesS: ['se escribió o modificó {n} nota', 'se escribieron o modificaron {n} notas'],
        articlesS: ['en MyKBase se creó o actualizó {n} artículo', 'en MyKBase se crearon o actualizaron {n} artículos'],
      },
      hl: { logged: '{D} de trabajo en {T}', delta: ' ({S}{X} % respecto al periodo anterior)', incl1: '{F}: {T}.', incl: '{F}, entre ellas {T}.', most: 'Tarea que más tiempo requirió: {T} ({D}).', theme: 'Tema principal: {T}.', watch: 'A vigilar: {T}, sin cambio de etapa desde hace {N} días.' },
    },

    // ---------------------------------------------------------------- Deutsch
    de: {
      q: (s) => '„' + s + '“',
      list: (it, max = 3) => listWith('und')(it, max, (n) => n + ' weitere'),
      dayUnit: ' T',
      P: { day: 'am Vortag', week: 'in der Vorwoche', month: 'im Vormonat', quarter: 'im Vorquartal', year: 'im Vorjahr' },
      R: { day: 'zum Vortag', week: 'zur Vorwoche', month: 'zum Vormonat', quarter: 'zum Vorquartal', year: 'zum Vorjahr' },
      E: { day: 'zum Tagesende', week: 'Sonntag', month: 'zum Monatsende', quarter: 'zum Quartalsende', year: 'zum Jahresende' },
      period(g, from, to) {
        const L = lastDay(to);
        if (g === 'day') { const d = fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return { title: 'Zusammenfassung für ' + d, open: 'Am ' + d }; }
        if (g === 'week') {
          const o = from.getFullYear() !== L.getFullYear() ? { day: 'numeric', month: 'long', year: 'numeric' } : from.getMonth() !== L.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' };
          const r = 'vom ' + deDay(fmt(from, o)) + ' bis ' + fmt(L, { day: 'numeric', month: 'long', year: 'numeric' });
          return { title: 'Zusammenfassung der Woche ' + r, open: 'In der Woche ' + r };
        }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Zusammenfassung für ' + m, open: 'Im ' + m }; }
        if (g === 'quarter') { const q = (Math.floor(from.getMonth() / 3) + 1) + '. Quartal ' + from.getFullYear(); return { title: 'Zusammenfassung für das ' + q, open: 'Im ' + q }; }
        return { title: 'Zusammenfassung für ' + from.getFullYear(), open: 'Im Jahr ' + from.getFullYear() };
      },
      h: { overview: 'Überblick', progress: 'Fortschritt', time: 'Aufgewendete Zeit', attention: 'Zu beachten', docs: 'Dokumentation', end: 'Fazit' },
      kpi: { time: 'Erfasste Zeit', created: 'Erstellt', completed: 'Abgeschlossen', moves: 'Phasenwechsel', wip: 'In Arbeit' },
      bucket: { week: 'Der arbeitsreichste Tag', month: 'Der arbeitsreichste Tag', quarter: 'Die arbeitsreichste Woche', year: 'Der arbeitsreichste Monat' },
      s: {
        nothing: ['{O} wurde keine Aktivität erfasst.'],
        time: ['{O} wurden {D} Arbeitszeit für {T} erfasst.', '{O} haben Sie {D} für {T} aufgewendet.', '{O} lief die Zeiterfassung insgesamt {D}, verteilt auf {T}.'],
        noTime: ['{O} wurde keine Zeit erfasst.'],
        restart: ['Die Aktivität zieht wieder an: {P} war keine Zeit erfasst worden.'],
        stable: ['Das Tempo ist im Vergleich {R} stabil.'],
        up: ['Das sind {X} % mehr als {P}.', 'Die Aktivität steigt im Vergleich {R} um {X} %.'],
        down: ['Das sind {X} % weniger als {P}.', 'Die Aktivität sinkt im Vergleich {R} um {X} %.'],
        bothCount: ['{C} und {F}.'],
        onlyCreated: ['{C}, aber keine wurde abgeschlossen.'],
        onlyDone: ['Es wurde keine neue Aufgabe erstellt, aber {F}.'],
        noCount: ['Es wurde keine Aufgabe erstellt oder abgeschlossen: Die Arbeit betraf bestehende Aufgaben.'],
        current: ['Der Zeitraum ist noch nicht vorbei: Die Zahlen ändern sich bis {E}.'],
        doneList: ['Abgeschlossen: {L}.'],
        cycle: ['Von der Erstellung bis zur Auslieferung vergingen im Schnitt {D}.'],
        moves: ['{N}: {L}.'],
        back1: ['Die Aufgabe {T} ging von {A} zurück nach {B}: Etwas musste nachgearbeitet werden.'],
        backN: ['{N} Aufgaben gingen auf eine frühere Phase zurück, darunter {T}.'],
        createdList: ['Neue Aufgaben: {L}.'],
        top1: ['Die zeitintensivste Aufgabe war {T} ({D}).'],
        top2: ['Die zeitintensivste Aufgabe war {T} ({D}), gefolgt von {U} ({E}).'],
        share: ['{T} allein macht {X} % der Zeit aus.'],
        busiest: ['{B}: {W}, mit {D}.'],
        activeDays: ['Zeit wurde an {N} von {M} erfasst.'],
        theme: ['Das Hauptthema ist {T} mit {D} ({X} % der Zeit).'],
        stuck1: ['Die Aufgabe {L} kommt seit einiger Zeit nicht voran.'],
        stuck: ['Mehrere Aufgaben stagnieren: {L}.'],
        stuckItem: '{T} ({S}, {D} T)',
        hard1: ['Noch in Arbeit {N}: {T}.'],
        hard: ['Noch in Arbeit {N}, darunter {T}.'],
        wip: ['Am Ende des Zeitraums {N} in Arbeit. Verteilung: {L}.'],
        broken: ['{N}.'],
        calm: ['Nichts Besonderes zu melden.'],
        notes1: ['{N}: {L}.'], notes: ['{N}, darunter {L}.'],
        articles1: ['{N}: {L}.'], articles: ['{N}, darunter {L}.'],
        noDocs: ['Keine Notiz und kein Artikel wurde geändert.'],
        endGood: ['Gute Dynamik: Zeit investiert und Aufgaben ausgeliefert.'],
        endLess: ['Weniger erfasste Zeit, aber abgeschlossene Aufgaben.'],
        endWork: ['Grundlagenarbeit, ohne Auslieferung im Zeitraum.'],
        endNone: ['Ein ruhiger Zeitraum – ideal, um die nächsten Schritte zu planen.'],
        prioStuck: ['Empfohlene Priorität: {T} voranbringen, seit {D} Tagen in {S}.'],
        prioWip: ['Empfohlene Priorität: {T} voranbringen, die schwierigste laufende Aufgabe.'],
      },
      w: {
        tasks: ['{n} Aufgabe', '{n} Aufgaben'],
        created: ['{n} neue Aufgabe wurde erstellt', '{n} neue Aufgaben wurden erstellt'],
        done: ['{n} wurde abgeschlossen', '{n} wurden abgeschlossen'],
        doneAlone: ['{n} Aufgabe wurde abgeschlossen', '{n} Aufgaben wurden abgeschlossen'],
        movesS: ['{n} Phasenwechsel wurde erfasst', '{n} Phasenwechsel wurden erfasst'],
        movesTo: ['{n} Wechsel nach {S}', '{n} Wechsel nach {S}'],
        hard: ['ist {n} schwierige Aufgabe (4 oder 5 Sterne)', 'sind {n} schwierige Aufgaben (4 oder 5 Sterne)'],
        wip: ['ist {n} Aufgabe', 'sind {n} Aufgaben'],
        days: ['{n} Tag', '{n} Tagen'],
        brokenS: ['Achtung: {n} Verknüpfung zu einer Datei ist defekt', 'Achtung: {n} Verknüpfungen zu Dateien sind defekt'],
        notesS: ['{n} Notiz wurde geschrieben oder geändert', '{n} Notizen wurden geschrieben oder geändert'],
        articlesS: ['in MyKBase wurde {n} Artikel erstellt oder aktualisiert', 'in MyKBase wurden {n} Artikel erstellt oder aktualisiert'],
      },
      hl: { logged: '{D} Arbeitszeit für {T}', delta: ' ({S}{X} % im Vergleich zum vorherigen Zeitraum)', incl1: '{F}: {T}.', incl: '{F}, darunter {T}.', most: 'Zeitintensivste Aufgabe: {T} ({D}).', theme: 'Hauptthema: {T}.', watch: 'Zu beachten: {T}, seit {N} Tagen ohne Phasenwechsel.' },
    },

    // ---------------------------------------------------------------- italiano
    it: {
      q: (s) => '«' + s + '»',
      list: (it, max = 3) => listWith('e')(it, max, (n) => n + (n > 1 ? ' altre' : ' altra')),
      dayUnit: ' g',
      P: { day: 'il giorno precedente', week: 'la settimana precedente', month: 'il mese precedente', quarter: 'il trimestre precedente', year: "l'anno precedente" },
      R: { day: 'al giorno precedente', week: 'alla settimana precedente', month: 'al mese precedente', quarter: 'al trimestre precedente', year: "all'anno precedente" },
      E: { day: 'alla fine della giornata', week: 'a domenica', month: 'alla fine del mese', quarter: 'alla fine del trimestre', year: "alla fine dell'anno" },
      period(g, from, to) {
        const L = lastDay(to);
        if (g === 'day') { const d = it1(fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })); return { title: 'Riepilogo di ' + d, open: cap(d) }; }
        if (g === 'week') {
          const o = from.getFullYear() !== L.getFullYear() ? { day: 'numeric', month: 'long', year: 'numeric' } : from.getMonth() !== L.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' };
          const r = 'dal ' + it1(fmt(from, o)).replace(/^1$/, '1º') + ' al ' + it1(fmt(L, { day: 'numeric', month: 'long', year: 'numeric' }));
          return { title: 'Riepilogo della settimana ' + r, open: 'Nella settimana ' + r };
        }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Riepilogo di ' + m, open: 'A ' + m }; }
        if (g === 'quarter') { const q = (Math.floor(from.getMonth() / 3) + 1) + '° trimestre ' + from.getFullYear(); return { title: 'Riepilogo del ' + q, open: 'Nel ' + q }; }
        return { title: 'Riepilogo del ' + from.getFullYear(), open: 'Nel ' + from.getFullYear() };
      },
      h: { overview: 'Panoramica', progress: 'Avanzamento', time: 'Tempo impiegato', attention: 'Punti di attenzione', docs: 'Documentazione', end: 'In sintesi' },
      kpi: { time: 'Tempo registrato', created: 'Create', completed: 'Completate', moves: 'Cambi di fase', wip: 'In corso' },
      bucket: { week: 'Il giorno più intenso', month: 'Il giorno più intenso', quarter: 'La settimana più attiva', year: 'Il mese più attivo' },
      s: {
        nothing: ['{O}, non è stata registrata alcuna attività.'],
        time: ['{O}, il tempo di lavoro registrato ammonta a {D}, distribuito su {T}.', '{O}, hai dedicato {D} a {T}.', '{O}, il cronometro ha contato {D} in totale, su {T}.'],
        noTime: ['{O}, non è stato registrato tempo con il cronometro.'],
        restart: ['È una ripresa dell’attività: {P} non era stato registrato alcun tempo.'],
        stable: ['Il ritmo è stabile rispetto {R}.'],
        up: ['È il {X}% in più rispetto {R}.', 'L’attività cresce del {X}% rispetto {R}.'],
        down: ['È il {X}% in meno rispetto {R}.', 'L’attività cala del {X}% rispetto {R}.'],
        bothCount: ['{C} e {F}.'],
        onlyCreated: ['{C}, ma nessuna è stata completata.'],
        onlyDone: ['Non è stata creata nessuna nuova attività, ma {F}.'],
        noCount: ['Nessuna attività è stata creata o completata: il lavoro si è concentrato sull’esistente.'],
        current: ['Il periodo non è finito: i numeri cambieranno fino {E}.'],
        doneList: ['Attività completate: {L}.'],
        cycle: ['In media sono serviti {D} dalla creazione alla consegna.'],
        moves: ['{N}: {L}.'],
        back1: ['L’attività {T} è tornata da {A} a {B}: qualcosa è stato rifatto.'],
        backN: ['{N} attività sono tornate a una fase precedente, tra cui {T}.'],
        createdList: ['Nuove attività: {L}.'],
        top1: ['L’attività più impegnativa è stata {T} ({D}).'],
        top2: ['L’attività più impegnativa è stata {T} ({D}), seguita da {U} ({E}).'],
        share: ['{T} da sola concentra il {X}% del tempo.'],
        busiest: ['{B}: {W}, con {D}.'],
        activeDays: ['È stato registrato tempo in {N} su {M}.'],
        theme: ['Il tema principale è {T}, con {D} (il {X}% del tempo).'],
        stuck1: ['L’attività {L} non avanza da un po’.'],
        stuck: ['Diverse attività sono ferme: {L}.'],
        stuckItem: '{T} ({S}, {D} g)',
        hard1: ['{N} ancora in corso: {T}.'],
        hard: ['{N} ancora in corso, tra cui {T}.'],
        wip: ['Alla fine del periodo {N} in corso. Ripartizione: {L}.'],
        broken: ['{N}.'],
        calm: ['Nulla di particolare da segnalare.'],
        notes1: ['{N}: {L}.'], notes: ['{N}, tra cui {L}.'],
        articles1: ['{N}: {L}.'], articles: ['{N}, tra cui {L}.'],
        noDocs: ['Nessuna nota e nessun articolo sono stati modificati.'],
        endGood: ['Buona dinamica: tempo investito e attività consegnate.'],
        endLess: ['Meno tempo registrato, ma attività completate.'],
        endWork: ['Lavoro di fondo, senza consegne nel periodo.'],
        endNone: ['Un periodo tranquillo, utile per pianificare il seguito.'],
        prioStuck: ['Priorità suggerita: sbloccare {T}, in {S} da {D} giorni.'],
        prioWip: ['Priorità suggerita: far avanzare {T}, l’attività in corso più difficile.'],
      },
      w: {
        tasks: ['{n} attività', '{n} attività'],
        created: ['è stata creata {n} nuova attività', 'sono state create {n} nuove attività'],
        done: ['ne è stata completata {n}', 'ne sono state completate {n}'],
        doneAlone: ['è stata completata {n} attività', 'sono state completate {n} attività'],
        movesS: ['è stato registrato {n} cambio di fase', 'sono stati registrati {n} cambi di fase'],
        movesTo: ['{n} passaggio a {S}', '{n} passaggi a {S}'],
        hard: ['{n} attività difficile (4 o 5 stelle) è', '{n} attività difficili (4 o 5 stelle) sono'],
        wip: ['resta {n} attività', 'restano {n} attività'],
        days: ['{n} giorno', '{n} giorni'],
        brokenS: ['Attenzione: {n} collegamento a un file è danneggiato', 'Attenzione: {n} collegamenti a file sono danneggiati'],
        notesS: ['è stata scritta o modificata {n} nota', 'sono state scritte o modificate {n} note'],
        articlesS: ['in MyKBase è stato creato o aggiornato {n} articolo', 'in MyKBase sono stati creati o aggiornati {n} articoli'],
      },
      hl: { logged: '{D} di lavoro su {T}', delta: ' ({S}{X}% rispetto al periodo precedente)', incl1: '{F}: {T}.', incl: '{F}, tra cui {T}.', most: 'Attività più impegnativa: {T} ({D}).', theme: 'Tema principale: {T}.', watch: 'Da tenere d’occhio: {T}, senza cambi di fase da {N} giorni.' },
    },

    // ---------------------------------------------------------------- português
    pt: {
      q: (s) => '«' + s + '»',
      list: (it, max = 3) => listWith('e')(it, max, (n) => 'mais ' + n),
      dayUnit: ' d',
      P: { day: 'no dia anterior', week: 'na semana anterior', month: 'no mês anterior', quarter: 'no trimestre anterior', year: 'no ano anterior' },
      R: { day: 'ao dia anterior', week: 'à semana anterior', month: 'ao mês anterior', quarter: 'ao trimestre anterior', year: 'ao ano anterior' },
      E: { day: 'ao fim do dia', week: 'domingo', month: 'ao fim do mês', quarter: 'ao fim do trimestre', year: 'ao fim do ano' },
      period(g, from, to) {
        const L = lastDay(to);
        if (g === 'day') {
          const d = fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
          return { title: 'Resumo de ' + d, open: (from.getDay() % 6 === 0 ? 'No ' : 'Na ') + d };
        }
        if (g === 'week') {
          const o = from.getFullYear() !== L.getFullYear() ? { day: 'numeric', month: 'long', year: 'numeric' } : from.getMonth() !== L.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' };
          const r = 'de ' + fmt(from, o) + ' a ' + fmt(L, { day: 'numeric', month: 'long', year: 'numeric' });
          return { title: 'Resumo da semana ' + r, open: 'Na semana ' + r };
        }
        if (g === 'month') { const m = fmt(from, { month: 'long', year: 'numeric' }); return { title: 'Resumo de ' + m, open: 'Em ' + m }; }
        if (g === 'quarter') { const q = (Math.floor(from.getMonth() / 3) + 1) + '.º trimestre de ' + from.getFullYear(); return { title: 'Resumo do ' + q, open: 'No ' + q }; }
        return { title: 'Resumo de ' + from.getFullYear(), open: 'Em ' + from.getFullYear() };
      },
      h: { overview: 'Visão geral', progress: 'Progresso', time: 'Tempo gasto', attention: 'Pontos de atenção', docs: 'Documentação', end: 'Em resumo' },
      kpi: { time: 'Tempo registado', created: 'Criadas', completed: 'Concluídas', moves: 'Mudanças de etapa', wip: 'Em curso' },
      bucket: { week: 'O dia mais intenso', month: 'O dia mais intenso', quarter: 'A semana mais ativa', year: 'O mês mais ativo' },
      s: {
        nothing: ['{O}, não foi registada nenhuma atividade.'],
        time: ['{O}, o tempo de trabalho registado é de {D}, repartido por {T}.', '{O}, dedicou {D} a {T}.', '{O}, o cronómetro contou {D} no total, em {T}.'],
        noTime: ['{O}, não foi registado tempo com o cronómetro.'],
        restart: ['É uma retoma da atividade: não tinha sido registado tempo {P}.'],
        stable: ['O ritmo é estável em relação {R}.'],
        up: ['São mais {X}% em relação {R}.', 'A atividade sobe {X}% em relação {R}.'],
        down: ['São menos {X}% em relação {R}.', 'A atividade desce {X}% em relação {R}.'],
        bothCount: ['{C} e {F}.'],
        onlyCreated: ['{C}, mas nenhuma foi concluída.'],
        onlyDone: ['Não foi criada nenhuma tarefa nova, mas {F}.'],
        noCount: ['Nenhuma tarefa foi criada nem concluída: o trabalho incidiu sobre o existente.'],
        current: ['O período ainda não terminou: os números vão mudar até {E}.'],
        doneList: ['Tarefas concluídas: {L}.'],
        cycle: ['Em média, passaram {D} entre a criação e a entrega.'],
        moves: ['{N}: {L}.'],
        back1: ['A tarefa {T} voltou de {A} para {B}: algo teve de ser refeito.'],
        backN: ['{N} tarefas voltaram a uma etapa anterior, entre elas {T}.'],
        createdList: ['Novas tarefas: {L}.'],
        top1: ['A tarefa que mais tempo exigiu foi {T} ({D}).'],
        top2: ['A tarefa que mais tempo exigiu foi {T} ({D}), seguida de {U} ({E}).'],
        share: ['{T} concentra sozinha {X}% do tempo.'],
        busiest: ['{B}: {W}, com {D}.'],
        activeDays: ['Foi registado tempo em {N} de {M}.'],
        theme: ['O tema principal é {T}, com {D} ({X}% do tempo).'],
        stuck1: ['A tarefa {L} não avança há algum tempo.'],
        stuck: ['Várias tarefas estão paradas: {L}.'],
        stuckItem: '{T} ({S}, {D} d)',
        hard1: ['{N} em curso: {T}.'],
        hard: ['{N} em curso, entre elas {T}.'],
        wip: ['No fim do período, {N} em curso. Distribuição: {L}.'],
        broken: ['{N}.'],
        calm: ['Nada de especial a assinalar.'],
        notes1: ['{N}: {L}.'], notes: ['{N}, entre elas {L}.'],
        articles1: ['{N}: {L}.'], articles: ['{N}, entre eles {L}.'],
        noDocs: ['Nenhuma nota nem nenhum artigo foi alterado.'],
        endGood: ['Boa dinâmica: tempo investido e entregas feitas.'],
        endLess: ['Menos tempo registado, mas com tarefas concluídas.'],
        endWork: ['Trabalho de fundo, sem entregas no período.'],
        endNone: ['Um período calmo, ideal para planear o que vem a seguir.'],
        prioStuck: ['Prioridade sugerida: desbloquear {T}, em {S} há {D} dias.'],
        prioWip: ['Prioridade sugerida: fazer avançar {T}, a tarefa em curso mais difícil.'],
      },
      w: {
        tasks: ['{n} tarefa', '{n} tarefas'],
        created: ['foi criada {n} nova tarefa', 'foram criadas {n} novas tarefas'],
        done: ['{n} foi concluída', '{n} foram concluídas'],
        doneAlone: ['foi concluída {n} tarefa', 'foram concluídas {n} tarefas'],
        movesS: ['foi registada {n} mudança de etapa', 'foram registadas {n} mudanças de etapa'],
        movesTo: ['{n} passagem para {S}', '{n} passagens para {S}'],
        hard: ['{n} tarefa difícil (4 ou 5 estrelas) continua', '{n} tarefas difíceis (4 ou 5 estrelas) continuam'],
        wip: ['fica {n} tarefa', 'ficam {n} tarefas'],
        days: ['{n} dia', '{n} dias'],
        brokenS: ['Atenção: {n} ligação para um ficheiro está corrompida', 'Atenção: {n} ligações para ficheiros estão corrompidas'],
        notesS: ['foi escrita ou alterada {n} nota', 'foram escritas ou alteradas {n} notas'],
        articlesS: ['no MyKBase foi criado ou atualizado {n} artigo', 'no MyKBase foram criados ou atualizados {n} artigos'],
      },
      hl: { logged: '{D} de trabalho em {T}', delta: ' ({S}{X}% em relação ao período anterior)', incl1: '{F}: {T}.', incl: '{F}, entre elas {T}.', most: 'Tarefa que mais tempo exigiu: {T} ({D}).', theme: 'Tema principal: {T}.', watch: 'A vigiar: {T}, sem mudança de etapa há {N} dias.' },
    },
  };

  TD.NLG_LANGS = NLG_LANGS;
  TD.frFirst = fr1;
  TD.firstDayFix = (s, lang) => (lang === 'fr' ? fr1(s) : lang === 'it' ? it1(s) : s);
  TD.NLG_GRANS = GRAN;
})();
