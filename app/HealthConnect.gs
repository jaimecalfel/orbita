/**
 * HealthConnect.gs — Recibe datos de Health Connect (Samsung Health, baumanómetro, reloj, etc.)
 * enviados por la app Android "HC Webhook" (código abierto, Play Store).
 *
 * Health Connect solo vive en el teléfono: ninguna página web puede leerlo directo.
 * HC Webhook lo lee en el Fold y hace POST aquí cada N minutos.
 *
 * Seguridad: Apps Script no deja leer encabezados HTTP, así que la URL del webhook lleva
 * un parámetro secreto ?hc=... que se compara con la Script Property HC_SECRET.
 * Esa URL solo se pega dentro de HC Webhook en tu teléfono; nunca va a GitHub.
 *
 * Tipos en T8 (salud): 1 peso · 2 TA · 4 sueño(h) · 6 pasos · 7 ejercicio(min) · 8 FC reposo
 *                      9 kcal activas · 10 SpO2 · 11 FC promedio
 */

function esWebhookSalud_(e) { return !!(e && e.parameter && e.parameter.hc); }

function recibirHealthConnect_(e) {
  const secret = props_().getProperty('HC_SECRET');
  if (!secret || e.parameter.hc !== secret) return { ok: false, error: 'no autorizado' };
  return recibirPayloadSalud_(JSON.parse((e.postData && e.postData.contents) || '{}'));
}

/** Guarda un paquete de salud (mismo formato JSON de Health Connect: blood_pressure, steps, ...). */
function recibirPayloadSalud_(body) {
  const sh = ss_().getSheetByName(TABS.SAL);
  const existentes = {};
  const bpVistas = {};   // misma toma de presión desde Health Connect y Samsung Health → una sola
  const claveBP = function (f, s, d) { return Utilities.formatDate(new Date(f), 'UTC', 'yyyyMMddHHmm') + '|' + Math.round(s) + '|' + Math.round(d); };
  readTab(TABS.SAL).forEach(function (r) {
    if (r.hcid) existentes[r.hcid] = r._row;
    if (Number(r.tipo) === 2) bpVistas[claveBP(r.fecha, r.v1, r.v2)] = 1;
  });
  const nuevas = [];
  const cols = COLS[TABS.SAL];
  function put(hcid, fecha, tipo, v1, v2, nota) {
    if (!hcid || v1 === undefined || v1 === null || isNaN(Number(v1))) return;
    const fila = { id: '', fecha: new Date(fecha), tipo: tipo, v1: Math.round(Number(v1) * 100) / 100, v2: v2 === undefined ? '' : v2, nota: nota || 'Health Connect', hcid: hcid };
    if (existentes[hcid]) {           // edición en Health Connect → actualiza la fila
      sh.getRange(existentes[hcid], 1, 1, cols.length).setValues([cols.map(function (c) { return c === 'id' ? sh.getRange(existentes[hcid], 1).getValue() : fila[c]; })]);
    } else { nuevas.push(fila); existentes[hcid] = -1; }
  }
  const mid = function (x, alt) { return (x.metadata && x.metadata.id) || alt; };
  const fuente = function (x) { return (x.metadata && x.metadata.data_origin ? String(x.metadata.data_origin).split('.').slice(-1)[0] : 'Health Connect'); };

  (body.blood_pressure || []).forEach(function (x) {
    const id = mid(x, 'bp' + x.time), k = claveBP(x.time, x.systolic, x.diastolic);
    if (!existentes[id] && bpVistas[k]) return;
    bpVistas[k] = 1;
    put(id, x.time, 2, x.systolic, x.diastolic, fuente(x));
  });
  (body.weight || []).forEach(function (x) { put(mid(x, 'w' + x.time), x.time, 1, x.kilograms, '', fuente(x)); });
  (body.steps || []).forEach(function (x) { put(mid(x, 'st' + x.start_time), x.start_time, 6, x.count, '', fuente(x)); });
  (body.sleep || []).forEach(function (x) { put(mid(x, 'sl' + x.session_end_time), x.session_end_time, 4, (x.duration_seconds || 0) / 3600, '', fuente(x)); });
  (body.exercise || []).forEach(function (x) { put(mid(x, 'ex' + x.start_time), x.start_time, 7, (x.duration_seconds || 0) / 60, x.avg_heart_rate_bpm || '', String(x.type || 'Ejercicio').replace(/^EXERCISE_TYPE_/, '').toLowerCase()); });
  (body.resting_heart_rate || []).forEach(function (x) { put(mid(x, 'rhr' + x.time), x.time, 8, x.bpm, '', fuente(x)); });
  (body.active_calories || []).forEach(function (x) { put(mid(x, 'ac' + x.start_time), x.start_time, 9, x.calories, '', fuente(x)); });
  (body.oxygen_saturation || []).forEach(function (x) { put(mid(x, 'o2' + x.time), x.time, 10, x.avg !== undefined ? x.avg : x.percentage, '', fuente(x)); });
  (body.heart_rate || []).forEach(function (x) { put(mid(x, 'hr' + x.time) + (x.avg !== undefined ? '@' + x.time : ''), x.time, 11, x.avg !== undefined ? x.avg : x.bpm, '', fuente(x)); });

  // Borrados en Health Connect → se marcan con tipo 0 (no se muestran)
  (body.deleted || []).forEach(function (d) { if (existentes[d.id] > 0) sh.getRange(existentes[d.id], cols.indexOf('tipo') + 1).setValue(0); });

  if (nuevas.length) {
    let next = nextId_(TABS.SAL);
    const rows = nuevas.map(function (f) { f.id = next++; return cols.map(function (c) { return f[c]; }); });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, cols.length).setValues(rows);
  }
  // Alerta si llegó una TA fuera de rango
  nuevas.filter(function (f) { return f.tipo === 2; }).forEach(function (f) {
    const x = { systolic: f.v1, diastolic: f.v2 };
    const st = estadoTA_(Number(x.systolic), Number(x.diastolic));
    if (st.nivel >= 2) agregarIdea({ tipo: 3, titulo: 'TA ' + Math.round(x.systolic) + '/' + Math.round(x.diastolic) + ' (baumanómetro): ' + st.txt, detalle: 'Llegó desde Health Connect. Repite la toma en 5 min sentado; si sigue alta 3 días, consulta a tu médico.' });
  });
  setState('hc_ultima', new Date().toISOString());
  logAgent('health-connect', 0, 0, nuevas.length + ' registros nuevos');
  return { ok: true, nuevos: nuevas.length };
}

/** Resumen de actividad para la pantalla Salud. */
function actividad_() {
  const rows = readTab(TABS.SAL);
  const hoy = fmtDate_(new Date());
  const meta = Number(getState('meta_pasos')) || 8000;
  const porDia = {};
  const ini = new Date(); ini.setDate(ini.getDate() - 6);
  const desde = fmtDate_(ini);
  rows.forEach(function (r) {
    if (Number(r.tipo) !== 6) return;
    const d = fmtDate_(r.fecha); if (d < desde) return;
    porDia[d] = (porDia[d] || 0) + Number(r.v1);
  });
  const pasos7 = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const k = fmtDate_(d); pasos7.push({ fecha: k, v: Math.round(porDia[k] || 0) }); }
  const ejercicios = rows.filter(function (r) { return Number(r.tipo) === 7 && fmtDate_(r.fecha) >= desde; })
    .sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }).slice(0, 6)
    .map(function (r) { return { fecha: fmtDate_(r.fecha), hora: Utilities.formatDate(new Date(r.fecha), tz_(), 'HH:mm'), min: Math.round(Number(r.v1)), fc: r.v2 ? Number(r.v2) : null, tipo: r.nota }; });
  const ultimo = function (t) { const x = rows.filter(function (r) { return Number(r.tipo) === t; }).sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); }).pop(); return x ? Math.round(Number(x.v1)) : null; };
  const kcalHoy = rows.filter(function (r) { return Number(r.tipo) === 9 && fmtDate_(r.fecha) === hoy; }).reduce(function (s, r) { return s + Number(r.v1); }, 0);
  return {
    metaPasos: meta, pasosHoy: porDia[hoy] ? Math.round(porDia[hoy]) : 0, pasos7: pasos7, ejercicios: ejercicios,
    minSemana: ejercicios.reduce(function (s, e) { return s + e.min; }, 0),
    fcReposo: ultimo(8), spo2: ultimo(10), kcalActivas: Math.round(kcalHoy),
    ultimaSync: getState('hc_ultima') || ''
  };
}

/** Ejecuta UNA vez desde el editor: crea la llave del webhook y muestra la URL para pegar en HC Webhook. */
function configurarHealthConnect() {
  const s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  props_().setProperty('HC_SECRET', s);
  const url = ScriptApp.getService().getUrl();
  Logger.log('Pega esta URL en HC Webhook (no la compartas): ' + url + '?hc=' + s);
  return 'Listo: revisa el Registro de ejecución';
}
