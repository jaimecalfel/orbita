/**
 * Data.gs — Lectura/escritura del Sheet codificado.
 */

function props_() { return PropertiesService.getScriptProperties(); }
function tz_() { return props_().getProperty('TZ') || 'America/Mexico_City'; }

/** Primera ejecución: crea la hoja de cálculo en tu Drive y guarda la configuración básica. */
function inicializarPropiedades_() {
  const P = props_();
  if (!P.getProperty('SHEET_ID')) {
    const ss = SpreadsheetApp.create(PERFIL.hoja || 'Datos'); // nombre neutro (Privado.gs)
    P.setProperty('SHEET_ID', ss.getId());
  }
  const def = { TZ: 'America/Mexico_City', AI_PROVIDER: 'anthropic', AI_MODEL: 'claude-haiku-5-5', AI_MODEL_DEEP: 'claude-sonnet-5-5', AI_EFFORT: 'high' };
  Object.keys(def).forEach(function (k) { if (!P.getProperty(k)) P.setProperty(k, def[k]); });
  try { asegurarEfectivo_(); } catch (e) {}
  const yo = Session.getEffectiveUser().getEmail();
  if (yo && !P.getProperty('OWNER_EMAIL')) P.setProperty('OWNER_EMAIL', yo);
  if (yo && !P.getProperty('EMAIL_DESTINO')) P.setProperty('EMAIL_DESTINO', yo);
}

/** Ejecuta UNA vez y pega tu clave de Anthropic entre las comillas; después borra la clave del código. */
function guardarClaveAnthropic() {
  const clave = '';   // ← pega aquí tu clave nueva, ejecuta, y vuelve a dejar las comillas vacías
  if (!clave) return 'Pega la clave entre las comillas y vuelve a ejecutar';
  props_().setProperty('ANTHROPIC_API_KEY', clave);
  return 'Clave guardada en Script Properties. Ahora borra la clave de este archivo.';
}

/** Ejecuta UNA vez cuando tengas el ID de cliente web de Google Cloud. */
function guardarClientId() {
  const id = '';      // ← pega aquí el ID de cliente web (termina en .apps.googleusercontent.com)
  if (!id) return 'Pega el ID entre las comillas y vuelve a ejecutar';
  props_().setProperty('GOOGLE_CLIENT_ID', id);
  return 'ID de cliente guardado';
}

let _ss = null;
const _tabs = {};   // cada pestaña se lee una sola vez por llamada
function ss_() {
  if (_ss) return _ss;
  const id = props_().getProperty('SHEET_ID');
  if (!id) throw new Error('Falta SHEET_ID en Script Properties.');
  _ss = SpreadsheetApp.openById(id);
  return _ss;
}

/** Crea las pestañas T1..T11 con encabezados c1..cn si no existen. */
function ensureSheets_() {
  const ss = ss_();
  Object.keys(COLS).forEach(function (tab) {
    let sh = ss.getSheetByName(tab);
    if (!sh) sh = ss.insertSheet(tab);
    if (sh.getLastRow() === 0) {
      const head = COLS[tab].map(function (_, i) { return 'c' + (i + 1); });
      sh.getRange(1, 1, 1, head.length).setValues([head]);
      sh.setFrozenRows(1);
    }
  });
  const def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
}

/** Lee una pestaña como arreglo de objetos con claves legibles (solo en memoria). */
function readTab(tab) {
  if (_tabs[tab]) return _tabs[tab].map(function (o) { return Object.assign({}, o); });
  const sh = ss_().getSheetByName(tab);
  if (!sh || sh.getLastRow() < 2) return [];
  const cols = COLS[tab];
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).getValues();
  const filas = vals.map(function (r, i) {
    const o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = r[j]; });
    return o;
  }).filter(function (o) { return o[cols[0]] !== '' && o[cols[0]] !== null; });
  _tabs[tab] = filas;
  return filas.map(function (o) { return Object.assign({}, o); });
}

function appendRow(tab, obj) {
  delete _tabs[tab]; invalidarInicio_();
  const sh = ss_().getSheetByName(tab);
  const cols = COLS[tab];
  if (cols[0] === 'id' && !obj.id) obj.id = nextId_(tab);
  sh.appendRow(cols.map(function (c) { return obj[c] === undefined ? '' : obj[c]; }));
  delete _tabs[tab];   // nextId_ la volvió a leer antes de agregar la fila
  return obj;
}

function updateRow(tab, id, patch) {
  delete _tabs[tab]; invalidarInicio_();
  const rows = readTab(tab);
  const row = rows.find(function (r) { return String(r.id) === String(id); });
  if (!row) throw new Error('No encontré ' + id + ' en ' + tab);
  const sh = ss_().getSheetByName(tab);
  const cols = COLS[tab];
  Object.keys(patch).forEach(function (k) {
    const j = cols.indexOf(k);
    if (j >= 0) sh.getRange(row._row, j + 1).setValue(patch[k]);
  });
  delete _tabs[tab];   // lo leído arriba ya no vale: el siguiente cálculo debe ver este cambio
  return Object.assign(row, patch);
}

function nextId_(tab) {
  const rows = readTab(tab);
  let max = 0;
  rows.forEach(function (r) { const n = Number(r.id); if (n > max) max = n; });
  return max + 1;
}

function getState(key) {
  const r = readTab(TABS.EST).find(function (x) { return x.clave === key; });
  return r ? r.valor : null;
}

function setState(key, value) {
  delete _tabs[TABS.EST];
  const sh = ss_().getSheetByName(TABS.EST);
  const r = readTab(TABS.EST).find(function (x) { return x.clave === key; });
  if (r) sh.getRange(r._row, 2).setValue(value);
  else sh.appendRow([key, value]);
  delete _tabs[TABS.EST];
  if (!/^(chispas|clima)/.test(key)) invalidarInicio_();   // lo que cambia el estado se ve al instante en Inicio
}

function logAgent(accion, tin, tout, detalle) {
  try {
    appendRow(TABS.BIT, { fecha: new Date(), accion: accion, tokensIn: tin || 0, tokensOut: tout || 0, detalle: String(detalle || '').slice(0, 400) });
  } catch (e) { /* la bitácora nunca debe romper la app */ }
}

function fmtDate_(d) { return Utilities.formatDate(new Date(d), tz_(), 'yyyy-MM-dd'); }

/** Caché de la pantalla de Inicio (2 min). Cualquier cambio en el Sheet la invalida. */
function invalidarInicio_() { try { const c = CacheService.getScriptCache(); c.remove('inicio_v1'); c.put('inicio_gen', Utilities.getUuid(), 21600); } catch (e) {} }
