/**
 * Super.gs — Fase 3: lista del súper por tienda y sección, frecuentes, total vs presupuesto,
 * menú semanal → lista. Todo en T7 del Sheet.
 */


function agregarSuper(p) {
  const f = FRECUENTES.find(function (x) { return x.prod.toLowerCase().indexOf(String(p.prod).toLowerCase().split(' ')[0]) === 0; });
  appendRow(TABS.SUP, {
    tienda: Number(p.tienda) || (f ? f.tienda : 1), prod: p.prod, cant: Number(p.cant) || 1,
    precio: Number(p.precio) || (f ? f.precio : ''), hecho: '', seccion: Number(p.seccion) || (f ? f.seccion : 5)
  });
  return { ok: true, texto: p.prod + ' agregado a la lista' };
}

function marcarSuper(id, hecho) { updateRow(TABS.SUP, id, { hecho: hecho ? 1 : '' }); return { ok: true, texto: hecho ? 'En el carrito ✓' : 'Regresado a la lista' }; }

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
    messages: [{ role: 'user', content: 'Hoy ' + fmtDate_(new Date()) + '. Guardias: ' + (guardias || 'sin dato') + '. Meta diaria ~' + m.kcal + ' kcal y ' + m.prot + ' g proteína. Presupuesto súper ~$3,000/mes. Diseña un menú sencillo y repetible de 7 días (desayuno, comida, cena), en días de guardia opciones para llevar. Responde SOLO JSON {"dias":[{"fecha":"YYYY-MM-DD","desayuno":"","comida":"","cena":"","kcal":n}],"lista":[{"prod":"","cant":n,"seccion":1-8,"tienda":1|2}]}' }] });
  let texto;
  if (usarGemini) {
    texto = gemini_(PERFIL_COMIDA + '\nHoy ' + fmtDate_(new Date()) + '. Guardias: ' + (guardias || 'sin dato') + '. Meta diaria ~' + m.kcal + ' kcal y ' + m.prot + ' g proteína. Presupuesto súper moderado. Diseña un menú sencillo y repetible de 7 días (desayuno, comida, cena), en días de guardia opciones para llevar. Responde SOLO JSON {"dias":[{"fecha":"YYYY-MM-DD","desayuno":"","comida":"","cena":"","kcal":n}],"lista":[{"prod":"","cant":n,"seccion":1-8,"tienda":1|2}]}', { etiqueta: 'menu', temperatura: 0.5 }).text;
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
