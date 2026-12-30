/**
 * Avisos.gs — Una sola entrada para los pagos que avisan los bancos por tres vías:
 * notificación del celular, SMS y correo. El mismo pago visto por dos vías queda en un solo movimiento.
 *
 * El teléfono lee y filtra: aquí solo llegan datos ya separados (monto, comercio, terminación), nunca el mensaje.
 * Etiquetas en la nota (la app no las muestra): [m:…] correo, [n:…] app del banco, [w:…] otra app o cartera,
 * [s:…] SMS, [c:…] app de mensajes, [t:1234] terminación de la tarjeta.
 */
const RUTAS_TEL_ = { n: 4, w: 4, s: 5, c: 5 };      // origen en T1: 4 notificación, 5 SMS (2 = correo)
const NOTA_SIN_DATO_ = 'Cargo bancario';

function esAviso_(m) { return [2, 4, 5].indexOf(Number(m.origen)) >= 0; }
function notaLimpia_(t) { return String(t || '').replace(/\s*\[[a-z]:\w+\]/g, '').trim(); }
function etiquetas_(t) { return (String(t || '').match(/\[[a-z]:\w+\]/g) || []).join(' '); }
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
  const debito = p.retiro ? true : p.debito;
  if (debito === undefined || debito === null) return propias.length === 1 ? Number(propias[0].id) : 0;
  const c = propias.filter(function (x) { return (Number(x.tipo) === 1) === debito; });
  return c.length === 1 ? Number(c[0].id) : 0;
}

/** ¿El movimiento m es el mismo pago que p, visto por otra vía? */
function mismoPago_(m, p) {
  if (!esAviso_(m) || Math.abs(Number(m.monto) - p.monto) > 0.009) return false;
  if ((Number(m.tipo) === 1) !== (p.tipo === 1)) return false;
  if (String(m.nota).indexOf('[' + p.ruta + ':') >= 0) return false;       // la misma vía ya avisó: es otro pago igual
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

/** Un banco avisa que salió la transferencia y el otro que recibió el pago de la tarjeta: es un solo pago. */
function pagoCruzado_(m, p) {
  if (!esAviso_(m) || Number(m.estado) !== 2 || Math.abs(Number(m.monto) - p.monto) > 0.009) return false;
  if (Math.abs(new Date(m.fecha) - p.fecha) > 3 * 864e5) return false;
  const sale = function (tipo, nota, cta) { const c = filaCta_(cta); return c && Number(c.tipo) === 1 && (tipo === 3 || ((tipo === 2 || tipo === 4) && /^transferencia/i.test(nota))); };
  const entra = function (tipo, cta) { const c = filaCta_(cta); return tipo === 3 && c && Number(c.tipo) !== 1; };
  return (sale(Number(m.tipo), String(m.nota), m.cta) && entra(p.tipo, p.cta)) || (entra(Number(m.tipo), m.cta) && sale(p.tipo, p.comercio, p.cta));
}

/**
 * p = { ruta, firma, fecha: Date, monto, tipo, retiro, comercio, cta (0 = no se sabe), u4 }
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
  const tag = '[' + p.ruta + ':' + p.firma + ']', movs = readTab(TABS.MOV);
  if (movs.some(function (m) { return String(m.nota).indexOf(tag) >= 0; })) return 'visto';
  const tel = RUTAS_TEL_[p.ruta], texto = p.retiro ? 'Retiro a efectivo → ' + ctaName(CTA_EFECTIVO) : (p.comercio || NOTA_SIN_DATO_);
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
  const x = movs.filter(function (y) { return pagoCruzado_(y, p); }).sort(cerca)[0];
  if (x) {
    const pEntra = Number((filaCta_(p.cta) || {}).tipo) !== 1, entra = pEntra ? p.cta : x.cta, sale = pEntra ? x.cta : p.cta;
    updateRow(TABS.MOV, x.id, { tipo: 4, cat: 99, cta: sale, nota: 'Pago de tarjeta → ' + ctaName(entra) + ' ' + etiquetas_(x.nota).replace(/\s*\[t:\d+\]/, '') + ' ' + tag });
    return 'unido';
  }
  appendRow(TABS.MOV, { fecha: p.fecha, tipo: p.retiro ? 4 : (p.tipo || 2), cat: p.retiro || p.tipo === 3 || p.tipo === 4 ? 99 : guessCat(p.comercio), cta: p.cta || '',
    monto: p.monto, origen: tel || 2, estado: 2, nota: texto + ' ' + tag + (p.u4 ? ' [t:' + p.u4 + ']' : '') });
  return 'nuevo';
}

/**
 * Pagos detectados en el teléfono: [{ id, ruta, monto, tipo, retiro, comercio, u4, banco, debito, usd, t }].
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
    const r = registrarAviso_(p);
    if (r === 'nuevo') nuevos++; else if (r === 'unido') unidos++;
  });
  if (nuevos || unidos) { logAgent('avisos-telefono', 0, 0, nuevos + ' por confirmar, ' + unidos + ' ya conocidos'); invalidarInicio_(); }
  return { ok: true, nuevos: nuevos, unidos: unidos };
}
