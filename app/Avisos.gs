/**
 * Avisos.gs — Una sola entrada para los pagos que avisan los bancos por tres vías:
 * notificación del celular, SMS y correo. El mismo pago visto por dos vías queda en un solo movimiento.
 *
 * El teléfono lee y filtra: aquí solo llegan datos ya separados (monto, comercio, terminación), nunca el mensaje.
 * Etiquetas en la nota (la app no las muestra): [m:…] correo, [n:…] app del banco, [w:…] otra app o cartera,
 * [s:…] SMS, [c:…] app de mensajes, [t:1234] terminación de la tarjeta, [d:102] cuenta propia a la que llegó.
 * En mayúscula ([N:…], [M:…]) es el aviso del banco que RECIBE el dinero.
 */
const RUTAS_TEL_ = { n: 4, w: 4, s: 5, c: 5 };      // origen en T1: 4 notificación, 5 SMS (2 = correo)
const NOTA_SIN_DATO_ = 'Cargo bancario';

function esAviso_(m) { return [2, 4, 5].indexOf(Number(m.origen)) >= 0; }
function notaLimpia_(t) { return String(t || '').replace(/\s*\[[a-zA-Z]:\w+\]/g, '').trim(); }
function etiquetas_(t) { return (String(t || '').match(/\[[a-zA-Z]:\w+\]/g) || []).join(' '); }
function u4DeNota_(t) { return (String(t || '').match(/\[t:(\d{4})\]/) || [])[1] || ''; }
function esRetiro_(m) { return Number(m.tipo) === 4 && /^retiro\b/i.test(String(m.nota || '')); }

function filaCta_(id) { return readTab(TABS.CTA).find(function (c) { return Number(c.id) === Number(id); }) || null; }
function bancoDeCta_(cta) { return BANCOS.findIndex(function (b) { return cta && (b.cta === Number(cta) || b.debito === Number(cta)); }); }

/** Cuenta por terminación: la del Sheet o la que ya elegiste antes para esa tarjeta. 0 = no se sabe. */
function ctaPorU4_(u4) {
  if (!/^\d{4}$/.test(String(u4 || ''))) return 0;
  const c = readTab(TABS.CTA).find(function (x) { return String(x.u4).padStart(4, '0') === String(u4); });
  return c ? Number(c.id) : Number(getState('u4:' + u4)) || 0;
}

/** Cuenta de un aviso del teléfono. Si hay duda devuelve 0 y la app pregunta con qué tarjeta fue. */
function ctaDeAviso_(p) {
  const exacta = ctaPorU4_(p.u4);
  if (exacta) return exacta;
  const b = BANCOS.find(function (x) { return x.re.test(p.banco); });
  if (!b) return 0;
  const propias = [b.cta, b.debito].filter(Boolean).map(filaCta_).filter(Boolean);
  if (p.u4 && propias.some(function (c) { return c.u4; })) return 0;     // es otra tarjeta de ese banco
  if (p.tipo === 1 && propias.length === 1) return Number(propias[0].id);
  const debito = p.retiro ? true : p.debito;
  if (debito === undefined || debito === null) return propias.length === 1 ? Number(propias[0].id) : 0;
  const c = propias.filter(function (x) { return (Number(x.tipo) === 1) === debito; });
  return c.length === 1 ? Number(c[0].id) : 0;
}

/** Letra de la etiqueta: mayúscula si avisa el banco que recibe. */
function letra_(p) { return p.tipo === 1 || (p.tipo === 3 && esCredito_(p.cta)) ? p.ruta.toUpperCase() : p.ruta; }

/** ¿El movimiento m es el mismo pago que p, visto por otra vía? */
function mismoPago_(m, p) {
  if (!esAviso_(m) || Math.abs(Number(m.monto) - p.monto) > 0.009) return false;
  if ((Number(m.tipo) === 1) !== (p.tipo === 1)) return false;
  if (String(m.nota).indexOf('[' + letra_(p) + ':') >= 0) return false;       // la misma vía ya avisó: es otro pago igual
  const dif = Math.abs(new Date(m.fecha) - p.fecha);
  if (dif > 30 * 36e5) return false;
  const u4 = u4DeNota_(m.nota);
  if (u4 && p.u4 && u4 !== p.u4) return false;
  const a = bancoDeCta_(m.cta), b = bancoDeCta_(p.cta);
  if (a >= 0 && b >= 0 && a !== b) return false;
  const pa = palabras_(notaLimpia_(m.nota)), pb = palabras_(p.comercio);
  const generico = notaLimpia_(m.nota) === NOTA_SIN_DATO_ || !p.comercio || esRetiro_(m) || p.retiro;
  return generico || dif <= 10 * 6e4 || pa.some(function (w) { return pb.indexOf(w) >= 0; });
}

/** ¿Es el lado de donde sale el dinero? Una transferencia o pago hecho desde una cuenta de débito. */
function esSalida_(m) {
  const c = filaCta_(m.cta), t = Number(m.tipo);
  return !!c && Number(c.tipo) === 1 && (t === 3 || ((t === 2 || t === 4) && /^transferencia/i.test(m.nota)));
}
/** ¿Es el lado donde entra? Un depósito que no es nómina ni devolución, o el pago recibido en una tarjeta. */
function esEntrada_(m) {
  const c = filaCta_(m.cta), t = Number(m.tipo);
  return !!c && (t === 1 ? !/n[oó]mina|devoluci/i.test(m.nota) : t === 3 && Number(c.tipo) !== 1);
}
function plazoCruce_(cta) { const c = filaCta_(cta); return c && Number(c.tipo) !== 1 ? 3 * 864e5 : 30 * 36e5; }   // una tarjeta tarda más en avisar
function ctaDestino_(m) { return Number((String(m.nota || '').match(/\[d:(\d+)\]/) || [])[1]) || 0; }
function esCredito_(cta) { const c = filaCta_(cta); return !!c && Number(c.tipo) !== 1; }
function textoDestino_(cta) { return (esCredito_(cta) ? 'Pago de tarjeta → ' : 'Transferencia → ') + ctaName(cta); }

/** Salió de una cuenta tuya y entró a otra: es el mismo dinero, ni gasto ni ingreso. q = p con su nota. */
function cruce_(m, q) {
  if (!esAviso_(m) || Number(m.estado) === 9 || ctaDestino_(m) || Math.abs(Number(m.monto) - q.monto) > 0.009 || Number(m.cta) === Number(q.cta)) return null;
  const par = esSalida_(m) && esEntrada_(q) ? { sale: m, entra: q } : esSalida_(q) && esEntrada_(m) ? { sale: q, entra: m } : null;
  if (!par || (q.destino && par.sale === q && Number(m.cta) !== q.destino)) return null;
  return Math.abs(new Date(m.fecha) - q.fecha) <= plazoCruce_(par.entra.cta) ? par : null;
}

/**
 * p = { ruta, firma, fecha: Date, monto, tipo, retiro, comercio, cta (0 = no se sabe), u4, destino (cuenta propia, si se sabe) }
 * Devuelve 'nuevo', 'unido' (ya había llegado por otra vía) o 'visto' (el mismo aviso otra vez).
 */
function registrarAviso_(p) {
  return conCandado_(function () {
    delete _tabs[TABS.MOV];                       // otra vía pudo escribir hace un momento
    const r = registrarAvisoYa_(p);
    SpreadsheetApp.flush();
    return r;
  });
}
function registrarAvisoYa_(p) {
  const id = ':' + p.firma + ']', movs = readTab(TABS.MOV);
  if (movs.some(function (m) { return String(m.nota).indexOf(p.ruta + id) >= 0 || String(m.nota).indexOf(p.ruta.toUpperCase() + id) >= 0; })) return 'visto';
  if (p.destino && (p.destino === Number(p.cta) || !filaCta_(p.destino))) p.destino = 0;
  if (p.destino) p.tipo = 4;
  if (p.tipo === 1 && esCredito_(p.cta) && !/devoluci/i.test(p.comercio)) { p.tipo = 3; p.comercio = 'Pago de tarjeta'; }
  const tag = '[' + letra_(p) + id;
  const tel = RUTAS_TEL_[p.ruta], texto = p.retiro ? 'Retiro a efectivo → ' + ctaName(CTA_EFECTIVO) : p.destino ? textoDestino_(p.destino) : (p.comercio || NOTA_SIN_DATO_);
  const cerca = function (a, b) { return Math.abs(new Date(a.fecha) - p.fecha) - Math.abs(new Date(b.fecha) - p.fecha); };

  const m = movs.filter(function (x) { return mismoPago_(x, p); }).sort(cerca)[0];
  if (m) {
    const patch = {}; let nota = notaLimpia_(m.nota), tags = etiquetas_(m.nota) + ' ' + tag;
    if (p.u4 && !u4DeNota_(m.nota)) tags += ' [t:' + p.u4 + ']';
    if (Number(m.estado) === 2) {                 // mientras no lo confirmes, se queda con el dato más completo
      const exacta = ctaPorU4_(p.u4);
      if (exacta || (!Number(m.cta) && p.cta)) patch.cta = exacta || p.cta;
      if (p.retiro) { patch.tipo = 4; patch.cat = 99; nota = texto; }
      else if (nota === NOTA_SIN_DATO_ && p.comercio) { nota = p.comercio; patch.cat = guessCat(p.comercio); }
      if (tel && Number(m.origen) === 2) patch.origen = tel;
    }
    patch.nota = nota + ' ' + tags.trim();
    updateRow(TABS.MOV, m.id, patch);
    return 'unido';
  }
  // El otro banco avisa de una transferencia que ya está unida: solo se anota
  const u = movs.filter(function (y) { return esAviso_(y) && ctaDestino_(y) && ctaDestino_(y) === Number(p.cta) && letra_(p) !== p.ruta && Math.abs(Number(y.monto) - p.monto) < 0.01 &&
    String(y.nota).indexOf('[' + letra_(p) + ':') < 0 && Math.abs(new Date(y.fecha) - p.fecha) <= plazoCruce_(p.cta); }).sort(cerca)[0];
  if (u) { updateRow(TABS.MOV, u.id, { nota: u.nota + ' ' + tag }); return 'unido'; }

  const q = Object.assign({}, p, { nota: p.comercio || NOTA_SIN_DATO_ });
  const x = movs.filter(function (y) { return cruce_(y, q); }).sort(cerca)[0];
  if (x) {
    const par = cruce_(x, q), entra = Number(par.entra.cta);
    // Si ya lo habías confirmado como gasto o ingreso, se deshace y vuelve a Por confirmar como transferencia
    reflejar_(x, -1);
    updateRow(TABS.MOV, x.id, { tipo: 4, cat: 99, estado: 2, cta: Number(par.sale.cta), fecha: new Date(par.sale.fecha),
      nota: textoDestino_(entra) + ' ' + etiquetas_(x.nota).replace(/\s*\[t:\d+\]/, '').trim() + ' ' + tag + ' [d:' + entra + ']' });
    return 'unido';
  }
  appendRow(TABS.MOV, { fecha: p.fecha, tipo: p.retiro ? 4 : (p.tipo || 2), cat: p.retiro || p.tipo === 3 || p.tipo === 4 ? 99 : guessCat(p.comercio), cta: p.cta || '',
    monto: p.monto, origen: tel || 2, estado: 2, nota: texto + ' ' + tag + (p.u4 ? ' [t:' + p.u4 + ']' : '') + (p.destino ? ' [d:' + p.destino + ']' : '') });
  return 'nuevo';
}

/** Cuenta tuya a la que va una transferencia: por terminación, o por banco solo si el aviso ya dice que es tuya. 0 = no se sabe. */
function destinoPropio_(u4, banco, esMia) {
  const c = ctaPorU4_(u4); if (c) return c;
  const b = esMia && !u4 && banco && BANCOS.find(function (x) { return x.re.test(banco); });
  if (!b) return 0;
  return b.debito || (filaCta_(b.cta) ? b.cta : 0);
}

/**
 * Pagos detectados en el teléfono: [{ id, ruta, monto, tipo, retiro, comercio, u4, banco, debito, usd, t, u4d, bancoD }] (u4d y bancoD = a dónde fue).
 * Un aviso con datos que no cuadran se ignora: nunca detiene a los demás.
 */
function notifBanco(items) {
  let nuevos = 0, unidos = 0;
  (Array.isArray(items) ? items : []).slice(0, 100).forEach(function (it) {
    const monto = Math.round(Number(it.monto) * 100) / 100, t = Number(it.t), firma = String(it.id || '');
    if (!RUTAS_TEL_[it.ruta] || !/^\w{6,16}$/.test(firma) || !(monto > 0 && monto < 1e6)) return;
    if (!(t > Date.now() - 60 * 864e5 && t < Date.now() + 864e5)) return;
    const p = { ruta: it.ruta, firma: firma, fecha: new Date(t), monto: monto, tipo: [1, 2, 3, 4].indexOf(Number(it.tipo)) >= 0 ? Number(it.tipo) : 2,
      retiro: it.retiro === true, u4: /^\d{4}$/.test(String(it.u4 || '')) ? String(it.u4) : '', banco: String(it.banco || '').slice(0, 40),
      debito: typeof it.debito === 'boolean' ? it.debito : null,
      comercio: (String(it.comercio || '').replace(/[\[\]<>]/g, '').replace(/^[=+@-]+/, '').trim().slice(0, 60) + (it.usd === true ? ' (en dólares: revisa el monto)' : '')).trim() };
    p.cta = ctaDeAviso_(p);
    p.destino = p.retiro || p.tipo === 1 || p.tipo === 3 ? 0 : destinoPropio_(it.u4d, String(it.bancoD || '').slice(0, 40), p.tipo === 4);
    const r = registrarAviso_(p);
    if (r === 'nuevo') nuevos++; else if (r === 'unido') unidos++;
  });
  if (nuevos || unidos) { logAgent('avisos-telefono', 0, 0, nuevos + ' por confirmar, ' + unidos + ' ya conocidos'); invalidarInicio_(); }
  return { ok: true, nuevos: nuevos, unidos: unidos };
}
