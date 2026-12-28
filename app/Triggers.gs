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
function escH_(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/** Quita cualquier cifra que parezca dinero (con $, con miles, o seguida de pesos/MXN/mil) y terminaciones de tarjeta. */
function limpio_(t) {
  return sinMontos_(t).replace(/\b\d{1,3}(?:[.,]\d{3})+(?:\.\d+)?\b/g, '…').replace(/\b\d+(?:[.,]\d+)?\s*(?:pesos|mxn|mil)\b/gi, '…')
    .replace(/\s*(?:con\s+)?(?:terminaci[oó]n|terminada en|\*{2,}|·{2,})\s*\d{3,4}\b/gi, '').trim();
}

/**
 * Metas de actividad que la app propuso como "plan" (caminar, escaleras, pasos diarios…). No van en el correo:
 * siguen en la app, pero no se repiten cada mañana. Los pendientes que escribe el usuario sí salen.
 */
const RE_META_PASOS_ = /(objetivo|meta)\b.*\bpasos\b|\bpasos (diarios|al d[ií]a|por d[ií]a)\b|(\d{4,}|\d+[.,]\d{3}|\bmil)\s*pasos\b/i;
const RE_BIENESTAR_ = /\bcamin(a|ar|ata|atas|e|en|ando)\b|escaleras?|elevador|ejercicio|sentadilla|estiramiento|\btrot(a|ar|e)\b|\bcorrer\b|cardio|\bgym\b|gimnasio|hidrat|vasos de agua|actividad f[ií]sica|bajar de peso|medita/i;
function esMetaBienestar_(t) {
  if (RE_META_PASOS_.test(t.titulo)) return true;
  return /^Plan: /.test(t.notas || '') && RE_BIENESTAR_.test(t.titulo + ' ' + t.notas);
}

/** Correos que la propia app manda: no se vuelven a leer como si fueran avisos. */
function esCorreoPropio_(asunto) {
  return /^☀️/.test(asunto) || ['Revisión semanal ' + PERFIL.app, 'Corte mensual ' + PERFIL.app].indexOf(String(asunto).trim()) >= 0;
}

function claveBrief_(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^\s*\d+\.\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
function diasA_(f, hoyS) { return Math.round((new Date(f + 'T12:00:00') - new Date(hoyS + 'T12:00:00')) / 864e5); }
function diaCorto_(f) { const d = new Date(f + 'T12:00:00'); return ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][Number(Utilities.formatDate(d, tz_(), 'u')) % 7] + ' ' + Number(f.slice(8, 10)); }
function cuenta_(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

/**
 * Datos del brief, ordenados por CUÁNDO: hoy, mañana, atrasado, próximos 7 días y lo nuevo del correo.
 * Cada cosa sale una sola vez. Nunca montos, saldos, deudas ni cuentas.
 */
function briefDatos_() {
  try { syncCalendar(); } catch (e) {}
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const man = new Date(hoy); man.setDate(man.getDate() + 1);
  const hoyS = fmtDate_(hoy);
  const d = { guardia: '', guardiaMan: false, clima: '', resumen: '', hoy: [], man: [], manMas: 0, atrasado: [], atrasadoMas: 0, prox: [], proxMas: 0, correo: [], sinFecha: 0, fallos: [] };
  const num = { ev: 0, tar: 0, pago: 0 };
  const vistos = [];
  const repetido = function (t) {
    const k = claveBrief_(t); if (!k) return true;
    if (vistos.some(function (v) { return v === k || (Math.min(v.length, k.length) >= 6 && (' ' + v + ' ').indexOf(' ' + k + ' ') >= 0) || (Math.min(v.length, k.length) >= 6 && (' ' + k + ' ').indexOf(' ' + v + ' ') >= 0); })) return true;
    vistos.push(k); return false;
  };
  const intenta = function (nombre, fn) { try { fn(); } catch (e) { d.fallos.push(nombre); logAgent('brief-error', 0, 0, nombre + ': ' + e.message); } };
  // Coloca algo con fecha en hoy / mañana / próximos días
  const poner = function (dias, fecha, etiqueta, texto, tipo) {
    if (dias === 0) { d.hoy.push({ k: etiqueta, t: texto, tipo: tipo }); num[tipo] = (num[tipo] || 0) + 1; }
    else if (dias === 1) d.man.push({ k: etiqueta, t: texto, tipo: tipo });
    else d.prox.push({ k: diaCorto_(fecha), t: (tipo === 'pago' ? 'Pago: ' : '') + texto, tipo: tipo, dias: dias });
  };

  intenta('guardias', function () {
    const g = estadoGuardia(hoy);
    d.guardia = g === 'guardia' || g === 'posguardia' ? g : '';
    d.guardiaMan = estadoGuardia(man) === 'guardia';
  });
  intenta('agenda', function () {
    const pref = PERFIL.prefijo + ' · ';
    agendaDias(hoy, 2).filter(function (e) { return !e.guardia; }).forEach(function (e) {
      const t = limpio_(e.titulo.indexOf(pref) === 0 ? e.titulo.slice(pref.length) : e.titulo);
      const dias = e.fecha <= hoyS ? 0 : 1;
      if (e.todoDia && repetido(t)) return;
      poner(dias, e.fecha, e.hora && e.fecha >= hoyS ? e.hora : 'Todo el día', t + (e.lugar ? ' · ' + limpio_(e.lugar).slice(0, 45) : ''), 'ev');
    });
  });
  let pagos = [];
  intenta('pagos', function () {
    pagos = proximosPagos(30);
    pagos.filter(function (p) { return p.dias <= 7; }).forEach(function (p) {
      const t = limpio_(/^(L[ií]mite|pago)\b/i.test(p.desc) ? nombrePago_(p.desc) : p.desc); if (repetido(t)) return;
      poner(p.dias, p.fecha, 'Pago', t.replace(/^Pago (de )?/i, '').replace(/^./, function (c) { return c.toUpperCase(); }), 'pago');
    });
  });
  intenta('pendientes', function () {
    const ts = listarTareas().filter(function (t) { return !esMetaBienestar_(t); });
    d.sinFecha = ts.filter(function (t) { return !t.due; }).length;
    const atr = [];
    ts.filter(function (t) { return t.due; }).sort(function (a, b) { return a.vencida && b.vencida ? b.due.localeCompare(a.due) : a.due.localeCompare(b.due); }).forEach(function (t) {
      const dias = diasA_(t.due, hoyS), txt = limpio_(t.titulo).replace(/^\d+\.\s+/, '').replace(/\s*(por|de)?\s*\$…/gi, '');
      if (dias > 7 || repetido(txt)) return;
      if (dias < 0) atr.push({ k: dias === -1 ? 'Ayer' : 'Hace ' + (-dias) + ' días', t: txt, tipo: 'mal' });
      else poner(dias, t.due, 'Pendiente', txt, 'tar');
    });
    d.atrasado = atr.slice(0, 3); d.atrasadoMas = Math.max(0, atr.length - 3);
  });
  intenta('fechas', function () {
    readTab(TABS.EVE).forEach(function (e) {
      const f = fmtDate_(new Date(e.fecha)), dias = diasA_(f, hoyS), tipo = Number(e.tipo);
      if (dias < 0 || dias > 7 || tipo === 1 || tipo === 8) return;
      let t = limpio_(e.desc); if (repetido(t)) return;
      const cumple = tipo === 2 && !/navidad|a[nñ]o nuevo|reyes|regalo/i.test(t);
      if (cumple) t = '🎂 Cumpleaños de ' + t.replace(/^cumplea[nñ]os( de)?\s*/i, '');
      poner(dias, f, 'Todo el día', t, 'fecha');
    });
  });
  intenta('correo', function () {
    const ayer = sumaDia_(hoyS, -1);
    const RE_PAGO = /\bpag(o|ar|a)\b|tarjeta|\btdc\b|vence|fecha l[ií]mite/i;
    const palabras = pagos.map(function (p) { return claveBrief_(nombrePago_(p.desc)).split(' ').filter(function (w) { return w.length > 3 && !/^(pago|tarjeta|credito|limite)$/.test(w); }); });
    bandeja_().filter(function (x) { return x.estado === 'nueva' && x.tipo !== 'compra'; }).reverse().forEach(function (x) {
      const t = limpio_(String(x.titulo || '').replace(/\s*\([^)]*\b(hoy|ma[nñ]ana)\b[^)]*\)/gi, ''));
      if (/^(☀️|resumen del d[ií]a|tu d[ií]a\b|brief)/i.test(t)) return;                    // el propio correo de la app
      const nuevo = String(x.recibido || '') >= ayer, k = ' ' + claveBrief_(t) + ' ';
      const dias = /^\d{4}-\d\d-\d\d$/.test(x.fecha || '') ? diasA_(x.fecha, hoyS) : null;
      if (dias !== null && dias < 0) return;                                                 // ya pasó
      if (RE_PAGO.test(t) && palabras.some(function (ws) { return ws.length && ws.some(function (w) { return k.indexOf(' ' + w + ' ') >= 0; }); })) return; // ya está en Pagos
      if (dias !== null && dias <= 7 && x.tipo !== 'aviso') { if (!repetido(t)) poner(dias, x.fecha, x.hora || 'Correo', t, 'correo'); return; }
      if (nuevo && !repetido(t)) d.correo.push({ k: x.tipo === 'evento' ? 'Evento' : x.tipo === 'tarea' ? 'Tarea' : 'Aviso', t: t + (dias !== null ? ' · ' + diaCorto_(x.fecha) + '/' + x.fecha.slice(5, 7) : ''), tipo: 'correo' });
    });
    d.correo = d.correo.slice(0, 3);
  });
  try { const c = clima_(); if (c) { const h = c.dias && c.dias[0]; d.clima = h ? h.min + '° a ' + h.max + '° · ' + h.cielo + (h.lluvia >= 40 ? ' · ☔ ' + h.lluvia + '% de lluvia' : '') : c.ahora + '° · ' + c.cielo; } } catch (e) {}

  // Orden: con hora primero, luego todo el día, pagos y pendientes
  const peso = function (x) { return /^\d\d:\d\d$/.test(x.k) ? '0' + x.k : { ev: '1', fecha: '2', pago: '3', tar: '4', correo: '5' }[x.tipo] || '6'; };
  const orden = function (a, b) { return peso(a).localeCompare(peso(b)); };
  d.hoy.sort(orden); d.man.sort(orden); d.manMas = Math.max(0, d.man.length - 6); d.man = d.man.slice(0, 6);
  d.prox.sort(function (a, b) { return a.dias - b.dias; }); d.proxMas = Math.max(0, d.prox.length - 6); d.prox = d.prox.slice(0, 6);

  const partes = [];
  if (d.guardia) partes.push(d.guardia === 'guardia' ? 'Guardia' : 'Posguardia');
  if (num.ev) partes.push(cuenta_(num.ev, 'evento', 'eventos'));
  if (num.pago) partes.push(cuenta_(num.pago, 'pago', 'pagos'));
  if (num.tar) partes.push(cuenta_(num.tar, 'pendiente', 'pendientes'));
  if (!partes.length && d.hoy.length) partes.push(cuenta_(d.hoy.length, 'cosa', 'cosas') + ' para hoy');
  d.resumen = partes.join(' · ') || (d.fallos.length ? 'Tu día' : 'Sin compromisos');
  return d;
}

/** Secciones en orden, compartidas por la versión HTML y la de texto. */
function briefSecciones_(d) {
  const mas = function (n) { return n ? 'y ' + n + ' más en la app' : ''; };
  const man = (d.guardiaMan ? [{ k: 'Guardia', t: 'Tienes guardia: deja listo lo de hoy', tipo: 'guardia' }] : []).concat(d.man);
  const hoy = (d.guardia ? [{ k: d.guardia === 'guardia' ? 'Guardia' : 'Posguardia', t: d.guardia === 'guardia' ? 'Hoy estás de guardia' : 'Día para descansar', tipo: 'guardia' }] : []).concat(d.hoy);
  return [
    { t: 'Hoy', f: hoy, vacio: d.fallos.length ? '' : 'Sin eventos, pagos ni pendientes para hoy.' },
    { t: 'Mañana', f: man, nota: mas(d.manMas) },
    { t: 'Atrasado', f: d.atrasado, nota: mas(d.atrasadoMas) },
    { t: 'Próximos 7 días', f: d.prox, nota: mas(d.proxMas) },
    { t: 'Nuevo en tu correo', f: d.correo }
  ].filter(function (s) { return s.f.length || s.vacio; });
}
function briefPie_(d) {
  return [d.fallos.length ? 'Hoy no pude leer: ' + d.fallos.join(', ') + '.' : '',
    d.sinFecha ? cuenta_(d.sinFecha, 'pendiente sin fecha', 'pendientes sin fecha') + ' en la app.' : '',
    'Tus cifras de dinero solo se ven en la app.'].filter(Boolean);
}

/** HTML del brief, pensado para leerse bien en el celular (tablas e estilos en línea, como piden los clientes de correo). */
function briefHtml_(d, hoyTxt) {
  const C = { tinta: '#1f1c19', gris: '#6b645c', linea: '#ece6dd', fondo: '#f4f1ec' };
  const color = { mal: '#b93a0a', pago: '#3f5bd8', guardia: '#15703a' };
  const seccion = function (s, i) {
    const filas = s.f.map(function (f, j) {
      const b = j ? 'border-top:1px solid ' + C.linea + ';' : '';
      return '<tr><td width="92" style="width:92px;padding:9px 8px 9px 0;vertical-align:top;font-size:14px;line-height:21px;font-weight:bold;color:' + (color[f.tipo] || C.gris) + ';' + b + '">' + escH_(f.k) + '</td>' +
        '<td style="padding:9px 0;vertical-align:top;font-size:16px;line-height:21px;color:' + C.tinta + ';word-break:break-word;' + b + '">' + escH_(f.t) + '</td></tr>';
    }).join('');
    return '<tr><td style="padding:' + (i ? 22 : 20) + 'px 22px 0"><div style="font-size:18px;font-weight:bold;color:' + C.tinta + ';padding-bottom:4px">' + escH_(s.t) + '</div>' +
      (filas ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' + filas + '</table>'
        : '<div style="font-size:16px;line-height:21px;padding:6px 0;color:' + C.gris + '">' + escH_(s.vacio) + '</div>') +
      (s.nota ? '<div style="font-size:14px;color:' + C.gris + ';padding:2px 0 0 92px">' + escH_(s.nota) + '</div>' : '') + '</td></tr>';
  };
  return [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>',
    '<body style="margin:0;padding:0;background:' + C.fondo + '">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.fondo + '"><tr><td align="center" style="padding:16px 10px">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">',
    '<tr><td style="background:' + C.tinta + ';padding:20px 22px;color:#ffffff">',
    '<div style="font-size:14px;color:#d6d0c8">' + escH_(cap_(hoyTxt)) + '</div>',
    '<div style="font-size:22px;line-height:28px;font-weight:bold;padding-top:2px">' + escH_(d.resumen) + '</div>',
    d.clima ? '<div style="font-size:14px;color:#d6d0c8;padding-top:4px">' + escH_(d.clima) + '</div>' : '',
    '</td></tr>',
    briefSecciones_(d).map(seccion).join(''),
    '<tr><td style="padding:22px"><div style="border-top:1px solid ' + C.linea + ';padding-top:12px;font-size:13px;line-height:19px;color:' + C.gris + '">' + briefPie_(d).map(escH_).join('<br>') + '</div></td></tr>',
    '</table></td></tr></table></body></html>'
  ].join('');
}

/** Versión en texto (la que muestran las notificaciones y relojes). */
function briefTexto_(d, hoyTxt) {
  const out = [cap_(hoyTxt) + ': ' + d.resumen]; if (d.clima) out.push(d.clima);
  briefSecciones_(d).forEach(function (s) {
    out.push('', s.t.toUpperCase());
    if (!s.f.length) out.push(s.vacio);
    s.f.forEach(function (f) { out.push('• ' + f.k + ': ' + f.t); });
    if (s.nota) out.push(s.nota);
  });
  return out.concat('', briefPie_(d)).join('\n');
}

function briefDiario() {
  const d = briefDatos_();
  const n = new Date(), dd = Number(Utilities.formatDate(n, tz_(), 'u')) % 7;
  const hoyTxt = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][dd] + ' ' + Utilities.formatDate(n, tz_(), 'd') + ' de ' +
    ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(Utilities.formatDate(n, tz_(), 'M')) - 1];
  const asunto = '☀️ ' + cap_(hoyTxt) + ': ' + d.resumen;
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
