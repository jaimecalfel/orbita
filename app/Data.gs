/**
 * Data.gs — Lectura/escritura del Sheet codificado.
 */

function props_() { return PropertiesService.getScriptProperties(); }
function tz_() { return props_().getProperty('TZ') || 'America/Mexico_City'; }

function ss_() {
  const id = props_().getProperty('SHEET_ID');
  if (!id) throw new Error('Falta SHEET_ID en Script Properties.');
  return SpreadsheetApp.openById(id);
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
  const sh = ss_().getSheetByName(tab);
  if (!sh || sh.getLastRow() < 2) return [];
  const cols = COLS[tab];
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).getValues();
  return vals.map(function (r, i) {
    const o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = r[j]; });
    return o;
  }).filter(function (o) { return o[cols[0]] !== '' && o[cols[0]] !== null; });
}

function appendRow(tab, obj) {
  const sh = ss_().getSheetByName(tab);
  const cols = COLS[tab];
  if (cols[0] === 'id' && !obj.id) obj.id = nextId_(tab);
  sh.appendRow(cols.map(function (c) { return obj[c] === undefined ? '' : obj[c]; }));
  return obj;
}

function updateRow(tab, id, patch) {
  const rows = readTab(tab);
  const row = rows.find(function (r) { return String(r.id) === String(id); });
  if (!row) throw new Error('No encontré ' + id + ' en ' + tab);
  const sh = ss_().getSheetByName(tab);
  const cols = COLS[tab];
  Object.keys(patch).forEach(function (k) {
    const j = cols.indexOf(k);
    if (j >= 0) sh.getRange(row._row, j + 1).setValue(patch[k]);
  });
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
  const sh = ss_().getSheetByName(TABS.EST);
  const r = readTab(TABS.EST).find(function (x) { return x.clave === key; });
  if (r) sh.getRange(r._row, 2).setValue(value);
  else sh.appendRow([key, value]);
}

function logAgent(accion, tin, tout, detalle) {
  try {
    appendRow(TABS.BIT, { fecha: new Date(), accion: accion, tokensIn: tin || 0, tokensOut: tout || 0, detalle: String(detalle || '').slice(0, 400) });
  } catch (e) { /* la bitácora nunca debe romper la app */ }
}

function fmtDate_(d) { return Utilities.formatDate(new Date(d), tz_(), 'yyyy-MM-dd'); }
