/**
 * Calendar.gs — Recordatorios en Google Calendar.
 * Pagos: 3 días antes + día límite. Cumpleaños: 14 días antes.
 */

function cal_(seccion) { return calDe_(seccion || 'eventos'); }

function agregarEvento(p) {
  const fecha = new Date(p.fecha + (String(p.fecha).length === 10 ? 'T09:00:00' : ''));
  const tipo = Number(p.tipo) || 7;
  const aviso = p.aviso !== undefined ? Number(p.aviso) : (tipo === 2 ? 14 : 3);
  if (tipo === 1 || tipo === 8) {   // pagos y cortes: solo dentro de la app (notificación), no en Google Calendar
    appendRow(TABS.EVE, { fecha: fecha, tipo: tipo, desc: p.desc, monto: p.monto || '', aviso: aviso, calId: 'app' });
    return { ok: true, texto: 'Recordatorio de pago guardado en la app: ' + p.desc };
  }
  const ev = cal_('eventos').createAllDayEvent(tituloDe_('eventos', PERFIL.prefijo + ' · ') + p.desc, fecha);
  ev.removeAllReminders();
  ev.addPopupReminder(Math.min(aviso * 1440 + 540, 40320)); // máx 4 semanas
  ev.addEmailReminder(Math.min(aviso * 1440 + 540, 40320));
  appendRow(TABS.EVE, { fecha: fecha, tipo: tipo, desc: p.desc, monto: p.monto || '', aviso: aviso, calId: ev.getId() });
  return { ok: true, texto: 'Recordatorio creado: ' + p.desc };
}

/**
 * Pasa a Google Calendar solo eventos de vida (cumpleaños, viajes, rotaciones, vacaciones).
 * Los PAGOS y los MEDICAMENTOS no van al calendario: los recuerda la app (notificaciones nativas).
 */
function syncCalendar() {
  limpiarCalendario_();
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  let n = 0;
  readTab(TABS.EVE).forEach(function (e) {
    const tipo = Number(e.tipo);
    if (e.calId || new Date(e.fecha) < hoy || tipo === 1 || tipo === 8) return;   // 1 pago, 8 corte: solo en la app
    const ev = cal_('eventos').createAllDayEvent(tituloDe_('eventos', PERFIL.prefijo + ' · ') + e.desc, new Date(e.fecha));
    const av = Number(e.aviso) || (tipo === 2 ? 14 : 3);
    ev.removeAllReminders(); ev.addPopupReminder(Math.min(av * 1440 - 540, 40320));
    updateRow(TABS.EVE, e.id, { calId: ev.getId() });
    n++;
  });
  return { ok: true, texto: 'Calendario al día (' + n + ' eventos nuevos; pagos y medicamentos solo en la app)' };
}

/** Una sola vez: borra de tus calendarios los pagos y medicamentos que la app había creado antes. */
function limpiarCalendario_() {
  if (getState('cal_limpio_v1')) return 0;
  quitarPastillasDeCalendario_();
  const ini = new Date(); ini.setMonth(ini.getMonth() - 1);
  const fin = new Date(); fin.setMonth(fin.getMonth() + 14);
  const pref = PERFIL.prefijo + ' · Pago ';
  let borrados = 0;
  CalendarApp.getAllOwnedCalendars().forEach(function (c) {
    c.getEvents(ini, fin).forEach(function (ev) {
      const t = ev.getTitle();
      if (t.indexOf(pref) === 0 || t.indexOf('💊 ') === 0) { try { ev.deleteEvent(); borrados++; } catch (e) {} }
    });
  });
  setState('cal_sync', '');
  setState('cal_limpio_v1', new Date().toISOString());
  logAgent('limpiar-calendario', 0, 0, borrados + ' eventos de pagos/medicamentos borrados');
  return borrados;
}
