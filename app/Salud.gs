/**
 * Salud.gs — Fase 3: peso, TA, agua, sueño y comidas (texto o foto con Haiku visión).
 * Datos en el Sheet: T8 (salud) y T13 (comidas). Metas en T10 (meta_kcal, meta_prot, meta_peso, meta_agua).
 */

function metasSalud_() {
  try { nutriMigrar_(); } catch (e) {}
  return {
    kcal: Number(getState('meta_kcal')) || 1700, prot: Number(getState('meta_prot')) || 170,
    peso: Number(getState('meta_peso')) || 83, agua: Number(getState('meta_agua')) || 2500,
    pasos: Number(getState('meta_pasos')) || 8000
  };
}

function configurarMetasSalud(p) {
  ['kcal', 'prot', 'peso', 'agua'].forEach(function (k) { if (p[k]) setState('meta_' + k, Number(p[k])); });
  return { ok: true, texto: 'Metas de salud actualizadas' };
}

/** tipo: 1 peso(kg) · 2 TA(v1 sis, v2 dia) · 3 agua(ml) · 4 sueño(h) */
function registrarSalud(p) {
  const tipo = Number(p.tipo);
  appendRow(TABS.SAL, { fecha: p.fecha ? new Date(p.fecha) : new Date(), tipo: tipo, v1: Number(p.v1), v2: p.v2 ? Number(p.v2) : '', nota: p.nota || '' });
  if (tipo === 2) {
    const e = estadoTA_(Number(p.v1), Number(p.v2));
    if (e.nivel >= 2) agregarIdea({ tipo: 3, titulo: 'TA ' + p.v1 + '/' + p.v2 + ': ' + e.txt, detalle: 'Repite la toma en 5 min sentado. Si sigue ≥140/90 tres días, ajusta con tu médico. Revisa sal, sueño y si tomaste tus medicamentos (' + pastillasCfg_().texto + ').' });
    return { ok: true, texto: 'TA ' + p.v1 + '/' + p.v2 + ' · ' + e.txt };
  }
  const nombre = { 1: 'Peso ' + p.v1 + ' kg', 3: 'Agua +' + p.v1 + ' ml', 4: 'Sueño ' + p.v1 + ' h' }[tipo] || 'Registro';
  return { ok: true, texto: nombre + ' ✓' };
}

function estadoTA_(s, d) {
  if (s >= 180 || d >= 120) return { nivel: 3, txt: 'crisis, busca atención' };
  if (s >= 140 || d >= 90) return { nivel: 2, txt: 'alta' };
  if (s >= 130 || d >= 80) return { nivel: 1, txt: 'elevada' };
  if (s < 90 || d < 60) return { nivel: 2, txt: 'baja' };
  return { nivel: 0, txt: 'en meta' };
}

function salud() {
  const rows = readTab(TABS.SAL);
  const hoy = fmtDate_(new Date());
  const metas = metasSalud_();
  const of = function (t) { return rows.filter(function (r) { return Number(r.tipo) === t; }).sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); }); };
  const pesos = of(1).slice(-30).map(function (r) { return { fecha: fmtDate_(r.fecha), v: Number(r.v1) }; });
  const tas = of(2).slice(-14).map(function (r) { const e = estadoTA_(Number(r.v1), Number(r.v2)); return { fecha: fmtDate_(r.fecha), hora: Utilities.formatDate(new Date(r.fecha), tz_(), 'HH:mm'), s: Math.round(Number(r.v1)), d: Math.round(Number(r.v2)), nivel: e.nivel, txt: e.txt, fuente: r.hcid ? (r.nota || 'Health Connect') : 'manual' }; });
  const agua = of(3).filter(function (r) { return fmtDate_(r.fecha) === hoy; }).reduce(function (s, r) { return s + Number(r.v1); }, 0);
  const sueno = of(4).slice(-7).map(function (r) { return { fecha: fmtDate_(r.fecha), v: Number(r.v1) }; });

  // Tendencia de peso y ETA a la meta (kg por semana con regresión simple)
  let eta = null, porSemana = null;
  if (pesos.length >= 3) {
    const x0 = new Date(pesos[0].fecha).getTime();
    const xs = pesos.map(function (p) { return (new Date(p.fecha).getTime() - x0) / 864e5; }), ys = pesos.map(function (p) { return p.v; });
    const mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length;
    let num = 0, den = 0; xs.forEach(function (x, i) { num += (x - mx) * (ys[i] - my); den += (x - mx) * (x - mx); });
    const m = den ? num / den : 0; porSemana = Math.round(m * 7 * 100) / 100;
    const actual = ys[ys.length - 1];
    if (m < 0 && actual > metas.peso) { const dias = (actual - metas.peso) / -m; const f = new Date(); f.setDate(f.getDate() + Math.round(dias)); eta = fmtDate_(f); }
  }

  const comidas = readTab(TABS.COM).filter(function (c) { return fmtDate_(c.fecha) === hoy; }).map(function (c) {
    return { id: c.id, tiempo: TIEMPO_COM[c.tiempo] || 'Comida', desc: c.desc, kcal: Number(c.kcal) || 0, prot: Number(c.prot) || 0 };
  });
  return {
    metas: metas, pesos: pesos, peso: pesos.length ? pesos[pesos.length - 1].v : null, porSemana: porSemana, eta: eta,
    tas: tas, ta: tas.length ? tas[tas.length - 1] : null, agua: agua, sueno: sueno,
    comidas: comidas, kcal: comidas.reduce(function (s, c) { return s + c.kcal; }, 0), prot: comidas.reduce(function (s, c) { return s + c.prot; }, 0),
    actividad: actividad_(), pastillas: estadoPastillas(), menu: JSON.parse(getState('menu_semana') || 'null')
  };
}

function tiempoActual_() {
  const h = Number(Utilities.formatDate(new Date(), tz_(), 'H'));
  return h < 11 ? 1 : h < 17 ? 2 : h < 22 ? 3 : 4;
}


/** Texto libre → kcal y proteína estimadas por Haiku. */
function registrarComida(p) {
  let kcal = Number(p.kcal) || 0, prot = Number(p.prot) || 0, desc = p.desc;
  if (!kcal && ia_('salud') === 'gemini') {
    const jg = jsonDe_(gemini_('Estima calorías y proteína de esta comida mexicana en porciones típicas (usa las marcas y porciones de su perfil si aplica): ' + p.desc + '. Responde SOLO JSON {"kcal":n,"prot":n,"desc":"resumen corto"}.', { sistema: perfilNutri_(), etiqueta: 'comida', temperatura: 0.2 }).text, {}) || {};
    kcal = Number(jg.kcal) || 0; prot = Number(jg.prot) || 0; desc = jg.desc || desc;
  }
  if (!kcal) {
    const r = anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: 'Estima calorías y proteína de una comida mexicana descrita en porciones típicas. Responde SOLO JSON {"kcal":n,"prot":n,"desc":"resumen corto"}.' }],
      messages: [{ role: 'user', content: String(p.desc) }] });
    logAgent('comida', r.usage.in, r.usage.out, '');
    try { const j = JSON.parse((r.text.match(/\{[\s\S]*\}/) || ['{}'])[0]); kcal = Number(j.kcal) || 0; prot = Number(j.prot) || 0; desc = j.desc || desc; } catch (e) {}
  }
  appendRow(TABS.COM, { fecha: new Date(), tiempo: Number(p.tiempo) || tiempoActual_(), desc: desc, kcal: kcal, prot: prot, origen: p.origen || 1 });
  return { ok: true, texto: desc + ' · ' + kcal + ' kcal, ' + prot + ' g proteína' };
}

/**
 * Foto → IA (Gemini si está elegido para el apartado; si no, Claude).
 * modo: 'comida' registra la comida · 'despensa' agrega faltantes · 'producto' agrega ESE producto a la lista.
 */
function analizarFoto(b64, mime, modo) {
  const apartado = modo === 'comida' ? 'salud' : 'compras';
  const prompts = {
    despensa: 'Es una foto de un refrigerador, alacena o ticket. Lista los productos que se ven casi vacíos o que faltan de los habituales del perfil. Responde SOLO JSON [{"prod":"nombre con marca si aplica","cant":1,"seccion":1-8}]. Secciones: 1 lácteos, 2 carnes, 3 frutas/congelados, 4 pan/tortillas, 5 despensa, 6 bebidas, 7 higiene, 8 suplementos.',
    producto: 'Es la foto de uno o varios productos que quiero comprar. Identifica cada producto con marca y presentación. Responde SOLO JSON [{"prod":"marca + producto + presentación","cant":1,"seccion":1-8}]. Secciones: 1 lácteos, 2 carnes, 3 frutas/congelados, 4 pan/tortillas, 5 despensa, 6 bebidas, 7 higiene, 8 suplementos.',
    comida: 'Es una foto de una comida. Identifica los alimentos visibles, estima porciones con honestidad (usa rangos reales, no inventes) y calcula kcal y proteína. Responde SOLO JSON {"desc":"alimentos con porción, ej. Arroz blanco ~1 taza + bistec ~150 g + 2 tortillas","kcal":n,"prot":n}.'
  };
  const prompt = prompts[modo] || prompts.comida;
  let texto;
  if (ia_(apartado) === 'gemini') {
    texto = gemini_(prompt, { sistema: perfilNutri_(), imagen: { b64: b64, mime: mime }, etiqueta: 'foto-' + modo, temperatura: 0.2 }).text;
  } else {
    const r = anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: PERFIL_COMIDA }],
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime || 'image/jpeg', data: b64 } }, { type: 'text', text: prompt }] }] });
    logAgent('foto-' + modo, r.usage.in, r.usage.out, '');
    texto = r.text;
  }
  if (modo === 'despensa' || modo === 'producto') {
    const arr = (jsonDe_(texto, []) || []).filter(function (x) { return x && x.prod; });
    arr.slice(0, 15).forEach(function (x) { agregarSuper({ prod: x.prod, cant: x.cant || 1, seccion: x.seccion || 5 }); });
    return { ok: true, texto: arr.length ? 'Agregué: ' + arr.map(function (x) { return x.prod; }).join(', ') : 'No reconocí productos en la foto' };
  }
  const j = jsonDe_(texto, {}) || {};
  if (!j.desc) return { ok: false, texto: 'No reconocí la comida; descríbela con texto' };
  return registrarComida({ desc: j.desc, kcal: j.kcal, prot: j.prot, origen: 2 });
}
