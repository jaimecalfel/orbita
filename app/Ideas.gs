/**
 * Ideas.gs — El asistente propone ideas, metas, alertas y ahorros a partir de
 * tus datos, tu agenda, tus guardias y tus correos recientes. Tú aceptas o descartas.
 */

function generarIdeas() {
  const r = resumen();
  let agenda = [], tareas = [];
  try { agenda = agendaDias(new Date(), 7).map(function (e) { return e.ini.slice(0, 10) + ' ' + e.titulo; }); } catch (e) {}
  try { tareas = listarTareas().map(function (t) { return t.titulo + (t.due ? ' (' + t.due + ')' : ''); }); } catch (e) {}
  const previas = readTab(TABS.IDE).slice(-20).map(function (i) { return i.titulo; });
  const ctx = {
    hoy: r.hoy, guardias: proximasGuardias(7), gastoMes: r.gastoMes, presupuesto: r.presupuesto,
    deuda: r.deuda, disponible: r.disponible, metas: r.metas.map(function (m) { return m.desc; }),
    pagos: r.pagos.slice(0, 5), eventos: r.eventos.slice(0, 6), suscripciones: detectarSuscripciones(),
    agenda7d: agenda.slice(0, 20), tareas: tareas.slice(0, 15), asuntosCorreo: correosRecientes_(12), yaPropuestas: previas
  };
  try { const mu = contextoMuse_(); ctx.clima = mu.clima; ctx.diario7d = mu.diario7d; ctx.habitos = mu.habitos; ctx.memoria = mu.memoria; ctx.salud = mu.salud; } catch (e) {}
  const res = anthropicAdapter_({
    model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high', tools: [],
    system: [{ type: 'text', text: systemBase_(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'Eres proactivo. Con el contexto JSON propone de 4 a 6 ideas NUEVAS (no repitas ni parafrasees yaPropuestas), concretas y accionables, de áreas DISTINTAS entre sí (salud, comida, ejercicio, agenda, aprendizaje, familia, ocio, orden; finanzas como máximo una). Al menos una debe ser un plan con 3 pasos dentro del detalle ("1) … 2) … 3) …"). Enfoque sorpresa de hoy: ' + ['descanso real tras guardia','comida y proteína','movimiento corto','aprendizaje','relaciones','orden y pendientes','ocio y diversión'][Math.floor(Math.random()*7)] + '. Tipos: 1 idea, 2 nueva meta, 3 alerta, 4 ahorro, 5 salud, 6 familia. Considera guardias/posguardias, energía y ánimo del diario, clima, hábitos con alerta y lo que sabes de él (memoria) para sugerir cosas realistas y personales; protege su ocio. Responde SOLO un JSON array: [{"tipo":n,"titulo":"≤60 caracteres","detalle":"≤240 caracteres con métrica y fecha de revisión","accion":"tarea|meta|evento|ninguna","fuente":"finanzas|agenda|correo|salud"}]' }],
    messages: [{ role: 'user', content: JSON.stringify(ctx) }]
  });
  logAgent('ideas', res.usage.in, res.usage.out, '');
  let arr = [];
  try { arr = JSON.parse((res.text.match(/\[[\s\S]*\]/) || ['[]'])[0]); } catch (e) { arr = []; }
  arr.slice(0, 6).forEach(function (i) {
    appendRow(TABS.IDE, { fecha: new Date(), tipo: Number(i.tipo) || 1, titulo: String(i.titulo || '').slice(0, 80), detalle: String(i.detalle || '').slice(0, 300), accion: i.accion || 'ninguna', estado: 1, fuente: i.fuente || '' });
  });
  return { ok: true, texto: arr.length + ' ideas nuevas' };
}

function listarIdeas() {
  return readTab(TABS.IDE).filter(function (i) { return Number(i.estado) !== 3 && !esIdeaFinanciera_(i); }).reverse().slice(0, 30).map(function (i) {
    return { id: i.id, fecha: fmtDate_(i.fecha), tipo: TIPO_IDEA[i.tipo], tipoId: Number(i.tipo), titulo: i.titulo, detalle: i.detalle, accion: i.accion, estado: ESTADO_IDEA[i.estado], fuente: i.fuente };
  });
}

/** Aceptar: ejecuta la acción sugerida (crea tarea o meta) y marca la idea. */
function aceptarIdea(id) {
  const i = readTab(TABS.IDE).find(function (x) { return String(x.id) === String(id); });
  if (!i) return { ok: true, texto: 'Ya estaba resuelta' };
  if (Number(i.estado) > 1) return { ok: true, texto: 'Ya estaba resuelta' };
  updateRow(TABS.IDE, id, { estado: 2 });          // se aparta antes de actuar: un doble toque no duplica
  let texto = 'Idea guardada';
  if (i.accion === 'tarea') texto = agregarTarea({ titulo: i.titulo, notas: i.detalle }).texto;
  if (i.accion === 'meta') { editarMeta({ desc: i.titulo, prio: 9 }); texto = planDeAccion(i.titulo + '. ' + (i.detalle || '')).texto; }
  updateRow(TABS.IDE, id, { estado: 2 });
  invalidarInicio_();
  return { ok: true, texto: texto };
}

function descartarIdea(id) { updateRow(TABS.IDE, id, { estado: 3 }); invalidarInicio_(); return { ok: true, texto: 'Idea descartada' }; }

function agregarIdea(p) {
  appendRow(TABS.IDE, { fecha: new Date(), tipo: Number(p.tipo) || 1, titulo: p.titulo, detalle: p.detalle || '', accion: p.accion || 'ninguna', estado: 1, fuente: 'chat' });
  return { ok: true, texto: 'Idea guardada: ' + p.titulo };
}

/** Estilo Muse: una meta se vuelve un plan de 3-5 pasos con fecha en Google Tasks. */
function planDeAccion(meta) {
  const res = anthropicAdapter_({
    model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high', tools: [],
    system: [{ type: 'text', text: systemBase_(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'Hoy es ' + fmtDate_(new Date()) + '. Próximas guardias: ' + proximasGuardias(30).filter(function (x) { return x.estado === 'guardia'; }).map(function (x) { return x.fecha; }).join(', ') + '. Divide la meta en 3 a 5 pasos pequeños y concretos, con fecha realista que evite días de guardia. Responde SOLO JSON: [{"paso":"≤70 caracteres","fecha":"YYYY-MM-DD"}]' }],
    messages: [{ role: 'user', content: String(meta) }]
  });
  logAgent('plan', res.usage.in, res.usage.out, String(meta).slice(0, 80));
  let pasos = [];
  try { pasos = JSON.parse((res.text.match(/\[[\s\S]*\]/) || ['[]'])[0]); } catch (e) {}
  pasos.slice(0, 5).forEach(function (p, i) { agregarTarea({ titulo: (i + 1) + '. ' + p.paso, fecha: p.fecha, notas: 'Plan: ' + String(meta).slice(0, 80) }); });
  return { ok: true, texto: 'Plan de ' + pasos.length + ' pasos creado en Google Tasks' };
}

/** Sugerencias financieras hechas por Claude a partir de TUS metas (T5), plan de pagos, deudas y gasto. Solo se ven en Dinero. */
function ideasFinancierasIA() {
  const r = resumen();
  const ctx = {
    hoy: r.hoy, gastoMes: r.gastoMes, ingresoMes: r.ingresoMes, presupuesto: r.presupuesto, deuda: r.deuda, disponible: r.disponible,
    metas: r.metas.filter(function (m) { return m.estado !== 'cumplida'; }).map(function (m) { return { prio: m.prio, meta: m.desc, objetivo: m.objetivo, saldoCuenta: m.saldo, estado: m.estado }; }),
    cuentas: r.cuentas.map(function (c) { return { nombre: c.nombre, tipo: c.tipo, saldo: c.saldo, linea: c.linea, tasa: c.tasa, corte: c.corte, limite: c.limite, minimo: c.minimo }; }),
    pagos: (r.pagos || []).slice(0, 8), categoriasSobreLimite: (r.presupuesto || []).filter(function (p) { return p.gastado > p.limite; }).map(function (p) { return p.nombre; }),
    suscripciones: detectarSuscripciones(), proyeccion: proyeccionMes_(),
    yaPropuestas: readTab(TABS.IDE).filter(esIdeaFinanciera_).slice(-15).map(function (i) { return i.titulo; })
  };
  const res = anthropicAdapter_({
    model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high', tools: [],
    system: [{ type: 'text', text: systemBase_(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'Eres su asesor de finanzas personales. Con el JSON propone 3 sugerencias NUEVAS (no repitas yaPropuestas) que lo acerquen a SUS metas en orden de prioridad (prio 1 primero). Usa tasas, cortes y mínimos reales; prioriza deudas caras, colchón y apartados; no asumas ingresos inciertos como fijos; nunca propongas mover dinero por él. Cada una con cifra concreta, plazo y cómo medirla. Responde SOLO un JSON array: [{"tipo":4,"titulo":"≤60 caracteres","detalle":"≤240 caracteres, qué hacer, cuánto y para qué meta","accion":"tarea|ninguna"}]' }],
    messages: [{ role: 'user', content: JSON.stringify(ctx) }]
  });
  logAgent('ideasFin', res.usage.in, res.usage.out, '');
  let arr = [];
  try { arr = JSON.parse((res.text.match(/\[[\s\S]*\]/) || ['[]'])[0]); } catch (e) { arr = []; }
  if (arr.length) readTab(TABS.IDE).forEach(function (i) { if (Number(i.estado) === 1 && esIdeaFinanciera_(i)) updateRow(TABS.IDE, i.id, { estado: 3 }); });
  arr.slice(0, 3).forEach(function (i) {
    appendRow(TABS.IDE, { fecha: new Date(), tipo: 4, titulo: String(i.titulo || '').slice(0, 80), detalle: String(i.detalle || '').slice(0, 300), accion: i.accion === 'tarea' ? 'tarea' : 'ninguna', estado: 1, fuente: 'finanzas' });
  });
  return { ok: true, texto: arr.length ? arr.length + ' sugerencias nuevas según tus metas' : 'No hubo sugerencias nuevas' };
}
