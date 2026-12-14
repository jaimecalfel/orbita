/**
 * Chispas.gs — Tarjeta "Tu asistente sugiere": aportes de IA que cambian en cada ingreso.
 *
 * - Cada vez que abres Inicio llega una tanda distinta (ideas, planes de 3 pasos, retos, comida,
 *   ejercicio, tiempo libre, aprendizaje, pareja/familia, orden), mezclada al azar.
 * - Se genera con Gemini (gratis, con búsqueda de Google) en tandas de 12 y se guarda una reserva
 *   (poolTarjetas_ en Nutri.gs). La app muestra al abrir la reserva que ya trae (nuevas) y en segundo
 *   plano pide la siguiente. Las que traen enlace muestran la foto real de la página (receta, etc.).
 * - Lo de comida y ejercicio sigue el prompt de nutrición privado (PROMPT_NUTRICION).
 * - Sin montos ni datos financieros (regla de privacidad).
 */

const CHISPA_ENFOQUES = [
  'un plan de 3 pasos para hoy según su energía', 'una comida rica y alta en proteína fácil de preparar', 'un ejercicio corto que quepa en su día (casa o gym)',
  'algo para descansar mejor después de guardia', 'un plan de ocio barato para su próximo día libre en su ciudad', 'un micro-reto de hábitos de 7 días',
  'una idea para organizar su semana alrededor de las guardias', 'un tema de su especialidad para repasar 20 minutos', 'un detalle para su pareja o familia',
  'algo para su bienestar mental (respiración, gratitud, pausa)', 'una idea de meal prep para la semana', 'una caminata o actividad al aire libre según el clima',
  'una lectura, podcast o película recomendada', 'un truco de productividad para la residencia', 'una idea para ordenar su casa o pendientes en 15 minutos',
  'un snack saludable para llevar a la guardia', 'una rutina de movilidad/estiramiento de 10 minutos', 'un plan para hidratarse y dormir mejor esta semana'
];

/**
 * Devuelve 6 chispas sin ver. vistas: ids que la app ya mostró (se marcan). rellenar: genera otra
 * tanda en segundo plano si quedan pocas. La app guarda la respuesta como reserva y la muestra al
 * instante en la siguiente apertura: siempre tarjetas nuevas, sin esperar a que descartes.
 */
function chispas(vistas, rellenar) {
  if (!Array.isArray(vistas)) vistas = [];
  const r = poolTarjetas_('chispas_v7', vistas, !!rellenar, 6, 12, 6, generarChispas_, completarFotos_);
  return { chispas: r.tarjetas.map(function (c) { return { id: c.id, tipo: c.tipo, titulo: c.titulo, detalle: c.detalle, pasos: c.pasos || [], emoji: c.emoji || '', url: c.url || '', img: c.img || '', fuente: c.fuente || '', busqueda: !!c.busqueda }; }), quedan: r.quedan };
}

function generarChispas_(hist) {
  const hoy = new Date();
  const g = estadoGuardia(hoy);
  const enf = CHISPA_ENFOQUES.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 10);
  let agenda = []; try { agenda = agendaDias(hoy, 2).map(function (e) { return sinMontos_(e.titulo) + (e.hora ? ' ' + e.hora : ''); }).slice(0, 8); } catch (e) {}
  let clima = null; try { clima = clima_(); } catch (e) {}
  let habs = []; try { habs = habitos().map(function (h) { return h.nombre + ': racha ' + h.racha + (h.alerta ? ' (' + h.alerta + ')' : ''); }); } catch (e) {}
  let diario = []; try { diario = diario_().slice(-3).map(function (d) { return 'ánimo ' + d.animo + ', energía ' + d.energia; }); } catch (e) {}
  const ctx = {
    fecha: Utilities.formatDate(hoy, tz_(), "EEEE d 'de' MMMM, HH:mm"),
    dia: g === 'guardia' ? 'hoy tiene guardia' : g === 'posguardia' ? 'hoy es posguardia (cansado)' : 'hoy está libre',
    proximasGuardias: (proximasGuardias(7) || []).filter(function (x) { return x.estado === 'guardia'; }).map(function (x) { return x.fecha; }),
    agenda: agenda, clima: clima, habitos: habs, diario: diario
  };
  const prompt = 'Eres su asistente personal: creativo, cálido y MUY concreto. Sobre él: ' + ((typeof PERFIL !== 'undefined' && PERFIL.contextoGemini) || '') + '. ' +
    'Genera 12 aportes distintos entre sí, uno o dos por cada enfoque: ' + enf.join(' | ') + '. ' +
    'Varía el formato: algunos con "pasos" (3 pasos cortos y accionables), otros una sola idea con un detalle útil (cantidades, minutos, lugar, receta o título exacto). ' +
    'Lo de comida, snacks, súper y ejercicio debe seguir AL PIE DE LA LETRA su perfil de nutrición (lista blanca, marcas, rutina, 1,700 kcal; nada de la lista NUNCA). ' +
    'Cuando sea una receta, lectura, video, lugar o rutina, busca una página REAL y pon su enlace exacto en "url" (recetas de sitios mexicanos como Kiwilimón, Cocina Delirante o Recetas Nestlé, adaptadas a su perfil). ' +
    'Adáptalos a su día y su energía; si tiene guardia, cosas cortas y prácticas. Nada genérico ("toma agua" no sirve; "lleva 2 botellas de 1 L y termina una antes de las 14:00" sí). ' +
    'NUNCA menciones dinero, montos, precios, deudas ni finanzas. No repitas ni parafrasees estos títulos recientes: ' + JSON.stringify((hist || []).slice(-40)) + '. ' +
    'Contexto: ' + JSON.stringify(ctx) + '. ' +
    'Responde SOLO un JSON array: [{"tipo":"plan|comida|ejercicio|descanso|ocio|reto|aprender|familia|orden|mente","emoji":"1 emoji","titulo":"≤55 caracteres","detalle":"≤180 caracteres","pasos":["≤70","≤70","≤70"] o [],"url":"https://... o vacío","fuente":"nombre del sitio o vacío","imgq":"objeto o lugar CONCRETO y fotografiable en 1 o 2 palabras, como el título de un artículo de Wikipedia sobre una cosa (ej. Jícama, Natación, Parque, Cine, Agua potable); nunca personas, fechas ni conceptos; vacío si la tarjeta es abstracta (planes, familia, mente)"}]';
  const r = gemini_(prompt, { buscar: true, temperatura: 1.05, etiqueta: 'chispas',
    sistema: 'Perfil de nutrición y ejercicio (síguelo en todo lo de comida y ejercicio; en estas tarjetas NUNCA menciones precios ni montos):\n' + perfilNutri_() });
  let r2 = r, arr = (jsonDe_(r.text, []) || []).filter(function (c) { return c && c.titulo; });
  if (!arr.length) {
    r2 = gemini_(prompt, { json: true, temperatura: 1, etiqueta: 'chispas-json', sistema: 'Perfil de nutrición y ejercicio (nunca menciones precios ni montos):\n' + perfilNutri_() });
    arr = (jsonDe_(r2.text, []) || []).filter(function (c) { return c && c.titulo; });
  }
  if (!arr.length) throw new Error('La IA no devolvió sugerencias. Toca Reintentar.');
  return vestirTarjetas_(arr.slice(0, 12).map(function (c, i) {
    return {
      url: String(c.url || ''), fuente: String(c.fuente || '').slice(0, 40), imgq: /comida|receta|snack|cocina|ejercicio|ocio/i.test(c.tipo || '') ? String(c.imgq || '').slice(0, 60) : '',   // solo temas fotografiables; el resto se queda con emoji
      id: 'c' + Date.now().toString(36) + i, tipo: String(c.tipo || 'idea').slice(0, 12), emoji: String(c.emoji || '').slice(0, 4),
      titulo: sinMontos_(String(c.titulo).slice(0, 70)), detalle: sinMontos_(String(c.detalle || '').slice(0, 220)),
      pasos: (Array.isArray(c.pasos) ? c.pasos : []).slice(0, 4).map(function (p) { return sinMontos_(String(p).slice(0, 90)); })
    };
  }), r2, function (c) { return /comida|receta|snack|cocina/i.test(c.tipo || ''); })
    .map(function (c) { if (!/comida|receta|snack|cocina|ejercicio|ocio/i.test(c.tipo || '')) delete c.img; return c; });   // temas abstractos: solo emoji
}

/** Guardar una chispa: si trae pasos, cada paso se vuelve tarea (hoy, mañana, pasado); si no, queda como idea. */
function guardarChispa(c) {
  c = c || {};
  if (!c.titulo) throw new Error('Sugerencia vacía');
  if (c.pasos && c.pasos.length) {
    const d = new Date();
    c.pasos.slice(0, 4).forEach(function (p, i) { const f = new Date(d); f.setDate(d.getDate() + i); agregarTarea({ titulo: (i + 1) + '. ' + p, fecha: fmtDate_(f), notas: 'Plan: ' + c.titulo }); });
    return { ok: true, texto: 'Plan guardado: ' + c.pasos.length + ' pendientes en Google Tasks' };
  }
  appendRow(TABS.IDE, { fecha: new Date(), tipo: 1, titulo: String(c.titulo).slice(0, 80), detalle: String(c.detalle || '').slice(0, 300), accion: 'ninguna', estado: 1, fuente: 'chispa' });
  return { ok: true, texto: 'Guardada en Ideas' };
}

// ===================== Imágenes con IA (Gemini) =====================
/**
 * Genera una ilustración para una chispa con un modelo de imagen de Gemini (si tu clave tiene cuota).
 * Busca en ListModels los modelos "...image..." (nunca 1.x/2.x), recuerda cuál funcionó y, si ninguno
 * responde, se apaga 12 h para no gastar llamadas. Devuelve { img: 'data:image/...;base64,...' } o { img: null, motivo }.
 */
function imagenIA(descripcion) {
  const P = props_(), c = CacheService.getScriptCache();
  if (c.get('img_off')) return { img: null, motivo: c.get('img_off') };
  const key = P.getProperty('GEMINI_API_KEY'); if (!key) return { img: null, motivo: 'Falta GEMINI_API_KEY' };
  const H = { 'x-goog-api-key': key };
  let modelos = []; try { modelos = JSON.parse(P.getProperty('GEMINI_IMG_MODELOS') || '[]'); } catch (e) {}
  if (!modelos.length) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: H, muteHttpExceptions: true });
    const j = JSON.parse(r.getContentText() || '{}');
    modelos = (j.models || []).map(function (m) { return String(m.name).replace(/^models\//, ''); })
      .filter(function (n) { return /image/i.test(n) && /^gemini-/.test(n) && !/^gemini-(1\.|2\.)/.test(n); })
      .sort(function (a, b) { return b.localeCompare(a); });
  }
  const prompt = 'Ilustración cálida, limpia y moderna, estilo flat con luz suave, sin texto ni números, formato cuadrado, para una app personal: ' + sinMontos_(String(descripcion || '')).slice(0, 300);
  let ultimo = 'Tu clave no tiene un modelo de imagen disponible';
  for (let i = 0; i < modelos.length; i++) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelos[i]) + ':generateContent';
    const r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', headers: H, muteHttpExceptions: true,
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }) });
    const j = JSON.parse(r.getContentText() || '{}');
    if (r.getResponseCode() >= 300) { ultimo = modelos[i] + ' ' + r.getResponseCode() + ': ' + ((j.error && j.error.message) || '').slice(0, 120); continue; }
    const parte = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const im = parte.filter(function (p) { return p.inlineData || p.inline_data; })[0];
    if (im) {
      const d = im.inlineData || im.inline_data;
      P.setProperty('GEMINI_IMG_MODELOS', JSON.stringify([modelos[i]].concat(modelos.filter(function (m) { return m !== modelos[i]; }))));
      logAgent('gemini:imagen', 0, 0, modelos[i]);
      return { img: 'data:' + (d.mimeType || d.mime_type || 'image/png') + ';base64,' + d.data };
    }
  }
  c.put('img_off', ultimo.slice(0, 200), 12 * 3600);
  return { img: null, motivo: ultimo };
}
