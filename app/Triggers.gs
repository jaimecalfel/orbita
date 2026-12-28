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
  try { cicloProgramadas_(); } catch (e) { logAgent('rutina-error', 0, 0, e.message); }
  precalentar();
}
/** Mantiene Inicio precalculado para que la app abra al instante. */
function precalentar() { try { inicio(true); } catch (e) {} }
function ideasDiarias() { try { syncGuardias(false); if (!enGuardia_()) { const g = generarIdeas(); if (g && g.ok && !/^0 /.test(g.texto)) novedad_('ideas', 'Ideas nuevas', 'Preparé ' + g.texto + ' para que las revises en Ideas.'); } } catch (e) { logAgent('ideas-error', 0, 0, e.message); } }

function destino_() { return props_().getProperty('EMAIL_DESTINO') || Session.getEffectiveUser().getEmail(); }

/**
 * Brief diario por correo: SOLO recordatorios en viñetas. Nunca montos, saldos, deudas ni cuentas
 * (el correo lo pueden leer otras apps/personas). Las cifras viven solo en Dinero, tras huella / Windows Hello.
 */
function cuandoTxt_(dias) { return dias <= 0 ? 'Hoy' : dias === 1 ? 'Mañana' : 'En ' + dias + ' días'; }
function escH_(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/** Quita cualquier cifra que parezca dinero (con $, con miles, o seguida de pesos/MXN/mil). */
function limpio_(t) {
  return sinMontos_(t).replace(/\b\d{1,3}(?:[.,]\d{3})+(?:\.\d+)?\b/g, '…').replace(/\b\d+(?:[.,]\d+)?\s*(?:pesos|mxn|mil)\b/gi, '…').trim();
}

/** Datos del brief, ya ordenados por importancia. Nunca montos, saldos, deudas ni cuentas. */
function briefDatos_() {
  try { syncCalendar(); } catch (e) {}
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const man = new Date(hoy); man.setDate(man.getDate() + 1);
  const hoyS = fmtDate_(hoy);
  const d = { top: [], guardia: '', agendaHoy: [], agendaMan: [], tareas: [], pagos: [], fechas: [], correo: [], clima: '' };
  try { const g = estadoGuardia(hoy), gm = estadoGuardia(man);
    d.guardia = g === 'guardia' ? 'Hoy tienes guardia' : g === 'posguardia' ? 'Hoy es posguardia: descansa' : '';
    if (gm === 'guardia') d.guardia += (d.guardia ? ' · ' : '') + 'Mañana tienes guardia'; } catch (e) {}
  try { agendaDias(hoy, 2).filter(function (e) { return !e.guardia; }).slice(0, 10).forEach(function (e) {
      (e.fecha === hoyS ? d.agendaHoy : d.agendaMan).push({ k: e.hora || 'Todo el día', t: limpio_(e.titulo) }); }); } catch (e) {}
  try { const lim = fmtDate_(new Date(hoy.getTime() + 3 * 864e5));
    listarTareas().filter(function (t) { return !t.due || t.due <= lim; })
      .sort(function (a, b) { return (b.vencida - a.vencida) || (b.hoy - a.hoy) || String(a.due || '9').localeCompare(String(b.due || '9')); })
      .slice(0, 8).forEach(function (t) {
        d.tareas.push({ k: t.vencida ? 'Vencida' : t.hoy ? 'Hoy' : t.due ? t.due.slice(5).split('-').reverse().join('/') : 'Sin fecha',
          tono: t.vencida ? 'mal' : t.hoy ? 'hoy' : '', t: limpio_(t.titulo) }); }); } catch (e) {}
  try { proximosPagos(3).forEach(function (p) { d.pagos.push({ k: cuandoTxt_(p.dias), tono: p.dias <= 0 ? 'mal' : p.dias === 1 ? 'hoy' : '', t: limpio_(nombrePago_(p.desc)) }); }); } catch (e) {}
  try { readTab(TABS.EVE).map(function (e) { const x = new Date(e.fecha); return { dias: Math.round((x - hoy) / 864e5), tipo: Number(e.tipo), desc: e.desc }; })
      .filter(function (e) { return e.dias >= 0 && e.tipo !== 1 && e.tipo !== 8 && (e.tipo === 2 ? e.dias <= 14 : e.dias <= 3); })
      .sort(function (a, b) { return a.dias - b.dias; }).slice(0, 6)
      .forEach(function (e) { d.fechas.push({ k: cuandoTxt_(e.dias), tono: e.dias === 0 ? 'hoy' : '',
        t: e.tipo === 2 ? '🎂 Cumpleaños de ' + limpio_(e.desc).replace(/^cumplea[nñ]os( de)?\s*/i, '') : limpio_(e.desc) }); }); } catch (e) {}
  try { bandejaInicio_().items.slice(0, 5).forEach(function (x) { d.correo.push({ k: x.tipo === 'evento' ? 'Evento' : x.tipo === 'tarea' ? 'Tarea' : 'Aviso',
      t: limpio_(x.titulo) + (x.fecha ? ' · ' + x.fecha.slice(5).split('-').reverse().join('/') : '') }); }); } catch (e) {}
  try { const c = clima_(); if (c) { const h = c.dias && c.dias[0]; d.clima = c.ahora + '° · ' + c.cielo + (h ? ' · máx ' + h.max + '° / mín ' + h.min + '°' + (h.lluvia >= 40 ? ' · lluvia ' + h.lluvia + '%' : '') : ''); } } catch (e) {}
  // Lo más importante, arriba
  if (d.guardia) d.top.push('🩺 ' + d.guardia);
  const venc = d.tareas.filter(function (t) { return t.tono === 'mal'; }).length;
  if (venc) d.top.push('⚠️ ' + venc + (venc === 1 ? ' tarea vencida' : ' tareas vencidas'));
  if (d.agendaHoy.length) d.top.push('🗓️ ' + d.agendaHoy.length + (d.agendaHoy.length === 1 ? ' evento hoy' : ' eventos hoy') + ', el primero: ' + d.agendaHoy[0].k + ' ' + d.agendaHoy[0].t);
  const pagoYa = d.pagos.filter(function (p) { return p.tono; });
  if (pagoYa.length) d.top.push('💳 ' + pagoYa.map(function (p) { return p.t + ' (' + p.k.toLowerCase() + ')'; }).join(', '));
  const cumHoy = d.fechas.filter(function (f) { return f.tono === 'hoy' && /Cumplea/.test(f.t); });
  if (cumHoy.length) d.top.push(cumHoy.map(function (f) { return f.t; }).join(', ') + ' hoy');
  if (d.correo.length) d.top.push('📬 ' + d.correo.length + (d.correo.length === 1 ? ' aviso de tu correo' : ' avisos de tu correo') + ' por revisar');
  d.top = d.top.slice(0, 4);
  return d;
}

/** HTML del brief, pensado para leerse bien en el celular (tablas e estilos en línea, como piden los clientes de correo). */
function briefHtml_(d, hoyTxt) {
  const C = { tinta: '#1f1c19', gris: '#6b645c', suave: '#8a837a', linea: '#ece6dd', fondo: '#f4f1ec', acento: '#3f5bd8', mal: '#c2410c', ok: '#15803d' };
  const pill = function (txt, tono) {
    const bg = tono === 'mal' ? '#fdecdf' : tono === 'hoy' ? '#e7ecfd' : '#f1ede7', fg = tono === 'mal' ? C.mal : tono === 'hoy' ? C.acento : C.gris;
    return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:' + bg + ';color:' + fg + ';font-size:12px;font-weight:bold;white-space:nowrap">' + escH_(txt) + '</span>';
  };
  const seccion = function (emoji, titulo, filas, vacio) {
    if (!filas.length && !vacio) return '';
    const cuerpo = filas.length ? filas.map(function (f, i) {
      return '<tr><td style="padding:9px 10px 9px 0;vertical-align:top;width:112px;' + (i ? 'border-top:1px solid ' + C.linea + ';' : '') + '">' + pill(f.k, f.tono) + '</td>' +
        '<td style="padding:9px 0;vertical-align:top;font-size:15px;line-height:1.4;color:' + C.tinta + ';' + (i ? 'border-top:1px solid ' + C.linea + ';' : '') + '">' + escH_(f.t) + '</td></tr>';
    }).join('') : '<tr><td style="padding:6px 0;color:' + C.suave + ';font-size:14px">' + escH_(vacio) + '</td></tr>';
    return '<tr><td style="padding:18px 22px 4px"><div style="font-size:13px;font-weight:bold;letter-spacing:.06em;text-transform:uppercase;color:' + C.gris + ';margin-bottom:4px">' +
      emoji + ' ' + escH_(titulo) + (filas.length ? ' <span style="color:' + C.suave + ';font-weight:normal">· ' + filas.length + '</span>' : '') + '</div>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed"><colgroup><col width="112"><col></colgroup>' + cuerpo + '</table></td></tr>';
  };
  const top = d.top.length
    ? d.top.map(function (t) { return '<tr><td style="padding:5px 0;font-size:15px;line-height:1.45;color:' + C.tinta + '">' + escH_(t) + '</td></tr>'; }).join('')
    : '<tr><td style="padding:5px 0;font-size:15px;color:' + C.ok + '">✅ Nada urgente hoy. ¡Buen día!</td></tr>';
  const agenda = d.agendaHoy.concat(d.agendaMan.map(function (e) { return { k: 'Mañana ' + (e.k === 'Todo el día' ? '' : e.k), t: e.t }; }));
  return [
    '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>',
    '<body style="margin:0;padding:0;background:' + C.fondo + '">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.fondo + '"><tr><td align="center" style="padding:16px 10px">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">',
    // Encabezado
    '<tr><td style="background:' + C.tinta + ';padding:22px 22px 18px;color:#ffffff">',
    '<div style="font-size:13px;opacity:.75">' + escH_(hoyTxt.charAt(0).toUpperCase() + hoyTxt.slice(1)) + '</div>',
    '<div style="font-size:22px;font-weight:bold;margin-top:2px">Buenos días, ' + escH_(PERFIL.nombre) + '</div>',
    d.clima ? '<div style="font-size:14px;opacity:.85;margin-top:6px">🌤️ ' + escH_(d.clima) + '</div>' : '',
    '</td></tr>',
    // Lo más importante
    '<tr><td style="padding:18px 22px 6px"><div style="background:#f7f5f1;border-left:4px solid ' + C.acento + ';border-radius:10px;padding:12px 14px">',
    '<div style="font-size:13px;font-weight:bold;letter-spacing:.06em;text-transform:uppercase;color:' + C.acento + ';margin-bottom:4px">Lo más importante</div>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + top + '</table></div></td></tr>',
    seccion('🗓️', 'Agenda', agenda, 'Sin eventos hoy ni mañana'),
    seccion('✅', 'Pendientes', d.tareas, 'Sin pendientes próximos'),
    seccion('💳', 'Pagos (sin montos)', d.pagos),
    seccion('🎉', 'Fechas próximas', d.fechas),
    seccion('📬', 'Desde tu correo', d.correo),
    d.correo.length ? '<tr><td style="padding:2px 22px 0;font-size:13px;color:' + C.suave + '">Agéndalos o descártalos desde Inicio en la app.</td></tr>' : '',
    // Pie
    '<tr><td style="padding:20px 22px 22px"><div style="border-top:1px solid ' + C.linea + ';padding-top:12px;font-size:12px;line-height:1.5;color:' + C.suave + '">',
    '🔒 Por privacidad, las cifras de tus finanzas solo se ven en la app, con huella o Windows Hello.</div></td></tr>',
    '</table></td></tr></table></body></html>'
  ].join('');
}

/** Versión en texto (la que muestran las notificaciones y relojes). */
function briefTexto_(d, hoyTxt) {
  const out = ['Buenos días, ' + PERFIL.nombre + ' · ' + hoyTxt, ''];
  out.push('LO MÁS IMPORTANTE'); (d.top.length ? d.top : ['Nada urgente hoy']).forEach(function (t) { out.push('• ' + t); });
  const bloque = function (t, filas) { if (!filas.length) return; out.push('', t.toUpperCase()); filas.forEach(function (f) { out.push('• ' + f.k + ' — ' + f.t); }); };
  bloque('Agenda de hoy', d.agendaHoy); bloque('Mañana', d.agendaMan); bloque('Pendientes', d.tareas);
  bloque('Pagos', d.pagos); bloque('Fechas próximas', d.fechas); bloque('Desde tu correo', d.correo);
  out.push('', 'Las cifras de tus finanzas solo se ven en la app.');
  return out.join('\n');
}

function briefDiario() {
  const d = briefDatos_();
  const n = new Date(), dd = Number(Utilities.formatDate(n, tz_(), 'u')) % 7;
  const hoyTxt = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][dd] + ' ' + Utilities.formatDate(n, tz_(), 'd') + ' de ' +
    ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(Utilities.formatDate(n, tz_(), 'M')) - 1];
  const asunto = '☀️ Tu día · ' + hoyTxt + (d.top.length ? ' · ' + d.top.length + (d.top.length === 1 ? ' cosa importante' : ' cosas importantes') : '');
  MailApp.sendEmail({ to: destino_(), subject: asunto, body: briefTexto_(d, hoyTxt), htmlBody: briefHtml_(d, hoyTxt), name: PERFIL.app || 'Asistente' });
  logAgent('brief', 0, 0, 'enviado');
  return { ok: true, texto: 'Brief enviado a tu correo ✓' };
}

function revisionSemanal() {
  // Sin cifras por correo: el detalle de presupuesto y metas se ve en Dinero (protegido).
  MailApp.sendEmail({ to: destino_(), subject: 'Revisión semanal ' + PERFIL.app, htmlBody: '<p>Tu revisión semanal está lista en la app (Dinero → Revisión). Por privacidad no se envían cifras por correo.</p>' });
  logAgent('semanal', 0, 0, 'enviado');
  try { const rv = revisionSemanalIA(); if (rv && rv.ok) novedad_('revision', 'Revisión semanal', String(rv.revision.titulo || 'Lista') + (rv.revision.accion ? '\nAcción de la semana: ' + rv.revision.accion : '')); } catch (e) { logAgent('revision-error', 0, 0, e.message); }
}

function corteMensual() {
  const r = resumen();
  setState('corte_' + r.hoy.slice(0, 7), JSON.stringify({ deuda: r.deuda, disponible: r.disponible, efectivo: r.efectivo }));
  // El PDF con cifras se guarda solo en tu Drive; el correo no lleva montos ni adjuntos.
  try { pdfMesAnterior_(); } catch (e) { logAgent('pdf-error', 0, 0, e.message); }
  MailApp.sendEmail({ to: destino_(), subject: 'Corte mensual ' + PERFIL.app, htmlBody: 'Tu corte del mes está listo en la app (Dinero) y el reporte PDF quedó en tu Drive.' + (r.disponible < 60000 ? '<br><b>Revisa tu colchón de crédito en la app.</b>' : '') });
  logAgent('corte', 0, 0, 'ok');
}
