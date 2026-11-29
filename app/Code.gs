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
    exportarMesPDF: exportarMesPDF, transferir: transferir, conciliar: conciliar, agregarFaltantes: agregarFaltantes, buscarRecetas: buscarRecetas, ajustes: ajustes, guardarAjustes: guardarAjustes, perfil: perfilPublico, registrarDispositivo: registrarDispositivo, inicio: inicio, dinero: dinero, resumen: resumen, dict: dict, chat: chat,
    registrarMovimiento: registrarMovimiento, confirmarMovimiento: confirmarMovimiento, descartarMovimiento: descartarMovimiento,
    actualizarSaldo: actualizarSaldo, editarMeta: editarMeta,
    agregarEventoAgenda: agregarEventoAgenda, agendaDias: agendaDias,
    listarTareas: listarTareas, agregarTarea: agregarTarea, completarTarea: completarTarea,
    configurarGuardia: configurarGuardia, syncGuardias: syncGuardias, syncCalendar: syncCalendar,
    leerCorreosBancarios: leerCorreosBancarios,
    listarIdeas: listarIdeas, generarIdeas: generarIdeas, aceptarIdea: aceptarIdea, descartarIdea: descartarIdea,
    bitacora: bitacora, tomarPastillas: tomarPastillas, hacerRutina: hacerRutina, ideasComida: ideasComida, planDeAccion: planDeAccion,
    salud: salud, registrarSalud: registrarSalud, registrarComida: registrarComida, analizarFoto: analizarFoto, configurarMetasSalud: configurarMetasSalud,
    superLista: superLista, agregarSuper: agregarSuper, marcarSuper: marcarSuper, limpiarSuper: limpiarSuper, generarMenuSemanal: generarMenuSemanal, menuASuper: menuASuper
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
