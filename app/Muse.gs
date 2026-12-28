/**
 * Muse.gs — Capa "Muse": memoria viva, diario de ánimo/energía, hábitos con rachas,
 * revisión semanal cruzada, clima, proyección de mes y notificaciones bancarias del celular.
 * Nada con montos sale de Dinero: la revisión y las ideas usan porcentajes.
 */

// ---------- Memoria viva ----------
function memoria_() {
  try { const m = JSON.parse(getState('memoria_v2') || 'null'); if (m) return m; } catch (e) {}
  const viejo = getState('memoria');                         // migra el texto antiguo
  const base = (typeof MEMORIA_INICIAL !== 'undefined' ? MEMORIA_INICIAL : []).map(function (t, i) { return { id: 'i' + i, texto: t, fecha: fmtDate_(new Date()), fuente: 'perfil' }; });
  if (viejo) base.push({ id: 'm0', texto: String(viejo).slice(0, 300), fecha: fmtDate_(new Date()), fuente: 'antes' });
  if (base.length) setState('memoria_v2', JSON.stringify(base));
  return base;
}
function memoriaTexto_() { return memoria_().map(function (m) { return '- ' + m.texto; }).join('\n'); }

/** Guarda un dato sobre el usuario (preferencia, rutina, restricción). Evita duplicados exactos. */
function recordar(texto, fuente) {
  texto = String(texto || '').trim().slice(0, 240);
  if (!texto) return { ok: false, texto: 'Nada que recordar' };
  const m = memoria_();
  if (m.some(function (x) { return x.texto.toLowerCase() === texto.toLowerCase(); })) return { ok: true, texto: 'Ya lo sabía' };
  m.push({ id: Utilities.getUuid().slice(0, 8), texto: texto, fecha: fmtDate_(new Date()), fuente: fuente || 'chat' });
  setState('memoria_v2', JSON.stringify(m.slice(-80)));
  return { ok: true, texto: 'Lo recordaré: ' + texto };
}
function olvidar(id) {
  setState('memoria_v2', JSON.stringify(memoria_().filter(function (x) { return x.id !== id; })));
  return { ok: true, texto: 'Olvidado' };
}
function memoria() { return memoria_().slice().reverse(); }

// ---------- Diario ----------
function diario_() { try { return JSON.parse(getState('diario') || '[]'); } catch (e) { return []; } }

/** p: { animo 1-5, energia 1-5, nota } — una entrada por día (la última del día gana). */
function registrarDiario(p) {
  const hoy = fmtDate_(new Date());
  const d = diario_().filter(function (x) { return x.fecha !== hoy; });
  d.push({ fecha: hoy, animo: Math.max(1, Math.min(5, Number(p.animo) || 3)), energia: Math.max(1, Math.min(5, Number(p.energia) || 3)),
    nota: String(p.nota || '').slice(0, 280), guardia: estadoGuardia(new Date()) || '' });
  setState('diario', JSON.stringify(d.slice(-180))); invalidarInicio_();
  return { ok: true, texto: 'Día registrado. ¡Gracias!' };
}
function diarioHoy_() { const h = fmtDate_(new Date()); return diario_().find(function (x) { return x.fecha === h; }) || null; }

// ---------- Hábitos con rachas ----------
function habitos() {
  const t8 = readTab(TABS.SAL);
  const dias = []; for (let i = 29; i >= 0; i--) { const f = new Date(); f.setDate(f.getDate() - i); dias.push(fmtDate_(f)); }
  const porTipo = function (tipo, cond) {
    const s = {};
    t8.forEach(function (r) { if (Number(r.tipo) === tipo && (!cond || cond(r))) s[fmtDate_(r.fecha)] = true; });
    return s;
  };
  let metaPasos = 7000; try { metaPasos = Number(metasSalud_().pasos) || metaPasos; } catch (e) {}
  const dia = {}; diario_().forEach(function (x) { dia[x.fecha] = true; });
  const defs = [
    { id: 'pastillas', nombre: 'Pastillas', set: porTipo(5) },
    { id: 'ejercicio', nombre: 'Ejercicio', set: porTipo(7) },
    { id: 'pasos', nombre: 'Pasos ≥ ' + metaPasos.toLocaleString('es-MX'), set: porTipo(6, function (r) { return Number(r.v1) >= metaPasos; }) },
    { id: 'agua', nombre: 'Agua', set: porTipo(3) },
    { id: 'diario', nombre: 'Diario', set: dia }
  ];
  return defs.map(function (h) {
    const marcas = dias.map(function (d) { return !!h.set[d]; });
    let racha = 0; for (let i = marcas.length - 1; i >= 0; i--) { if (marcas[i]) racha++; else if (i === marcas.length - 1) continue; else break; }
    let sinHacer = 0; for (let j = marcas.length - 1; j >= 0 && !marcas[j]; j--) sinHacer++;
    return { id: h.id, nombre: h.nombre, racha: racha, mes: marcas.filter(Boolean).length, dias: marcas, alerta: sinHacer >= 3 && sinHacer < 30 ? 'Llevas ' + sinHacer + ' días sin ' + h.nombre.toLowerCase().split(' ')[0] : '' };
  });
}

// ---------- Clima (Open-Meteo, sin clave) ----------
function clima_() {
  const c = CacheService.getScriptCache(); const k = 'clima_v1';
  const g = c.get(k); if (g) return JSON.parse(g);
  try {
    const lat = (PERFIL.lat || 19.43), lon = (PERFIL.lon || -99.13);
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&current=temperature_2m,weather_code&timezone=America%2FMexico_City&forecast_days=3';
    const j = JSON.parse(UrlFetchApp.fetch(u, { muteHttpExceptions: true }).getContentText());
    const desc = function (w) { return w === 0 ? 'Despejado' : w <= 3 ? 'Parcialmente nublado' : w <= 48 ? 'Niebla' : w <= 67 ? 'Lluvia' : w <= 77 ? 'Nieve' : w <= 82 ? 'Chubascos' : 'Tormenta'; };
    const out = { ahora: Math.round(j.current.temperature_2m), cielo: desc(j.current.weather_code),
      dias: j.daily.time.map(function (t, i) { return { fecha: t, max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]), lluvia: j.daily.precipitation_probability_max[i], cielo: desc(j.daily.weather_code[i]) }; }) };
    c.put(k, JSON.stringify(out), 3600);
    return out;
  } catch (e) { return null; }
}

// ---------- Proyección del mes (solo dentro de Dinero) ----------
function proyeccionMes_() {
  const r = resumen(); const now = new Date();
  const diasMes = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); const d = now.getDate();
  const ritmo = r.gastoMes / Math.max(1, d);
  const pagosRest = (r.pagos || []).filter(function (p) { return p.dias >= 0 && new Date(p.fecha + 'T12:00:00').getMonth() === now.getMonth(); })
    .reduce(function (s, p) { return s + (Number(p.monto) || 0); }, 0);
  const gastoFin = r.gastoMes + ritmo * (diasMes - d);
  return { gastoFin: Math.round(gastoFin), pagosRestantes: Math.round(pagosRest), presupuesto: Math.round(r.presTotal),
    sobra: Math.round(r.presTotal - gastoFin), ritmoDiario: Math.round(ritmo), diasRestantes: diasMes - d,
    libreHoy: Math.max(0, Math.round((r.presTotal - (r.gastoMes - r.gastoHoy)) / (diasMes - d + 1))), gastoHoy: Math.round(r.gastoHoy),
    ingresoMes: Math.round(r.ingresoMes) };
}

// ---------- Contexto común para ideas y revisión (sin montos) ----------
function contextoMuse_() {
  const r = resumen();
  let agenda = []; try { agenda = agendaDias(new Date(), 7).map(function (e) { return e.ini.slice(0, 10) + ' ' + e.titulo; }).slice(0, 20); } catch (e) {}
  let sal = {}; try { const s = salud(); sal = { peso: s.peso, metas: s.metas, actividad: s.actividad }; } catch (e) {}
  return {
    hoy: r.hoy, guardias: proximasGuardias(7), clima: clima_(), diario7d: diario_().slice(-7), habitos: habitos().map(function (h) { return { nombre: h.nombre, racha: h.racha, mes30: h.mes, alerta: h.alerta }; }),
    memoria: memoria_().map(function (m) { return m.texto; }), agenda7d: agenda, salud: sal,
    presupuestoUsado: r.presTotal ? Math.round(r.gastoMes / r.presTotal * 100) + '%' : 's/d',
    metas: r.metas.map(function (m) { return m.desc; })
  };
}

/** Revisión semanal estilo Muse: cruza guardias, sueño, actividad, ánimo, hábitos y gasto (en %). */
function revisionSemanalIA() {
  const ctx = contextoMuse_();
  const res = anthropicAdapter_({
    model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high', tools: [],
    system: [{ type: 'text', text: systemBase_(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'Haz la revisión semanal. Cruza guardias, sueño, pasos, ánimo/energía del diario, hábitos y % de presupuesto. NO escribas cantidades de dinero (solo porcentajes). Responde SOLO JSON: {"titulo":"≤60","hallazgos":["≤140","≤140","≤140"],"accion":"una acción concreta para esta semana ≤140","animoPromedio":n,"energiaPromedio":n}' }],
    messages: [{ role: 'user', content: JSON.stringify(ctx) }]
  });
  logAgent('revision', res.usage.in, res.usage.out, '');
  let j = null; try { j = JSON.parse((res.text.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch (e) {}
  if (!j || !j.hallazgos) return { ok: false, texto: 'No pude armar la revisión' };
  j.fecha = fmtDate_(new Date());
  setState('revision', JSON.stringify(j)); invalidarInicio_();
  appendRow(TABS.IDE, { fecha: new Date(), tipo: 1, titulo: 'Revisión: ' + String(j.titulo || '').slice(0, 60), detalle: j.accion, accion: 'tarea', estado: 1, fuente: 'revision' });
  return { ok: true, texto: 'Revisión lista', revision: j };
}
function revision() { try { return JSON.parse(getState('revision') || 'null'); } catch (e) { return null; } }

/** Datos para la pestaña Muse/Inicio (sin montos). */
function muse() {
  return { memoria: memoria(), diarioHoy: diarioHoy_(), diario: diario_().slice(-30), habitos: habitos(), revision: revision(), clima: clima_() };
}

// ---------- Notificaciones bancarias leídas en el celular ----------
/** items: [{ app, titulo, texto, t }] — llega del APK (NotificationListener). Crea movimientos por confirmar. */
function notifBanco(items) {
  let n = 0;
  (items || []).forEach(function (it) {
    const txt = (String(it.titulo || '') + ' ' + String(it.texto || '')).replace(/\s+/g, ' ').slice(0, 600);
    const firma = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, txt + (it.t || ''))).slice(0, 8);
    if (readTab(TABS.MOV).some(function (x) { return String(x.nota).indexOf('[n:' + firma + ']') >= 0; })) return;
    const p = parseAlerta_(txt, String(it.app || ''));
    if (!p || !p.monto) return;
    appendRow(TABS.MOV, { fecha: it.t ? new Date(Number(it.t)) : new Date(), tipo: p.tipo || 2, cat: guessCat(p.comercio), cta: p.cta || 101,
      monto: p.monto, origen: 2, estado: 2, nota: (p.comercio || 'Notificación bancaria') + ' [n:' + firma + ']' });
    n++;
  });
  if (n) invalidarInicio_();
  return { ok: true, nuevos: n };
}

/** ¿Hoy está de guardia? Se usa para silenciar ideas y sugerencias. */
function enGuardia_() { const g = String(estadoGuardia(new Date()) || '').toLowerCase(); return g.indexOf('guardia') === 0; }


/** Memoria sin nada de dinero, para Gemini. */
function memoriaSinMontos_() {
  return memoria_().filter(function (m) { return !/\$|deuda|saldo|tarjeta|cr[eé]dito|pago|renta de \d/i.test(m.texto); })
    .map(function (m) { return '- ' + m.texto; }).join(String.fromCharCode(10));
}
