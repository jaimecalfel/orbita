/**
 * Agenda.gs — Rol de guardias, Google Calendar (día/semana) y Google Tasks.
 * Guardia: ciclo de 5 días (rol A-B-C-D-E). Se configura con la fecha de tu PRÓXIMA guardia.
 * Estado en T10: guardia_letra, guardia_ref (yyyy-MM-dd de una guardia tuya), guardia_ciclo (5).
 */

// ================= Guardias =================
function configurarGuardia(p) {
  if (p.letra) setState('guardia_letra', String(p.letra).toUpperCase());
  if (p.fecha) setState('guardia_ref', String(p.fecha).slice(0, 10));
  if (p.ciclo) setState('guardia_ciclo', Number(p.ciclo));
  const r = syncGuardias(true);
  return { ok: true, texto: 'Rol ' + (getState('guardia_letra') || '?') + ' configurado; ' + r.texto };
}

/** Estado de guardia para una fecha: 'guardia' | 'posguardia' | 'libre' | null (sin configurar). */
function estadoGuardia(fecha) {
  const ref = getState('guardia_ref');
  if (!ref) return null;
  const ciclo = Number(getState('guardia_ciclo')) || 5;
  const d0 = new Date(String(ref).slice(0, 10) + 'T12:00:00');
  const d = new Date(fmtDate_(fecha) + 'T12:00:00');
  const n = ((Math.round((d - d0) / 864e5) % ciclo) + ciclo) % ciclo;
  if (n === 0) return 'guardia';
  if (n === 1) return 'posguardia';
  return 'libre';
}

function proximasGuardias(dias) {
  const out = []; const hoy = new Date();
  for (let i = 0; i < (dias || 14); i++) {
    const d = new Date(hoy); d.setDate(d.getDate() + i);
    const e = estadoGuardia(d);
    if (e === 'guardia' || e === 'posguardia') out.push({ fecha: fmtDate_(d), dias: i, estado: e });
  }
  return out;
}

/** Calendario dedicado de guardias (PERFIL.calGuardias) (se crea si no existe, color rojo). */
function calGuardias_() {
  const elegido = calMap_().guardias;
  if (elegido) { const c = CalendarApp.getCalendarById(elegido); if (c) return c; }
  const name = PERFIL.calGuardias;
  const c = CalendarApp.getCalendarsByName(name)[0];
  if (c) return c;
  const nc = CalendarApp.createCalendar(name, { color: CalendarApp.Color.RED, timeZone: tz_() });
  return nc;
}

/** Crea guardias y posguardias de los próximos 60 días en el calendario de guardias (sin duplicar). */
function syncGuardias(force) {
  if (!getState('guardia_ref')) return { ok: false, texto: 'Rol de guardias sin configurar' };
  const cal = calGuardias_();
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const fin = new Date(hoy); fin.setDate(fin.getDate() + 60);
  // Se reconocen por su marca en la descripción (o por el ícono, en las creadas antes)
  const tipoDe = function (e) { const d = e.getDescription() || '', t = e.getTitle();
    return d.indexOf('#orbita-guardia') >= 0 || /^🩺/.test(t) ? 'G' : d.indexOf('#orbita-posguardia') >= 0 || /^😴/.test(t) ? 'P' : ''; };
  cal.getEvents(hoy, fin).forEach(function (e) {
    // force: rehace todo (p. ej. al cambiar el nombre); además quita guardias viejas con horario
    if (tipoDe(e) && (force || !e.isAllDayEvent())) e.deleteEvent();
  });
  const existentes = {};
  cal.getEvents(hoy, fin).forEach(function (e) { const t = tipoDe(e); if (t) existentes[fmtDate_(e.getStartTime()) + t] = 1; });
  const nombreG = tituloDe_('guardias', '🩺 Guardia'), nombreP = tituloDe_('posguardias', '😴 Posguardia');
  const letra = getState('guardia_letra') || '';
  let n = 0;
  for (let i = 0; i < 60; i++) {
    const d = new Date(hoy); d.setDate(d.getDate() + i);
    const e = estadoGuardia(d); const key = fmtDate_(d);
    if (e === 'guardia' && !existentes[key + 'G']) {
      // Guardia = evento de TODO EL DÍA el día que te toca; aviso la noche anterior (20:00)
      const ev = cal.createAllDayEvent(nombreG + (letra ? ' (rol ' + letra + ')' : ''), d, { description: 'Generado por ' + PERFIL.app + ' #orbita-guardia' });
      ev.removeAllReminders(); ev.addPopupReminder(4 * 60); n++;
    }
    if (e === 'posguardia' && !existentes[key + 'P']) {
      cal.createAllDayEvent(nombreP, d, { description: 'Día libre tras guardia. Protege tu descanso. #orbita-posguardia' }); n++;
    }
  }
  return { ok: true, texto: n + ' guardias/posguardias en Calendar' };
}

// ================= Calendar: día y semana =================
function agendaDias(desde, dias) {
  const ini = new Date(desde || new Date()); ini.setHours(0, 0, 0, 0);
  const fin = new Date(ini); fin.setDate(fin.getDate() + (dias || 1));
  const elegidos = Object.keys(calMap_()).map(function (k) { return calMap_()[k]; });
  const cals = CalendarApp.getAllCalendars().filter(function (c) { return !c.isHidden() && (c.isOwnedByMe() || elegidos.indexOf(c.getId()) >= 0); });
  const out = [];
  cals.forEach(function (c) {
    c.getEvents(ini, fin).forEach(function (e) {
      out.push({
        titulo: e.getTitle(), todoDia: e.isAllDayEvent(), fecha: fmtDate_(e.getStartTime()),
        ini: e.getStartTime().toISOString(), fin: e.getEndTime().toISOString(),
        hora: e.isAllDayEvent() ? '' : Utilities.formatDate(e.getStartTime(), tz_(), 'HH:mm'),
        lugar: e.getLocation() || '', cal: c.getName(), color: c.getColor(),
        guardia: c.getName() === PERFIL.calGuardias
      });
    });
  });
  return out.sort(function (a, b) { return (a.todoDia ? 0 : 1) - (b.todoDia ? 0 : 1) || a.ini.localeCompare(b.ini); });
}

/** Evento con o sin hora. p: {fecha:'YYYY-MM-DD', hora:'HH:mm'?, duracion min?, desc, tipo?, monto?, aviso?} */
function agregarEventoAgenda(p) {
  invalidarInicio_();
  if (!p.hora) return agregarEvento(p);
  const ini = new Date(p.fecha + 'T' + p.hora + ':00');
  const fin = new Date(ini.getTime() + (Number(p.duracion) || 60) * 60000);
  const ev = cal_('citas').createEvent(tituloDe_('citas', '') + p.desc, ini, fin, { location: p.lugar || '' });
  ev.removeAllReminders(); ev.addPopupReminder(Number(p.avisoMin) || 30);
  appendRow(TABS.EVE, { fecha: ini, tipo: Number(p.tipo) || 7, desc: p.desc, monto: p.monto || '', aviso: 0, calId: ev.getId() });
  return { ok: true, texto: 'Evento: ' + p.desc + ' · ' + p.fecha + ' ' + p.hora };
}

// ================= Google Tasks =================
function taskListId_() {
  let id = props_().getProperty('TASKLIST_ID');
  if (id) return id;
  const lists = Tasks.Tasklists.list().items || [];
  const found = lists.find(function (l) { return l.title === PERFIL.app; });
  id = found ? found.id : Tasks.Tasklists.insert({ title: PERFIL.app }).id;
  props_().setProperty('TASKLIST_ID', id);
  return id;
}

function listarTareas() {
  const res = Tasks.Tasks.list(taskListId_(), { showCompleted: false, maxResults: 50 });
  const hoy = fmtDate_(new Date());
  return (res.items || []).map(function (t) {
    const due = t.due ? t.due.slice(0, 10) : '';
    return { id: t.id, titulo: t.title, notas: t.notes || '', due: due, vencida: !!due && due < hoy, hoy: due === hoy };
  }).sort(function (a, b) { return (a.due || '9999').localeCompare(b.due || '9999'); });
}

/** p: {titulo, fecha?:'YYYY-MM-DD', notas?} */
function agregarTarea(p) {
  invalidarInicio_();
  const t = { title: p.titulo || p.desc };
  if (p.notas) t.notes = p.notas;
  if (p.fecha) t.due = String(p.fecha).slice(0, 10) + 'T00:00:00.000Z';
  Tasks.Tasks.insert(t, taskListId_());
  return { ok: true, texto: 'Tarea: ' + t.title + (p.fecha ? ' · ' + p.fecha : '') };
}

function completarTarea(id) {
  Tasks.Tasks.patch({ status: 'completed' }, taskListId_(), id);
  invalidarInicio_();
  return { ok: true, texto: 'Tarea completada ✓' };
}

/** Migra pendientes antiguos de T9 a Google Tasks (una vez). */
function migrarPendientesATasks() {
  let n = 0;
  readTab(TABS.PEN).forEach(function (p) {
    if (p.hecho) return;
    agregarTarea({ titulo: p.desc }); updateRow(TABS.PEN, p.id, { hecho: 2 }); n++;
  });
  return { ok: true, texto: n + ' pendientes movidos a Google Tasks' };
}
