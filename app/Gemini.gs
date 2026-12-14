/**
 * Gemini.gs — Segunda IA, GRATUITA (nivel gratuito de la API de Gemini con búsqueda de Google).
 * Se usa para buscar precios, recetas, ideas de qué comer / comprar / hacer, el organizador del día
 * y los planes de dieta y ejercicio. Claude se queda con el asistente y TODO lo de finanzas.
 *
 * Privacidad: en el nivel gratuito Google puede usar lo que se envía para mejorar sus productos.
 * Por eso aquí NUNCA se mandan saldos, deudas, cuentas ni movimientos.
 *
 * Script Properties: GEMINI_API_KEY (de aistudio.google.com). Los modelos se eligen con probarGemini() (GEMINI_MODELOS).
 */

function geminiDisponible_() { return !!props_().getProperty('GEMINI_API_KEY'); }

/**
 * IA por apartado (editable en Ajustes). Lo de dinero se queda en Claude por privacidad:
 * el nivel gratuito de Gemini puede usar los datos para mejorar los productos de Google.
 */
const IA_APARTADOS = {
  compras:     { nombre: 'Súper, precios y fotos de productos', def: 'gemini' },
  recetas:     { nombre: 'Recetas, menú e ideas de comida', def: 'gemini' },
  salud:       { nombre: 'Comidas por foto, dieta y ejercicio', def: 'gemini' },
  organizador: { nombre: 'Organizador del día', def: 'gemini' },
  sugerencias: { nombre: 'Ideas de qué comprar y qué hacer', def: 'gemini' },
  adjuntos:    { nombre: 'Fotos y PDF del chat (automático: Gemini transcribe a JSON y Claude decide; tickets y estados de cuenta van directo a Claude)', def: 'auto' },
  correos:     { nombre: 'Lectura de correos (automático: montos → Claude, lo demás → Gemini)', def: 'auto' },
  ideas:       { nombre: 'Ideas proactivas y planes (incluyen finanzas)', def: 'claude' }
};
function iaCfg_() { try { return JSON.parse(getState('cfg_ia') || '{}'); } catch (e) { return {}; } }
/** 'gemini' o 'claude' para un apartado (Gemini solo si hay clave). */
function ia_(apartado) {
  const v = iaCfg_()[apartado] || (IA_APARTADOS[apartado] || {}).def || 'claude';
  if (v === 'auto') return geminiDisponible_() ? 'auto' : 'claude';
  return v === 'gemini' && geminiDisponible_() ? 'gemini' : 'claude';
}

/**
 * prompt: texto. op: { buscar: true → usa Google Search; json: true → pide solo JSON; sistema: instrucciones }
 * Devuelve { text, fuentes: [{titulo, url}] }.
 */
// ===================== Modelos (verificados con ListModels + prueba real) =====================
/** Orden de preferencia: Flash más nuevo primero. Solo se usan los que pasan la prueba real. */
const GEMINI_PREFERENCIA = [/^gemini-3\.8-flash$/, /^gemini-3\.7-flash$/, /^gemini-3\.6-flash$/, /^gemini-3\.5-flash$/, /^gemini-3\.1-flash$/, /^gemini-3-flash$/,
  /^gemini-3\.\d-flash-lite$/, /^gemini-3\.1-flash-lite-preview$/, /^gemini-3-flash-preview$/, /^gemini-flash-lite-latest$/];
// Verificado 07-dic-2026 con ListModels + generateContent: responden 3.6/3.5 Flash, 3 Flash preview, 3.1/3.5 Flash-Lite.
// 2.5 y 1.5 dan 404; 3.8/3.7 Flash existen pero daban 503 (alta demanda). Pro e imagen: sin cuota gratis.
const GEMINI_RESPALDO = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

/** Lista de modelos a intentar, en orden (Script Property GEMINI_MODELOS, la llena probarGemini). */
function modelosGemini_() {
  const P = props_();
  const fijo = P.getProperty('GEMINI_MODEL');
  let lista = []; try { lista = JSON.parse(P.getProperty('GEMINI_MODELOS') || '[]'); } catch (e) {}
  if (!lista.length) lista = GEMINI_RESPALDO.slice();
  if (fijo && !/^gemini-(1\.|2\.)/.test(fijo)) lista = [fijo].concat(lista.filter(function (m) { return m !== fijo; }));
  return lista;
}

/**
 * Diagnóstico (ejecútalo desde el editor de Apps Script o vía admin): llama a ListModels con tu clave,
 * prueba generateContent en cada candidato y guarda los que respondieron. Nunca devuelve la clave.
 * Devuelve [{modelo, lista: true/false, prueba: 'ok'|'error …', ms}].
 */
function probarGemini() {
  const key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('Falta GEMINI_API_KEY en Script Properties');
  const H = { 'x-goog-api-key': key };
  let todos = [], token = '';
  do {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000' + (token ? '&pageToken=' + token : ''), { headers: H, muteHttpExceptions: true });
    const j = JSON.parse(r.getContentText() || '{}');
    if (r.getResponseCode() >= 300) throw new Error('ListModels ' + r.getResponseCode() + ': ' + ((j.error && j.error.message) || ''));
    todos = todos.concat((j.models || []).filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0; })
      .map(function (m) { return String(m.name).replace(/^models\//, ''); }));
    token = j.nextPageToken || '';
  } while (token);
  const candidatos = [];
  GEMINI_PREFERENCIA.forEach(function (re) { todos.filter(function (m) { return re.test(m); }).forEach(function (m) { if (candidatos.indexOf(m) < 0) candidatos.push(m); }); });
  ['gemini-2.5-flash', 'gemini-1.5-flash'].forEach(function (m) { candidatos.push(m); });   // para confirmar que fallan
  const tabla = candidatos.slice(0, 12).map(function (m) {
    const t0 = Date.now();
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: H, muteHttpExceptions: true,
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Responde solo: ok' }] }] }) });
    const j = JSON.parse(r.getContentText() || '{}');
    const ok = r.getResponseCode() < 300 && (j.candidates || []).length;
    return { modelo: m, lista: todos.indexOf(m) >= 0, prueba: ok ? 'ok' : 'error ' + r.getResponseCode() + ': ' + String((j.error && j.error.message) || '').slice(0, 90), ms: Date.now() - t0 };
  });
  const buenos = tabla.filter(function (x) { return x.prueba === 'ok' && !/^gemini-(1\.|2\.)/.test(x.modelo); }).map(function (x) { return x.modelo; });
  if (buenos.length) { props_().setProperty('GEMINI_MODELOS', JSON.stringify(buenos)); props_().deleteProperty('GEMINI_MODEL'); }
  Logger.log(JSON.stringify(tabla, null, 1));
  return { ok: true, usados: buenos, tabla: tabla, totalListados: todos.length };
}

/**
 * prompt: texto. op: { buscar: true → usa Google Search; json: true → pide solo JSON; sistema: instrucciones; imagen: {b64, mime} }
 * Devuelve { text, fuentes: [{titulo, url}], modelo }. Si un modelo falla (404/400 de modelo, 429, 5xx) pasa al siguiente.
 */
function gemini_(prompt, op) {
  op = op || {};
  const key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('Falta GEMINI_API_KEY en Script Properties');
  const partes = [];
  if (op.imagen && op.imagen.b64) partes.push({ inline_data: { mime_type: op.imagen.mime || 'image/jpeg', data: op.imagen.b64 } });
  partes.push({ text: String(prompt) });
  const body = {
    contents: [{ role: 'user', parts: partes }],
    generationConfig: { temperature: op.temperatura || 0.6 }
  };
  if (op.json && !op.buscar) body.generationConfig.responseMimeType = 'application/json';
  let quien = ''; try { quien = 'Contexto del usuario (úsalo para personalizar):' + String.fromCharCode(10) + memoriaSinMontos_(); } catch (e) {}
  if (op.sistema || quien) body.systemInstruction = { parts: [{ text: [op.sistema || '', quien].join(String.fromCharCode(10, 10)) }] };
  if (op.buscar) body.tools = [{ google_search: {} }];
  const modelos = modelosGemini_();
  let ultimo = '';
  for (let i = 0; i < modelos.length; i++) {
    const modelo = modelos[i];
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelo) + ':generateContent';
    let r;
    try { r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body) }); }
    catch (e) { ultimo = e.message; continue; }
    const code = r.getResponseCode();
    const j = JSON.parse(r.getContentText() || '{}');
    if (code >= 300) {
      ultimo = 'Gemini ' + modelo + ' ' + code + ': ' + ((j.error && j.error.message) || 'error');
      // La búsqueda de Google puede no tener cuota gratis (429): reintenta este modelo sin búsqueda.
      if (code === 429 && body.tools) { delete body.tools; i--; continue; }
      if (code === 404 || code === 429 || code >= 500 || (code === 400 && /model|not found|not supported/i.test(ultimo))) continue;
      throw new Error(ultimo);
    }
    const cand = (j.candidates || [])[0] || {};
    const text = ((cand.content || {}).parts || []).map(function (p) { return p.text || ''; }).join('');
    const chunks = ((cand.groundingMetadata || {}).groundingChunks) || [];
    const fuentes = chunks.map(function (c) { return c.web ? { titulo: c.web.title, url: c.web.uri } : null; }).filter(Boolean);
    // Qué parte del texto respalda cada página encontrada (para ponerle a cada tarjeta su enlace real)
    const soportes = (((cand.groundingMetadata || {}).groundingSupports) || []).map(function (s) {
      return { texto: String((s.segment || {}).text || ''), urls: (s.groundingChunkIndices || []).map(function (i) { const c = chunks[i]; return c && c.web ? { url: c.web.uri, titulo: c.web.title } : null; }).filter(Boolean) };
    }).filter(function (s) { return s.urls.length; });
    logAgent('gemini:' + (op.etiqueta || 'consulta'), 0, 0, modelo);
    return { text: text, fuentes: fuentes, soportes: soportes, busco: !!body.tools, modelo: modelo };
  }
  throw new Error(ultimo || 'Ningún modelo de Gemini respondió. Ejecuta probarGemini().');
}

/** Extrae el primer JSON (objeto o arreglo) de un texto. */
function jsonDe_(t, def) {
  const m = String(t || '').match(op_json_re_());
  try { return m ? JSON.parse(m[0]) : def; } catch (e) { return def; }
}
function op_json_re_() { return /(\[[\s\S]*\]|\{[\s\S]*\})/; }

// ===================== Precios del súper =====================
/**
 * Busca precios actuales en línea de los productos de tu lista (o los que le pases).
 * Devuelve [{prod, tienda, precio, url, nota}] y, si guardar=true, actualiza el precio en tu lista.
 */
function buscarPrecios(productos, guardar) {
  const lista = (productos && productos.length) ? productos : readTab(TABS.SUP).filter(function (i) { return !i.hecho; }).map(function (i) { return i.prod; });
  if (!lista.length) return { ok: true, resultados: [], texto: 'Tu lista está vacía' };
  const tiendas = Object.keys(TIENDAS).map(function (k) { return TIENDAS[k]; }).join(', ');
  const r = gemini_('Busca el precio actual en México (pesos) de estos productos en ' + tiendas + ' o tiendas en línea equivalentes. ' +
    'Productos: ' + lista.slice(0, 15).join('; ') + '. Responde SOLO un JSON array: [{"prod":"igual al de la lista","tienda":"","precio":n,"url":"https://...","nota":"presentación o promoción"}]. ' +
    'Un objeto por producto con el precio más bajo que encuentres; si no encuentras, precio null.', { buscar: true, etiqueta: 'precios', temperatura: 0.2 });
  const res = (jsonDe_(r.text, []) || []).filter(function (x) { return x && x.prod; });
  if (guardar) {
    const filas = readTab(TABS.SUP);
    res.forEach(function (x) {
      if (!x.precio) return;
      const f = filas.find(function (i) { return String(i.prod).toLowerCase() === String(x.prod).toLowerCase(); });
      if (f) updateRow(TABS.SUP, f.id, { precio: Number(x.precio) });
    });
  }
  return { ok: true, resultados: res, fuentes: r.fuentes.slice(0, 5), texto: res.length + ' precios encontrados' };
}

// ===================== Sugerencias (qué comprar, qué hacer) =====================
function sugerenciasGemini(tema) {
  if (ia_('sugerencias') !== 'gemini') throw new Error('Activa Gemini (Ajustes → IA por apartado) para sugerencias gratuitas');
  const g = estadoGuardia(new Date());
  const r = gemini_('Dame 5 sugerencias breves y concretas de ' + (tema || 'qué comprar en el súper esta semana y qué hacer en mi tiempo libre') +
    '. Contexto: ' + (PERFIL.contextoGemini || '') + '; ' + (g === 'guardia' ? 'hoy tiene guardia' : g === 'posguardia' ? 'hoy es posguardia' : 'hoy está libre') +
    '. Gustos de comida: ' + PERFIL_COMIDA + ' Responde SOLO JSON: [{"titulo":"≤60","detalle":"≤160","tipo":"compra|actividad|comida|ocio","url":"opcional"}]',
    { buscar: true, etiqueta: 'sugerencias' });
  return { ok: true, sugerencias: jsonDe_(r.text, []), fuentes: r.fuentes.slice(0, 5) };
}
