/**
 * Organizador.gs — Organizador diario de tiempo (con Gemini, gratis) y plan semanal de
 * dieta + ejercicio al estilo de un coach. Protege descanso y ocio (series, juegos, películas).
 * Se guarda en T10 (plan_dia_YYYY-MM-DD, plan_salud). No se envían finanzas a Gemini.
 */

const TIPOS_BLOQUE = ['descanso', 'sueño', 'trabajo', 'estudio', 'comida', 'ocio', 'ejercicio', 'traslado', 'pendiente', 'rutina', 'personal'];

function contextoDia_(fecha) {
  const d = new Date(fecha + 'T12:00:00');
  let agenda = [];
  try { agenda = agendaDias(d, 1).map(function (e) { return (e.todoDia ? 'todo el día' : e.hora) + ' ' + sinMontos_(e.titulo); }); } catch (e) {}
  let tareas = [];
  try { tareas = listarTareas().filter(function (t) { return !t.due || t.due <= fecha; }).slice(0, 8).map(function (t) { return sinMontos_(t.titulo); }); } catch (e) {}
  const rut = rutinas().filter(function (r) { return r.faltan <= 0; }).map(function (r) { return r.nombre; });
  const p = estadoPastillas();
  return {
    fecha: fecha, dia: Utilities.formatDate(d, tz_(), 'EEEE'), guardia: estadoGuardia(d) || 'sin dato',
    agenda: agenda, pendientes: tareas, rutinasHoy: rut, medicamentos: p.activo ? p.hora : '', ahora: Utilities.formatDate(new Date(), tz_(), 'HH:mm')
  };
}

/** Quita montos de textos que van a Gemini. */
function sinMontos_(t) { return String(t || '').replace(/\$\s?[\d.,]+/g, '$…'); }

/** texto: lo que el usuario dice de su día. Devuelve y guarda el plan. */
function organizarDia(texto, fecha) {
  fecha = fecha || fmtDate_(new Date());
  const ctx = contextoDia_(fecha);
  const previo = JSON.parse(getState('plan_dia_' + fecha) || 'null');
  const sistema = 'Eres un organizador de tiempo amable y realista para ' + (PERFIL.contextoGemini || 'el usuario') + '. ' +
    'Arma un horario por bloques para el día, fácil de seguir y nada aburrido. Reglas: respeta los eventos de la agenda; ' +
    'tras guardia o posguardia prioriza descanso y sueño; incluye comidas; incluye SIEMPRE tiempo de ocio (series, juegos, películas) que no se sacrifique; ' +
    'agrega pausas cortas; mete pendientes y rutinas en huecos razonables; no empieces antes de la hora actual si el plan es para hoy. ' +
    'Usa títulos cortos y motivadores con un emoji. Tipos válidos: ' + TIPOS_BLOQUE.join(', ') + '. ' +
    'Responde SOLO JSON: {"resumen":"≤120 caracteres","bloques":[{"inicio":"HH:mm","fin":"HH:mm","titulo":"","tipo":"","nota":"≤80"}]}';
  const prompt = 'Contexto del día (JSON): ' + JSON.stringify(ctx) +
    (previo ? '\nPlan anterior (ajústalo según lo nuevo): ' + JSON.stringify(previo.bloques) : '') +
    '\nLo que me dice el usuario: ' + String(texto || 'Organiza mi día con lo que tengo.');
  let plan;
  if (ia_('organizador') === 'gemini') {
    plan = jsonDe_(gemini_(prompt, { sistema: sistema, etiqueta: 'organizador', temperatura: 0.5 }).text, null);
  } else {
    const r = anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: sistema }], messages: [{ role: 'user', content: prompt }] });
    logAgent('organizador', r.usage.in, r.usage.out, '');
    plan = jsonDe_(r.text, null);
  }
  if (!plan || !plan.bloques) throw new Error('No pude armar el plan; intenta describirlo de otra forma');
  plan.bloques = plan.bloques.filter(function (b) { return /^\d{2}:\d{2}$/.test(b.inicio) && /^\d{2}:\d{2}$/.test(b.fin); })
    .map(function (b) { return { inicio: b.inicio, fin: b.fin, titulo: String(b.titulo || '').slice(0, 60), tipo: TIPOS_BLOQUE.indexOf(b.tipo) >= 0 ? b.tipo : 'personal', nota: String(b.nota || '').slice(0, 100), hecho: false }; })
    .sort(function (a, b) { return a.inicio.localeCompare(b.inicio); });
  plan.fecha = fecha; plan.texto = String(texto || '').slice(0, 300); plan.creado = new Date().toISOString();
  setState('plan_dia_' + fecha, JSON.stringify(plan));
  return plan;
}

function planDia(fecha) { return JSON.parse(getState('plan_dia_' + (fecha || fmtDate_(new Date()))) || 'null'); }

function marcarBloque(fecha, i, hecho) {
  const p = planDia(fecha); if (!p || !p.bloques[i]) return { ok: false };
  p.bloques[i].hecho = !!hecho; setState('plan_dia_' + p.fecha, JSON.stringify(p));
  return { ok: true, texto: hecho ? '¡Bien! Bloque completado' : 'Bloque reabierto' };
}

// ===================== Plan de dieta y ejercicio (estilo coach) =====================
function planSalud(regenerar) {
  const guardado = JSON.parse(getState('plan_salud') || 'null');
  const semana = Utilities.formatDate(new Date(), tz_(), 'YYYY-ww');
  const hoyF = fmtDate_(new Date());
  const cubreHoy = guardado && (guardado.dias || []).some(function (d) { return d.fecha === hoyF; });
  if (guardado && guardado.semana === semana && cubreHoy && !regenerar) return conGuardiasReales_(guardado);
  const m = metasSalud_();
  let act = {}; try { act = actividad_(); } catch (e) {}
  const pasosProm = act.pasos7 ? Math.round(act.pasos7.reduce(function (s, x) { return s + x.v; }, 0) / 7) : null;
  const dias = [];
  for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(d.getDate() + i); dias.push(fmtDate_(d) + ' ' + (estadoGuardia(d) || 'libre')); }
  const prompt = 'Arma un plan semanal sencillo y sostenible (evita dietas estrictas; hubo rebote antes). ' +
    'Metas: ' + m.kcal + ' kcal/día, ' + m.prot + ' g de proteína, peso meta ' + m.peso + ' kg, ' + m.agua + ' ml de agua, ' + (Number(getState('meta_pasos')) || 8000) + ' pasos. ' +
    (pasosProm ? 'Pasos promedio actuales: ' + pasosProm + '. ' : '') + 'Días y guardias: ' + dias.join('; ') + '. ' +
    'Gustos de comida: ' + PERFIL_COMIDA + ' En días de guardia: ejercicio ligero o descanso y comidas para llevar. Incluye un día de descanso activo. ' +
    'Responde SOLO JSON: {"consejo":"≤140","macros":{"prot":n,"carbs":n,"grasa":n},"dias":[{"fecha":"YYYY-MM-DD","estado":"guardia|posguardia|libre","comidas":{"desayuno":"","comida":"","cena":"","colacion":""},"ejercicio":{"tipo":"","minutos":n,"detalle":"≤100","intensidad":"ligera|media|alta"}}]}';
  let plan;
  if (ia_('salud') === 'gemini') plan = jsonDe_(gemini_(prompt, { etiqueta: 'plan-salud', temperatura: 0.5 }).text, null);
  else {
    const r = anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: 'Eres un coach de nutrición y ejercicio práctico.' }], messages: [{ role: 'user', content: prompt }] });
    logAgent('plan-salud', r.usage.in, r.usage.out, ''); plan = jsonDe_(r.text, null);
  }
  if (!plan || !plan.dias) throw new Error('No pude generar el plan; intenta de nuevo');
  plan.semana = semana; plan.creado = new Date().toISOString();
  setState('plan_salud', JSON.stringify(plan));
  return conGuardiasReales_(plan);
}

/** El rol de guardias manda: cada día del plan toma el estado real (guardia/posguardia/libre) y en guardia el ejercicio baja a ligero. */
function conGuardiasReales_(plan) {
  (plan.dias || []).forEach(function (d) {
    let real = 'libre'; try { real = estadoGuardia(new Date(d.fecha + 'T12:00:00')) || 'libre'; } catch (e) { return; }
    if (real !== d.estado) {
      d.estado = real;
      if (real === 'guardia' && d.ejercicio) { d.ejercicio.intensidad = 'ligera'; d.ejercicio.minutos = Math.min(Number(d.ejercicio.minutos) || 15, 15); d.ejercicio.detalle = 'Día de guardia: movilidad o caminata corta si hay tiempo.'; }
    }
  });
  return plan;
}


/** Guarda un plan de alimentación/ejercicio hecho desde fuera (Claude Code u otro chat). Mismo formato que planSalud. */
function guardarPlanSalud(plan) {
  if (typeof plan === 'string') plan = JSON.parse(plan);
  plan.generado = plan.generado || fmtDate_(new Date());
  setState('plan_salud', JSON.stringify(plan)); invalidarInicio_();
  return { ok: true, texto: 'Plan de salud guardado' };
}
