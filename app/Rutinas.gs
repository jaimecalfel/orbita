/**
 * Rutinas.gs — Pastillas 22:00, rutinas recurrentes e ideas de comida.
 * Todo se guarda en el Sheet de Drive (T8 salud, T10 estado).
 */



// ================= Pastillas =================
/** Los medicamentos son solo un recordatorio de la app (no van a Google Calendar). */
function syncPastillas() { quitarPastillasDeCalendario_(); return { ok: true, texto: 'Medicamentos: recordatorio en la app' }; }

function tomarPastillas() {
  appendRow(TABS.SAL, { fecha: new Date(), tipo: 5, v1: 1, v2: '', nota: '' });
  invalidarInicio_();
  return { ok: true, texto: 'Pastillas registradas ✓' };
}

function estadoPastillas() {
  const tomas = {}; readTab(TABS.SAL).forEach(function (r) { if (Number(r.tipo) === 5) tomas[fmtDate_(r.fecha)] = 1; });
  let racha = 0; const d = new Date();
  if (!tomas[fmtDate_(d)]) d.setDate(d.getDate() - 1);
  while (tomas[fmtDate_(d)]) { racha++; d.setDate(d.getDate() - 1); }
  const P = pastillasCfg_();
  return { hora: P.hora, texto: P.texto, activo: P.activo !== false, tomadaHoy: !!tomas[fmtDate_(new Date())], racha: racha };
}

// ================= Rutinas =================
function rutinas() {
  const movs = readTab(TABS.MOV);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  return rutinasCfg_().map(function (r) {
    let ultima = getState('rut_' + r.id) ? new Date(String(getState('rut_' + r.id)) + 'T12:00:00') : null;
    movs.forEach(function (m) {
      const nota = String(m.nota || '').toLowerCase();
      const match = (r.k || []).length ? r.k.some(function (k) { return nota.indexOf(k) >= 0; }) : Number(m.cat) === r.cat;
      if (match && Number(m.estado) === 1) { const f = new Date(m.fecha); if (!ultima || f > ultima) ultima = f; }
    });
    const desde = ultima ? Math.floor((hoy - new Date(fmtDate_(ultima) + 'T00:00:00')) / 864e5) : null;
    const faltan = desde === null ? 0 : r.cada - desde;
    return { id: r.id, nombre: r.nombre, cada: r.cada, ultima: ultima ? fmtDate_(ultima) : '', desde: desde, faltan: faltan };
  }).sort(function (a, b) { return a.faltan - b.faltan; });
}

function hacerRutina(id) {
  setState('rut_' + id, fmtDate_(new Date()));
  const r = rutinasCfg_().find(function (x) { return x.id === id; });
  return { ok: true, texto: (r ? r.nombre : 'Rutina') + ' hecha ✓' };
}


function ideasComida() {
  const h = Number(Utilities.formatDate(new Date(), tz_(), 'H'));
  const tiempo = h < 11 ? 'desayuno' : h < 17 ? 'comida' : 'cena';
  const g = estadoGuardia(new Date());
  let lista = COMIDAS[tiempo].slice();
  if (g === 'guardia') lista.sort(function (a, b) { return (b.portatil ? 1 : 0) - (a.portatil ? 1 : 0); });
  return {
    tiempo: tiempo, nota: g === 'guardia' ? 'Estás de guardia: prioriza opciones para llevar.' : g === 'posguardia' ? 'Posguardia: algo rápido y ligero para descansar.' : 'Meta: proteína alta, porciones sostenibles.',
    opciones: lista
  };
}

/**
 * Recetas buscadas en internet según tus gustos (PERFIL_COMIDA en Privado.gs):
 * Claude usa su búsqueda web y devuelve 3 recetas con enlace. Se guardan 12 h para no gastar de más.
 */
function buscarRecetas(tiempo, forzar) {
  tiempo = tiempo || ideasComida().tiempo;
  const clave = 'recetas_' + tiempo + '_' + fmtDate_(new Date());
  if (!forzar) { const c = getState(clave); if (c) try { return JSON.parse(c); } catch (e) {} }
  const g = estadoGuardia(new Date());
  if (ia_('recetas') === 'gemini') {   // gratis con Gemini + Google Search
    const rg = gemini_('Busca en internet 3 recetas mexicanas sencillas para ' + tiempo + (g === 'guardia' ? ' (hoy hay guardia: que se puedan llevar)' : '') +
      ' que respeten estos gustos y restricciones: ' + PERFIL_COMIDA + ' Altas en proteína y bajas en sodio. Responde SOLO un JSON array: [{"titulo":"","url":"https://...","porque":"≤90 caracteres","kcal":n,"minutos":n}] con enlaces reales.',
      { buscar: true, etiqueta: 'recetas', temperatura: 0.4 });
    let ag = (jsonDe_(rg.text, []) || []).filter(function (x) { return x && x.titulo; }).slice(0, 3);
    ag.forEach(function (x, i) { if (!/^https?:\/\//.test(x.url || '') && rg.fuentes[i]) x.url = rg.fuentes[i].url; });
    ag = ag.filter(function (x) { return /^https?:\/\//.test(x.url || ''); });
    const og = { tiempo: tiempo, recetas: ag, fuente: 'Gemini' };
    if (ag.length) { setState(clave, JSON.stringify(og)); return og; }
  }
  const r = anthropicAdapter_({
    model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'medium', tools: webSearchTool_(),
    system: [{ type: 'text', text: PERFIL_COMIDA }],
    messages: [{ role: 'user', content: 'Busca en internet 3 recetas mexicanas sencillas para ' + tiempo +
      (g === 'guardia' ? ' (hoy estoy de guardia: que se puedan llevar)' : '') +
      ' que usen lo que me gusta, que NO lleven nada de lo que no como, altas en proteína y bajas en sodio. ' +
      'Responde SOLO un JSON array: [{"titulo":"","url":"https://...","porque":"≤90 caracteres","kcal":n,"minutos":n}] con enlaces reales de las páginas que encontraste.' }]
  });
  logAgent('recetas', r.usage.in, r.usage.out, tiempo);
  let arr = [];
  try { arr = JSON.parse((r.text.match(/\[[\s\S]*\]/) || ['[]'])[0]); } catch (e) {}
  arr = arr.filter(function (x) { return x.titulo && /^https?:\/\//.test(x.url || ''); }).slice(0, 3);
  const out = { tiempo: tiempo, recetas: arr };
  if (arr.length) setState(clave, JSON.stringify(out));
  return out;
}
