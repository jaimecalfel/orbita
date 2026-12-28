/**
 * Finance.gs — Cálculos: resumen, presupuesto, próximos pagos, crédito disponible.
 */

function registrarMovimiento(p) {
  const monto = Math.abs(Number(p.monto));
  if (!monto) throw new Error('Monto inválido');
  const tipo = Number(p.tipo) || 2;
  const cat = Number(p.cat) || (tipo === 1 ? 20 : guessCat(p.nota));
  const cta = Number(p.cta) || 101;
  if (tipo === 4) return transferir(cta, Number(p.ctaDestino) || CTA_EFECTIVO, monto, p.nota, p.fecha);
  // Evita duplicados: si ya hay uno igual (monto y fecha ±3 días), avisa en vez de registrar
  if (!p.forzar) {
    const iguales = buscarParecidos_({ monto: monto, fecha: p.fecha, nota: p.nota });
    if (iguales.length) return { ok: false, duplicado: true, parecidos: iguales,
      texto: 'Parece que ya estaba: ' + iguales.map(function (m) { return m.fecha + ' · ' + m.nota + ' · $' + m.monto.toLocaleString('es-MX') + ' (' + m.cta + ')'; }).join('; ') + '. Si es otro cargo distinto, confírmalo y lo registro.' };
  }
  const mov = appendRow(TABS.MOV, {
    fecha: p.fecha ? new Date(p.fecha) : new Date(),
    tipo: tipo, cat: cat, cta: cta, monto: monto,
    origen: Number(p.origen) || 1, estado: 1, nota: p.nota || ''
  });
  // El efectivo no tiene banco que avise: su saldo se lleva aquí
  if (cta === CTA_EFECTIVO) ajustarSaldo_(CTA_EFECTIVO, tipo === 1 ? monto : -monto);
  return { ok: true, id: mov.id, texto: TIPO_MOV[tipo] + ' de $' + monto.toLocaleString('es-MX') + ' en ' + catName(cat) + (cta === CTA_EFECTIVO ? ' (efectivo)' : '') };
}

const CTA_EFECTIVO = 103;

function asegurarEfectivo_() {
  if (!readTab(TABS.CTA).some(function (c) { return Number(c.id) === CTA_EFECTIVO; })) {
    appendRow(TABS.CTA, { id: CTA_EFECTIVO, tipo: 1, saldo: 0, linea: '', tasa: '', corte: '', limite: '', minimo: '', u4: '' });
  }
}

function ajustarSaldo_(cta, delta) {
  asegurarEfectivo_();
  const c = readTab(TABS.CTA).find(function (x) { return Number(x.id) === Number(cta); });
  if (!c) return;
  // En tarjetas de crédito el "saldo" es deuda: un pago la reduce, un cargo la aumenta
  const credito = Number(c.tipo) !== 1;
  updateRow(TABS.CTA, c.id, { saldo: Math.round(((Number(c.saldo) || 0) + (credito ? -delta : delta)) * 100) / 100 });
}

/** Mueve dinero entre cuentas (ej. cuenta de débito → Efectivo) y actualiza los dos saldos. */
function transferir(origen, destino, monto, nota, fecha) {
  monto = Math.abs(Number(monto));
  if (!monto || Number(origen) === Number(destino)) throw new Error('Revisa el monto y las cuentas');
  asegurarEfectivo_();
  appendRow(TABS.MOV, { fecha: fecha ? new Date(fecha) : new Date(), tipo: 4, cat: 99, cta: Number(origen), monto: monto, origen: 1, estado: 1,
    nota: (nota || (Number(destino) === CTA_EFECTIVO ? 'Retiro a efectivo' : 'Transferencia')) + ' → ' + ctaName(destino) });
  ajustarSaldo_(origen, -monto);
  ajustarSaldo_(destino, monto);
  return { ok: true, texto: 'Transferencia de $' + monto.toLocaleString('es-MX') + ': ' + ctaName(origen) + ' → ' + ctaName(destino) };
}

function movimientosMes_(y, m) {
  return readTab(TABS.MOV).filter(function (r) {
    const d = new Date(r.fecha);
    return d.getFullYear() === y && d.getMonth() === m && Number(r.estado) === 1;
  });
}

function proximosPagos(dias) {
  dias = dias || 30;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const out = [];
  readTab(TABS.CTA).forEach(function (c) {
    if (!c.limite || Number(c.saldo) <= 0 || [2, 4].indexOf(Number(c.tipo)) < 0) return;
    const d = nextDay_(hoy, Number(c.limite));
    out.push({ fecha: fmtDate_(d), dias: Math.round((d - hoy) / 864e5), desc: 'Límite ' + ctaName(c.id), monto: Number(c.minimo) || 0, cta: c.id });
  });
  readTab(TABS.PAG).forEach(function (p) {
    const d = new Date(p.prox);
    const n = Math.round((d - hoy) / 864e5);
    if (n >= 0) out.push({ fecha: fmtDate_(d), dias: n, desc: p.desc || ctaName(p.cta), monto: Number(p.monto), cta: p.cta });
  });
  return out.filter(function (x) { return x.dias <= dias; }).sort(function (a, b) { return a.dias - b.dias; });
}

function nextDay_(from, day) {
  const d = new Date(from.getFullYear(), from.getMonth(), day);
  if (d < from) d.setMonth(d.getMonth() + 1);
  return d;
}

function resumen() {
  const now = new Date();
  const movs = movimientosMes_(now.getFullYear(), now.getMonth());
  const hoyStr = fmtDate_(now);
  let gastoMes = 0, ingresoMes = 0, gastoHoy = 0;
  const porCat = {}; const porDia = {};
  movs.forEach(function (r) {
    const m = Number(r.monto);
    if (Number(r.tipo) === 1) { ingresoMes += m; return; }
    if (Number(r.tipo) !== 2) return;
    gastoMes += m;
    porCat[r.cat] = (porCat[r.cat] || 0) + m;
    const d = new Date(r.fecha).getDate();
    porDia[d] = (porDia[d] || 0) + m;
    if (fmtDate_(r.fecha) === hoyStr) gastoHoy += m;
  });

  const ctas = readTab(TABS.CTA);
  let efectivo = 0, deuda = 0, disponible = 0;
  const cuentas = ctas.map(function (c) {
    const saldo = Number(c.saldo) || 0, linea = Number(c.linea) || 0;
    if (Number(c.tipo) === 1) efectivo += saldo;
    else { deuda += saldo; if (linea) disponible += Math.max(0, linea - saldo); }
    return { id: c.id, nombre: ctaName(c.id), tipo: TIPO_CTA[c.tipo], saldo: saldo, linea: linea, tasa: Number(c.tasa) || 0, corte: c.corte, limite: c.limite, minimo: Number(c.minimo) || 0, u4: c.u4 };
  });

  const pres = readTab(TABS.PRE).filter(function (p) { return Number(p.clase) === 1; }).map(function (p) {
    return { cat: p.cat, nombre: catName(p.cat), limite: Number(p.limite), gastado: porCat[p.cat] || 0 };
  });
  const apartados = readTab(TABS.PRE).filter(function (p) { return Number(p.clase) === 2; }).map(function (p) {
    return { cat: p.cat, nombre: catName(p.cat), mensual: Number(p.limite), acumulado: Number(p.acum) || 0 };
  });
  const presTotal = pres.reduce(function (s, p) { return s + p.limite; }, 0);

  const metas = readTab(TABS.MET).sort(function (a, b) { return a.prio - b.prio; }).map(function (m) {
    const c = ctas.find(function (x) { return String(x.id) === String(m.cta); });
    return { id: m.id, prio: m.prio, desc: m.desc, estado: ESTADO_MET[m.estado], cta: m.cta, saldo: c ? Number(c.saldo) : null, objetivo: Number(m.objetivo) || 0 };
  });

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const eventos = readTab(TABS.EVE).map(function (e) {
    const d = new Date(e.fecha);
    return { id: e.id, fecha: fmtDate_(d), dias: Math.round((d - hoy) / 864e5), tipo: TIPO_EVE[e.tipo], tipoId: Number(e.tipo), desc: e.desc, monto: Number(e.monto) || 0 };
  }).filter(function (e) { return e.dias >= 0; }).sort(function (a, b) { return a.dias - b.dias; }).slice(0, 12);

  const pend = readTab(TABS.PEN).filter(function (p) { return !p.hecho; }).map(function (p) { return { id: p.id, desc: p.desc }; });

  const ultimos = readTab(TABS.MOV).slice(-12).reverse().map(function (r) {
    return { id: r.id, fecha: fmtDate_(r.fecha), tipo: Number(r.tipo), cat: catName(r.cat), cta: ctaName(r.cta), monto: Number(r.monto), nota: r.nota, estado: Number(r.estado) };
  });

  // Score simple de salud financiera 0-100 (colchón de crédito + presupuesto)
  const usoPres = presTotal ? gastoMes / presTotal : 0;
  const diaFrac = now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const ritmo = diaFrac ? usoPres / diaFrac : 1;
  const colchon = Math.min(1, disponible / 150000);
  const score = Math.round(Math.max(0, Math.min(100, 55 * colchon + 45 * Math.max(0, 1.5 - ritmo) / 1.5 * 1)));

  return {
    hoy: hoyStr, gastoHoy: gastoHoy, gastoMes: gastoMes, ingresoMes: ingresoMes,
    presTotal: presTotal, restanteMes: Math.max(0, presTotal - gastoMes),
    efectivo: efectivo, deuda: deuda, disponible: disponible, score: score,
    porDia: porDia, cuentas: cuentas, presupuesto: pres, apartados: apartados,
    metas: metas, pagos: proximosPagos(30), eventos: eventos, pendientes: pend, movimientos: ultimos,
    guardia: getState('guardia_hoy') || ''
  };
}

/** Pantalla de Inicio: agenda del día, guardia, tareas, pagos, próximos y presupuesto resumido. */
function inicio(forzar) {
  const cache = CacheService.getScriptCache();
  if (!forzar) { const c = cache.get('inicio_v1'); if (c) return JSON.parse(c); }
  const gen = cache.get('inicio_gen');
  const out = inicioCalc_();
  // Si algo cambió mientras se calculaba (descartaste una tarjeta, completaste un pendiente…), no se guarda
  // esta versión vieja en caché: así lo resuelto no "regresa".
  try { if (cache.get('inicio_gen') === gen) cache.put('inicio_v1', JSON.stringify(out), 21600); } catch (e) {}
  return out;
}

function inicioCalc_() {
  try { limpiarCalendario_(); } catch (e) {}
  const r = resumen();
  const hoy = new Date(); const man = new Date(hoy); man.setDate(man.getDate() + 1);
  let agendaHoy = [], agendaMan = [], tareas = [], err = [];
  try { agendaHoy = agendaDias(hoy, 1); agendaMan = agendaDias(man, 1); } catch (e) { err.push('Calendar: ' + e.message); }
  try { tareas = listarTareas(); } catch (e) { err.push('Tasks: ' + e.message); tareas = r.pendientes.map(function (p) { return { id: 't9-' + p.id, titulo: p.desc, due: '' }; }); }
  // Fuera de Dinero no viajan montos: ideas financieras solo en Dinero
  const ideas = readTab(TABS.IDE).filter(function (i) { return Number(i.estado) === 1 && !esIdeaFinanciera_(i); }).slice(-3).reverse()
    .map(function (i) { return { id: i.id, tipo: TIPO_IDEA[i.tipo], tipoId: Number(i.tipo), titulo: i.titulo, detalle: i.detalle, accion: i.accion }; });
  const porConfirmar = readTab(TABS.MOV).filter(function (m) { return Number(m.estado) === 2; }).length;
  const gHoy = estadoGuardia(hoy), gMan = estadoGuardia(man), plan = planDia();
  let agente = { atencion: [], novedades: [], proximas: [] };
  try { agente = agenteInicio_({ agendaHoy: agendaHoy, agendaMan: agendaMan, tareas: tareas, guardiaHoy: gHoy, guardiaMan: gMan, eventos: r.eventos, planDia: plan }); } catch (e) {}
  return {
    agente: agente,
    hoy: r.hoy, guardia: { hoy: gHoy, manana: gMan, letra: '', proximas: proximasGuardias(14), dias: diasGuardia_(14), fuente: guardiasCal_().fuente || 'Familia' },
    agendaHoy: agendaHoy, agendaManana: agendaMan, tareas: tareas, ideas: ideas,
    // Solo qué y cuándo: sin montos, saldos ni deudas (eso se ve en Dinero tras huella / Windows Hello)
    pagos: r.pagos.map(function (p) { return { fecha: p.fecha, dias: p.dias, desc: nombrePago_(p.desc) }; }),
    eventos: r.eventos.map(function (e) { return { id: e.id, fecha: e.fecha, dias: e.dias, tipo: e.tipo, tipoId: e.tipoId, desc: e.desc }; }),
    porConfirmar: porConfirmar, bandeja: bandejaInicio_(), diarioHoy: diarioHoy_(), clima: clima_(), revision: revision(), enGuardia: enGuardia_(),
    pastillas: estadoPastillas(), rutinas: rutinas(), comida: ideasComida(), planDia: plan, gemini: geminiDisponible_(),
    sheetUrl: ss_().getUrl(), avisos: err
  };
}

/** Pantalla Dinero (estilo Mobills) para un mes 'YYYY-MM'. */
function esIdeaFinanciera_(i) { return String(i.fuente) === 'finanzas' || Number(i.tipo) === 4 || /\$\s?\d/.test(String(i.titulo) + ' ' + String(i.detalle)); }
/** "Límite Banco" → "Pago tarjeta Banco"; "Crédito nómina" → "Pago crédito nómina". */
function nombrePago_(d) { d = String(d || '').replace(/^Límite\s+/, ''); return /^pago/i.test(d) ? d : (/cr[eé]dito/i.test(d) ? 'Pago ' + d.charAt(0).toLowerCase() + d.slice(1) : 'Pago tarjeta ' + d); }

function dinero(ym) {
  const now = new Date();
  const y = ym ? Number(ym.slice(0, 4)) : now.getFullYear();
  const m = ym ? Number(ym.slice(5, 7)) - 1 : now.getMonth();
  const all = readTab(TABS.MOV);
  const r = resumen();
  let ingresos = 0, gastos = 0; const porCat = {};
  const movs = all.filter(function (x) { const d = new Date(x.fecha); return d.getFullYear() === y && d.getMonth() === m; });
  movs.forEach(function (x) {
    if (Number(x.estado) !== 1) return;
    const v = Number(x.monto);
    if (Number(x.tipo) === 1) ingresos += v;
    else if (Number(x.tipo) === 2) { gastos += v; porCat[x.cat] = (porCat[x.cat] || 0) + v; }
  });
  // Tendencia 6 meses
  const tendencia = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(y, m - k, 1); let inc = 0, out = 0;
    all.forEach(function (x) { const f = new Date(x.fecha); if (Number(x.estado) === 1 && f.getFullYear() === d.getFullYear() && f.getMonth() === d.getMonth()) { if (Number(x.tipo) === 1) inc += Number(x.monto); else if (Number(x.tipo) === 2) out += Number(x.monto); } });
    tendencia.push({ ym: Utilities.formatDate(d, tz_(), 'yyyy-MM'), ingresos: inc, gastos: out });
  }
  const pres = readTab(TABS.PRE).filter(function (p) { return Number(p.clase) === 1; }).map(function (p) { return { cat: p.cat, nombre: catName(p.cat), limite: Number(p.limite), gastado: porCat[p.cat] || 0 }; });
  const lista = movs.sort(function (a, b) { return new Date(b.fecha) - new Date(a.fecha); }).map(function (x) {
    return { id: x.id, fecha: fmtDate_(x.fecha), tipo: Number(x.tipo), catId: Number(x.cat), cat: catName(x.cat), cta: ctaName(x.cta), monto: Number(x.monto), nota: x.nota, estado: Number(x.estado), origen: Number(x.origen) };
  });
  return {
    ym: Utilities.formatDate(new Date(y, m, 1), tz_(), 'yyyy-MM'),
    saldoGeneral: r.efectivo, ingresos: ingresos, gastos: gastos, balance: ingresos - gastos,
    deuda: r.deuda, disponible: r.disponible,
    cuentas: r.cuentas.filter(function (c) { return c.tipo === 'Débito'; }),
    tarjetas: r.cuentas.filter(function (c) { return c.tipo !== 'Débito'; }),
    porCategoria: Object.keys(porCat).map(function (k) { return { cat: Number(k), nombre: catName(k), monto: porCat[k] }; }).sort(function (a, b) { return b.monto - a.monto; }),
    presupuesto: pres, apartados: r.apartados, metas: conLiquidacion_(r.metas, r.cuentas, all), tendencia: tendencia,
    porConfirmar: lista.filter(function (x) { return x.estado === 2; }).map(function (x) {
      const dup = buscarParecidos_({ monto: x.monto, fecha: x.fecha, nota: x.nota }, all, x.id).filter(function (m) { return m.estado === 1; })[0];
      if (dup) x.duplicadoDe = dup.fecha + ' · ' + dup.nota;
      return x;
    }),
    movimientos: lista.filter(function (x) { return x.estado === 1; }),
    suscripciones: detectarSuscripciones(), pagos: r.pagos, sheetUrl: ss_().getUrl(),
    comprasCorreo: bandejaCompras_(), proyeccion: proyeccionMes_(),
    ideasFinanzas: readTab(TABS.IDE).filter(function (i) { return Number(i.estado) === 1 && esIdeaFinanciera_(i); }).slice(-4).reverse()
      .map(function (i) { return { id: i.id, tipo: TIPO_IDEA[i.tipo], tipoId: Number(i.tipo), titulo: i.titulo, detalle: i.detalle, accion: i.accion }; })
  };
}

/**
 * Fecha estimada de liquidación por deuda (solo dentro de Dinero): con lo que has abonado en promedio
 * los últimos 3 meses (pagos de deuda a esa cuenta) y su tasa anual. Sin abonos o si no cubren el interés, lo dice.
 */
function conLiquidacion_(metas, cuentas, movs) {
  const now = new Date(), ini = new Date(now.getFullYear(), now.getMonth() - 3, 1), fin = new Date(now.getFullYear(), now.getMonth(), 1);
  return metas.map(function (m) {
    const c = cuentas.find(function (x) { return String(x.id) === String(m.cta); });
    if (!c || c.tipo === 'Débito' || !(c.saldo > 0)) return m;
    let pagado = 0; const nom = ctaName(m.cta);
    movs.forEach(function (x) { const f = new Date(x.fecha); if (Number(x.estado) !== 1 || f < ini || f >= fin) return; const t = Number(x.tipo);
      if ((t === 3 && String(x.cta) === String(m.cta)) || ((t === 3 || t === 4) && String(x.nota || '').indexOf('→ ' + nom) >= 0)) pagado += Number(x.monto) || 0; });
    const abono = pagado / 3, i = (Number(c.tasa) || 0) / 100 / 12, interes = c.saldo * i;
    const o = Object.assign({}, m, { abonoProm: Math.round(abono) });
    if (abono <= 0) { o.liquidaTxt = 'Sin abonos registrados en 3 meses'; return o; }
    if (abono <= interes) { o.liquidaTxt = 'Tu abono promedio no cubre el interés'; return o; }
    const meses = Math.ceil(i ? -Math.log(1 - i * c.saldo / abono) / Math.log(1 + i) : c.saldo / abono);
    const f = new Date(now.getFullYear(), now.getMonth() + meses, 1);
    o.liquidaMeses = meses; o.liquida = Utilities.formatDate(f, tz_(), 'yyyy-MM');
    // Con 20% más de abono, ¿cuántos meses antes?
    const a2 = abono * 1.2, m2 = Math.ceil(i ? -Math.log(1 - i * c.saldo / a2) / Math.log(1 + i) : c.saldo / a2);
    o.ahorraMeses = Math.max(0, meses - m2); o.abonoMas = Math.round(a2 - abono);
    return o;
  });
}

/** Cargos que se repiten con monto similar en ≥2 meses distintos → posible suscripción / duplicado. */
function detectarSuscripciones() {
  const grupos = {};
  readTab(TABS.MOV).forEach(function (x) {
    if (Number(x.tipo) !== 2) return;
    const k = String(x.nota || '').toLowerCase().replace(/[^a-záéíóúñ ]/g, '').trim().split(' ').slice(0, 2).join(' ');
    if (!k) return;
    (grupos[k] = grupos[k] || []).push(x);
  });
  const out = [];
  Object.keys(grupos).forEach(function (k) {
    const g = grupos[k];
    const meses = {}; g.forEach(function (x) { meses[fmtDate_(x.fecha).slice(0, 7)] = Number(x.monto); });
    const vals = Object.keys(meses).map(function (mm) { return meses[mm]; });
    if (vals.length < 2) return;
    const avg = vals.reduce(function (s, v) { return s + v; }, 0) / vals.length;
    if (vals.every(function (v) { return Math.abs(v - avg) / avg < 0.15; })) out.push({ nombre: g[0].nota, monto: Math.round(avg), meses: vals.length });
  });
  return out.sort(function (a, b) { return b.monto - a.monto; });
}

function confirmarMovimiento(id, patch) {
  updateRow(TABS.MOV, id, Object.assign({}, patch || {}, { estado: 1 }));
  invalidarInicio_();
  return { ok: true, texto: 'Movimiento confirmado ✓' };
}
function descartarMovimiento(id) {
  updateRow(TABS.MOV, id, { estado: 9 });
  invalidarInicio_();
  return { ok: true, texto: 'Movimiento descartado' };
}

function actualizarSaldo(cta, saldo) {
  updateRow(TABS.CTA, cta, { saldo: Number(saldo) });
  return { ok: true, texto: 'Saldo de ' + ctaName(cta) + ' actualizado a $' + Number(saldo).toLocaleString('es-MX') };
}

function editarMeta(p) {
  if (p.id) { updateRow(TABS.MET, p.id, p); return { ok: true, texto: 'Meta actualizada' }; }
  appendRow(TABS.MET, { prio: p.prio || 9, cta: p.cta || '', objetivo: p.objetivo || 0, estado: 1, desc: p.desc });
  return { ok: true, texto: 'Meta creada: ' + p.desc };
}

function agregarPendiente(desc) { appendRow(TABS.PEN, { fecha: new Date(), desc: desc, hecho: '' }); return { ok: true, texto: 'Pendiente agregado' }; }
function completarPendiente(id) { updateRow(TABS.PEN, id, { hecho: 1 }); return { ok: true, texto: 'Pendiente hecho' }; }
