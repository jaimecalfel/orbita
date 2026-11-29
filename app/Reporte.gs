/**
 * Reporte.gs — Fase 4: reporte mensual en PDF (finanzas + salud), guardado en tu Drive
 * y adjunto al correo del corte mensual. Sin apps nuevas.
 */

function exportarMesPDF(ym) {
  const d = dinero(ym);
  const s = salud();
  const fila = function (a, b) { return '<tr><td>' + a + '</td><td style="text-align:right">' + b + '</td></tr>'; };
  const m = function (n) { return '$' + Math.round(n).toLocaleString('es-MX'); };
  const html = [
    '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#1f1c19;font-size:12px}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px;color:#1a5cb0}table{width:100%;border-collapse:collapse}td{padding:5px 4px;border-bottom:1px solid #ddd}.k{display:inline-block;margin-right:24px}.k b{display:block;font-size:18px}</style></head><body>',
    '<h1>Reporte de ' + d.ym + '</h1><div style="color:#5b544c">Generado ' + fmtDate_(new Date()) + '</div>',
    '<h2>Resumen</h2><div><span class="k">Ingresos<b>' + m(d.ingresos) + '</b></span><span class="k">Gastos<b>' + m(d.gastos) + '</b></span><span class="k">Balance<b>' + m(d.balance) + '</b></span><span class="k">Deuda total<b>' + m(d.deuda) + '</b></span></div>',
    '<h2>Gastos por categoría</h2><table>' + d.porCategoria.map(function (c) { return fila(c.nombre, m(c.monto)); }).join('') + '</table>',
    '<h2>Presupuesto</h2><table>' + d.presupuesto.map(function (p) { return fila(p.nombre, m(p.gastado) + ' / ' + m(p.limite)); }).join('') + '</table>',
    '<h2>Tarjetas y deudas</h2><table>' + d.tarjetas.map(function (c) { return fila(c.nombre + ' ··' + c.u4, m(c.saldo) + (c.linea ? ' de ' + m(c.linea) : '')); }).join('') + '</table>',
    '<h2>Metas</h2><table>' + d.metas.map(function (x) { return fila(x.prio + '. ' + x.desc, x.saldo != null ? m(x.saldo) : x.estado); }).join('') + '</table>',
    '<h2>Salud</h2><table>' + fila('Peso actual', s.peso ? s.peso + ' kg' : '—') + fila('Última presión', s.ta ? s.ta.s + '/' + s.ta.d + ' (' + s.ta.txt + ')' : '—') +
      fila('Pasos promedio 7 días', s.actividad ? Math.round(s.actividad.pasos7.reduce(function (a, b) { return a + b.v; }, 0) / 7).toLocaleString('es-MX') : '—') +
      fila('Ejercicio 7 días', s.actividad ? s.actividad.minSemana + ' min' : '—') + '</table>',
    '<h2>Movimientos</h2><table>' + d.movimientos.slice(0, 80).map(function (x) { return fila(x.fecha + ' · ' + String(x.nota || x.cat).replace(/\s*\[m:\w+\]/, ''), (x.tipo === 1 ? '+' : '−') + m(x.monto)); }).join('') + '</table>',
    '</body></html>'
  ].join('');
  const blob = Utilities.newBlob(html, 'text/html', 'reporte.html').getAs('application/pdf').setName('Reporte ' + d.ym + '.pdf');
  const carpetas = DriveApp.getFoldersByName(PERFIL.app + ' · Reportes');
  const carpeta = carpetas.hasNext() ? carpetas.next() : DriveApp.createFolder(PERFIL.app + ' · Reportes');
  const archivo = carpeta.createFile(blob);
  return { ok: true, texto: 'PDF guardado en Drive', url: archivo.getUrl(), blob: null };
}

/** Para el correo del corte: el PDF del mes que terminó. */
function pdfMesAnterior_() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  const ym = Utilities.formatDate(d, tz_(), 'yyyy-MM');
  const r = exportarMesPDF(ym);
  return DriveApp.getFileById(r.url.match(/[-\w]{25,}/)[0]).getBlob();
}
