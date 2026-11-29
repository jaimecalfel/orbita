/**
 * Calendar.gs — Recordatorios en Google Calendar.
 * Pagos: 3 días antes + día límite. Cumpleaños: 14 días antes.
 */

function cal_() {
  const id = props_().getProperty('CALENDAR_ID');
  return id ? CalendarApp.getCalendarById(id) : CalendarApp.getDefaultCalendar();
}

function agregarEvento(p) {
  const fecha = new Date(p.fecha + (String(p.fecha).length === 10 ? 'T09:00:00' : ''));
  const tipo = Number(p.tipo) || 7;
  const aviso = p.aviso !== undefined ? Number(p.aviso) : (tipo === 2 ? 14 : 3);
  const ev = cal_().createAllDayEvent(PERFIL.prefijo + ' · ' + p.desc, fecha);
  ev.removeAllReminders();
  ev.addPopupReminder(Math.min(aviso * 1440 + 540, 40320)); // máx 4 semanas
  ev.addEmailReminder(Math.min(aviso * 1440 + 540, 40320));
  appendRow(TABS.EVE, { fecha: fecha, tipo: tipo, desc: p.desc, monto: p.monto || '', aviso: aviso, calId: ev.getId() });
  return { ok: true, texto: 'Recordatorio creado: ' + p.desc };
}

/** Crea (una vez) los recordatorios de pagos de los próximos 2 meses y de eventos sin calId. */
function syncCalendar() {
  const hecho = String(getState('cal_sync') || '');
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const marcas = [];
  readTab(TABS.CTA).forEach(function (c) {
    if (!c.limite || Number(c.saldo) <= 0 || [2, 4].indexOf(Number(c.tipo)) < 0) return;
    for (let k = 0; k < 2; k++) {
      const d = new Date(hoy.getFullYear(), hoy.getMonth() + k, Number(c.limite));
      if (d < hoy) continue;
      const tag = c.id + '@' + fmtDate_(d);
      if (hecho.indexOf(tag) >= 0) continue;
      const ev = cal_().createAllDayEvent(PERFIL.prefijo + ' · Pago ' + ctaName(c.id) + ' (mín $' + Number(c.minimo).toLocaleString('es-MX') + ')', d);
      ev.removeAllReminders(); ev.addPopupReminder(3 * 1440 - 540); ev.addPopupReminder(0);
      marcas.push(tag);
    }
  });
  readTab(TABS.EVE).forEach(function (e) {
    if (e.calId || new Date(e.fecha) < hoy) return;
    const ev = cal_().createAllDayEvent(PERFIL.prefijo + ' · ' + e.desc, new Date(e.fecha));
    const av = Number(e.aviso) || (Number(e.tipo) === 2 ? 14 : 3);
    ev.removeAllReminders(); ev.addPopupReminder(Math.min(av * 1440 - 540, 40320));
    updateRow(TABS.EVE, e.id, { calId: ev.getId() });
  });
  if (marcas.length) setState('cal_sync', (hecho + ',' + marcas.join(',')).slice(-4000));
  return { ok: true, texto: 'Calendario sincronizado (' + marcas.length + ' pagos nuevos)' };
}
