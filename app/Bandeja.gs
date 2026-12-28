/**
 * Bandeja.gs — Lee TODOS los correos recientes y propone acciones (modo proactivo).
 * Correos con montos → Claude (privacidad). Resto (escuela, citas, envíos, avisos) → Gemini si está disponible.
 * Propuestas en estado 'bandeja' (T10). Las compras solo se ven dentro de Dinero.
 */

const RE_DINERO_ = /\$\s?\d|MXN|\bmonto\b|cargo|compra|pago|transferencia|dep[oó]sito|factura|recibo|tarjeta|saldo|abono|cobro/i;

function bandeja_() { try { return JSON.parse(getState('bandeja') || '[]'); } catch (e) { return []; } }
function guardarBandeja_(b) { setState('bandeja', JSON.stringify(b.slice(-60))); invalidarInicio_(); }

function labelBandeja_() {
  const n = PERFIL.prefijo + '/leido';
  return GmailApp.getUserLabelByName(n) || GmailApp.createLabel(n);
}

/** Modo de IA para correos: 'auto' | 'claude' | 'gemini'. */
function iaCorreo_(conMontos) {
  const v = iaCfg_().correos || IA_APARTADOS.correos.def;
  if (v === 'claude') return 'claude';
  if (conMontos) return 'claude';          // montos nunca a Gemini
  return geminiDisponible_() ? 'gemini' : 'claude';
}

const PROMPT_BANDEJA_ = 'Eres el asistente de un médico residente en CDMX. Hoy es {HOY}. Analiza cada correo y decide si requiere una acción. ' +
  'Responde SOLO un JSON: [{"i":número del correo,"tipo":"tarea"|"evento"|"compra"|"aviso"|"nada","titulo":"≤70 caracteres","fecha":"YYYY-MM-DD o vacío","hora":"HH:MM o vacío","detalle":"≤140 caracteres","monto":número o 0,"comercio":"texto","u4":"últimos 4 dígitos de tarjeta si aparecen","tarjeta":"nombre del banco o de la tarjeta/cuenta con que se pagó si aparece"}]. ' +
  'tarea: algo que entregar o hacer (Classroom, trabajos, trámites). evento: cita, clase, junta, vuelo, reservación. compra: compra o cargo confirmado. ' +
  'aviso: algo importante sin acción clara. nada: publicidad, boletines, notificaciones sin importancia, alertas bancarias ya procesadas.';

function analizarLote_(lote, motor) {
  if (!lote.length) return [];
  const texto = lote.map(function (c, i) { return '#' + i + ' De: ' + c.de + ' | Asunto: ' + c.asunto + ' | ' + c.cuerpo; }).join('\n\n');
  const sis = PROMPT_BANDEJA_.replace('{HOY}', fmtDate_(new Date()));
  try {
    if (motor === 'gemini') return jsonDe_(gemini_(texto, { sistema: sis, json: true, etiqueta: 'bandeja', temperatura: 0 }).text, []) || [];
    const r = anthropicAdapter_({
      model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: sis }], messages: [{ role: 'user', content: texto }]
    });
    logAgent('bandeja', r.usage.in, r.usage.out, lote.length + ' correos');
    return JSON.parse((r.text.match(/\[[\s\S]*\]/) || ['[]'])[0]);
  } catch (e) { logAgent('bandeja-error', 0, 0, e.message); return []; }
}

/** Lee correos nuevos (últimos 2 días, sin promociones/social) y genera propuestas. */
function bandejaInteligente() {
  const q = 'newer_than:2d -category:promotions -category:social -label:' + PERFIL.prefijo + '/leido';
  const threads = GmailApp.search(q, 0, 20);
  if (!threads.length) return { ok: true, texto: 'Sin correos nuevos', nuevas: 0 };
  const lab = labelBandeja_();
  const conMontos = [], sinMontos = [];
  threads.forEach(function (th) {
    const m = th.getMessages().pop();
    if (esCorreoPropio_(m.getSubject())) return;            // el brief y los avisos que manda la propia app
    const c = { id: m.getId(), de: m.getFrom().replace(/<.*>/, '').trim().slice(0, 60), asunto: m.getSubject().slice(0, 140),
      cuerpo: m.getPlainBody().replace(/\s+/g, ' ').slice(0, 900), fecha: m.getDate(), hilo: th.getId() };
    (RE_DINERO_.test(c.asunto + ' ' + c.cuerpo) ? conMontos : sinMontos).push(c);
  });
  const b = bandeja_(); let nuevas = 0;
  function meter(lote, res) {
    (res || []).forEach(function (r) {
      const c = lote[Number(r.i)];
      if (!c || !r.tipo || r.tipo === 'nada') return;
      if (b.some(function (x) { return x.correo === c.id; })) return;
      b.push({ id: Utilities.getUuid().slice(0, 8), correo: c.id, hilo: c.hilo, tipo: r.tipo, titulo: r.titulo || c.asunto,
        fecha: r.fecha || '', hora: r.hora || '', detalle: r.detalle || '', de: c.de, recibido: fmtDate_(c.fecha),
        monto: r.tipo === 'compra' ? Number(r.monto) || 0 : 0, comercio: r.comercio || '', u4: r.u4 || '', tarjeta: r.tarjeta || '', estado: 'nueva' });
      nuevas++;
    });
  }
  meter(conMontos, analizarLote_(conMontos, iaCorreo_(true)));
  meter(sinMontos, analizarLote_(sinMontos, iaCorreo_(false)));
  const auto = cargarComprasAuto_(b);
  threads.forEach(function (th) { th.addLabel(lab); });
  // La IA tarda: mientras, pudiste agendar o descartar tarjetas. Se vuelve a leer la bandeja actual
  // y solo se AGREGAN las propuestas nuevas (nunca se reescribe el estado de las que ya resolviste).
  conCandado_(function () {
    const actual = bandeja_();
    b.filter(function (x) { return !actual.some(function (y) { return y.id === x.id || y.correo === x.correo; }); }).forEach(function (x) { actual.push(x); });
    b.filter(function (x) { return x.auto; }).forEach(function (x) { const y = actual.find(function (k) { return k.id === x.id; }); if (y && y.estado === 'nueva') { y.estado = x.estado; y.auto = x.auto; y.cta = x.cta; } });
    guardarBandeja_(actual);
  });
  return { ok: true, texto: nuevas + ' propuestas nuevas' + (auto ? ' · ' + auto + ' compras cargadas solas a su tarjeta' : ''), nuevas: nuevas };
}

/**
 * Si el correo dice con qué tarjeta se pagó (terminación o nombre de la tarjeta/banco), el gasto se carga solo
 * a esa cuenta: ya no hay que elegirla. Si ya estaba registrado (alerta del banco), no se duplica.
 */
function ctaDeCompra_(x, ctas) {
  ctas = ctas || readTab(TABS.CTA);
  if (x.u4) { const c = ctas.find(function (k) { return String(k.u4) === String(x.u4).replace(/\D/g, '').slice(-4); }); if (c) return Number(c.id); }
  const t = String(x.tarjeta || '').toLowerCase().trim();
  if (t.length >= 3) {
    const ids = Object.keys(CTAS).filter(function (k) { const n = String(CTAS[k]).toLowerCase(); return n.indexOf(t) >= 0 || t.indexOf(n.split(' ')[0]) >= 0; });
    if (ids.length === 1) return Number(ids[0]);
  }
  return 0;
}
function cargarComprasAuto_(b) {
  const ctas = readTab(TABS.CTA); let n = 0;
  b.filter(function (x) { return x.estado === 'nueva' && x.tipo === 'compra' && x.monto > 0; }).forEach(function (x) {
    const cta = ctaDeCompra_(x, ctas); if (!cta) return;
    try {
      const r = registrarMovimiento({ tipo: 2, monto: x.monto, cta: cta, cat: guessCat(x.comercio || x.titulo), origen: 2,
        nota: (x.comercio || x.titulo) + ' [m:' + String(x.correo).slice(-6) + ']', fecha: x.fecha || x.recibido });
      x.estado = 'resuelta'; x.auto = r && r.duplicado ? 'ya estaba' : 'cargada'; x.cta = cta; if (!(r && r.duplicado)) n++;
    } catch (e) { logAgent('compra-auto-error', 0, 0, e.message); }
  });
  if (n) logAgent('bandeja', 0, 0, n + ' compras cargadas solas a su tarjeta');
  return n;
}

/** Para Inicio: tareas/eventos/avisos completos; compras solo como conteo (sin montos). */
function bandejaInicio_() {
  const b = bandeja_().filter(function (x) { return x.estado === 'nueva'; });
  return {
    items: b.filter(function (x) { return x.tipo !== 'compra'; }).slice(-8).reverse().map(function (x) {
      return { id: x.id, tipo: x.tipo, titulo: x.titulo, fecha: x.fecha, hora: x.hora, detalle: x.detalle, de: x.de };
    }),
    compras: b.filter(function (x) { return x.tipo === 'compra'; }).length
  };
}

/** Para Dinero (protegido): compras propuestas con monto y tarjeta sugerida. */
function bandejaCompras_() {
  const ctas = readTab(TABS.CTA);
  return bandeja_().filter(function (x) { return x.estado === 'nueva' && x.tipo === 'compra'; }).reverse().map(function (x) {
    const c = x.u4 ? ctas.find(function (k) { return String(k.u4) === String(x.u4); }) : null;
    const sug = c ? Number(c.id) : ctaDeCompra_(x, ctas);
    return { id: x.id, titulo: x.titulo, comercio: x.comercio, monto: x.monto, fecha: x.fecha || x.recibido, ctaSugerida: sug || '', de: x.de };
  });
}

/**
 * Resuelve una propuesta. accion: 'agenda' | 'tarea' | 'hecha' | 'planear' | 'gasto' | 'descartar'.
 * extra: { cta, monto, cat } para gasto.
 */
function conCandado_(fn) {
  const l = LockService.getScriptLock(); let ok = false;
  try { ok = l.tryLock(15000); } catch (e) {}
  try { return fn(); } finally { if (ok) try { l.releaseLock(); } catch (e) {} }
}

function resolverPropuesta(id, accion, extra) {
  const x = conCandado_(function () {
    const b = bandeja_();
    const y = b.find(function (k) { return k.id === id; });
    const libre = y && (y.estado === 'nueva' || (y.estado === 'procesando' && Date.now() - (y.tomado || 0) > 600000));
    if (!libre) return null;                    // doble toque o ya atendida: no es error
    y.estado = 'procesando'; y.tomado = Date.now(); guardarBandeja_(b);
    return JSON.parse(JSON.stringify(y));
  });
  if (!x) return { ok: true, texto: 'Ya estaba resuelta', id: id };
  extra = extra || {};
  const marcar_ = function (estado) {
    conCandado_(function () {
      const b = bandeja_();
      const y = b.find(function (k) { return k.id === id; });
      if (y) { y.estado = estado; guardarBandeja_(b); }
    });
    invalidarInicio_();
  };
  let texto = 'Listo';
  const hoy = fmtDate_(new Date());
  try {
  if (accion === 'agenda') {
    texto = x.hora && x.fecha
      ? agregarEventoAgenda({ desc: x.titulo, fecha: x.fecha, hora: x.hora }).texto
      : agregarTarea({ titulo: x.titulo, notas: x.detalle + ' (de: ' + x.de + ')', fecha: x.fecha || hoy }).texto;
  } else if (accion === 'tarea') {
    texto = agregarTarea({ titulo: x.titulo, notas: x.detalle, fecha: x.fecha || '' }).texto;
  } else if (accion === 'planear') {
    texto = organizarDia('Necesito hacer: ' + x.titulo + (x.fecha ? ' (fecha límite ' + x.fecha + ')' : '') + '. ' + x.detalle, hoy).texto || 'Agregado a Mi día';
  } else if (accion === 'gasto') {
    const r = registrarMovimiento({ tipo: 2, monto: Number(extra.monto) || x.monto, cta: Number(extra.cta) || 101,
      cat: extra.cat || guessCat(x.comercio || x.titulo), nota: (x.comercio || x.titulo) + ' [m:' + String(x.correo).slice(-6) + ']',
      fecha: x.fecha || x.recibido, forzar: !!extra.forzar });
    if (r && r.duplicado) { marcar_('nueva'); return r; }          // el front pregunta si de todos modos lo agrega
    texto = r.texto || 'Gasto registrado';
  } else if (accion === 'hecha') {
    texto = 'Marcada como hecha';
  } else {
    texto = 'Descartada';
  }
  } catch (err) {
    marcar_('nueva');
    throw err;
  }
  marcar_(accion === 'descartar' ? 'descartada' : 'resuelta');
  return { ok: true, texto: texto, id: id };
}
