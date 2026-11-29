/**
 * Ajustes.gs — Configuración editable desde la app (se guarda en T10 del Sheet):
 * calendario por apartado, rutinas, medicamentos y metas de salud.
 * Los valores iniciales vienen de Privado.gs; lo que cambies en la app los reemplaza.
 */

const SECCIONES_CAL = {
  eventos: 'Cumpleaños, viajes y eventos',
  citas: 'Citas que crea el asistente',
  guardias: 'Guardias y posguardias'
};
// Nombre (prefijo) de los eventos por apartado; los de guardias son el título completo
const TITULOS_DEF = { eventos: '', citas: '', guardias: '🩺 Guardia', posguardias: '😴 Posguardia' };

function titulosCfg_() { try { return JSON.parse(getState('cfg_titulos') || '{}'); } catch (e) { return {}; } }
function tituloDe_(sec, def) { const t = titulosCfg_()[sec]; return t === undefined || t === null ? def : String(t); }

function rutinasCfg_() {
  try { const r = JSON.parse(getState('cfg_rutinas') || 'null'); if (r && r.length) return r; } catch (e) {}
  return RUTINAS;
}
function pastillasCfg_() {
  try { const p = JSON.parse(getState('cfg_pastillas') || 'null'); if (p && p.hora) return p; } catch (e) {}
  return PASTILLAS;
}
function calMap_() {
  try { return JSON.parse(getState('cfg_calendarios') || '{}'); } catch (e) { return {}; }
}

/** Calendario de un apartado: el elegido en Ajustes, o el principal. */
function calDe_(seccion) {
  const id = calMap_()[seccion];
  if (id) { const c = CalendarApp.getCalendarById(id); if (c) return c; }
  const def = props_().getProperty('CALENDAR_ID');
  return def ? CalendarApp.getCalendarById(def) : CalendarApp.getDefaultCalendar();
}

function ajustes() {
  // Todos tus calendarios: propios y compartidos contigo (los de solo lectura no aceptarán eventos)
  const cals = CalendarApp.getAllCalendars().filter(function (c) { return !c.isHidden(); })
    .map(function (c) { return { id: c.getId(), nombre: c.getName(), color: c.getColor(), propio: c.isOwnedByMe() }; })
    .sort(function (a, b) { return (b.propio ? 1 : 0) - (a.propio ? 1 : 0) || a.nombre.localeCompare(b.nombre); });
  return {
    calendarios: cals, secciones: SECCIONES_CAL, calMap: calMap_(),
    titulos: Object.assign({}, TITULOS_DEF, { eventos: PERFIL.prefijo + ' · ' }, titulosCfg_()),
    rutinas: rutinasCfg_(), pastillas: pastillasCfg_(), metas: metasSalud_(),
    metaPasos: Number(getState('meta_pasos')) || 8000,
    consumo: consumoIA_(),
    ia: { apartados: IA_APARTADOS, elegido: (function () { const c = iaCfg_(); const o = {}; Object.keys(IA_APARTADOS).forEach(function (k) { o[k] = c[k] || IA_APARTADOS[k].def; }); return o; })(), geminiListo: geminiDisponible_() }
  };
}

function guardarAjustes(a) {
  const calGuardAntes = calMap_().guardias || '';
  if (a.ia) setState('cfg_ia', JSON.stringify(a.ia));
  if (a.calMap) setState('cfg_calendarios', JSON.stringify(a.calMap));
  if (a.titulos) {
    const antes = JSON.stringify(titulosCfg_());
    const t = {}; Object.keys(TITULOS_DEF).forEach(function (k) { if (a.titulos[k] !== undefined) t[k] = String(a.titulos[k]).slice(0, 40); });
    setState('cfg_titulos', JSON.stringify(t));
    // Si cambió el nombre o el calendario de las guardias, se rehacen con el nuevo nombre
    if (antes !== JSON.stringify(t) || (a.calMap && (a.calMap.guardias || '') !== calGuardAntes)) { try { syncGuardias(true); } catch (e) {} }
  }
  if (a.rutinas) {
    const limpias = a.rutinas.filter(function (r) { return r.nombre && Number(r.cada) > 0; }).map(function (r, i) {
      return { id: r.id || ('r' + Date.now().toString(36) + i), nombre: String(r.nombre).slice(0, 40), cada: Number(r.cada),
        cat: Number(r.cat) || 0, k: String(r.k || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(String) };
    });
    setState('cfg_rutinas', JSON.stringify(limpias));
  }
  if (a.pastillas && /^\d{2}:\d{2}$/.test(a.pastillas.hora)) setState('cfg_pastillas', JSON.stringify({ hora: a.pastillas.hora, texto: String(a.pastillas.texto || 'Medicamentos').slice(0, 80), activo: a.pastillas.activo !== false }));
  if (a.metas) configurarMetasSalud(a.metas);
  if (a.metaPasos) setState('meta_pasos', Number(a.metaPasos));
  if (a.credito) setState('cfg_credito', JSON.stringify({ credito: Number(a.credito.credito) || 0, desde: String(a.credito.desde || '').slice(0, 10), precioIn: Number(a.credito.precioIn) || 1, precioOut: Number(a.credito.precioOut) || 5 }));
  return { ok: true, texto: 'Ajustes guardados' };
}

/** Los medicamentos ya no van a Google Calendar: borra la serie diaria si existía. */
function quitarPastillasDeCalendario_() {
  const id = getState('pastillas_cal');
  if (!id) return;
  try {
    const cal = CalendarApp.getDefaultCalendar();
    const serie = cal.getEventSeriesById(id);
    if (serie) serie.deleteEventSeries();
  } catch (e) { /* ya no existe */ }
  setState('pastillas_cal', '');
}

/**
 * Consumo de Anthropic (estimado): suma los tokens anotados en la bitácora (T11) desde que cargaste
 * crédito y los multiplica por los precios configurables (USD por millón de tokens).
 * Anthropic no permite leer el saldo prepagado con la clave normal; por eso es una estimación.
 */
function consumoIA_() {
  const cfg = Object.assign({}, (typeof PERFIL !== 'undefined' && PERFIL.creditoIA) || {}, JSON.parse(getState('cfg_credito') || '{}'));
  const precioIn = Number(cfg.precioIn) || 1, precioOut = Number(cfg.precioOut) || 5;
  const desde = cfg.desde ? new Date(cfg.desde + 'T00:00:00') : new Date(0);
  let tin = 0, tout = 0, llamadas = 0, mes = 0, busq = 0;
  const ini = new Date(); ini.setDate(1); ini.setHours(0, 0, 0, 0);
  readTab(TABS.BIT).forEach(function (b) {
    const f = new Date(b.fecha); const i = Number(b.tokensIn) || 0, o = Number(b.tokensOut) || 0;
    const ws = b.accion === 'web_search' ? Number(b.detalle) || 0 : 0;   // búsquedas web: $0.01 c/u
    if (!i && !o && !ws) return;
    const usd = i / 1e6 * precioIn + o / 1e6 * precioOut + ws * 0.01;
    if (ws && f >= desde) busq += ws;
    if (f >= ini) mes += usd;
    if (f < desde) return;
    tin += i; tout += o; llamadas++;
  });
  const gastado = tin / 1e6 * precioIn + tout / 1e6 * precioOut + busq * 0.01;
  const credito = Number(cfg.credito) || 0;
  return { credito: credito, desde: cfg.desde || '', precioIn: precioIn, precioOut: precioOut, llamadas: llamadas,
    tokensIn: tin, tokensOut: tout, busquedas: busq, gastado: Math.round(gastado * 100) / 100, mes: Math.round(mes * 100) / 100,
    restante: credito ? Math.round((credito - gastado) * 100) / 100 : null };
}
