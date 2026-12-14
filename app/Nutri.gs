/**
 * Nutri.gs — Asistente de nutrición y tarjetas de IA que se renuevan en cada apertura.
 *
 * - El prompt completo (perfil, lista blanca, marcas, rutina, funciones) vive en Privado.gs
 *   (PROMPT_NUTRICION). Ese archivo NO va a GitHub ni al navegador: solo lo lee el servidor
 *   al llamar a la IA (Gemini o Claude).
 * - Tarjetas con reserva: el servidor guarda una tanda de tarjetas sin ver. La app muestra al
 *   instante la reserva que trae guardada (siempre tarjetas nuevas) y en segundo plano marca esas
 *   como vistas y pide la siguiente reserva. Si quedan pocas, se genera otra tanda con Gemini.
 * - Imágenes reales: cuando la tarjeta trae un enlace (receta, artículo), se lee la imagen de
 *   portada de esa página (og:image) y se muestra con enlace a la fuente.
 */

function perfilNutri_() {
  if (typeof PROMPT_NUTRICION !== 'undefined') return PROMPT_NUTRICION;
  return typeof PERFIL_COMIDA !== 'undefined' ? PERFIL_COMIDA : '';
}

/** ¿El mensaje es de comida, calorías, súper o ejercicio? */
const RE_NUTRI = /comida|com[ií](?:\b|do|mos|ste)|desayun|cen[aéeo]\b|cenar|almuerz|colaci|snack|hambre|antojo|kcal|calor[ií]a|prote[ií]na|carbs?\b|carbohidrat|dieta|men[úu]\b|receta|cocin|licuado|s[úu]per\b|despensa|mayoreo|qu[eé] compro|lista de (?:compras|s[úu]per)|ejercicio|entren|correr|trotar|nadar|nataci|caminar|caminata|pasos|rutina en casa|b[áa]scula|bajar de peso|mi peso|yogur|pollo|huevo|queso|fruta|verdura|tortilla|caf[eé]\b|coca zero|refresco|botana/i;
function esTemaNutri_(t) { return RE_NUTRI.test(String(t || '')); }

/** Bloque de sistema para el chat cuando el tema es comida/ejercicio (o llega una foto de comida). */
function bloqueNutriChat_() {
  const m = metasSalud_();
  let filas = [], total = 0;
  try {
    const hoy = fmtDate_(new Date());
    readTab(TABS.COM).filter(function (c) { return fmtDate_(c.fecha) === hoy; }).forEach(function (c) {
      const k = Number(c.kcal) || 0; total += k;
      filas.push((TIEMPO_COM[c.tiempo] || 'Comida') + ': ' + c.desc + ' → ' + k + ' kcal' + (c.prot ? ', ' + c.prot + ' g prot' : ''));
    });
  } catch (e) {}
  return [
    'CÓMO LO APLICAS EN ESTA APP:',
    '- Registro de hoy ya guardado en la app: ' + (filas.length ? filas.join(' | ') + ' · Total ' + total + ' kcal' : 'nada todavía') + '. Meta: ' + m.kcal + ' kcal y ' + m.prot + ' g de proteína.',
    '- Si ya hay registro de hoy, úsalo y no preguntes cuánto lleva. Si no hay nada, pregúntale qué ha comido.',
    '- Cuando te diga o te mande foto de algo que comió, regístralo con registrar_comida (desc, kcal, prot y tiempo: 1 desayuno, 2 comida, 3 cena, 4 colación) y contesta con el formato 📊 Registro de hoy.',
    '- Lista del súper: usa agregar_a_lista_super o agregar_super_texto. Tiendas: 1 = ' + TIENDAS[1] + ', 2 = ' + TIENDAS[2] + '.',
    '- Respuestas cortas para pantalla de celular.'
  ].join('\n');
}

/** Aplica una sola vez las metas del prompt (1,700 kcal / 170 g) a las metas de Salud. */
function nutriMigrar_() {
  if (typeof NUTRI_METAS === 'undefined') return;
  const P = props_();
  if (P.getProperty('NUTRI_METAS_V1')) return;
  if (NUTRI_METAS.kcal) setState('meta_kcal', NUTRI_METAS.kcal);
  if (NUTRI_METAS.prot) setState('meta_prot', NUTRI_METAS.prot);
  if (NUTRI_METAS.peso) setState('meta_peso', NUTRI_METAS.peso);
  P.setProperty('NUTRI_METAS_V1', '1');
}

// ===================== Reserva de tarjetas (común a Inicio y Súper) =====================
/**
 * clave: dónde se guarda en T10. vistas: ids que la app ya mostró (se marcan como vistas).
 * rellenar: si quedan menos de `minimo` (o la tanda es vieja), genera otra con generar(hist).
 * Devuelve { tarjetas: hasta n sin ver (no se marcan aquí), quedan }.
 */
function poolTarjetas_(clave, vistas, rellenar, n, minimo, horas, generar, completar) {
  const lock = LockService.getScriptLock();
  let conLock = false; try { lock.waitLock(25000); conLock = true; } catch (e) {}
  try {
    let st = {}; try { st = JSON.parse(getState(clave) || '{}'); } catch (e) {}
    st.pool = st.pool || []; st.hist = st.hist || [];
    const marca = {}; (vistas || []).forEach(function (id) { marca[String(id)] = 1; });
    st.pool.forEach(function (c) { if (marca[c.id] && !c.visto) { c.visto = true; st.hist.push(c.titulo); } });
    st.hist = st.hist.slice(-80);
    let libres = st.pool.filter(function (c) { return !c.visto; });
    const vieja = !st.gen || (Date.now() - st.gen) > horas * 3600 * 1000;
    if (!libres.length || (rellenar && (vieja || libres.length < minimo))) {
      try {
        const nuevas = generar(st.hist.slice(-50));
        libres = nuevas.concat(vieja ? libres.slice(0, n) : libres);
        st.gen = Date.now();
      } catch (e) {
        if (!libres.length) {
          if (!st.pool.length) throw e;
          libres = st.pool.map(function (c) { c.visto = false; return c; });   // sin IA: recicla la última tanda
        }
      }
    }
    st.pool = libres.slice(0, 30);                                             // solo guarda las no vistas (la celda tiene límite)
    // primero las más nuevas, con un poco de azar para que el orden también cambie
    const out = st.pool.slice(0, n * 2);
    if (completar) { try { completar(out.filter(function (c) { return !c.img && !c.fotoOk; })); } catch (e) {} out.forEach(function (c) { c.fotoOk = 1; }); }
    setState(clave, JSON.stringify(st));
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
    return { tarjetas: out.slice(0, n), quedan: Math.max(0, st.pool.length - n) };
  } finally { if (conLock) try { lock.releaseLock(); } catch (e) {} }
}

// ===================== Imágenes reales de la página enlazada =====================
function metaDe_(html, nombre) {
  const a = new RegExp('<meta[^>]+(?:property|name)=["\']' + nombre + '["\'][^>]*content=["\']([^"\']+)["\']', 'i').exec(html);
  if (a) return a[1];
  const b = new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name)=["\']' + nombre + '["\']', 'i').exec(html);
  return b ? b[1] : '';
}
function limpiaUrl_(u, base) {
  u = String(u || '').replace(/&amp;/g, '&').trim();
  if (/^\/\//.test(u)) u = 'https:' + u;
  if (/^\//.test(u) && base) { const m = String(base).match(/^https?:\/\/[^/]+/); if (m) u = m[0] + u; }
  return /^https:\/\/[^\s"'<>]+$/.test(u) ? u.slice(0, 600) : '';
}
function hostDe_(u) { const m = String(u || '').match(/^https?:\/\/(?:www\.)?([^/]+)/i); return m ? m[1] : ''; }

/** A cada tarjeta con url le agrega img (portada real de la página) y fuente. Quita enlaces rotos (404). */
function conImagenes_(arr) {
  const idx = [];
  arr.forEach(function (c, i) { c.url = limpiaUrl_(c.url); if (c.url && !c.img && idx.length < 14) idx.push(i); });
  if (!idx.length) return arr;
  const req = function (u) {
    return { url: u, muteHttpExceptions: true, followRedirects: true, validateHttpsCertificates: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Accept-Language': 'es-MX,es;q=0.9' } };
  };
  let rs = [];
  try { rs = UrlFetchApp.fetchAll(idx.map(function (i) { return req(arr[i].url); })); }
  catch (e) { rs = idx.map(function (i) { try { return UrlFetchApp.fetch(arr[i].url, req(arr[i].url)); } catch (x) { return null; } }); }
  idx.forEach(function (i, k) {
    const c = arr[i], r = rs[k];
    if (!r) return;
    const code = r.getResponseCode();
    if (code === 404 || code === 410) { c.url = ''; return; }          // enlace inventado o roto
    if (code >= 300) return;                                            // el sitio bloquea robots: deja el enlace sin imagen
    let html = ''; try { html = r.getContentText().slice(0, 250000); } catch (e) { return; }
    // ¿La página habla de lo mismo que la tarjeta? (evita fotos de otro platillo)
    const tit = normT_(metaDe_(html, 'og:title') + ' ' + ((/<title[^>]*>([^<]{0,200})/i.exec(html) || [])[1] || '') + ' ' + metaDe_(html, 'description'));
    const claves = normT_(c.titulo + ' ' + (c.imgq || '')).split(' ').filter(function (w) { return w.length > 3 && !/^(para|con|sin|como|tus?|semana|guardia|rapid[oa]s?|facil|casa|snack|reto|plan)$/.test(w); });
    if (claves.length && tit && !claves.some(function (w) { return tit.indexOf(w.slice(0, 6)) >= 0; })) { c.url = ''; return; }
    const canon = limpiaUrl_(metaDe_(html, 'og:url'));
    if (canon && /vertexaisearch|google\./.test(hostDe_(c.url))) c.url = canon;   // redirección de búsqueda → página real
    c.img = limpiaUrl_(metaDe_(html, 'og:image') || metaDe_(html, 'og:image:url') || metaDe_(html, 'twitter:image'), canon || c.url);
    if (/logo|icon|favicon|default|placeholder|share[-_]?image|brand/i.test(c.img || '')) c.img = '';   // portada genérica del sitio, no del platillo
    c.fuente = String(metaDe_(html, 'og:site_name') || c.fuente || hostDe_(canon || c.url)).replace(/&amp;/g, '&').slice(0, 40);
  });
  return arr;
}

function normT_(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

/** Si Gemini no escribió la url, usa la página que la búsqueda de Google citó para el texto de esa tarjeta. */
function enlazarFuentes_(arr, r) {
  const sop = ((r && r.soportes) || []).map(function (s) { return { t: normT_(s.texto), u: s.urls }; });
  if (!sop.length) return arr;
  const usadas = {};
  arr.forEach(function (c) {
    if (limpiaUrl_(c.url)) return;
    const claves = [normT_(c.titulo), normT_(c.detalle).slice(0, 60)].filter(function (k) { return k.length > 8; });
    const s = sop.find(function (x) { return claves.some(function (k) { return x.t.indexOf(k.slice(0, 40)) >= 0 || (x.t.length > 15 && k.indexOf(x.t.slice(0, 40)) >= 0); }); });
    if (!s) return;
    const u = s.u.find(function (y) { return !usadas[y.url]; }) || s.u[0];
    usadas[u.url] = 1; c.url = u.url; c.fuente = c.fuente || u.titulo || '';
  });
  return arr;
}

/**
 * Foto de respaldo (gratis, sin clave): 1) imagen principal del artículo de Wikipedia en español que
 * mejor coincide (platillos, frutas, deportes, lugares), 2) con menos palabras, 3) Wikimedia Commons.
 */
/** Para tarjetas que ya estaban en la reserva sin foto: intenta Wikipedia con su título (solo temas visuales). */
function completarFotos_(arr) {
  const visual = function (c) { return !c.tipo || /comida|receta|snack|cocina|ejercicio|ocio/i.test(c.tipo); };
  arr.forEach(function (c) { if (!c.imgq && !c.img && visual(c)) c.imgq = c.titulo; });
  fotosWiki_(arr);
  arr.forEach(function (c) { delete c.imgq; });
  return arr;
}

// Palabras que no sirven para decidir si una foto corresponde (genéricas o abstractas).
const FOTO_VACIAS_ = /^(para|con|sin|como|tus?|semana|guardia|posguardia|pre|rapid[oa]s?|facil|casa|snack|reto|plan|meta|metas|estrategia|detalle|reset|video|sorpresa|protocolo|rutina|idea|tiempo|dia|dias|hoy|manana|noche|diciembre|enero|natural(es)?|fresc[oa]s?|casera?s?|saludable|ligera?s?|tipo|estilo|minutos?|botellas?|litros?)$/;
const FOTO_NO_ = /\b(naci[oó]|nacid[oa]|\(\d{4}|\d{4}\)|actriz|actor|escritor[a]?|novelista|poeta|periodista|presentador[a]?|cantante|m[uú]sico|futbolista|deportista|pol[ií]tic[oa]|empresari[oa]|modelo|youtuber|personaje|mineral|especie de|g[eé]nero de|banda|[aá]lbum|canci[oó]n|pel[ií]cula|serie de televisi[oó]n|videojuego|empresa|municipio|localidad|asteroide|apellido|desambiguaci[oó]n)\b/i;
function clavesFoto_(q) { return normT_(q).split(' ').filter(function (w) { return w.length > 3 && !FOTO_VACIAS_.test(w); }); }
/** ¿El artículo (título + descripción) es del tema que se buscó y no una persona, obra o término suelto? */
function fotoRelevante_(q, titulo, desc) {
  if (FOTO_NO_.test(String(desc || '')) || FOTO_NO_.test(String(titulo || ''))) return false;
  const claves = clavesFoto_(q); if (!claves.length) return false;
  const t = normT_(titulo);   // solo el título del artículo: la descripción da falsos positivos
  return claves.some(function (w) { return t.indexOf(w.slice(0, Math.min(6, w.length - 1))) >= 0; });
}

function fotosWiki_(arr) {
  const corta = function (q) { return clavesFoto_(q).slice(0, 2).join(' '); };
  const wiki = function (q) {
    return { url: 'https://es.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&prop=pageimages%7Cdescription&piprop=thumbnail&pithumbsize=640&gsrsearch=' + encodeURIComponent(q),
      muteHttpExceptions: true, headers: { 'User-Agent': 'orbita-personal-app/1.0 (Apps Script)' } };
  };
  const commons = function (q) {
    return { url: 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=4&prop=imageinfo&iiprop=url&iiurlwidth=640&gsrsearch=' + encodeURIComponent(q),
      muteHttpExceptions: true, headers: { 'User-Agent': 'orbita-personal-app/1.0 (Apps Script)' } };
  };
  const leer = function (r, q) {
    try {
      const pages = (JSON.parse(r.getContentText() || '{}').query || {}).pages || {};
      const lista = Object.keys(pages).map(function (k) { return pages[k]; }).sort(function (a, b) { return (a.index || 0) - (b.index || 0); });
      for (let n = 0; n < lista.length; n++) {
        const p = lista[n];
        const tit = String(p.title || '').replace(/^Archivo:|^File:/, '').replace(/\.[a-z]{3,4}$/i, '');
        if (!fotoRelevante_(q, tit, p.description)) continue;
        if (p.thumbnail && p.thumbnail.source && !/\.svg/i.test(p.thumbnail.source)) return limpiaUrl_(p.thumbnail.source);
        const ii = p.imageinfo && p.imageinfo[0];
        if (ii && /\.(jpe?g|png|webp)$/i.test(ii.url || '')) return limpiaUrl_(ii.thumburl || ii.url);
      }
    } catch (e) {}
    return '';
  };
  const rondas = [
    function (c) { return c.imgq ? [wiki(c.imgq), c.imgq] : null; },
    function (c) { const q = corta(c.imgq); return q ? [wiki(q), q] : null; },
    function (c) { const q = corta(c.imgq); return q ? [commons(q), q] : null; }
  ];
  rondas.forEach(function (ronda) {
    const idx = [], reqs = [], qs = [];
    arr.forEach(function (c, i) { if (c.img || !c.imgq) return; const rq = ronda(c); if (rq && idx.length < 12) { idx.push(i); reqs.push(rq[0]); qs.push(rq[1]); } });
    if (!reqs.length) return;
    let rs = []; try { rs = UrlFetchApp.fetchAll(reqs); } catch (e) { try { logAgent('foto-wiki-error', 0, 0, String(e.message).slice(0, 120)); } catch (x) {} return; }
    let malos = 0;
    idx.forEach(function (i, k) { const ok = rs[k] && rs[k].getResponseCode() < 300; if (!ok) malos++; const u = ok ? leer(rs[k], qs[k]) : ''; if (u) arr[i].img = u; });
    if (malos) try { logAgent('foto-wiki', 0, 0, malos + ' de ' + idx.length + ' sin respuesta (' + (rs[0] ? rs[0].getResponseCode() : '-') + ')'); } catch (x) {}
  });
  return arr;
}

/** Enlace + foto para cada tarjeta: fuente citada → portada real de la página → foto de Commons → búsqueda de la receta. */
function vestirTarjetas_(arr, r, esReceta) {
  enlazarFuentes_(arr, r);
  conImagenes_(arr);
  fotosWiki_(arr);
  arr.forEach(function (c) {
    if (!c.url && esReceta(c)) { c.url = 'https://www.google.com/search?q=' + encodeURIComponent('receta ' + c.titulo); c.busqueda = true; c.fuente = ''; }
    delete c.imgq;
  });
  return arr;
}

// ===================== Súper: sugerencias de Gemini =====================
function tiendaNutri_(t) {
  t = Number(t) === 2 ? 2 : 1;
  const def = { 1: { nombre: TIENDAS[1] || 'Tienda 1', tope: 1000, cada: 'cada 7-10 días: perecederos de la semana' }, 2: { nombre: TIENDAS[2] || 'Tienda 2', tope: 2500, cada: 'cada 3-4 semanas: compra basal' } };
  const x = (typeof NUTRI_TIENDAS !== 'undefined' && NUTRI_TIENDAS[t]) || def[t];
  return { id: t, nombre: x.nombre, tope: x.tope, cada: x.cada };
}

/**
 * Tarjetas de "qué comprar para preparar": cada una es un platillo con receta real (enlace + foto),
 * kcal, proteína e ingredientes con marca, presentación y precio aproximado en la tienda elegida.
 */
function sugerenciasSuper(vistas, tienda, rellenar) {
  if (!geminiDisponible_()) throw new Error('Falta GEMINI_API_KEY en Script Properties');
  const T = tiendaNutri_(tienda);
  const r = poolTarjetas_('sug_super_v3_' + T.id, vistas, rellenar, 4, 8, 24, function (hist) { return generarSugSuper_(T, hist); }, completarFotos_);
  return { tienda: T.id, nombre: T.nombre, tope: T.tope, tarjetas: r.tarjetas, quedan: r.quedan };
}

function generarSugSuper_(T, hist) {
  let lista = []; try { lista = readTab(TABS.SUP).filter(function (i) { return !i.hecho; }).map(function (i) { return i.prod; }).slice(0, 30); } catch (e) {}
  let dia = ''; try { const g = estadoGuardia(new Date()); dia = g === 'guardia' ? 'hoy tiene guardia' : g === 'posguardia' ? 'hoy es posguardia' : 'hoy está libre'; } catch (e) {}
  const enfoques = ['desayuno en casa', 'colación para el hospital', 'comida principal en casa', 'cena ligera', 'algo para preparar el domingo y llevar toda la semana', 'antojo dulce permitido', 'snack salado permitido', 'platillo que rinda 3 porciones']
    .sort(function () { return Math.random() - 0.5; });
  const prompt = 'Esta semana compra en ' + T.nombre + ' (' + T.cada + '; presupuesto máximo de la compra completa: $' + T.tope + ' MXN). ' + dia + '. ' +
    'Genera 8 tarjetas de "qué comprar para preparar": cada una es un platillo o preparación distinta, con estos enfoques en este orden: ' + enfoques.join(' | ') + '. ' +
    'Varía mucho: no repitas siempre el menú base; busca recetas REALES publicadas en sitios mexicanos o latinos de recetas (por ejemplo Kiwilimón, Cocina Delirante, Recetas Nestlé, Cocina Fácil, Recetas Gratis, Directo al Paladar) y ADÁPTALAS a su lista blanca (respeta todos los NUNCA: sin cebolla, jitomate fresco, chile, aguacate, etc.; huevo solo revuelto). ' +
    'Ingredientes a comprar con MARCA EXACTA y presentación, como en su lista tipo, con precio estimado real en pesos en ' + T.nombre + '. No incluyas lo que ya tiene en la lista: ' + JSON.stringify(lista) + '. ' +
    'No repitas ni parafrasees estos títulos recientes: ' + JSON.stringify(hist || []) + '. ' +
    'Secciones: 1 lácteos, 2 carnes y salchichonería, 3 frutas/verduras/congelados, 4 pan y tortillas, 5 despensa, 6 bebidas, 7 higiene y limpieza, 8 suplementos. ' +
    'Responde SOLO un JSON array: [{"titulo":"≤50 caracteres","emoji":"1 emoji","tiempo":"desayuno|colación|comida|cena","kcal":n,"prot":n,"minutos":n,' +
    '"detalle":"cómo prepararlo adaptado a él, ≤170 caracteres","ingredientes":[{"prod":"marca + producto + presentación","cant":n,"precio":n,"seccion":n}],' +
    '"url":"https://enlace exacto a la receta original que encontraste con la búsqueda","fuente":"nombre del sitio","imgq":"nombre genérico del platillo o ingrediente principal en 1 o 2 palabras, como el título de un artículo de Wikipedia (ej. Milanesa, Jícama, Pollo asado)"}]. Usa la búsqueda de Google para encontrar las recetas reales.';
  let r = gemini_(prompt, { buscar: true, sistema: perfilNutri_(), temperatura: 0.95, etiqueta: 'sug-super' });
  let arr = (jsonDe_(r.text, []) || []).filter(function (c) { return c && c.titulo; }).slice(0, 8);
  if (!arr.length) {   // con búsqueda a veces no regresa JSON limpio: reintenta en modo JSON
    r = gemini_(prompt, { json: true, sistema: perfilNutri_(), temperatura: 0.9, etiqueta: 'sug-super-json' });
    arr = (jsonDe_(r.text, []) || []).filter(function (c) { return c && c.titulo; }).slice(0, 8);
  }
  if (!arr.length) throw new Error('Gemini no devolvió sugerencias. Toca Reintentar.');
  const out = arr.map(function (c, i) {
    return {
      id: 's' + Date.now().toString(36) + i, titulo: String(c.titulo).slice(0, 60), emoji: String(c.emoji || '🛒').slice(0, 4),
      tiempo: String(c.tiempo || '').slice(0, 12), kcal: Math.round(Number(c.kcal) || 0), prot: Math.round(Number(c.prot) || 0), minutos: Math.round(Number(c.minutos) || 0),
      detalle: String(c.detalle || '').slice(0, 220),
      ingredientes: (Array.isArray(c.ingredientes) ? c.ingredientes : []).filter(function (x) { return x && x.prod; }).slice(0, 8).map(function (x) {
        return { prod: String(x.prod).slice(0, 70), cant: Math.max(1, Math.round(Number(x.cant) || 1)), precio: Math.max(0, Math.round(Number(x.precio) || 0)), seccion: Number(x.seccion) || 5 };
      }),
      url: String(c.url || ''), fuente: String(c.fuente || '').slice(0, 40), imgq: String(c.imgq || c.titulo || '').slice(0, 60), tienda: T.id
    };
  });
  return vestirTarjetas_(out, r, function () { return true; });
}

/** "Agregar a mi lista" desde una tarjeta: mete sus ingredientes al súper en la tienda de la tarjeta. */
function agregarIngredientes(ings, tienda) {
  const t = Number(tienda) || 1;
  const arr = (ings || []).filter(function (x) { return x && x.prod; }).slice(0, 12);
  if (!arr.length) throw new Error('La sugerencia no trae ingredientes');
  arr.forEach(function (x) { agregarSuper({ prod: String(x.prod).slice(0, 70), cant: Number(x.cant) || 1, precio: Number(x.precio) || undefined, seccion: Number(x.seccion) || 5, tienda: t }); });
  return { ok: true, texto: arr.length + (arr.length === 1 ? ' ingrediente agregado' : ' ingredientes agregados') + ' a tu lista de ' + (TIENDAS[t] || 'súper') };
}
