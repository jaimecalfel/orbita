/**
 * Agente.gs — Capa proactiva (al estilo de Claude Duet, Muse y las rutinas de Claude Code):
 *  1) "Necesita tu atención": reglas sin IA que revisan agenda, pendientes y salud. Nunca montos.
 *  2) Rutinas programadas: instrucciones que el asistente corre solo (diaria / semanal / mensual).
 *  3) Novedades: lo que el asistente hizo por su cuenta ("Mientras no estabas").
 *  4) Hilo: la conversación se conserva entre dispositivos, sin cifras de dinero.
 */

// ================= 1) Necesita tu atención =================
function hashCorto_(t) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(t))).slice(0, 6);
}
function ocultas_() { try { return JSON.parse(getState('atencion_oculta') || '{}'); } catch (e) { return {}; } }

/** "Ahora no": el aviso no regresa en `dias` días (en ningún dispositivo). */
function posponerAtencion(id, dias) {
  const o = ocultas_(), hoy = fmtDate_(new Date());
  Object.keys(o).forEach(function (k) { if (o[k] < hoy) delete o[k]; });
  const f = new Date(); f.setDate(f.getDate() + Math.max(1, Math.min(30, Number(dias) || 1)));
  o[String(id).slice(0, 60)] = fmtDate_(f);
  setState('atencion_oculta', JSON.stringify(o)); invalidarInicio_();
  return { ok: true, texto: 'Te lo recuerdo después' };
}

/** Eventos con hora que se enciman (se ignoran guardias, todo el día y turnos de 12 h o más). */
function choques_(evs) {
  const t = (evs || []).filter(function (e) { return !e.todoDia && !e.guardia && (new Date(e.fin) - new Date(e.ini)) < 12 * 36e5; })
    .sort(function (a, b) { return a.ini.localeCompare(b.ini); });
  const out = [];
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    if (new Date(t[j].ini) < new Date(t[i].fin) && t[i].titulo !== t[j].titulo) out.push([t[i], t[j]]);
  }
  return out;
}

const RE_PREPARAR_ = /viaje|vuelo|aeropuerto|examen|congreso|presentaci|ponencia|entrevista|boda|mudanza|cita|consulta|tr[aá]mite|curso/i;

/**
 * c: { agendaHoy, agendaMan, tareas, guardiaHoy, guardiaMan, eventos, planDia }
 * Devuelve tarjetas { id, tono:'alta'|'media', icono, titulo, detalle, acc:[{ t, fn?, args?, ask?, go?, tab? }] }.
 */
function atencion_(c) {
  const out = [], now = new Date(), hoy = fmtDate_(now);
  const H = Number(Utilities.formatDate(now, tz_(), 'H'));
  const man = new Date(now); man.setDate(man.getDate() + 1); const manS = fmtDate_(man);
  const txt = function (t) { return sinMontos_(String(t || '')).slice(0, 70); };

  // Choques de horario (hoy y mañana)
  [[c.agendaHoy, 'hoy', hoy], [c.agendaMan, 'mañana', manS]].forEach(function (d) {
    choques_(d[0]).slice(0, 2).forEach(function (p) {
      if (d[1] === 'hoy' && new Date(p[1].fin) < now) return;
      out.push({ id: 'choque-' + d[2] + '-' + hashCorto_(p[0].titulo + p[1].titulo), tono: 'alta', icono: 'calendar',
        titulo: 'Se enciman dos eventos ' + d[1], detalle: p[0].hora + ' ' + txt(p[0].titulo) + ' · ' + p[1].hora + ' ' + txt(p[1].titulo),
        acc: [{ t: 'Resolver con el asistente', ask: cap_(d[1]) + ' se enciman "' + txt(p[0].titulo) + '" (' + p[0].hora + ') y "' + txt(p[1].titulo) + '" (' + p[1].hora + '). Propón cómo acomodarlos y pregúntame antes de mover algo.' },
          { t: 'Ver agenda', go: 'agenda' }] });
    });
  });

  // Pendientes vencidos (se pasan a hoy o a mañana de un toque)
  const venc = (c.tareas || []).filter(function (t) { return t.vencida; });
  if (venc.length) {
    const a = [{ t: 'Pasarlos a hoy', fn: 'reprogramarVencidas', args: ['hoy'] }, { t: 'A mañana', fn: 'reprogramarVencidas', args: ['manana'] }];
    out.push({ id: 'vencidas-' + hoy, tono: venc.length >= 3 ? 'alta' : 'media', icono: 'check',
      titulo: venc.length === 1 ? '1 pendiente vencido' : venc.length + ' pendientes vencidos',
      detalle: venc.slice(0, 2).map(function (t) { return txt(t.titulo); }).join(' · ') + (venc.length > 2 ? ' y ' + (venc.length - 2) + ' más' : ''),
      acc: c.guardiaHoy === 'guardia' ? a.reverse() : a });
  }

  // Día cargado sin plan
  const nEv = (c.agendaHoy || []).filter(function (e) { return !e.todoDia && !e.guardia; }).length;
  const nT = (c.tareas || []).filter(function (t) { return t.hoy || t.vencida; }).length;
  const conPlan = c.planDia && c.planDia.fecha === hoy;
  if (H < 15 && !conPlan && (nEv >= 4 || nT >= 5 || nEv + nT >= 7)) {
    out.push({ id: 'cargado-' + hoy, tono: 'media', icono: 'clock', titulo: 'Hoy viene cargado',
      detalle: nEv + (nEv === 1 ? ' evento' : ' eventos') + ' y ' + nT + (nT === 1 ? ' pendiente' : ' pendientes') + '. Te lo acomodo por bloques con descansos.',
      acc: [{ t: 'Organizar mi día', fn: 'organizarDia', args: ['Acomoda mis eventos y pendientes de hoy por bloques, con comida y descansos.', hoy], go: 'dia' }] });
  }

  // Mañana hay algo que conviene preparar
  (c.agendaMan || []).filter(function (e) { return !e.guardia && RE_PREPARAR_.test(e.titulo); }).slice(0, 1).forEach(function (e) {
    out.push({ id: 'prep-' + manS + '-' + hashCorto_(e.titulo), tono: 'media', icono: 'spark', titulo: 'Mañana: ' + txt(e.titulo),
      detalle: (e.hora || 'Todo el día') + (e.lugar ? ' · ' + txt(e.lugar) : '') + ' · ¿Te digo qué dejar listo hoy?',
      acc: [{ t: 'Prepárame una lista', ask: 'Mañana tengo "' + txt(e.titulo) + '"' + (e.hora ? ' a las ' + e.hora : '') + '. Dime en viñetas cortas qué debo dejar listo hoy y crea las tareas que hagan falta.' }] });
  });

  // Cumpleaños en 2 días o menos
  (c.eventos || []).filter(function (e) { return Number(e.tipoId) === 2 && e.dias >= 0 && e.dias <= 2; }).slice(0, 1).forEach(function (e) {
    const quien = txt(e.desc).replace(/^cumplea[nñ]os( de)?\s*/i, '');
    out.push({ id: 'cumple-' + e.id + '-' + e.fecha, tono: 'media', icono: 'bell', titulo: 'Cumpleaños de ' + quien + (e.dias === 0 ? ' hoy' : e.dias === 1 ? ' mañana' : ' en 2 días'), detalle: '',
      acc: e.dias === 0 ? [{ t: 'Ya felicité', fn: 'posponerAtencion', args: ['cumple-' + e.id + '-' + e.fecha, 3] }]
        : [{ t: 'Recordármelo ese día', fn: 'agregarTarea', args: [{ titulo: 'Felicitar a ' + quien, fecha: e.fecha }] }, { t: 'Ideas de regalo', ask: 'Dame 3 ideas de regalo sencillas para ' + quien + ' (cumple ' + e.fecha + ').' }] });
  });

  // Salud: registros que se están quedando atrás
  try {
    const sal = readTab(TABS.SAL); const ult = {};
    sal.forEach(function (r) { const t = Number(r.tipo), f = new Date(r.fecha); if (!ult[t] || f > ult[t]) ult[t] = f; });
    const dias = function (t) { return ult[t] ? Math.floor((now - ult[t]) / 864e5) : null; };
    const dp = dias(1), dt = dias(2), de = dias(7);
    if (dp !== null && dp >= 7) out.push({ id: 'peso', tono: 'media', icono: 'scale', titulo: 'Llevas ' + dp + ' días sin pesarte',
      detalle: 'Tu tendencia y la fecha estimada de tu meta salen de ese registro.', acc: [{ t: 'Registrar peso', go: 'salud', tab: 'Mediciones' }] });
    if (dt !== null && dt >= 7) out.push({ id: 'ta', tono: 'media', icono: 'heart', titulo: 'Llevas ' + dt + ' días sin medir tu presión',
      detalle: 'Una medición por semana basta para ver si sigues en meta.', acc: [{ t: 'Registrar presión', go: 'salud', tab: 'Mediciones' }] });
    if (de !== null && de >= 4 && c.guardiaHoy === 'libre' && H < 20) out.push({ id: 'ejercicio-' + hoy, tono: 'media', icono: 'walk', titulo: 'Llevas ' + de + ' días sin ejercicio',
      detalle: 'Hoy estás libre de guardia: con 20 minutos basta.', acc: [{ t: 'Ver mi plan', go: 'salud', tab: 'Ejercicio' }] });
    if (H >= 18) {
      const m = metasSalud_(); let prot = 0, n = 0;
      readTab(TABS.COM).forEach(function (x) { if (fmtDate_(x.fecha) === hoy) { prot += Number(x.prot) || 0; n++; } });
      const falta = Math.round((Number(m.prot) || 0) - prot);
      if (n && m.prot && prot < 0.6 * m.prot) out.push({ id: 'prot-' + hoy, tono: 'media', icono: 'utensils', titulo: 'Te faltan ' + falta + ' g de proteína hoy',
        detalle: 'Llevas ' + Math.round(prot) + ' de ' + m.prot + ' g.', acc: [{ t: '¿Qué ceno?', ask: 'Llevo ' + Math.round(prot) + ' g de proteína de ' + m.prot + ' hoy. Dime 2 cenas rápidas con lo que suelo tener para acercarme a la meta.' }] });
    }
  } catch (e) {}

  const o = ocultas_();
  return out.filter(function (x) { return !(o[x.id] && o[x.id] >= hoy); })
    .sort(function (a, b) { return (a.tono === 'alta' ? 0 : 1) - (b.tono === 'alta' ? 0 : 1); }).slice(0, 5);
}
function cap_(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

/** Pasa los pendientes vencidos a hoy o a mañana (como el "rollover" de los planificadores diarios). */
function reprogramarVencidas(cuando) {
  const d = new Date(); if (cuando === 'manana') d.setDate(d.getDate() + 1);
  const due = fmtDate_(d) + 'T00:00:00.000Z'; let n = 0;
  listarTareas().filter(function (t) { return t.vencida; }).forEach(function (t) { Tasks.Tasks.patch({ due: due }, taskListId_(), t.id); n++; });
  invalidarInicio_();
  return { ok: true, texto: n ? n + (n === 1 ? ' pendiente pasado a ' : ' pendientes pasados a ') + (cuando === 'manana' ? 'mañana' : 'hoy') : 'No había pendientes vencidos' };
}

/** Bloque para Inicio: avisos, novedades sin ver y lo próximo que hará solo el asistente. */
function agenteInicio_(c) {
  let at = []; try { at = atencion_(c); } catch (e) {}
  return { atencion: at, novedades: novedades_().filter(function (n) { return !n.visto; }).slice(-4).reverse().map(novBonita_), proximas: proximas_() };
}

// ================= 2) Rutinas programadas =================
const PROG_MAX = 8;
const DIAS_SEM_ = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function programadas_() {
  let a = null; try { a = JSON.parse(getState('rutinas_ia') || 'null'); } catch (e) {}
  if (a) return a;
  a = [{ id: 'manana', titulo: 'Vista de mañana', frec: 'diaria', dia: 0, hora: 20, activa: true, ultima: '',
    instruccion: 'Revisa mi agenda de mañana, si tengo guardia, mis pendientes y el clima. Dime en máximo 4 viñetas cortas qué me conviene dejar listo hoy en la noche.' }];
  setState('rutinas_ia', JSON.stringify(a));
  return a;
}
function cuandoProg_(r) {
  const h = ('0' + r.hora).slice(-2) + ':00';
  return r.frec === 'semanal' ? 'Cada ' + DIAS_SEM_[r.dia] + ' · ' + h : r.frec === 'mensual' ? 'El día ' + r.dia + ' de cada mes · ' + h : 'Todos los días · ' + h;
}
function programadas() {
  return programadas_().map(function (r) {
    return { id: r.id, titulo: r.titulo, instruccion: r.instruccion, frec: r.frec, dia: r.dia, hora: r.hora, activa: r.activa !== false, ultima: r.ultima || '', cuando: cuandoProg_(r) };
  });
}

/** p: { id?, titulo, instruccion, frec:'diaria'|'semanal'|'mensual', dia, hora 0-23, activa? } */
function guardarProgramada(p) {
  p = p || {};
  const a = programadas_();
  const frec = ['diaria', 'semanal', 'mensual'].indexOf(p.frec) >= 0 ? p.frec : 'diaria';
  const ins = String(p.instruccion || '').trim().slice(0, 400);
  const ya = p.id ? a.find(function (x) { return x.id === p.id; }) : null;
  if (!ya && !ins) return { ok: false, texto: 'Dime qué debe hacer la rutina' };
  if (!ya && a.length >= PROG_MAX) return { ok: false, texto: 'Ya tienes ' + PROG_MAX + ' rutinas; quita una primero' };
  const r = ya || { id: Utilities.getUuid().slice(0, 8), ultima: '' };
  if (ins) r.instruccion = ins;
  if (p.titulo !== undefined || !ya) r.titulo = String(p.titulo || ins).trim().slice(0, 60);
  if (p.frec !== undefined || !ya) r.frec = frec;
  if (p.hora !== undefined || !ya) r.hora = Math.max(0, Math.min(23, Math.round(Number(p.hora)) || 0));
  if (p.dia !== undefined || !ya) r.dia = r.frec === 'semanal' ? Math.max(0, Math.min(6, Math.round(Number(p.dia)) || 0)) : r.frec === 'mensual' ? Math.max(1, Math.min(31, Math.round(Number(p.dia)) || 1)) : 0;
  r.activa = p.activa === undefined ? (ya ? r.activa !== false : true) : !!p.activa;
  if (!ya) a.push(r);
  setState('rutinas_ia', JSON.stringify(a)); invalidarInicio_();
  return { ok: true, texto: 'Rutina "' + r.titulo + '": ' + cuandoProg_(r).toLowerCase() + (r.activa ? '' : ' (en pausa)'), rutinas: programadas() };
}
function borrarProgramada(id) {
  setState('rutinas_ia', JSON.stringify(programadas_().filter(function (x) { return x.id !== id; }))); invalidarInicio_();
  return { ok: true, texto: 'Rutina quitada', rutinas: programadas() };
}

function tocaProg_(r, now) {
  if (r.activa === false || r.ultima === fmtDate_(now)) return false;
  if (Number(Utilities.formatDate(now, tz_(), 'H')) < Number(r.hora)) return false;
  if (r.frec === 'semanal') return Number(Utilities.formatDate(now, tz_(), 'u')) % 7 === Number(r.dia);
  if (r.frec === 'mensual') { const d = Number(Utilities.formatDate(now, tz_(), 'd')), fin = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); return d === Math.min(Number(r.dia), fin); }
  return true;
}

/** Corre la instrucción sin el usuario presente: herramientas acotadas y respuesta sin cifras de dinero. */
function ejecutarProgramada_(r) {
  const res = chat('[Rutina programada "' + r.titulo + '"] ' + r.instruccion +
    '\n(Te ejecutas solo, sin que yo esté presente: no me preguntes nada; responde en máximo 5 viñetas cortas, en texto plano; NO escribas cantidades de dinero, usa porcentajes si hace falta.)', [], false, null, { rutina: true });
  const texto = limpio_(String(res.texto || '').replace(/\*\*/g, '')).slice(0, 700);
  novedad_('rutina', r.titulo, texto + (res.acciones && res.acciones.length ? '\n✓ ' + res.acciones.map(sinMontos_).join(' · ') : ''));
  return texto;
}
function correrProgramada(id) {
  const r = programadas_().find(function (x) { return x.id === id; });
  if (!r) return { ok: false, texto: 'Esa rutina ya no existe' };
  return { ok: true, texto: 'Listo: lo dejé en Inicio', resultado: ejecutarProgramada_(r) };
}

/** Lo llama el ciclo de cada 30 min. Máximo 2 por vuelta; se marca antes de correr para no repetir si falla. */
function cicloProgramadas_() {
  const now = new Date(); let n = 0;
  programadas_().forEach(function (r) {
    if (n >= 2 || !tocaProg_(r, now)) return;
    n++;
    const a = programadas_(); const x = a.find(function (k) { return k.id === r.id; }); if (!x) return;
    x.ultima = fmtDate_(now); setState('rutinas_ia', JSON.stringify(a));
    try { ejecutarProgramada_(r); } catch (e) { logAgent('rutina-error', 0, 0, String(e.message).slice(0, 120)); }
  });
}

/** Lo siguiente que el asistente hará por su cuenta (para que no haya sorpresas). */
function proximas_() {
  const now = new Date(), H = Number(Utilities.formatDate(now, tz_(), 'H'));
  const fijas = [{ hora: 6, titulo: 'Brief del día por correo' }, { hora: 19, titulo: 'Ideas nuevas' }];
  const prog = programadas_().filter(function (r) { return r.activa !== false; }).map(function (r) {
    const hoyToca = r.ultima !== fmtDate_(now) && (r.frec === 'diaria' || tocaProg_(Object.assign({}, r, { hora: 0 }), now));
    return { hora: Number(r.hora), titulo: r.titulo, hoy: hoyToca && H < Number(r.hora), diaria: r.frec === 'diaria', cuando: cuandoProg_(r) };
  });
  const out = [];
  fijas.forEach(function (f) { out.push({ o: f.hora > H ? f.hora : 24 + f.hora, txt: (f.hora > H ? 'Hoy ' : 'Mañana ') + ('0' + f.hora).slice(-2) + ':00 · ' + f.titulo }); });
  prog.forEach(function (p) {
    if (p.hoy) out.push({ o: p.hora, txt: 'Hoy ' + ('0' + p.hora).slice(-2) + ':00 · ' + p.titulo });
    else if (p.diaria) out.push({ o: 24 + p.hora, txt: 'Mañana ' + ('0' + p.hora).slice(-2) + ':00 · ' + p.titulo });
    else out.push({ o: 99, txt: p.cuando + ' · ' + p.titulo });
  });
  return out.sort(function (a, b) { return a.o - b.o; }).slice(0, 3).map(function (x) { return x.txt; });
}

// ================= 3) Novedades ("Mientras no estabas") =================
function novedades_() { try { return JSON.parse(getState('novedades') || '[]'); } catch (e) { return []; } }
function novBonita_(n) { return { id: n.id, tipo: n.tipo, titulo: n.titulo, texto: n.texto, fecha: Utilities.formatDate(new Date(n.t), tz_(), 'dd MMM HH:mm') }; }
/** Anota algo que el asistente hizo solo. Nunca montos. También queda en la conversación. */
function novedad_(tipo, titulo, texto) {
  const a = novedades_();
  a.push({ id: Utilities.getUuid().slice(0, 8), t: new Date().toISOString(), tipo: tipo, titulo: sinMontos_(titulo).slice(0, 60), texto: sinMontos_(texto).slice(0, 800), visto: 0 });
  setState('novedades', JSON.stringify(a.slice(-20)));
  try { hiloGuardar_([{ r: 'a', t: '✦ ' + titulo + '\n' + texto }]); } catch (e) {}
  invalidarInicio_();
}
function novedades() { return novedades_().slice().reverse().map(novBonita_); }
function verNovedades() {
  setState('novedades', JSON.stringify(novedades_().map(function (n) { n.visto = 1; return n; }))); invalidarInicio_();
  return { ok: true, texto: 'Entendido' };
}

// ================= 4) Hilo de conversación =================
function hilo_() { try { return JSON.parse(getState('hilo') || '[]'); } catch (e) { return []; } }
/** Para lo que se guarda fuera de Dinero: si el texto habla de dinero, tapa todos los números ("gasté 85" no lleva $). */
const RE_CIFRAS_HILO_ = /\$|gast|pagu|pago|pagar|abon|cobr|compr|cost|cuest|precio|ingres|deposit|transfer|retir|ahorr|saldo|deuda|deb[eoí]|prest|tarjeta|cr[eé]dito|d[eé]bito|efectivo|banco|cuenta|presupuest|n[oó]mina|beca|sueldo|renta|quincena|inter[eé]s|apartad|liquid|ticket|recibo|factura|cargo|movimiento|pesos|mxn/i;
function sinCifras_(t) {
  t = limpio_(t);
  return RE_CIFRAS_HILO_.test(t) ? t.replace(/\d+(?:[.,:\/-]\d+)*/g, '…') : t;
}
function hiloGuardar_(msgs) {
  const a = hilo_();
  msgs.forEach(function (m) { const t = sinCifras_(m.t).slice(0, 900); if (t) a.push({ r: m.r, t: t, f: Date.now() }); });
  setState('hilo', JSON.stringify(a.slice(-24)));
}
function hilo() { return hilo_(); }
function limpiarHilo() { setState('hilo', '[]'); return { ok: true, texto: 'Conversación borrada' }; }
