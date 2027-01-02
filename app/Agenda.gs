/**
 * Agenda.gs — Guardias (leídas de tu Google Calendar), Calendar (día/semana) y Google Tasks.
 * Guardias: la app NO las inventa ni las crea. Las lee del calendario "Familia" (PERFIL.calGuardiasFuente):
 * todo evento cuyo título diga "guardia" es día de guardia; el día siguiente es posguardia.
 * Días después de la última guardia registrada quedan "sin dato" (null).
 */

// ================= Guardias =================
let GUARD_MEMO_ = null;

/** Calendario donde registras tus guardias (por nombre; "Familia" por defecto). */
function calFuenteGuardias_() {
  const nombre = (typeof PERFIL !== 'undefined' && PERFIL.calGuardiasFuente) || 'Familia';
  const c = CalendarApp.getCalendarsByName(nombre)[0];
  if (c) return c;
  const id = calMap_().guardias;
  return id ? CalendarApp.getCalendarById(id) : null;
}

/** {fechas:{'yyyy-MM-dd':1}, hasta:'yyyy-MM-dd'|'', fuente:'Familia'} · caché 30 min. */
function guardiasCal_() {
  if (GUARD_MEMO_) return GUARD_MEMO_;
  const cache = CacheService.getScriptCache();
  try { const c = cache.get('guardias_cal_v1'); if (c) return (GUARD_MEMO_ = JSON.parse(c)); } catch (e) {}
  const out = { fechas: {}, hasta: '', fuente: '' };
  try {
    const cal = calFuenteGuardias_();
    if (cal) {
      out.fuente = cal.getName();
      const ini = new Date(); ini.setDate(ini.getDate() - 40); ini.setHours(0, 0, 0, 0);
      const fin = new Date(); fin.setDate(fin.getDate() + 180);
      cal.getEvents(ini, fin).forEach(function (e) {
        const t = String(e.getTitle() || '');
        if (!/guardia/i.test(t) || /pos\s*-?\s*guardia/i.test(t)) return;
        if (e.isAllDayEvent()) {
          const a = new Date(e.getAllDayStartDate()), b = new Date(e.getAllDayEndDate());
          a.setHours(12, 0, 0, 0); b.setHours(0, 0, 0, 0);
          for (let d = new Date(a); d < b; d.setDate(d.getDate() + 1)) out.fechas[fmtDate_(d)] = 1;
        } else out.fechas[fmtDate_(e.getStartTime())] = 1;
      });
      const ks = Object.keys(out.fechas).sort(); out.hasta = ks.length ? ks[ks.length - 1] : '';
    }
  } catch (e) { try { logAgent('guardias-cal-error', 0, 0, e.message); } catch (x) {} }
  try { cache.put('guardias_cal_v1', JSON.stringify(out), 1800); } catch (e) {}
  return (GUARD_MEMO_ = out);
}

function sumaDia_(k, n) { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return fmtDate_(d); }

/** Estado de guardia para una fecha: 'guardia' | 'posguardia' | 'libre' | null (sin dato en el calendario). */
function estadoGuardia(fecha) {
  const g = guardiasCal_();
  if (!g.hasta) return null;
  const k = fmtDate_(fecha);
  if (g.fechas[k]) return 'guardia';
  if (g.fechas[sumaDia_(k, -1)]) return 'posguardia';
  if (k > sumaDia_(g.hasta, 1)) return null;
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

/** Los próximos n días con su estado (null = sin dato), para la tira de Inicio y Agenda. */
function diasGuardia_(n) {
  const out = []; const hoy = new Date();
  for (let i = 0; i < (n || 14); i++) { const d = new Date(hoy); d.setDate(d.getDate() + i); out.push({ fecha: fmtDate_(d), estado: estadoGuardia(d) }); }
  return out;
}

/** Ya no se configura un rol en la app: tus guardias viven en tu calendario Familia. */
function configurarGuardia() {
  return { ok: true, texto: 'Tus guardias se leen de tu calendario ' + (guardiasCal_().fuente || 'Familia') + '. Agrégalas ahí con el título "Guardia".' };
}

/**
 * Relee las guardias del calendario Familia (borra la caché) y quita los duplicados que la app
 * creaba antes (solo eventos marcados #orbita-guardia / #orbita-posguardia). Ya no crea eventos.
 */
function syncGuardias() {
  try { CacheService.getScriptCache().remove('guardias_cal_v1'); } catch (e) {}
  GUARD_MEMO_ = null;
  let quitados = 0;
  try {
    const fuente = calFuenteGuardias_();
    const cals = [];
    const viejo = (typeof PERFIL !== 'undefined' && PERFIL.calGuardias) ? CalendarApp.getCalendarsByName(PERFIL.calGuardias)[0] : null;
    if (viejo) cals.push(viejo);
    const idMap = calMap_().guardias; const porId = idMap ? CalendarApp.getCalendarById(idMap) : null;
    if (porId && cals.every(function (c) { return c.getId() !== porId.getId(); })) cals.push(porId);
    if (fuente && cals.every(function (c) { return c.getId() !== fuente.getId(); })) cals.push(fuente);
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const fin = new Date(hoy); fin.setDate(fin.getDate() + 120);
    cals.forEach(function (c) {
      c.getEvents(hoy, fin).forEach(function (e) {
        const d = e.getDescription() || '';
        if (d.indexOf('#orbita-guardia') >= 0 || d.indexOf('#orbita-posguardia') >= 0) { try { e.deleteEvent(); quitados++; } catch (x) {} }
      });
    });
  } catch (e) {}
  invalidarInicio_();
  const g = guardiasCal_();
  const n = proximasGuardias(30).filter(function (x) { return x.estado === 'guardia'; }).length;
  return { ok: true, texto: g.fuente ? (n + ' guardias en los próximos 30 días (calendario ' + g.fuente + ')' + (quitados ? '; quité ' + quitados + ' duplicadas' : '')) : 'No encontré tu calendario Familia' };
}

// ================= Calendar: día y semana =================
function agendaDias(desde, dias) {
  const ini = new Date(desde || new Date()); ini.setHours(0, 0, 0, 0);
  const fin = new Date(ini); fin.setDate(fin.getDate() + (dias || 1));
  const elegidos = Object.keys(calMap_()).map(function (k) { return calMap_()[k]; });
  let fuenteG = null; try { fuenteG = calFuenteGuardias_(); } catch (e) {}
  if (fuenteG) elegidos.push(fuenteG.getId());
  const cals = CalendarApp.getAllCalendars().filter(function (c) { return !c.isHidden() && (c.isOwnedByMe() || elegidos.indexOf(c.getId()) >= 0); });
  const out = [];
  cals.forEach(function (c) {
    c.getEvents(ini, fin).forEach(function (e) {
      out.push({
        titulo: e.getTitle(), todoDia: e.isAllDayEvent(), fecha: fmtDate_(e.getStartTime()),
        ini: e.getStartTime().toISOString(), fin: e.getEndTime().toISOString(),
        hora: e.isAllDayEvent() ? '' : Utilities.formatDate(e.getStartTime(), tz_(), 'HH:mm'),
        lugar: e.getLocation() || '', cal: c.getName(), color: c.getColor(),
        guardia: !!fuenteG && c.getId() === fuenteG.getId() && /guardia/i.test(e.getTitle())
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

/**
 * Una sola vez: marca como completados los pendientes que salieron de sugerencias de la app sobre caminar, escaleras,
 * ejercicio y retos ("Plan: …"). No se borran (siguen en Completadas de Google Tasks) ni se tocan los que escribió el usuario.
 */
function quitarRetos_() {
  const P = props_(); if (P.getProperty('RETOS_V1')) return;
  let n = 0;
  listarTareas().forEach(function (t) {
    if (!/^Plan: /.test(t.notas) || !/^\d+\. /.test(t.titulo)) return;
    if (!/^Plan: (micro-?)?reto\b/i.test(t.notas) && !RE_META_PASOS_.test(t.titulo) && !RE_BIENESTAR_.test(t.titulo + ' ' + t.notas)) return;
    Tasks.Tasks.patch({ status: 'completed' }, taskListId_(), t.id); n++;
  });
  P.setProperty('RETOS_V1', String(n || '0'));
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
