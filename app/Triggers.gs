/**
 * Triggers.gs — Brief diario 6:00, revisión semanal (domingo), corte mensual (día 1).
 * Ejecuta instalarTriggers() UNA vez desde el editor.
 */

function instalarTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('briefDiario').timeBased().atHour(6).everyDays(1).inTimezone(tz_()).create();
  ScriptApp.newTrigger('revisionSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(9).inTimezone(tz_()).create();
  ScriptApp.newTrigger('corteMensual').timeBased().onMonthDay(1).atHour(7).inTimezone(tz_()).create();
  ScriptApp.newTrigger('cicloCorreos').timeBased().everyMinutes(30).create();
  ScriptApp.newTrigger('precalentar').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('ideasDiarias').timeBased().atHour(19).everyDays(1).inTimezone(tz_()).create();
  return 'Triggers instalados';
}

function cicloCorreos() {
  try { leerCorreosBancarios(); } catch (e) { logAgent('gmail-error', 0, 0, e.message); }
  try { bandejaInteligente(); } catch (e) { logAgent('bandeja-error', 0, 0, e.message); }
  precalentar();
}
/** Mantiene Inicio precalculado para que la app abra al instante. */
function precalentar() { try { inicio(true); } catch (e) {} }
function ideasDiarias() { try { syncGuardias(false); if (!enGuardia_()) generarIdeas(); } catch (e) { logAgent('ideas-error', 0, 0, e.message); } }

function destino_() { return props_().getProperty('EMAIL_DESTINO') || Session.getEffectiveUser().getEmail(); }

/**
 * Brief diario por correo: SOLO recordatorios en viñetas. Nunca montos, saldos, deudas ni cuentas
 * (el correo lo pueden leer otras apps/personas). Las cifras viven solo en Dinero, tras huella / Windows Hello.
 */
function cuandoTxt_(dias) { return dias <= 0 ? 'Hoy' : dias === 1 ? 'Mañana' : 'En ' + dias + ' días'; }
function escH_(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

function briefItems_() {
  try { syncCalendar(); } catch (e) {}
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const man = new Date(hoy); man.setDate(man.getDate() + 1);
  const sec = [];
  // Guardia
  try { const g = estadoGuardia(hoy), gm = estadoGuardia(man);
    const l = []; if (g === 'guardia') l.push('Hoy tienes guardia'); else if (g === 'posguardia') l.push('Hoy es posguardia: descansa');
    if (gm === 'guardia') l.push('Mañana tienes guardia');
    if (l.length) sec.push({ t: 'Guardia', i: l }); } catch (e) {}
  // Agenda de hoy y mañana
  try { const ag = agendaDias(hoy, 2).filter(function (e) { return !e.guardia; }).slice(0, 8).map(function (e) {
      return (e.fecha === fmtDate_(hoy) ? 'Hoy' : 'Mañana') + (e.hora ? ' ' + e.hora : '') + ' · ' + sinMontos_(e.titulo); });
    if (ag.length) sec.push({ t: 'Agenda', i: ag }); } catch (e) {}
  // Pagos: solo qué y cuándo, sin montos
  try { const pg = proximosPagos(3).map(function (p) { return 'Pendiente: ' + nombrePago_(p.desc) + ' · ' + cuandoTxt_(p.dias).toLowerCase(); });
    if (pg.length) sec.push({ t: 'Pagos pendientes', i: pg }); } catch (e) {}
  // Cumpleaños (14 días) y otros eventos (3 días), sin montos
  try { const ev = readTab(TABS.EVE).map(function (e) { const d = new Date(e.fecha); return { dias: Math.round((d - hoy) / 864e5), tipo: Number(e.tipo), desc: e.desc }; })
      .filter(function (e) { return e.dias >= 0 && e.tipo !== 1 && e.tipo !== 8 && (e.tipo === 2 ? e.dias <= 14 : e.dias <= 3); })
      .sort(function (a, b) { return a.dias - b.dias; });
    const cum = ev.filter(function (e) { return e.tipo === 2; }).map(function (e) { return cuandoTxt_(e.dias) + ': cumpleaños de ' + sinMontos_(e.desc).replace(/^cumplea[nñ]os( de)?\s*/i, ''); });
    const otros = ev.filter(function (e) { return e.tipo !== 2; }).map(function (e) { return cuandoTxt_(e.dias) + ': ' + sinMontos_(e.desc); });
    if (cum.length) sec.push({ t: 'Cumpleaños', i: cum });
    if (otros.length) sec.push({ t: 'Próximos días', i: otros }); } catch (e) {}
  // Tareas (hoy, vencidas, próximos 3 días)
  try { const lim = fmtDate_(new Date(hoy.getTime() + 3 * 864e5));
    const ts = listarTareas().filter(function (t) { return !t.due || t.due <= lim; }).slice(0, 8).map(function (t) {
      return (t.vencida ? 'Vencida: ' : t.hoy ? 'Hoy: ' : t.due ? t.due.slice(5).split('-').reverse().join('/') + ': ' : '') + sinMontos_(t.titulo); });
    if (ts.length) sec.push({ t: 'Tareas', i: ts }); } catch (e) {}
  // Lo que llegó al correo y propone acción (sin compras/montos)
  try { const bi = bandejaInicio_().items.slice(0, 5).map(function (x) { return 'Te llegó: ' + sinMontos_(x.titulo) + (x.fecha ? ' (' + x.fecha + ')' : '') + ' — ¿la agendo?'; });
    if (bi.length) sec.push({ t: 'Desde tu correo', i: bi }); } catch (e) {}
  return sec;
}

function briefDiario() {
  const sec = briefItems_();
  const hoyTxt = Utilities.formatDate(new Date(), tz_(), 'EEEE d MMM');
  const html = ['<div style="font-family:Arial,sans-serif;max-width:520px;color:#1f1c19">',
    '<h2 style="margin:0 0 4px">Buenos días, ' + escH_(PERFIL.nombre) + '</h2>',
    '<div style="color:#6b645c;margin-bottom:12px">' + escH_(hoyTxt) + '</div>',
    sec.length ? sec.map(function (s) { return '<h3 style="margin:14px 0 4px;font-size:15px">' + escH_(s.t) + '</h3><ul style="margin:0;padding-left:20px">' +
      s.i.map(function (x) { return '<li style="margin:3px 0">' + escH_(x) + '</li>'; }).join('') + '</ul>'; }).join('') : '<p>Nada pendiente para hoy. ¡Buen día!</p>',
    '<p style="color:#8a837a;font-size:12px;margin-top:18px">Las cifras de tus finanzas solo se ven en la app, con huella o Windows Hello.</p></div>'].join('');
  MailApp.sendEmail({ to: destino_(), subject: 'Tu día · ' + hoyTxt, htmlBody: html });
  logAgent('brief', 0, 0, 'enviado');
}

function revisionSemanal() {
  // Sin cifras por correo: el detalle de presupuesto y metas se ve en Dinero (protegido).
  MailApp.sendEmail({ to: destino_(), subject: 'Revisión semanal ' + PERFIL.app, htmlBody: '<p>Tu revisión semanal está lista en la app (Dinero → Revisión). Por privacidad no se envían cifras por correo.</p>' });
  logAgent('semanal', 0, 0, 'enviado');
  try { revisionSemanalIA(); } catch (e) { logAgent('revision-error', 0, 0, e.message); }
}

function corteMensual() {
  const r = resumen();
  setState('corte_' + r.hoy.slice(0, 7), JSON.stringify({ deuda: r.deuda, disponible: r.disponible, efectivo: r.efectivo }));
  // El PDF con cifras se guarda solo en tu Drive; el correo no lleva montos ni adjuntos.
  try { pdfMesAnterior_(); } catch (e) { logAgent('pdf-error', 0, 0, e.message); }
  MailApp.sendEmail({ to: destino_(), subject: 'Corte mensual ' + PERFIL.app, htmlBody: 'Tu corte del mes está listo en la app (Dinero) y el reporte PDF quedó en tu Drive.' + (r.disponible < 60000 ? '<br><b>Revisa tu colchón de crédito en la app.</b>' : '') });
  logAgent('corte', 0, 0, 'ok');
}
