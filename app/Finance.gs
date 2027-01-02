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
    fecha: fechaMov_(p.fecha),
    tipo: tipo, cat: cat, cta: cta, monto: monto,
    origen: Number(p.origen) || 1, estado: 1, nota: p.nota || ''
  });
  reflejar_(mov, 1);
  return { ok: true, id: mov.id, texto: TIPO_MOV[tipo] + ' de $' + monto.toLocaleString('es-MX') + ' en ' + catName(cat) + (cta === CTA_EFECTIVO ? ' (efectivo)' : '') };
}

const CTA_EFECTIVO = 103;

/** 'YYYY-MM-DD' es un día local (new Date lo leería en UTC y lo guardaría un día antes). */
function fechaMov_(f) {
  if (!f) return new Date();
  return /^\d{4}-\d{2}-\d{2}$/.test(String(f)) ? fechaPago_(String(f)) : new Date(f);
}

/**
 * Lleva un ingreso o gasto confirmado al saldo de su cuenta (signo -1 lo deshace), para que el plan use el saldo de hoy.
 * Solo cuenta si es posterior al último saldo capturado ('saldo:<cta>'), que ya incluía lo anterior.
 * Los avisos de correo de una tarjeta de crédito no la mueven: pueden ser cargo o pago. Los del teléfono sí,
 * si son compra o devolución. Un aviso de transferencia o pago (tipos 3 y 4) sí baja el débito del que salió,
 * y un retiro además sube el efectivo. Si fue entre cuentas propias, llega a la otra: sube su saldo o baja su deuda.
 */
function reflejar_(m, signo) {
  const tipo = Number(m.tipo), cta = Number(m.cta), aviso = esAviso_(m);
  if (Number(m.estado) !== 1 || !cta || (tipo !== 1 && tipo !== 2 && !aviso)) return;
  if (aviso && esRetiro_(m)) {
    const desde = String(getState('saldo:' + CTA_EFECTIVO) || '').slice(1);
    if (!desde || new Date(m.fecha) >= new Date(desde)) ajustarSaldo_(CTA_EFECTIVO, signo * (Number(m.monto) || 0));
  }
  const dest = aviso && tipo === 4 ? ctaDestino_(m) : 0;
  if (dest) {
    const des = String(getState('saldo:' + dest) || '').slice(1);
    if (des && new Date(m.fecha) >= new Date(des)) ajustarSaldo_(dest, signo * (Number(m.monto) || 0));
  }
  if (cta !== CTA_EFECTIVO) {
    const c = readTab(TABS.CTA).find(function (x) { return Number(x.id) === cta; });
    const base = String(getState('saldo:' + cta) || '').slice(1);
    if (!c || !base) return;
    const mueve = Number(c.tipo) === 1 || (Number(m.origen) !== 2 && tipo <= 2);
    if (aviso ? (!mueve || new Date(m.fecha) < new Date(base)) : fmtDate_(m.fecha) < fmtDate_(base)) return;
  }
  ajustarSaldo_(cta, signo * (tipo === 1 ? 1 : -1) * (Number(m.monto) || 0));
}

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
  appendRow(TABS.MOV, { fecha: fechaMov_(fecha), tipo: 4, cat: 99, cta: Number(origen), monto: monto, origen: 1, estado: 1,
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
    const d = limiteVigente_(c, hoy);
    out.push({ fecha: fmtDate_(d), dias: Math.round((d - hoy) / 864e5), desc: 'Límite ' + ctaName(c.id), monto: Number(c.minimo) || 0, cta: c.id });
  });
  readTab(TABS.PAG).forEach(function (p) {
    const f = Number(p.frec) || 0;
    if (f < 0 || !p.prox) return;            // pago único ya hecho
    let d = fechaPago_(p.prox);
    for (let k = 0; f > 0 && d < hoy && k < 400; k++) d = sigFecha_(d, f);   // los recurrentes avanzan solos
    const n = Math.round((d - hoy) / 864e5);
    if (n >= 0) out.push({ fecha: fmtDate_(d), dias: n, desc: descPago_(p), monto: Number(p.monto), cta: p.cta });
  });
  return unirPrestamos_(out.filter(function (x) { return x.dias <= dias; }).sort(function (a, b) { return a.dias - b.dias; }));
}

/** "Préstamo Banco 1" → "Préstamo Banco" (solo préstamos y créditos numerados). */
function sinNumero_(d) { d = String(d || ''); return /pr[eé]stamo|cr[eé]dito/i.test(d) ? d.replace(/\s+#?\d{1,2}$/, '') : d; }
/** Préstamos numerados del mismo banco que se cobran el mismo día = un solo pago con el monto sumado. */
function unirPrestamos_(items) {
  const por = {}, out = [];
  items.forEach(function (x) {
    const base = sinNumero_(x.desc); if (base === String(x.desc)) { out.push(x); return; }
    const k = base + '|' + x.fecha, y = por[k];
    if (y) { y.monto = Math.round((Number(y.monto) + Number(x.monto)) * 100) / 100; if (y.clave) y.clave += ',' + x.clave; return; }
    x.desc = base; por[k] = x; out.push(x);
  });
  return out;
}

function nextDay_(from, day) {
  const d = new Date(from.getFullYear(), from.getMonth(), day);
  if (d < from) d.setMonth(d.getMonth() + 1);
  return d;
}

// ===================== Pagos: qué toca con cada quincena =====================
/** Fecha guardada en el Sheet (fecha o texto 'YYYY-MM-DD') como día local, sin hora. */
function fechaPago_(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10)));
  const d = new Date(v); d.setHours(0, 0, 0, 0); return d;
}
/** En el Sheet la descripción puede ser solo un código; el texto vive en Privado.gs (TXT_PAG, TXT_MET). */
function descPago_(p) { return (typeof TXT_PAG !== 'undefined' && TXT_PAG[p.desc]) || String(p.desc || ctaName(p.cta)); }
function descMeta_(m) { return (typeof TXT_MET !== 'undefined' && TXT_MET[m.desc]) || m.desc; }
/** Siguiente fecha: 28 a 31 = cada mes el mismo día; otro número = cada tantos días. */
function sigFecha_(d, frec) {
  if (frec >= 28 && frec <= 31) {
    const fin = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
    return new Date(d.getFullYear(), d.getMonth() + 1, Math.min(d.getDate(), fin));
  }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + frec);
}
/** Próxima fecha límite de una tarjeta, saltando la que ya marcaste como pagada. */
function limiteVigente_(c, hoy) {
  const d = nextDay_(hoy, Number(c.limite));
  return String(getState('pagado:' + c.id) || '') >= 'd' + fmtDate_(d) ? sigFecha_(d, 30) : d;
}

/**
 * Plan de pagos por quincena (solo dentro de Dinero). Usa T2 (tarjetas), T3 (pagos) y T4:
 * clase 3 = ingreso fijo (limite = monto, acum = día del mes); clase 4 = ingreso único (acum = fecha).
 * Un pago que vence el mismo día de la quincena se aparta desde la anterior, porque el depósito puede caer tarde.
 */
function planPagos() {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const pre = readTab(TABS.PRE), ctas = readTab(TABS.CTA);
  const fijos = pre.filter(function (p) { return Number(p.clase) === 3 && Number(p.limite) > 0 && Number(p.acum) > 0; });
  const fin = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 75);
  const cobros = [];
  for (let k = 0; k <= 3; k++) fijos.forEach(function (p) {
    const ult = new Date(hoy.getFullYear(), hoy.getMonth() + k + 1, 0).getDate();
    const d = new Date(hoy.getFullYear(), hoy.getMonth() + k, Math.min(Number(p.acum), ult));
    if (d > hoy) cobros.push({ d: d, monto: Number(p.limite) });
  });
  cobros.sort(function (a, b) { return a.d - b.d; });
  const cortes = cobros.slice(0, 4);

  const items = [];
  const poner = function (d, o) { o.fecha = fmtDate_(d); o.dias = Math.round((d - hoy) / 864e5); o._d = d; items.push(o); };
  ctas.forEach(function (c) {
    if (!c.limite || Number(c.saldo) <= 0 || [2, 4].indexOf(Number(c.tipo)) < 0) return;
    for (let d = limiteVigente_(c, hoy), k = 0; d <= fin && k < 4; d = sigFecha_(d, 30), k++)
      poner(d, { clave: 'c' + c.id, desc: ctaName(c.id), monto: Number(c.minimo) || 0, u4: String(c.u4 || c.id), deuda: true });
  });
  readTab(TABS.PAG).forEach(function (p) {
    const f = Number(p.frec) || 0; if (f < 0 || !p.prox) return;
    const c = ctas.find(function (x) { return p.cta && String(x.id) === String(p.cta); });
    const auto = !!c && Number(c.tipo) === 3;        // la nómina se descuenta sola
    let d = fechaPago_(p.prox);
    if (auto) for (let k = 0; f > 0 && d < hoy && k < 400; k++) d = sigFecha_(d, f);
    if (Math.round((hoy - d) / 864e5) > 60) return;  // muy viejo: ya no estorba
    for (let k = 0; d <= fin && k < 8; k++) {
      poner(d, { clave: 'p' + p.id, desc: descPago_(p).replace(/^Pago de /i, '').replace(/^./, function (x) { return x.toUpperCase(); }), monto: Number(p.monto) || 0, auto: auto, de: (auto && CTAS[c.nombre]) || '', u4: c ? String(c.u4 || c.id) : '', deuda: !!c });
      if (!(f > 0)) break;
      d = sigFecha_(d, f);
    }
  });
  items.sort(function (a, b) { return a._d - b._d; });
  // Mínimo y meses sin intereses de la misma tarjeta se pagan en una sola transferencia
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i]; if (!x.deuda || x.auto || x.clave[0] !== 'p') continue;
    const y = items.find(function (z) { return z !== x && z.clave[0] === 'c' && z.u4 === x.u4 && z.fecha === x.fecha; });
    if (y) { y.partes = (y.partes || [{ desc: 'mínimo', monto: y.monto }]).concat({ desc: 'meses sin intereses', monto: x.monto }); y.monto = Math.round((y.monto + x.monto) * 100) / 100; y.clave += ',' + x.clave; items.splice(i, 1); }
  }
  // Los préstamos que se cobran solos y solo cambian de número se ven como uno
  const autos = unirPrestamos_(items.filter(function (x) { return x.auto; }));
  for (let i = items.length - 1; i >= 0; i--) if (items[i].auto && autos.indexOf(items[i]) < 0) items.splice(i, 1);
  // Solo la primera fecha de cada pago se puede marcar como pagada
  const vistos = {};
  items.forEach(function (x) { const k = x.clave.split(',')[0]; x.puede = !x.auto && !vistos[k]; vistos[k] = 1; });

  const unicos = pre.filter(function (p) { return Number(p.clase) === 4 && p.acum; }).map(function (p) { return { d: fechaPago_(p.acum), monto: Number(p.limite) || 0 }; });
  const vidaDia = pre.filter(function (p) { return Number(p.clase) === 1; }).reduce(function (s, p) { return s + (Number(p.limite) || 0); }, 0) / 30;
  const efectivo = ctas.filter(function (c) { return Number(c.tipo) === 1; }).reduce(function (s, c) { return s + (Number(c.saldo) || 0); }, 0);
  let saldo = efectivo;
  const bloques = [];
  for (let i = 0; i <= cortes.length - (cortes.length ? 1 : 0); i++) {
    const ini = i ? cortes[i - 1].d : hoy, sig = cortes[i] ? cortes[i].d : fin;
    const lista = items.filter(function (x) { return (i ? x._d > ini : true) && x._d <= sig; });
    const extra = unicos.filter(function (u) { return (i ? u.d > ini : u.d >= ini) && u.d <= sig; }).reduce(function (s, u) { return s + u.monto; }, 0);
    const total = lista.reduce(function (s, x) { return s + x.monto; }, 0);
    const vida = Math.round(vidaDia * Math.round((sig - ini) / 864e5));
    const ingreso = i ? cortes[i - 1].monto : 0;
    saldo += ingreso + extra - total - vida;
    // Las tarjetas se pagan al día siguiente de la quincena (el depósito cae por la tarde); lo demás, en su fecha
    const dia = i ? new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 1) : hoy;
    lista.forEach(function (x) { x.paga = fmtDate_(x.deuda && !x.auto && dia < x._d ? dia : (x._d < hoy ? hoy : x._d)); });
    lista.sort(function (a, b) { return a.paga < b.paga ? -1 : a.paga > b.paga ? 1 : a._d - b._d; });
    bloques.push({ desde: fmtDate_(ini), hasta: fmtDate_(sig), actual: !i, ingreso: ingreso, extra: extra, total: total, vida: vida, queda: Math.round(saldo),
      pagos: lista.map(function (x) { const o = Object.assign({}, x); delete o._d; return o; }) });
  }
  return { efectivo: efectivo, bloques: bloques };
}

/** Si el plan falla, Dinero abre igual. */
function planSeguro_() { try { return planPagos(); } catch (e) { return null; } }

/**
 * Marca un pago como hecho: lo registra en movimientos, baja la deuda y pasa a la siguiente fecha.
 * p = { clave: 'c201' (tarjeta) | 'p2' (pago programado), fecha: 'YYYY-MM-DD' que se paga, monto, cta: de dónde salió }
 */
function marcarPagado(p) {
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    p = Object.assign({}, p, { yaMovido: avisoDePago_(p) });
    const claves = String(p.clave || '').split(',');
    if (claves.length === 1) return marcarUno_(p);
    // Transferencia conjunta: primero los meses sin intereses; el resto va a la tarjeta
    let resta = Math.abs(Number(p.monto)) || 0, r = null;
    claves.slice(1).forEach(function (k) {
      const f = readTab(TABS.PAG).find(function (x) { return 'p' + x.id === k; }); if (!f || resta <= 0) return;
      const m = Math.min(resta, Number(f.monto) || 0); r = marcarUno_({ clave: k, fecha: p.fecha, monto: m, cta: p.cta, yaMovido: p.yaMovido }); resta = Math.round((resta - m) * 100) / 100;
    });
    if (resta > 0) r = marcarUno_({ clave: claves[0], fecha: p.fecha, monto: resta, cta: p.cta, yaMovido: p.yaMovido });
    if (!r) throw new Error('Revisa el pago y el monto');
    return r;
  } finally { lock.releaseLock(); }
}
/** ¿Este pago ya se confirmó desde el aviso del banco? Entonces los saldos ya se movieron: solo se marca. */
function avisoDePago_(p) {
  const k = String(p.clave || '').split(',')[0].match(/^([cp])(\d+)$/); if (!k) return false;
  const f = k[1] === 'p' ? readTab(TABS.PAG).find(function (x) { return String(x.id) === k[2]; }) : null;
  const deuda = filaCta_(k[1] === 'c' ? k[2] : f && f.cta); if (!deuda) return false;
  return readTab(TABS.MOV).some(function (m) {
    const d = esAviso_(m) && Number(m.estado) === 1 && filaCta_(ctaDestino_(m));
    return !!d && (d.id === deuda.id || (d.u4 && String(d.u4) === String(deuda.u4))) && Math.abs(Number(m.monto) - Math.abs(Number(p.monto))) < 0.01 &&
      Math.abs(new Date(m.fecha) - Date.now()) <= 10 * 864e5;
  });
}
function marcarUno_(p) {
  const m = String(p.clave || '').match(/^([cp])(\d+)$/), monto = Math.abs(Number(p.monto));
  if (!m || !monto || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.fecha))) throw new Error('Revisa el pago y el monto');
  const origen = Number(p.cta) || 101; let deuda = null, desc;
  if (m[1] === 'c') {
    deuda = readTab(TABS.CTA).find(function (c) { return String(c.id) === m[2]; });
    if (!deuda) throw new Error('No encontré esa cuenta');
    if (String(getState('pagado:' + m[2]) || '') >= 'd' + p.fecha) return { ok: true, texto: 'Ese pago ya estaba marcado' };
    desc = 'Pago ' + ctaName(deuda.id);
  } else {
    const f = readTab(TABS.PAG).find(function (x) { return String(x.id) === m[2]; });
    if (!f) throw new Error('No encontré ese pago');
    if (Number(f.frec) < 0 || fmtDate_(fechaPago_(f.prox)) !== p.fecha) return { ok: true, texto: 'Ese pago ya estaba marcado' };
    desc = descPago_(f);
    if (f.cta) deuda = readTab(TABS.CTA).find(function (c) { return String(c.id) === String(f.cta); }) || null;
    const frec = Number(f.frec) || 0;
    updateRow(TABS.PAG, f.id, frec > 0 ? { prox: fmtDate_(sigFecha_(fechaPago_(f.prox), frec)) } : { frec: -1 });
  }
  if (m[1] === 'c') setState('pagado:' + m[2], 'd' + p.fecha);   // la 'd' evita que Sheets lo convierta en fecha
  if (deuda && p.yaMovido) { invalidarInicio_(); return { ok: true, texto: 'Pago marcado; el banco ya lo había avisado' }; }
  const r = registrarMovimiento({ tipo: deuda ? 3 : 2, monto: monto, cta: deuda ? deuda.id : origen, nota: desc, forzar: !!deuda, cat: deuda ? 99 : (/renta/i.test(desc) ? 15 : 0) });
  if (deuda) {   // del pago, primero se cubren los intereses del mes; lo demás baja la deuda
    const interes = Number(deuda.saldo) * (Number(deuda.tasa) || 0) / 1200 * 1.16;
    ajustarSaldo_(deuda.id, Math.min(Number(deuda.saldo) || 0, Math.max(0, monto - interes)));
  }
  if (deuda) ajustarSaldo_(origen, -monto);   // un gasto (renta, depósito) ya lo descontó registrarMovimiento
  invalidarInicio_();
  return { ok: true, texto: r.duplicado ? 'Pago marcado; el movimiento ya estaba registrado' : 'Pago registrado ✓' };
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
    return { id: m.id, prio: m.prio, desc: descMeta_(m), estado: ESTADO_MET[m.estado], cta: m.cta, saldo: c ? Number(c.saldo) : null, objetivo: Number(m.objetivo) || 0 };
  });

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const eventos = readTab(TABS.EVE).map(function (e) {
    const d = new Date(e.fecha);
    return { id: e.id, fecha: fmtDate_(d), dias: Math.round((d - hoy) / 864e5), tipo: TIPO_EVE[e.tipo], tipoId: Number(e.tipo), desc: e.desc, monto: Number(e.monto) || 0 };
  }).filter(function (e) { return e.dias >= 0; }).sort(function (a, b) { return a.dias - b.dias; }).slice(0, 12);

  const pend = readTab(TABS.PEN).filter(function (p) { return !p.hecho; }).map(function (p) { return { id: p.id, desc: p.desc }; });

  const ultimos = readTab(TABS.MOV).slice(-12).reverse().map(function (r) {
    return { id: r.id, fecha: fmtDate_(r.fecha), tipo: Number(r.tipo), cat: catName(r.cat), cta: ctaName(r.cta), monto: Number(r.monto), nota: notaLimpia_(r.nota), estado: Number(r.estado) };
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
  if (!forzar) { const c = cache.get('inicio_v2'); if (c) return JSON.parse(c); }
  const gen = cache.get('inicio_gen');
  const out = inicioCalc_();
  // Si algo cambió mientras se calculaba (descartaste una tarjeta, completaste un pendiente…), no se guarda
  // esta versión vieja en caché: así lo resuelto no "regresa".
  try { if (cache.get('inicio_gen') === gen) cache.put('inicio_v2', JSON.stringify(out), 21600); } catch (e) {}
  return out;
}

function inicioCalc_() {
  try { limpiarCalendario_(); } catch (e) {}
  const r = resumen();
  const hoy = new Date(); const man = new Date(hoy); man.setDate(man.getDate() + 1);
  let agendaHoy = [], agendaMan = [], tareas = [], err = [];
  try { agendaHoy = agendaDias(hoy, 1); agendaMan = agendaDias(man, 1); } catch (e) { err.push('Calendar: ' + e.message); }
  try { quitarRetos_(); } catch (e) {}
  try { tareas = listarTareas(); } catch (e) { err.push('Tasks: ' + e.message); tareas = r.pendientes.map(function (p) { return { id: 't9-' + p.id, titulo: p.desc, due: '' }; }); }
  // Fuera de Dinero no viajan montos: ideas financieras solo en Dinero
  const ideas = readTab(TABS.IDE).filter(function (i) { return Number(i.estado) === 1 && String(i.fuente) !== 'chispa' && !esIdeaFinanciera_(i); }).slice(-3).reverse()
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
function nombrePago_(d) { d = String(d || '').replace(/^Límite\s+/, ''); return /^pago/i.test(d) ? d : (/cr[eé]dito|pr[eé]stamo/i.test(d) ? 'Pago ' + d.charAt(0).toLowerCase() + d.slice(1) : 'Pago tarjeta ' + d); }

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
  const aFront = function (x) {
    return { id: x.id, fecha: fmtDate_(x.fecha), tipo: Number(x.tipo), catId: Number(x.cat), cat: catName(x.cat), cta: ctaName(x.cta), ctaId: Number(x.cta) || 0, u4: u4DeNota_(x.nota), destino: ctaDestino_(x), monto: Number(x.monto), nota: notaLimpia_(x.nota), estado: Number(x.estado), origen: Number(x.origen) };
  };
  const reciente = function (a, b) { return new Date(b.fecha) - new Date(a.fecha); };
  const lista = movs.sort(reciente).map(aFront);
  return {
    ym: Utilities.formatDate(new Date(y, m, 1), tz_(), 'yyyy-MM'),
    saldoGeneral: r.efectivo, ingresos: ingresos, gastos: gastos, balance: ingresos - gastos,
    deuda: r.deuda, disponible: r.disponible,
    cuentas: r.cuentas.filter(function (c) { return c.tipo === 'Débito'; }),
    tarjetas: r.cuentas.filter(function (c) { return c.tipo !== 'Débito'; }),
    porCategoria: Object.keys(porCat).map(function (k) { return { cat: Number(k), nombre: catName(k), monto: porCat[k] }; }).sort(function (a, b) { return b.monto - a.monto; }),
    presupuesto: pres, apartados: r.apartados, metas: conLiquidacion_(r.metas, r.cuentas, all), tendencia: tendencia,
    // De cualquier mes: lo que falta por confirmar no se esconde al cambiar de mes
    porConfirmar: all.filter(function (x) { return Number(x.estado) === 2; }).sort(reciente).map(aFront).map(function (x) {
      const dup = buscarParecidos_({ monto: x.monto, fecha: x.fecha, nota: x.nota }, all, x.id).filter(function (m) { return m.estado === 1 || Number(m.id) < Number(x.id); })[0];
      if (dup) x.duplicadoDe = dup.fecha + ' · ' + dup.nota;
      return x;
    }),
    movimientos: lista.filter(function (x) { return x.estado === 1; }),
    suscripciones: detectarSuscripciones(), pagos: r.pagos, sheetUrl: ss_().getUrl(),
    comprasCorreo: bandejaCompras_(), proyeccion: proyeccionMes_(), plan: planSeguro_(),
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
    const k = notaLimpia_(x.nota).toLowerCase().replace(/[^a-záéíóúñ ]/g, '').trim().split(' ').slice(0, 2).join(' ');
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
    if (vals.every(function (v) { return Math.abs(v - avg) / avg < 0.15; })) out.push({ nombre: notaLimpia_(g[0].nota), monto: Math.round(avg), meses: vals.length });
  });
  return out.sort(function (a, b) { return b.monto - a.monto; });
}

function confirmarMovimiento(id, patch) {
  const antes = readTab(TABS.MOV).find(function (m) { return String(m.id) === String(id); });
  patch = Object.assign({}, patch || {});
  if (antes && patch.destino !== undefined) {       // 0 = a otra persona (gasto); si no, a esa cuenta tuya
    const d = Number(patch.destino) || 0, tags = etiquetas_(antes.nota).replace(/\s*\[d:\d+\]/, '');
    if (d && d === Number(patch.cta || antes.cta)) return { ok: false, texto: 'Elige dos cuentas distintas' };
    patch.tipo = d ? 4 : 2; patch.cat = d ? 99 : (Number(patch.cat) || 99);
    patch.nota = (d ? textoDestino_(d) : (ctaDestino_(antes) ? 'Transferencia' : notaLimpia_(antes.nota))) + ' ' + tags.trim() + (d ? ' [d:' + d + ']' : '');
    delete patch.destino;
  } else if (antes && patch.nota !== undefined) patch.nota = notaLimpia_(patch.nota) + ' ' + etiquetas_(antes.nota);   // las etiquetas evitan repetidos
  if (antes && !Number(patch.cta || antes.cta)) return { ok: false, faltaCuenta: true, texto: 'Elige con qué tarjeta o cuenta fue' };
  const u4 = antes && u4DeNota_(antes.nota);
  if (u4 && Number(patch.cta) && ctaPorU4_(u4) !== Number(patch.cta) && !readTab(TABS.CTA).some(function (c) { return String(c.u4).padStart(4, '0') === u4; })) setState('u4:' + u4, Number(patch.cta));   // aprende la tarjeta
  if (antes && Number(antes.estado) !== 1 && yaRegistrado_(Object.assign({}, antes, patch || {}))) {
    updateRow(TABS.MOV, id, { estado: 9 });
    invalidarInicio_();
    return { ok: true, texto: 'Ya lo habías registrado: no se cuenta dos veces' };
  }
  if (antes) reflejar_(antes, -1);          // si ya estaba confirmado y se corrige, primero se deshace
  const m = updateRow(TABS.MOV, id, Object.assign({}, patch || {}, { estado: 1 }));
  reflejar_(m, 1);
  // Si la entrada en la otra cuenta quedó aparte (no se sabía de qué cuenta salió), es este mismo dinero
  const d = ctaDestino_(m), otra = d && readTab(TABS.MOV).find(function (x) {
    return String(x.id) !== String(id) && esAviso_(x) && Number(x.estado) === 2 && Number(x.cta) === d && esEntrada_(x) &&
      Math.abs(Number(x.monto) - Number(m.monto)) < 0.01 && Math.abs(new Date(x.fecha) - new Date(m.fecha)) <= plazoCruce_(d);
  });
  if (otra) updateRow(TABS.MOV, otra.id, { estado: 9 });
  invalidarInicio_();
  return { ok: true, texto: 'Movimiento confirmado ✓' };
}
/** ¿Este aviso del banco ya se registró a mano o al marcar un pago? Mismo monto (solo o sumando las partes del día), ±3 días. */
function yaRegistrado_(m) {
  if (!esAviso_(m)) return false;
  if (Number(m.tipo) === 1) {   // la entrada de una transferencia que ya anotaste a mano
    return readTab(TABS.MOV).some(function (x) {
      return !esAviso_(x) && Number(x.estado) === 1 && Number(x.tipo) === 4 && Math.abs(Number(x.monto) - Number(m.monto)) < 0.01 &&
        String(x.nota).indexOf('→ ' + ctaName(m.cta)) >= 0 && Math.abs(new Date(x.fecha) - new Date(m.fecha)) <= 3 * 864e5;
    });
  }
  const monto = Number(m.monto), pagos = {};
  const igual = function (v) { return Math.abs(v - monto) < 0.01; };
  const previos = readTab(TABS.MOV).filter(function (x) {
    return (Number(x.origen) === 1 || Number(x.origen) === 3) && Number(x.estado) === 1 && Number(x.tipo) !== 1 && Math.abs(new Date(x.fecha) - new Date(m.fecha)) <= 3 * 864e5;
  });
  previos.forEach(function (x) {
    if (Number(x.tipo) === 3) { const f = fmtDate_(x.fecha); pagos[f] = (pagos[f] || 0) + Number(x.monto); }
  });
  return previos.some(function (x) { return igual(Number(x.monto)) && ((Number(x.tipo) === 3 && !esRetiro_(m)) || Number(x.cta) === Number(m.cta)); }) ||
    Object.keys(pagos).some(function (f) { return igual(pagos[f]); });
}
function descartarMovimiento(id) {
  const antes = readTab(TABS.MOV).find(function (m) { return String(m.id) === String(id); });
  if (antes) reflejar_(antes, -1);
  updateRow(TABS.MOV, id, { estado: 9 });
  invalidarInicio_();
  return { ok: true, texto: 'Movimiento descartado' };
}

function actualizarSaldo(cta, saldo) {
  updateRow(TABS.CTA, cta, { saldo: Number(saldo) });
  setState('saldo:' + cta, 'd' + new Date().toISOString());   // desde aquí los movimientos nuevos ajustan el saldo
  return { ok: true, texto: 'Saldo de ' + ctaName(cta) + ' actualizado a $' + Number(saldo).toLocaleString('es-MX') };
}

function editarMeta(p) {
  if (p.id) { updateRow(TABS.MET, p.id, p); return { ok: true, texto: 'Meta actualizada' }; }
  appendRow(TABS.MET, { prio: p.prio || 9, cta: p.cta || '', objetivo: p.objetivo || 0, estado: 1, desc: p.desc });
  return { ok: true, texto: 'Meta creada: ' + p.desc };
}

function agregarPendiente(desc) { appendRow(TABS.PEN, { fecha: new Date(), desc: desc, hecho: '' }); return { ok: true, texto: 'Pendiente agregado' }; }
function completarPendiente(id) { updateRow(TABS.PEN, id, { hecho: 1 }); return { ok: true, texto: 'Pendiente hecho' }; }
