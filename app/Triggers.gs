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
function $_(n) { return '$' + Math.round(n).toLocaleString('es-MX'); }

function briefDiario() {
  syncCalendar();
  const r = resumen();
  const pagos = r.pagos.filter(function (p) { return p.dias <= 3; });
  const eventos = r.eventos.filter(function (e) { return e.dias <= 14 && e.tipoId === 2 || e.dias <= 3; });
  const html = [
    '<div style="font-family:Arial,sans-serif;max-width:520px">',
    '<h2 style="margin:0 0 8px">Buenos días, ' + PERFIL.nombre + '</h2>',
    '<p>Ayer y este mes llevas <b>' + $_(r.gastoMes) + '</b> de ' + $_(r.presTotal) + '. Te quedan <b>' + $_(r.restanteMes) + '</b>.</p>',
    '<p>Efectivo: ' + $_(r.efectivo) + ' · Crédito disponible: ' + $_(r.disponible) + ' · Deuda total: ' + $_(r.deuda) + '</p>',
    pagos.length ? '<h3>Pagos en ≤3 días</h3><ul>' + pagos.map(function (p) { return '<li>' + p.fecha + ' — ' + p.desc + ' ' + $_(p.monto) + '</li>'; }).join('') + '</ul>' : '<p>Sin pagos en los próximos 3 días.</p>',
    eventos.length ? '<h3>Próximos</h3><ul>' + eventos.map(function (e) { return '<li>' + e.fecha + ' — ' + e.desc + (e.monto ? ' (' + $_(e.monto) + ')' : '') + '</li>'; }).join('') + '</ul>' : '',
    r.pendientes.length ? '<h3>Pendientes</h3><ul>' + r.pendientes.slice(0, 5).map(function (p) { return '<li>' + p.desc + '</li>'; }).join('') + '</ul>' : '',
    '</div>'
  ].join('');
  MailApp.sendEmail({ to: destino_(), subject: 'Brief ' + PERFIL.app + ' · ' + r.hoy, htmlBody: html });
  logAgent('brief', 0, 0, 'enviado');
}

function revisionSemanal() {
  const r = resumen();
  const lineas = r.presupuesto.map(function (p) { return p.nombre + ': ' + $_(p.gastado) + ' / ' + $_(p.limite); }).join('<br>');
  MailApp.sendEmail({ to: destino_(), subject: 'Revisión semanal ' + PERFIL.app, htmlBody: '<h3>Presupuesto</h3>' + lineas + '<h3>Metas</h3>' + r.metas.map(function (m) { return m.prio + '. ' + m.desc + (m.saldo !== null ? ' — saldo ' + $_(m.saldo) : ''); }).join('<br>') });
  logAgent('semanal', 0, 0, 'enviado');
  try { revisionSemanalIA(); } catch (e) { logAgent('revision-error', 0, 0, e.message); }
}

function corteMensual() {
  const r = resumen();
  setState('corte_' + r.hoy.slice(0, 7), JSON.stringify({ deuda: r.deuda, disponible: r.disponible, efectivo: r.efectivo }));
  let adjuntos = [];
  try { adjuntos = [pdfMesAnterior_()]; } catch (e) { logAgent('pdf-error', 0, 0, e.message); }
  MailApp.sendEmail({ to: destino_(), subject: 'Corte mensual ' + PERFIL.app, attachments: adjuntos, htmlBody: 'Deuda total: ' + $_(r.deuda) + '<br>Crédito disponible: ' + $_(r.disponible) + (r.disponible < 60000 ? '<br><b>⚠ El colchón de crédito bajó de $60,000.</b>' : '') });
  logAgent('corte', 0, 0, 'ok');
}
