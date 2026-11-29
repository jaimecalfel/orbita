/**
 * Seed.ejemplo.gs — PLANTILLA SIN DATOS REALES (sí se sube a GitHub).
 * Cópialo como "Seed.gs" en Apps Script y pon tus cuentas, metas y fechas. Seed.gs NUNCA se sube.
 */

function setup() {
  inicializarPropiedades_();
  ensureSheets_();
  try { syncPastillas(); } catch (e) {}
  if (readTab(TABS.CTA).length) return 'Ya estaba sembrado';

  // T2 cuentas/deudas: id, tipo(1 débito, 2 crédito, 3 préstamo), saldo, línea, tasa, corte, límite, mínimo, últimos 4
  [
    [101, 1, 10000, '', '', '', '', '', '0000'],
    [201, 2, 5000, 20000, 40, 5, 25, 500, '1111'],
    [301, 3, 15000, 30000, 25, '', '', 1000, '2222']
  ].forEach(function (r) { appendRow(TABS.CTA, { id: r[0], tipo: r[1], saldo: r[2], linea: r[3], tasa: r[4], corte: r[5], limite: r[6], minimo: r[7], u4: r[8] }); });

  // T4 presupuesto mensual (clase 1) por categoría
  [[1, 3000], [4, 800], [10, 1000], [99, 800]].forEach(function (p) { appendRow(TABS.PRE, { clase: 1, cat: p[0], limite: p[1], acum: '' }); });

  // T5 metas
  appendRow(TABS.MET, { prio: 1, cta: 201, objetivo: 0, estado: 1, desc: 'Liquidar tarjeta de crédito' });

  // T6 eventos (tipo 2 = cumpleaños, aviso 14 días)
  appendRow(TABS.EVE, { fecha: new Date('2027-01-15T09:00:00'), tipo: 2, desc: 'Cumpleaños de un familiar', monto: 500, aviso: 14, calId: '' });

  return 'Listo: Sheet sembrado con datos de ejemplo';
}
