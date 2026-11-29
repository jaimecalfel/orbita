/**
 * Conciliar.gs — Detección de cargos repetidos y conciliación con el estado de cuenta.
 * Un movimiento "coincide" si tiene el mismo monto (±1 % o ±$1) y su fecha está a ±3 días.
 * Si además coincide alguna palabra de la descripción, la coincidencia es "segura".
 */

function palabras_(t) {
  return String(t || '').toLowerCase().replace(/\[m:\w+\]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 4; });
}

/** Busca movimientos parecidos a {monto, fecha, nota}. Ignora descartados (estado 9). */
function buscarParecidos_(p, movs, excluirId) {
  const monto = Math.abs(Number(p.monto)); if (!monto) return [];
  const f = p.fecha ? new Date(String(p.fecha).length === 10 ? p.fecha + 'T12:00:00' : p.fecha) : new Date();
  const pal = palabras_(p.nota || p.desc);
  return (movs || readTab(TABS.MOV)).filter(function (m) {
    if (Number(m.estado) === 9 || String(m.id) === String(excluirId)) return false;
    const v = Number(m.monto);
    if (Math.abs(v - monto) > Math.max(1, monto * 0.01)) return false;
    return Math.abs(new Date(m.fecha) - f) <= 3 * 864e5;
  }).map(function (m) {
    const comunes = palabras_(m.nota).filter(function (w) { return pal.indexOf(w) >= 0; }).length;
    return { id: m.id, fecha: fmtDate_(m.fecha), monto: Number(m.monto), nota: String(m.nota || '').replace(/\s*\[m:\w+\]/, ''),
      cta: ctaName(m.cta), estado: Number(m.estado), segura: comunes > 0 || !pal.length };
  });
}

/**
 * Concilia una lista de cargos (de un estado de cuenta, foto o PDF) contra lo registrado.
 * cargos: [{ fecha:'YYYY-MM-DD', monto:n, desc:'', tipo?:1|2|3 }]
 * Devuelve qué ya estaba y qué falta, sin agregar nada.
 */
function conciliar(cargos, cta) {
  const movs = readTab(TABS.MOV);
  const usados = {};
  const ya = [], faltan = [];
  (cargos || []).forEach(function (c) {
    const cand = buscarParecidos_({ monto: c.monto, fecha: c.fecha, nota: c.desc }, movs)
      .filter(function (m) { return !usados[m.id]; })
      .sort(function (a, b) { return (b.segura ? 1 : 0) - (a.segura ? 1 : 0); });
    if (cand.length) { usados[cand[0].id] = 1; ya.push({ cargo: c, registrado: cand[0] }); }
    else faltan.push(c);
  });
  return {
    total: (cargos || []).length, yaEstaban: ya.length, faltan: faltan,
    detalleYa: ya.map(function (x) { return x.cargo.fecha + ' ' + x.cargo.desc + ' $' + x.cargo.monto + ' = ya registrado (' + x.registrado.nota + ')'; }),
    cuenta: cta ? ctaName(cta) : ''
  };
}

/** Agrega en bloque los cargos que faltaban (después de que el usuario confirma). */
function agregarFaltantes(cargos, cta) {
  let n = 0;
  (cargos || []).forEach(function (c) {
    registrarMovimiento({ tipo: Number(c.tipo) || 2, monto: c.monto, fecha: c.fecha, nota: c.desc, cta: Number(c.cta || cta) || 101, origen: 1, forzar: true });
    n++;
  });
  return { ok: true, texto: n + ' movimientos agregados' };
}
