/**
 * Chispas.gs — Tarjeta "Tu asistente sugiere": aportes de IA que cambian en cada ingreso.
 *
 * - Cada vez que abres Inicio llega una tanda distinta (ideas, planes de 3 pasos, retos, comida,
 *   ejercicio, tiempo libre, aprendizaje, pareja/familia, orden), mezclada al azar.
 * - Se genera con Gemini (gratis) en tandas de 12 y se guarda una reserva: mientras haya chispas
 *   sin ver, se sirven de ahí (rápido); cuando se acaban o pasan 6 h, se pide una tanda nueva
 *   con otros enfoques. Nunca repite lo que ya viste (historial de 60 títulos).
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

function chispaEstado_() { try { return JSON.parse(getState('chispas') || '{}'); } catch (e) { return {}; } }

/** Devuelve 4 chispas nuevas en cada llamada (nunca las mismas que la vez anterior). */
function chispas(otra) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (e) {}
  try {
    let st = chispaEstado_();
    const vieja = !st.gen || (Date.now() - st.gen) > 6 * 3600 * 1000;
    let pool = (st.pool || []).filter(function (c) { return !c.visto; });
    if (vieja || pool.length < 6) {
      try {
        const nuevas = generarChispas_(st.hist || []);
        st.pool = (vieja ? [] : pool).concat(nuevas); st.gen = Date.now();
      } catch (e) {
        if (!pool.length && !(st.pool || []).length) throw e;           // sin reserva y sin IA: avisa
        st.pool = (st.pool || []).map(function (c) { c.visto = false; return c; });   // sin IA: recicla la última tanda
      }
      pool = st.pool.filter(function (c) { return !c.visto; });
    }
    // mezcla al azar para que el orden también cambie
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const out = pool.slice(0, 6);
    out.forEach(function (c) { c.visto = true; });
    st.hist = (st.hist || []).concat(out.map(function (c) { return c.titulo; })).slice(-60);
    setState('chispas', JSON.stringify(st));
    return { chispas: out.map(function (c) { return { id: c.id, tipo: c.tipo, titulo: c.titulo, detalle: c.detalle, pasos: c.pasos || [], emoji: c.emoji || '' }; }), quedan: pool.length - out.length };
  } finally { try { lock.releaseLock(); } catch (e) {} }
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
    agenda: agenda, clima: clima, habitos: habs, diario: diario,
    gustosComida: typeof PERFIL_COMIDA !== 'undefined' ? PERFIL_COMIDA : ''
  };
  const prompt = 'Eres su asistente personal: creativo, cálido y MUY concreto. Sobre él: ' + ((typeof PERFIL !== 'undefined' && PERFIL.contextoGemini) || '') + '. ' +
    'Genera 12 aportes distintos entre sí, uno o dos por cada enfoque: ' + enf.join(' | ') + '. ' +
    'Varía el formato: algunos con "pasos" (3 pasos cortos y accionables), otros una sola idea con un detalle útil (cantidades, minutos, lugar, receta o título exacto). ' +
    'Adáptalos a su día y su energía; si tiene guardia, cosas cortas y prácticas. Nada genérico ("toma agua" no sirve; "lleva 2 botellas de 1 L y termina una antes de las 14:00" sí). ' +
    'NUNCA menciones dinero, montos, precios, deudas ni finanzas. No repitas ni parafrasees estos títulos recientes: ' + JSON.stringify((hist || []).slice(-40)) + '. ' +
    'Contexto: ' + JSON.stringify(ctx) + '. ' +
    'Responde SOLO un JSON array: [{"tipo":"plan|comida|ejercicio|descanso|ocio|reto|aprender|familia|orden|mente","emoji":"1 emoji","titulo":"≤55 caracteres","detalle":"≤180 caracteres","pasos":["≤70","≤70","≤70"] o []}]';
  const r = gemini_(prompt, { json: true, temperatura: 1.05, etiqueta: 'chispas' });
  const arr = (jsonDe_(r.text, []) || []).filter(function (c) { return c && c.titulo; });
  if (!arr.length) throw new Error('La IA no devolvió sugerencias. Toca Reintentar.');
  return arr.slice(0, 12).map(function (c, i) {
    return {
      id: 'c' + Date.now().toString(36) + i, tipo: String(c.tipo || 'idea').slice(0, 12), emoji: String(c.emoji || '').slice(0, 4),
      titulo: sinMontos_(String(c.titulo).slice(0, 70)), detalle: sinMontos_(String(c.detalle || '').slice(0, 220)),
      pasos: (Array.isArray(c.pasos) ? c.pasos : []).slice(0, 4).map(function (p) { return sinMontos_(String(p).slice(0, 90)); })
    };
  });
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
