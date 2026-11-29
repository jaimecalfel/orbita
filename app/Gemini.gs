/**
 * Gemini.gs — Segunda IA, GRATUITA (nivel gratuito de la API de Gemini con búsqueda de Google).
 * Se usa para buscar precios, recetas, ideas de qué comer / comprar / hacer, el organizador del día
 * y los planes de dieta y ejercicio. Claude se queda con el asistente y TODO lo de finanzas.
 *
 * Privacidad: en el nivel gratuito Google puede usar lo que se envía para mejorar sus productos.
 * Por eso aquí NUNCA se mandan saldos, deudas, cuentas ni movimientos.
 *
 * Script Properties: GEMINI_API_KEY (de aistudio.google.com) y opcional GEMINI_MODEL.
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
function gemini_(prompt, op) {
  op = op || {};
  const key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('Falta GEMINI_API_KEY en Script Properties');
  const modelo = props_().getProperty('GEMINI_MODEL') || 'gemini-2.5-flash';
  const partes = [];
  if (op.imagen && op.imagen.b64) partes.push({ inline_data: { mime_type: op.imagen.mime || 'image/jpeg', data: op.imagen.b64 } });
  partes.push({ text: String(prompt) });
  const body = {
    contents: [{ role: 'user', parts: partes }],
    generationConfig: { temperature: op.temperatura || 0.6 }
  };
  let quien = ''; try { quien = 'Contexto del usuario (úsalo para personalizar):' + String.fromCharCode(10) + memoriaSinMontos_(); } catch (e) {}
  if (op.sistema || quien) body.systemInstruction = { parts: [{ text: [op.sistema || '', quien].join(String.fromCharCode(10, 10)) }] };
  if (op.buscar) body.tools = [{ google_search: {} }];
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelo) + ':generateContent';
  const r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-goog-api-key': key }, payload: JSON.stringify(body) });
  const j = JSON.parse(r.getContentText() || '{}');
  if (r.getResponseCode() >= 300) throw new Error('Gemini ' + r.getResponseCode() + ': ' + ((j.error && j.error.message) || 'error'));
  const cand = (j.candidates || [])[0] || {};
  const text = ((cand.content || {}).parts || []).map(function (p) { return p.text || ''; }).join('');
  const fuentes = (((cand.groundingMetadata || {}).groundingChunks) || []).map(function (c) { return c.web ? { titulo: c.web.title, url: c.web.uri } : null; }).filter(Boolean);
  logAgent('gemini:' + (op.etiqueta || 'consulta'), 0, 0, 'gratis');
  return { text: text, fuentes: fuentes };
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
