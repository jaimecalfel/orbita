/**
 * Super.gs — Fase 3: lista del súper por tienda y sección, frecuentes, total vs presupuesto,
 * menú semanal → lista. Todo en T7 del Sheet.
 */


function agregarSuper(p) {
  const f = FRECUENTES.find(function (x) { return x.prod.toLowerCase().indexOf(String(p.prod).toLowerCase().split(' ')[0]) === 0; });
  // Si ya está pendiente en la lista, solo suma la cantidad (no duplica renglones)
  const ya = readTab(TABS.SUP).find(function (r) { return !r.hecho && String(r.prod).toLowerCase().trim() === String(p.prod).toLowerCase().trim(); });
  if (ya) { updateRow(TABS.SUP, ya.id, { cant: (Number(ya.cant) || 1) + (Number(p.cant) || 1), precio: Number(ya.precio) || Number(p.precio) || '' }); return { ok: true, texto: p.prod + ': ahora llevas ' + ((Number(ya.cant) || 1) + (Number(p.cant) || 1)) }; }
  appendRow(TABS.SUP, {
    tienda: Number(p.tienda) || (f ? f.tienda : 1), prod: p.prod, cant: Number(p.cant) || 1,
    precio: Number(p.precio) || (f ? f.precio : ''), hecho: '', seccion: Number(p.seccion) || (f ? f.seccion : 5)
  });
  return { ok: true, texto: p.prod + ' agregado a la lista' };
}

function marcarSuper(id, hecho) { updateRow(TABS.SUP, id, { hecho: hecho ? 1 : '' }); return { ok: true, texto: hecho ? 'En el carrito ✓' : 'Regresado a la lista' }; }

/** Quita un producto de la lista (al deslizarlo en la app). */
function borrarSuper(id) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const r = readTab(TABS.SUP).find(function (k) { return String(k.id) === String(id); });
    if (!r) return { ok: true, texto: 'Ya no estaba en la lista' };
    ss_().getSheetByName(TABS.SUP).deleteRow(r._row);
    return { ok: true, texto: r.prod + ' quitado de la lista' };
  } finally { lock.releaseLock(); }
}

function limpiarSuper() {
  const sh = ss_().getSheetByName(TABS.SUP);
  readTab(TABS.SUP).filter(function (r) { return r.hecho; }).reverse().forEach(function (r) { sh.deleteRow(r._row); });
  return { ok: true, texto: 'Comprados quitados de la lista' };
}

function superLista() {
  const items = readTab(TABS.SUP).map(function (r) {
    return { id: r.id, tienda: Number(r.tienda) || 1, prod: r.prod, cant: Number(r.cant) || 1, precio: Number(r.precio) || 0, hecho: !!r.hecho, seccion: Number(r.seccion) || 5, secNombre: SECCIONES[r.seccion] || 'Despensa' };
  });
  const enLista = items.map(function (i) { return String(i.prod).toLowerCase(); });
  const r = resumen();
  const presSuper = r.presupuesto.find(function (p) { return Number(p.cat) === 1; }) || { limite: 3000, gastado: 0 };
  return {
    tiendas: TIENDAS, items: items,
    total: items.reduce(function (s, i) { return s + i.precio * i.cant; }, 0),
    pendiente: items.filter(function (i) { return !i.hecho; }).reduce(function (s, i) { return s + i.precio * i.cant; }, 0),
    cabe: (presSuper.limite - presSuper.gastado) >= 0 && items.filter(function (i) { return !i.hecho; }).reduce(function (s, i) { return s + i.precio * i.cant; }, 0) <= Math.max(0, presSuper.limite - presSuper.gastado),
    frecuentes: FRECUENTES.filter(function (f) { return enLista.indexOf(f.prod.toLowerCase()) < 0; }).slice(0, 10)
  };
}

/** Menú de 7 días con Haiku; respeta gustos, guardias y metas. Opcionalmente manda ingredientes al súper. */
function generarMenuSemanal() {
  const m = metasSalud_();
  const guardias = proximasGuardias(7).map(function (g) { return g.fecha + ' ' + g.estado; }).join(', ');
  const usarGemini = ia_('recetas') === 'gemini';
  const r = usarGemini ? null : anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high', tools: [],
    system: [{ type: 'text', text: PERFIL_COMIDA }],
    messages: [{ role: 'user', content: 'Hoy ' + fmtDate_(new Date()) + '. Guardias: ' + (guardias || 'sin dato') + '. Meta diaria ~' + m.kcal + ' kcal y ' + m.prot + ' g proteína. Compra en ' + TIENDAS[1] + ' (tienda 1, cada 7-10 días) o ' + TIENDAS[2] + ' (tienda 2, compra basal cada 3-4 semanas), con marcas exactas. Diseña un menú sencillo y repetible de 7 días (desayuno, comida, cena), en días de guardia opciones para llevar. Responde SOLO JSON {"dias":[{"fecha":"YYYY-MM-DD","desayuno":"","comida":"","cena":"","kcal":n}],"lista":[{"prod":"","cant":n,"seccion":1-8,"tienda":1|2}]}' }] });
  let texto;
  if (usarGemini) {
    texto = gemini_(PERFIL_COMIDA + '\nHoy ' + fmtDate_(new Date()) + '. Guardias: ' + (guardias || 'sin dato') + '. Meta diaria ~' + m.kcal + ' kcal y ' + m.prot + ' g proteína. Compra en ' + TIENDAS[1] + ' (tienda 1, cada 7-10 días) o ' + TIENDAS[2] + ' (tienda 2, compra basal cada 3-4 semanas), con marcas exactas. Diseña un menú sencillo y repetible de 7 días (desayuno, comida, cena), en días de guardia opciones para llevar. Responde SOLO JSON {"dias":[{"fecha":"YYYY-MM-DD","desayuno":"","comida":"","cena":"","kcal":n}],"lista":[{"prod":"","cant":n,"seccion":1-8,"tienda":1|2}]}', { etiqueta: 'menu', temperatura: 0.5 }).text;
  } else { logAgent('menu', r.usage.in, r.usage.out, ''); texto = r.text; }
  let j = jsonDe_(texto, null);
  if (!j || !j.dias) return { ok: false, texto: 'No pude generar el menú; intenta de nuevo' };
  setState('menu_semana', JSON.stringify(j));
  return { ok: true, texto: 'Menú de 7 días listo', menu: j };
}

function menuASuper() {
  const j = JSON.parse(getState('menu_semana') || 'null');
  if (!j || !j.lista) return { ok: false, texto: 'Primero genera el menú' };
  const actuales = readTab(TABS.SUP).map(function (r) { return String(r.prod).toLowerCase(); });
  let n = 0;
  j.lista.forEach(function (x) { if (actuales.indexOf(String(x.prod).toLowerCase()) < 0) { agregarSuper(x); n++; } });
  return { ok: true, texto: n + ' ingredientes agregados al súper' };
}


// ===================== Súper v2: agregar en lenguaje natural con precio aproximado =====================
/**
 * "2 yogur griego, leche y huevo" → la IA (Gemini, gratis) separa productos, cantidad, pasillo, tienda y
 * precio aproximado en México. Solo viajan nombres de productos (nada de tus finanzas).
 */
function agregarSuperIA(texto) {
  texto = String(texto || '').trim();
  if (!texto) throw new Error('Escribe qué quieres agregar');
  let arr = null;
  if (geminiDisponible_()) {
    try {
      const tiendas = Object.keys(TIENDAS).map(function (k) { return k + '=' + TIENDAS[k]; }).join(', ');
      arr = jsonDe_(gemini_('Lista del súper en México (CDMX). Convierte este texto en productos: "' + texto.slice(0, 400) + '". ' +
        'Para cada producto estima el precio aproximado actual en pesos mexicanos de UNA pieza/presentación común y elige la tienda más lógica. ' +
        'Secciones: 1 lácteos, 2 carnes y salchichonería, 3 frutas/verduras/congelados, 4 pan y tortillas, 5 despensa, 6 bebidas, 7 higiene y limpieza, 8 suplementos. Tiendas: ' + tiendas + '. ' +
        'Responde SOLO JSON [{"prod":"nombre corto con presentación","cant":n,"seccion":n,"tienda":n,"precio":n}]',
        { json: true, etiqueta: 'super-agregar', temperatura: 0.2 }).text, null);
    } catch (e) { logAgent('super-ia-error', 0, 0, e.message); }
  }
  if (!Array.isArray(arr) || !arr.length) {
    arr = texto.split(/,|\s+y\s+|\n/).map(function (t) { t = t.trim(); const m = t.match(/^(\d+)\s+(.*)$/); return { prod: m ? m[2] : t, cant: m ? Number(m[1]) : 1 }; }).filter(function (x) { return x.prod; });
  }
  arr = arr.filter(function (x) { return x && x.prod; }).slice(0, 20);
  let total = 0;
  arr.forEach(function (x) {
    const precio = Math.max(0, Math.round(Number(x.precio) || 0));
    agregarSuper({ prod: String(x.prod).slice(0, 60), cant: Number(x.cant) || 1, seccion: Number(x.seccion) || 5, tienda: Number(x.tienda) || undefined, precio: precio || undefined });
    total += precio * (Number(x.cant) || 1);
  });
  return { ok: true, items: arr, total: total,
    texto: 'Agregué ' + arr.map(function (x) { return (x.cant > 1 ? x.cant + ' ' : '') + x.prod; }).join(', ') + (total ? ' · ≈ $' + total.toLocaleString('es-MX') : '') };
}

/** Productos pendientes de la lista (para el chat: comparar con un ticket). */
function listaSuperPendiente() {
  return readTab(TABS.SUP).filter(function (r) { return !r.hecho; }).map(function (r) { return { id: r.id, prod: r.prod, cant: Number(r.cant) || 1, precio: Number(r.precio) || 0 }; });
}

/**
 * Marca como comprados (en el carrito) los productos de la lista que coincidan con los nombres dados
 * (de un ticket o de "ya compré leche y huevo"). Devuelve cuáles sí y cuáles faltaron.
 */
function marcarComprados(productos, ids) {
  const pend = readTab(TABS.SUP).filter(function (r) { return !r.hecho; });
  const norm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' '); };
  const hechos = [];
  (ids || []).forEach(function (id) { const r = pend.find(function (k) { return String(k.id) === String(id); }); if (r && hechos.indexOf(r) < 0) hechos.push(r); });
  (productos || []).forEach(function (n) {
    const w = norm(n).split(/\s+/).filter(function (x) { return x.length > 2; });
    if (!w.length) return;
    const r = pend.find(function (k) { const kn = norm(k.prod); return hechos.indexOf(k) < 0 && (kn.indexOf(w[0]) >= 0 || w.some(function (x) { return kn.split(/\s+/)[0] === x; })); });
    if (r) hechos.push(r);
  });
  hechos.forEach(function (r) { updateRow(TABS.SUP, r.id, { hecho: 1 }); });
  const faltan = pend.filter(function (r) { return hechos.indexOf(r) < 0; }).map(function (r) { return r.prod; });
  return { ok: true, comprados: hechos.map(function (r) { return r.prod; }), faltan: faltan,
    texto: hechos.length ? 'Taché de tu lista: ' + hechos.map(function (r) { return r.prod; }).join(', ') : 'No encontré esos productos en tu lista' };
}
