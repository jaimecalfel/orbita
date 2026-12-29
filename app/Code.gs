/**
 * Code.gs — doGet + API para google.script.run.
 */

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('index');
  return t.evaluate()
    .setTitle(PERFIL.app)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes')
    .addMetaTag('theme-color', '#1d1b19');
}

function include(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

// ===== API pública para el front (lista blanca) =====
function api(fn, args) {
  const allowed = {
    exportarMesPDF: exportarMesPDF, leerPestana: leerPestana, escribirFila: escribirFila, organizarDia: organizarDia, planDia: planDia, marcarBloque: marcarBloque, planSalud: planSalud, buscarPrecios: buscarPrecios, sugerenciasGemini: sugerenciasGemini, transferir: transferir, conciliar: conciliar, agregarFaltantes: agregarFaltantes, buscarRecetas: buscarRecetas, ajustes: ajustes, guardarAjustes: guardarAjustes, muse: muse, recordar: recordar, olvidar: olvidar, registrarDiario: registrarDiario, habitos: habitos, revisionSemanalIA: revisionSemanalIA, notifBanco: notifBanco, bandejaInteligente: bandejaInteligente, resolverPropuesta: resolverPropuesta, guardarPlanSalud: guardarPlanSalud, perfil: perfilPublico, registrarDispositivo: registrarDispositivo, inicio: inicio, dinero: dinero, resumen: resumen, dict: dict, chat: chat,
    registrarMovimiento: registrarMovimiento, confirmarMovimiento: confirmarMovimiento, descartarMovimiento: descartarMovimiento,
    actualizarSaldo: actualizarSaldo, planPagos: planPagos, marcarPagado: marcarPagado, editarMeta: editarMeta,
    agregarEventoAgenda: agregarEventoAgenda, agendaDias: agendaDias,
    listarTareas: listarTareas, agregarTarea: agregarTarea, completarTarea: completarTarea,
    configurarGuardia: configurarGuardia, syncGuardias: syncGuardias, syncCalendar: syncCalendar,
    leerCorreosBancarios: leerCorreosBancarios,
    listarIdeas: listarIdeas, generarIdeas: generarIdeas, ideasFinancierasIA: ideasFinancierasIA, aceptarIdea: aceptarIdea, descartarIdea: descartarIdea,
    bitacora: bitacora, tomarPastillas: tomarPastillas, hacerRutina: hacerRutina, ideasComida: ideasComida, planDeAccion: planDeAccion,
    salud: salud, registrarSalud: registrarSalud, registrarComida: registrarComida, analizarFoto: analizarFoto, configurarMetasSalud: configurarMetasSalud,
    superLista: superLista, agregarSuper: agregarSuper, agregarSuperIA: agregarSuperIA, marcarComprados: marcarComprados, marcarSuper: marcarSuper, borrarSuper: borrarSuper, limpiarSuper: limpiarSuper, generarMenuSemanal: generarMenuSemanal, menuASuper: menuASuper,
    ideasCocina: ideasCocina, analizarProducto: analizarProducto, chispas: chispas, guardarChispa: guardarChispa, imagenIA: imagenIA, sugerenciasSuper: sugerenciasSuper, agregarIngredientes: agregarIngredientes, briefDiario: briefDiario, recomendar: recomendar, probarGemini: probarGemini,
    posponerAtencion: posponerAtencion, reprogramarVencidas: reprogramarVencidas, programadas: programadas, guardarProgramada: guardarProgramada, borrarProgramada: borrarProgramada, correrProgramada: correrProgramada,
    novedades: novedades, verNovedades: verNovedades, hilo: hilo, limpiarHilo: limpiarHilo
  };
  if (!allowed[fn]) throw new Error('Función no permitida');
  return allowed[fn].apply(null, args || []);
}

/** Últimas acciones del asistente (sin tokens ni datos sensibles). */
function bitacora() {
  return readTab(TABS.BIT).slice(-15).reverse().map(function (b) {
    return { fecha: Utilities.formatDate(new Date(b.fecha), tz_(), 'dd MMM HH:mm'), accion: b.accion };
  });
}

/** Datos de presentación que el frente pide al abrir (nada de esto vive en GitHub). */
function perfilPublico() {
  return { nombre: PERFIL.nombre, iniciales: PERFIL.iniciales, app: PERFIL.app, tarjetas: TARJETAS_UI };
}

/** Solo para administración (Claude Code): lee una pestaña completa con nombres de columna. */
function leerPestana(tab) {
  if (!COLS[tab]) throw new Error('Pestaña desconocida');
  return readTab(tab).map(function (r) { delete r._row; return r; });
}
/** Solo para administración: agrega (sin id) o actualiza (con id) una fila de cualquier pestaña. */
function escribirFila(tab, fila) {
  if (!COLS[tab]) throw new Error('Pestaña desconocida');
  if (fila.id && readTab(tab).some(function (r) { return String(r.id) === String(fila.id); })) { updateRow(tab, fila.id, fila); return { ok: true, texto: 'Actualizado ' + tab + ' #' + fila.id }; }
  const o = appendRow(tab, fila); return { ok: true, texto: 'Agregado ' + tab + ' #' + o.id };
}
