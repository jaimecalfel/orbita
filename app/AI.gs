/**
 * AI.gs — aiClient abstracto (adaptador Anthropic + stub OpenAI-compatible) y tool use.
 * Config en Script Properties: AI_PROVIDER, AI_MODEL, AI_EFFORT, ANTHROPIC_API_KEY.
 * La clave NUNCA sale de aquí ni se registra en logs.
 */

function systemBase_() {
  return [
    PERFIL_ASISTENTE,
    'Antes de recomendar, usa el estado actual que se te da. No asumas datos: pregunta lo esencial.',
    'Las metas y prioridades del usuario cambian; usa siempre el dato actual.',
    'No proyectes ingresos inciertos como seguros.',
    'Cada propuesta lleva una métrica y una fecha de revisión.',
    'Prefiere cambios pequeños y sostenibles.',
    'Nunca pagas ni mueves dinero; recuerdas, calculas y sugieres. Usa las herramientas para registrar lo que el usuario te dice.',
    'Confidencialidad: nunca repitas números de cuenta; solo últimos 4.',
    'Formato: respuestas cortas, números claros con $ y separador de miles, y una siguiente acción concreta.'
  ].join(String.fromCharCode(10));
}

/** Lo que una rutina automática puede usar: consultar y preparar. Nada que mueva dinero ni afirme que el usuario hizo algo. */
const TOOLS_RUTINA_ = ['consultar_resumen', 'listar_pagos_proximos', 'listar_tareas', 'ver_agenda', 'ver_actividad', 'ver_lista_super', 'agregar_tarea', 'agregar_evento', 'guardar_idea', 'generar_menu', 'organizar_dia', 'plan_de_accion', 'agregar_super_texto', 'agregar_a_lista_super', 'recordar', 'ver_rutinas_programadas'];

const TOOLS = [
  { name: 'registrar_movimiento', description: 'Registra un gasto, ingreso, pago de deuda o transferencia. Para retirar efectivo o mover dinero usa tipo 4 con cta (origen) y ctaDestino (103 = Efectivo). Gastos pagados en efectivo: cta 103.',
    input_schema: { type: 'object', properties: {
      tipo: { type: 'integer', description: '1 ingreso, 2 gasto, 3 pago deuda, 4 transferencia' },
      monto: { type: 'number' }, cat: { type: 'integer', description: 'Código de categoría (ver diccionario)' },
      cta: { type: 'integer', description: 'Código de cuenta (ver Cuentas en el contexto); 101 por defecto' },
      ctaDestino: { type: 'integer', description: 'Solo transferencias: cuenta destino (103 = Efectivo)' },
      forzar: { type: 'boolean', description: 'true solo si el usuario confirmó que NO es un cargo repetido' },
      nota: { type: 'string' }, fecha: { type: 'string', description: 'YYYY-MM-DD, opcional' } }, required: ['tipo', 'monto'] } },
  { name: 'conciliar_cargos', description: 'Compara una lista de cargos (de un ticket, estado de cuenta, foto o PDF) con lo ya registrado. Devuelve cuáles ya estaban y cuáles faltan. NO agrega nada.', input_schema: { type: 'object', properties: { cargos: { type: 'array', items: { type: 'object', properties: { fecha: { type: 'string' }, monto: { type: 'number' }, desc: { type: 'string' }, tipo: { type: 'integer' } }, required: ['fecha', 'monto', 'desc'] } }, cta: { type: 'integer' } }, required: ['cargos'] } },
  { name: 'agregar_faltantes', description: 'Agrega los cargos que faltaban, SOLO después de que el usuario lo confirme.', input_schema: { type: 'object', properties: { cargos: { type: 'array', items: { type: 'object' } }, cta: { type: 'integer' } }, required: ['cargos'] } },
  { name: 'organizar_dia', description: 'Arma u ajusta el organizador de tiempo del día (bloques de descanso, trabajo, comida, ocio, ejercicio). Úsalo cuando el usuario describa cómo quiere distribuir su día.', input_schema: { type: 'object', properties: { texto: { type: 'string' }, fecha: { type: 'string' } }, required: ['texto'] } },
  { name: 'consultar_resumen', description: 'Devuelve el resumen financiero actualizado del mes.', input_schema: { type: 'object', properties: {} } },
  { name: 'listar_pagos_proximos', description: 'Pagos y fechas límite próximos.', input_schema: { type: 'object', properties: { dias: { type: 'integer' } } } },
  { name: 'actualizar_saldo_cuenta', description: 'Actualiza el saldo de una cuenta o deuda.', input_schema: { type: 'object', properties: { cta: { type: 'integer' }, saldo: { type: 'number' } }, required: ['cta', 'saldo'] } },
  { name: 'editar_meta', description: 'Crea o edita una meta (prioridad, descripción, cuenta, objetivo).', input_schema: { type: 'object', properties: { id: { type: 'integer' }, prio: { type: 'integer' }, desc: { type: 'string' }, cta: { type: 'integer' }, objetivo: { type: 'number' }, estado: { type: 'integer' } } } },
  { name: 'agregar_evento', description: 'Agrega un evento a Google Calendar. Con "hora" crea cita con horario; sin hora, evento de todo el día con aviso en días. Para pagos usa tipo 1: esos se quedan solo en la app (no en el calendario).', input_schema: { type: 'object', properties: { fecha: { type: 'string', description: 'YYYY-MM-DD (resuelve "mañana", "el sábado", "el fin")' }, hora: { type: 'string', description: 'HH:mm 24h, opcional' }, duracion: { type: 'integer', description: 'minutos' }, lugar: { type: 'string' }, tipo: { type: 'integer' }, desc: { type: 'string' }, monto: { type: 'number' }, aviso: { type: 'integer', description: 'días de anticipación' } }, required: ['fecha', 'desc'] } },
  { name: 'agregar_tarea', description: 'Crea una tarea/pendiente en Google Tasks, opcionalmente con fecha. Úsala para "mañana tengo que…", "recuérdame…", "pendiente:".', input_schema: { type: 'object', properties: { titulo: { type: 'string' }, fecha: { type: 'string', description: 'YYYY-MM-DD' }, notas: { type: 'string' } }, required: ['titulo'] } },
  { name: 'listar_tareas', description: 'Lista tareas abiertas de Google Tasks.', input_schema: { type: 'object', properties: {} } },
  { name: 'ver_agenda', description: 'Eventos de Google Calendar desde una fecha por N días, incluye guardias.', input_schema: { type: 'object', properties: { fecha: { type: 'string' }, dias: { type: 'integer' } } } },
  { name: 'registrar_salud', description: 'Registra salud: tipo 1 peso kg (v1), 2 TA (v1 sistólica, v2 diastólica), 3 agua ml (v1), 4 sueño horas (v1).', input_schema: { type: 'object', properties: { tipo: { type: 'integer' }, v1: { type: 'number' }, v2: { type: 'number' }, nota: { type: 'string' } }, required: ['tipo', 'v1'] } },
  { name: 'ver_actividad', description: 'Pasos, ejercicio, frecuencia cardiaca en reposo y SpO2 sincronizados desde Health Connect (Samsung Health).', input_schema: { type: 'object', properties: {} } },
  { name: 'registrar_comida', description: 'Registra lo que comió; estima kcal y proteína si no se dan. tiempo: 1 desayuno, 2 comida, 3 cena, 4 colación.', input_schema: { type: 'object', properties: { desc: { type: 'string' }, tiempo: { type: 'integer' }, kcal: { type: 'number' }, prot: { type: 'number' } }, required: ['desc'] } },
  { name: 'generar_menu', description: 'Genera el menú semanal de 7 días respetando gustos y guardias.', input_schema: { type: 'object', properties: {} } },
  { name: 'tomar_pastillas', description: 'Registra que el usuario ya tomó sus medicamentos de hoy.', input_schema: { type: 'object', properties: {} } },
  { name: 'rutina_hecha', description: 'Marca una rutina como hecha hoy. id: ver Rutinas en el contexto.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'plan_de_accion', description: 'Convierte una meta en un plan de 3-5 pasos con fechas en Google Tasks.', input_schema: { type: 'object', properties: { meta: { type: 'string' } }, required: ['meta'] } },
  { name: 'recordar', description: 'Guarda un dato duradero sobre el usuario (preferencia, rutina, restricción, gusto) cuando lo mencione. No guardes montos.', input_schema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] } },
  { name: 'registrar_diario', description: 'Registra cómo le fue hoy: ánimo y energía 1-5 y una nota.', input_schema: { type: 'object', properties: { animo: { type: 'integer' }, energia: { type: 'integer' }, nota: { type: 'string' } } } },
  { name: 'guardar_idea', description: 'Guarda una idea, nueva meta o propuesta para revisar después.', input_schema: { type: 'object', properties: { titulo: { type: 'string' }, detalle: { type: 'string' }, tipo: { type: 'integer', description: '1 idea, 2 meta, 3 alerta, 4 ahorro, 5 salud, 6 familia' } }, required: ['titulo'] } },
  { name: 'agregar_super_texto', description: 'Agrega uno o varios productos a la lista del súper desde texto libre ("2 yogur, leche y huevo"); calcula precio aproximado. Úsala para "agrega…", "se me acabó…", "voy a ocupar…".', input_schema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] } },
  { name: 'ver_lista_super', description: 'Productos pendientes de la lista del súper (id, producto, cantidad, precio aproximado).', input_schema: { type: 'object', properties: {} } },
  { name: 'marcar_comprados', description: 'Tacha de la lista del súper lo que ya compró (de un ticket o de "ya compré X"). Pasa nombres de productos y/o ids de ver_lista_super. Devuelve qué faltó.', input_schema: { type: 'object', properties: { productos: { type: 'array', items: { type: 'string' } }, ids: { type: 'array', items: { type: 'integer' } } } } },
  { name: 'agregar_a_lista_super', description: 'Agrega un producto a la lista del súper.', input_schema: { type: 'object', properties: { prod: { type: 'string' }, cant: { type: 'number' }, tienda: { type: 'integer', description: 'Código de tienda (ver Tiendas en el contexto)' }, seccion: { type: 'integer', description: '1 lácteos, 2 carnes, 3 frutas/congelados, 4 pan/tortillas, 5 despensa, 6 bebidas, 7 higiene, 8 suplementos' } }, required: ['prod'] } },
  { name: 'programar_rutina', description: 'Programa una rutina que el asistente ejecuta solo, sin el usuario presente; el resultado aparece en Inicio ("Mientras no estabas"). Úsala para "cada lunes…", "todas las noches…", "el día 1 de cada mes…". Para cambiar una existente pasa su id.', input_schema: { type: 'object', properties: { id: { type: 'string' }, titulo: { type: 'string', description: 'Nombre corto' }, instruccion: { type: 'string', description: 'Qué debe hacer cada vez, redactado como petición completa' }, frec: { type: 'string', enum: ['diaria', 'semanal', 'mensual'] }, dia: { type: 'integer', description: 'semanal: 0=domingo…6=sábado; mensual: 1-31' }, hora: { type: 'integer', description: '0-23, hora local' }, activa: { type: 'boolean' } }, required: ['instruccion', 'frec', 'hora'] } },
  { name: 'ver_rutinas_programadas', description: 'Lista las rutinas programadas del asistente (id, título, cuándo corren).', input_schema: { type: 'object', properties: {} } },
  { name: 'cancelar_rutina_programada', description: 'Quita una rutina programada por id (ver_rutinas_programadas).', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } }
];

function runTool_(name, input) {
  switch (name) {
    case 'registrar_movimiento': return registrarMovimiento(Object.assign({ origen: 3 }, input));
    case 'organizar_dia': { const pl = organizarDia(input.texto, input.fecha); return { ok: true, texto: 'Organizador listo: ' + pl.resumen, bloques: pl.bloques.length }; }
    case 'conciliar_cargos': return conciliar(input.cargos, input.cta);
    case 'agregar_faltantes': return agregarFaltantes(input.cargos, input.cta);
    case 'consultar_resumen': { const r = resumen(); delete r.movimientos; return r; }
    case 'listar_pagos_proximos': return proximosPagos(input.dias || 30);
    case 'actualizar_saldo_cuenta': return actualizarSaldo(input.cta, input.saldo);
    case 'editar_meta': return editarMeta(input);
    case 'agregar_evento': return agregarEventoAgenda(input);
    case 'agregar_tarea': return agregarTarea(input);
    case 'listar_tareas': return listarTareas();
    case 'ver_agenda': return agendaDias(input.fecha ? new Date(input.fecha + 'T12:00:00') : new Date(), input.dias || 1);
    case 'guardar_idea': return agregarIdea(input);
    case 'recordar': return recordar(input.texto, 'chat');
    case 'registrar_diario': return registrarDiario(input);
    case 'registrar_salud': return registrarSalud(input);
    case 'registrar_comida': return registrarComida(input);
    case 'ver_actividad': return actividad_();
    case 'generar_menu': { const g = generarMenuSemanal(); return { ok: g.ok, texto: g.texto }; }
    case 'tomar_pastillas': return tomarPastillas();
    case 'rutina_hecha': return hacerRutina(input.id);
    case 'plan_de_accion': return planDeAccion(input.meta);
    case 'agregar_pendiente': return agregarTarea({ titulo: input.desc });
    case 'agregar_a_lista_super': return agregarSuper(input);
    case 'agregar_super_texto': return agregarSuperIA(input.texto);
    case 'ver_lista_super': return listaSuperPendiente();
    case 'marcar_comprados': return marcarComprados(input.productos, input.ids);
    case 'programar_rutina': { const g = guardarProgramada(input); return { ok: g.ok, texto: g.texto }; }
    case 'ver_rutinas_programadas': return programadas();
    case 'cancelar_rutina_programada': { const b = borrarProgramada(input.id); return { ok: b.ok, texto: b.texto }; }
  }
  return { error: 'herramienta desconocida' };
}

function contextoBreve_() {
  const r = resumen();
  const cats = Object.keys(CATS).map(function (k) { return k + '=' + CATS[k].n; }).join(', ');
  const ctas = Object.keys(CTAS).map(function (k) { return k + '=' + CTAS[k]; }).join(', ');
  const dia = Utilities.formatDate(new Date(), tz_(), 'EEEE');
  const g = estadoGuardia(new Date());
  const pg = proximasGuardias(10).filter(function (x) { return x.estado === 'guardia'; }).map(function (x) { return x.fecha; }).join(', ');
  return 'Hoy: ' + r.hoy + ' (' + dia + ', zona America/Mexico_City). Hoy: ' + (g || 'rol de guardias sin configurar') + '. Próximas guardias: ' + (pg || '—') + '.\n' +
    'Reglas de captura: "hoy gasté X en Y" → registrar_movimiento; "ya compré X / no compré Y" → marcar_comprados; "agrega X al súper / se me acabó X" → agregar_super_texto; "mañana tengo…/el fin haré…" con hora → agregar_evento, sin hora → agregar_tarea con fecha. Confirma en una línea qué registraste.\n' +
    'Categorías: ' + cats + '\nCuentas: ' + ctas + '\n' +
    'Tiendas:' + Object.keys(TIENDAS).map(function (k) { return k + '=' + TIENDAS[k]; }).join(', ') + '\n' +
    'Rutinas: ' + rutinasCfg_().map(function (x) { return x.id + '=' + x.nombre; }).join(', ') + '\n' +
    'Estado: efectivo $' + Math.round(r.efectivo) + ', deuda $' + Math.round(r.deuda) + ', crédito disponible $' + Math.round(r.disponible) +
    ', gastado mes $' + Math.round(r.gastoMes) + ' de $' + Math.round(r.presTotal) + ' presupuestado.\n' +
    'Metas: ' + r.metas.map(function (m) { return m.prio + '. ' + m.desc; }).join(' | ') + '\n' +
    'Próximos pagos: ' + r.pagos.slice(0, 6).map(function (p) { return p.fecha + ' ' + p.desc + ' $' + p.monto; }).join(' | ') + '\n' +
    'Lo que sé del usuario (memoria):' + String.fromCharCode(10) + memoriaTexto_() + String.fromCharCode(10) + 'Si menciona un dato duradero nuevo sobre sí mismo, usa recordar.';
}

/** Punto de entrada del chat. history = [{role, content}] (solo texto). */
/** Búsqueda en internet (herramienta del servidor de Anthropic). Se puede apagar con WEB_SEARCH=off. */
function webSearchTool_() {
  if (props_().getProperty('WEB_SEARCH') === 'off') return [];
  return [{ type: props_().getProperty('WEB_SEARCH_TOOL') || 'web_search_20250305', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'MX', timezone: 'America/Mexico_City' } }];
}

/** adjunto: { b64, mime, nombre } — foto de ticket, receta médica, cita, PDF de estado de cuenta, etc. */
function chat(message, history, deep, adjunto, op) {
  const rutina = !!(op && op.rutina);
  const P = props_();
  const provider = P.getProperty('AI_PROVIDER') || 'anthropic';
  const model = deep ? (P.getProperty('AI_MODEL_DEEP') || 'claude-sonnet-5-5') : (P.getProperty('AI_MODEL') || 'claude-haiku-5-5');
  const effort = P.getProperty('AI_EFFORT') || 'high';
  const msgs = (history || []).slice(-10).map(function (h) { return { role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content) }; });
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();   // el hilo guardado puede empezar con un aviso del asistente
  const RE_FIN = /gasto|ticket|compra|estado de cuenta|tarjeta|pago|factura|cargo|recibo|banco|\$/i;
  const modoAdj = adjunto && adjunto.b64 ? ia_('adjuntos') : 'claude';
  const transcribir = modoAdj === 'gemini' || (modoAdj === 'auto' && !RE_FIN.test(String(message || '') + ' ' + ((adjunto && adjunto.nombre) || '')));
  const tr = transcribir ? transcribirAdjunto_(adjunto) : null;
  if (tr) {
    msgs.push({ role: 'user', content: (String(message || '').trim() || 'Revisa este archivo.') + '\n\n[Transcripción del archivo ' + (adjunto.nombre || '') + ' hecha por Gemini, en JSON]\n' + tr.json +
      '\n(Si es una cita, receta, oficio, tarea o clase, crea el evento o la tarea; si es un ticket de súper, usa ver_lista_super y marcar_comprados para tachar lo comprado; si trae cargos, usa conciliar_cargos antes de registrar; confirma en una línea qué hiciste.)' });
  } else if (adjunto && adjunto.b64) {
    const esPdf = /pdf/i.test(adjunto.mime || '');
    const bloque = esPdf
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: adjunto.b64 } }
      : { type: 'image', source: { type: 'base64', media_type: adjunto.mime || 'image/jpeg', data: adjunto.b64 } };
    msgs.push({ role: 'user', content: [bloque, { type: 'text', text: (String(message || '').trim() || 'Revisa este archivo.') +
      ' (Archivo adjunto: ' + (adjunto.nombre || (esPdf ? 'PDF' : 'imagen')) + '. Si es un ticket o comprobante, registra el gasto con la cuenta o tarjeta que te diga (si no la dice y el ticket muestra la terminación, úsala; si no, pregunta) y si responde que ya estaba, avísame y no lo dupliques; si es un ticket de súper o tienda, además usa ver_lista_super y marcar_comprados para tachar de mi lista lo que compré y dime qué me faltó; si es un estado de cuenta, extrae todos los cargos y usa conciliar_cargos, dime cuáles ya estaban y cuáles faltan, y pregunta antes de agregar_faltantes; si es una cita, receta u oficio, crea el evento o la tarea; confirma en una línea qué registraste.)' }] });
  } else {
    msgs.push({ role: 'user', content: String(message) });
  }
  const system = [
    { type: 'text', text: systemBase_(), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: contextoBreve_() }
  ];
  // Comida, calorías, súper o ejercicio (o foto que no es ticket): carga el prompt de nutrición privado.
  const recientes = (history || []).slice(-4).map(function (h) { return String(h.content || ''); }).join(' ');
  const fotoComida = adjunto && adjunto.b64 && !/pdf/i.test(adjunto.mime || '') && !RE_FIN.test(String(message || ''));
  if (esTemaNutri_(String(message || '') + ' ' + recientes) || fotoComida) {
    system.push({ type: 'text', text: 'ASISTENTE DE NUTRICIÓN Y EJERCICIO (aplica a todo lo de comida, calorías, súper y ejercicio):\n' + perfilNutri_(), cache_control: { type: 'ephemeral' } });
    try { system.push({ type: 'text', text: bloqueNutriChat_() }); } catch (e) {}
  }
  const adapter = provider === 'openai' ? openaiAdapter_ : anthropicAdapter_;
  const acciones = [];
  for (let i = 0; i < 5; i++) {
    const res = adapter(rutina ? { model: model, effort: effort, system: system, messages: msgs, tools: TOOLS.filter(function (t) { return TOOLS_RUTINA_.indexOf(t.name) >= 0; }).concat(webSearchTool_()) } : { model: model, effort: effort, system: system, messages: msgs });
    logAgent((rutina ? 'rutina:' : 'chat:') + model, res.usage.in, res.usage.out, res.stop);
    if (res.stop === 'pause_turn') { msgs.push({ role: 'assistant', content: res.raw }); continue; }  // búsqueda web larga
    if (res.stop !== 'tool_use') {
      if (!rutina) try { hiloGuardar_([{ r: 'u', t: String(message || '') || '(archivo adjunto)' }, { r: 'a', t: res.text || '' }]); } catch (e) {}
      return { texto: res.text || '(sin respuesta)', acciones: acciones };
    }
    msgs.push({ role: 'assistant', content: res.raw });
    const results = res.toolCalls.map(function (tc) {
      let out;
      try { out = rutina && TOOLS_RUTINA_.indexOf(tc.name) < 0 ? { error: 'No disponible en rutinas automáticas' } : runTool_(tc.name, tc.input || {}); } catch (e) { out = { error: e.message }; }
      if (out && out.texto) acciones.push(out.texto);
      logAgent('tool:' + tc.name, 0, 0, sinMontos_(JSON.stringify(tc.input).replace(/"(monto|saldo|linea|minimo|limite|objetivo|precio)"\s*:\s*-?[\d.]+/g, '"$1":"…"')));
      return { type: 'tool_result', tool_use_id: tc.id, content: JSON.stringify(out) };
    });
    msgs.push({ role: 'user', content: results });
  }
  return { texto: 'Hice varias acciones; revisa el resumen.', acciones: acciones };
}

function anthropicAdapter_(o) {
  const key = props_().getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('Falta ANTHROPIC_API_KEY en Script Properties.');
  const body = { model: o.model, max_tokens: 4096, system: o.system, messages: o.messages };
  const tools = o.tools === undefined ? TOOLS.concat(webSearchTool_()) : o.tools;
  if (tools.length) body.tools = tools;
  // Esfuerzo: parámetro configurable. Verificado contra docs vigentes antes de desplegar.
  if (o.effort && o.effort !== 'none') body.output_config = { effort: o.effort };
  const resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify(body)
  });
  const code = resp.getResponseCode();
  const j = JSON.parse(resp.getContentText() || '{}');
  if (code >= 300) throw new Error('IA ' + code + ': ' + ((j.error && j.error.message) || 'error'));
  const busquedas = j.usage && j.usage.server_tool_use ? Number(j.usage.server_tool_use.web_search_requests) || 0 : 0;
  if (busquedas) logAgent('web_search', 0, 0, String(busquedas));
  const text = (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n');
  const toolCalls = (j.content || []).filter(function (b) { return b.type === 'tool_use'; });
  return { text: text, toolCalls: toolCalls, stop: j.stop_reason, raw: j.content, usage: { in: (j.usage || {}).input_tokens, out: (j.usage || {}).output_tokens } };
}

/** Adaptador OpenAI-compatible (listo para pruebas futuras; sin tools por ahora). */
function openaiAdapter_(o) {
  const P = props_();
  const key = P.getProperty('OPENAI_API_KEY');
  const url = P.getProperty('OPENAI_BASE_URL') || 'https://api.openai.com/v1/chat/completions';
  const sys = o.system.map(function (s) { return s.text; }).join('\n');
  const resp = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + key },
    payload: JSON.stringify({ model: o.model, messages: [{ role: 'system', content: sys }].concat(o.messages.filter(function (m) { return typeof m.content === 'string'; })) })
  });
  const j = JSON.parse(resp.getContentText() || '{}');
  const c = (j.choices && j.choices[0] && j.choices[0].message.content) || '';
  return { text: c, toolCalls: [], stop: 'end_turn', raw: c, usage: { in: (j.usage || {}).prompt_tokens, out: (j.usage || {}).completion_tokens } };
}

/** Fase 0: verificación. Registra solo el status, nunca la clave. */
function ping() {
  const r = anthropicAdapter_({ model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: props_().getProperty('AI_EFFORT') || 'high',
    system: [{ type: 'text', text: 'Responde en una palabra.' }], messages: [{ role: 'user', content: 'hola' }] });
  Logger.log('ping OK · stop=' + r.stop + ' · tokens=' + r.usage.in + '/' + r.usage.out);
  return 'OK';
}


/** Gemini transcribe la imagen/PDF a JSON; se guarda en Drive (carpeta del asistente) y Claude lo lee como texto. */
function transcribirAdjunto_(adj) {
  try {
    const r = gemini_('Transcribe fielmente este archivo. Responde SOLO JSON: {"tipo_documento":"ticket|estado_de_cuenta|receta|cita|oficio|tarea|horario|otro","resumen":"1 linea","fechas":["YYYY-MM-DD HH:MM"],"texto":"transcripcion completa","tablas":[[["celda"]]]}',
      { imagen: { b64: adj.b64, mime: adj.mime || 'image/jpeg' }, json: true, etiqueta: 'adjunto', temperatura: 0 });
    const j = jsonDe_(r.text, null);
    if (!j || !j.texto) return null;
    const json = JSON.stringify(j).slice(0, 30000);
    try {
      const n = PERFIL.prefijo + ' · Adjuntos';
      const it = DriveApp.getFoldersByName(n); const carpeta = it.hasNext() ? it.next() : DriveApp.createFolder(n);
      carpeta.createFile(fmtDate_(new Date()) + ' ' + (adj.nombre || 'archivo') + '.json', json, 'application/json');
    } catch (e) {}
    return { json: json };
  } catch (e) { logAgent('adjunto-error', 0, 0, e.message); return null; }
}
