/**
 * Cocina.gs — Más Gemini (gratis): qué cocinar con lo que tienes, recetas paso a paso,
 * análisis de productos (foto o nombre) y recomendaciones abiertas.
 * Nunca se mandan montos, saldos ni deudas: solo comida, gustos, guardias y la lista del súper.
 */

function guardiaTxt_() { const g = estadoGuardia(new Date()); return g === 'guardia' ? 'hoy tiene guardia (algo para llevar)' : g === 'posguardia' ? 'hoy es posguardia (algo rápido y ligero)' : 'hoy está libre'; }
function exigirGemini_() { if (!geminiDisponible_()) throw new Error('Falta GEMINI_API_KEY en Script Properties'); }

/** Ideas de qué cocinar. ingredientes: texto opcional ("pollo, arroz, espinaca"); si no, usa la lista del súper. */
function ideasCocina(ingredientes, antojo) {
  exigirGemini_();
  const lista = ingredientes || readTab(TABS.SUP).map(function (i) { return i.prod; }).slice(0, 30).join(', ');
  const r = gemini_('Propón 4 platillos que pueda cocinar ' + (ingredientes ? 'con: ' + lista : 'con lo que suele tener (lista del súper: ' + lista + ')') +
    (antojo ? '. Antojo: ' + antojo : '') + '. Contexto: ' + guardiaTxt_() + '. Gustos y restricciones: ' + PERFIL_COMIDA +
    ' Altos en proteína, bajos en sodio, realistas para un residente con poco tiempo. Busca recetas reales en internet. ' +
    'Responde SOLO JSON: [{"titulo":"","minutos":n,"kcal":n,"prot":n,"ingredientes":["..."],"faltan":["lo que no tiene"],"pasos":["paso 1","..."],"tip":"≤100","url":"https://... opcional"}]',
    { buscar: true, etiqueta: 'cocina', temperatura: 0.7 });
  const arr = (jsonDe_(r.text, []) || []).filter(function (x) { return x && x.titulo; }).slice(0, 4);
  arr.forEach(function (x, i) { if (!/^https?:\/\//.test(x.url || '') && r.fuentes[i]) x.url = r.fuentes[i].url; });
  return { ok: true, ideas: arr, fuentes: r.fuentes.slice(0, 5), modelo: r.modelo };
}

/** Análisis de un producto (foto y/o nombre): qué tan bueno es para ti, alternativas y precio aproximado. */
function analizarProducto(b64, mime, nombre) {
  exigirGemini_();
  const op = { buscar: !b64, etiqueta: 'producto', temperatura: 0.3 };
  if (b64) op.imagen = { b64: b64, mime: mime || 'image/jpeg' };
  const r = gemini_((nombre ? 'Producto: ' + nombre + '. ' : 'Identifica el producto de la foto (lee la etiqueta nutrimental y los sellos si se ven). ') +
    'Analízalo para alguien con estos gustos y metas: ' + PERFIL_COMIDA + ' Evalúa proteína, azúcar, sodio, grasas, ingredientes y sellos de advertencia mexicanos. ' +
    'Responde SOLO JSON: {"producto":"marca + presentación","calificacion":1-10,"veredicto":"≤120","pros":["..."],"contras":["..."],"porcion":"","nutri":{"kcal":n,"prot":n,"azucar":n,"sodio_mg":n},"alternativas":[{"prod":"","porque":"≤80"}],"precio_aprox":"rango en MXN si lo sabes"}',
    op);
  return { ok: true, analisis: jsonDe_(r.text, {}) || {}, fuentes: r.fuentes.slice(0, 4), modelo: r.modelo };
}

/** Recomendación abierta (comida, compras, ocio, salud, organización…). Sin finanzas. */
function recomendar(pregunta) {
  exigirGemini_();
  if (!pregunta) throw new Error('Escribe qué quieres que te recomiende');
  const r = gemini_('Pregunta: ' + pregunta + '. Contexto: ' + (PERFIL.contextoGemini || '') + '; ' + guardiaTxt_() + '. Gustos de comida: ' + PERFIL_COMIDA +
    ' Da una respuesta útil, concreta y personalizada, en español de México. Si aplica, busca opciones actuales en internet. ' +
    'Responde SOLO JSON: {"resumen":"≤200","opciones":[{"titulo":"≤60","detalle":"≤200","url":"opcional"}]}',
    { buscar: true, etiqueta: 'recomendar', temperatura: 0.8 });
  return { ok: true, respuesta: jsonDe_(r.text, {}) || { resumen: r.text }, fuentes: r.fuentes.slice(0, 5), modelo: r.modelo };
}
