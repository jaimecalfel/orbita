/**
 * Dispositivo.gs — Enlace de tu app Android con el servidor.
 *
 * 1) La app inicia sesión con Google (nativo, Credential Manager) y llama "registrarDispositivo"
 *    con su ID token. Se verifica igual que la web (tu correo exacto).
 * 2) El servidor le entrega un permiso de dispositivo (aleatorio, 64 caracteres) que la app guarda
 *    cifrado en el teléfono. Aquí solo se guarda su huella SHA-256, nunca el permiso.
 * 3) La sincronización en segundo plano (Health Connect / Samsung Health) y las notificaciones
 *    usan ese permiso. Se revoca con revocarDispositivos().
 */

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
/** Los permisos sin nombre de equipo (pruebas viejas, guardados como 'Android') ya no valen. */
function dispositivos_() { return JSON.parse(props_().getProperty('DEVICE_TOKENS') || '[]').filter(function (d) { return d.nombre !== 'Android'; }); }

function registrarDispositivo(nombre) {
  if (!nombre) throw new Error('Falta el nombre del equipo');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const lista = dispositivos_().filter(function (d) { return d.nombre !== nombre; });
  lista.push({ h: sha256_(token), nombre: String(nombre || 'Android').slice(0, 40), alta: new Date().toISOString() });
  props_().setProperty('DEVICE_TOKENS', JSON.stringify(lista.slice(-5)));
  logAgent('dispositivo', 0, 0, 'registrado ' + nombre);
  return { deviceToken: token };
}

function verificarDispositivo_(token) {
  if (!token) return false;
  const h = sha256_(String(token));
  if (typeof ADMIN_HASH_PC !== 'undefined' && h === ADMIN_HASH_PC) return { h: h, nombre: 'Claude Code (PC)', admin: true };
  return dispositivos_().find(function (d) { return d.h === h; }) || false;
}

/**
 * Ejecuta UNA vez desde el editor: crea la llave de administración para Claude Code (en tu PC).
 * Con ella, desde la carpeta del proyecto se puede leer y editar todo (metas, pagos, movimientos).
 * Copia la llave del Registro de ejecución a llaves/admin.txt (esa carpeta nunca se sube).
 */
function crearLlaveAdmin() {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const lista = dispositivos_().filter(function (d) { return !d.admin; });
  lista.push({ h: sha256_(token), nombre: 'Claude Code (PC)', admin: true, alta: new Date().toISOString() });
  props_().setProperty('DEVICE_TOKENS', JSON.stringify(lista));
  console.log('LLAVE ADMIN (cópiala a llaves/admin.txt y no la compartas): ' + token);
  return 'Revisa el Registro de ejecución';
}

/** Ejecuta desde el editor si pierdes el teléfono: invalida todos los dispositivos. */
function revocarDispositivos() { props_().deleteProperty('DEVICE_TOKENS'); return 'Dispositivos revocados'; }

/** Recordatorios que la app Android programa como notificaciones locales (próximos 7 días). */
function notificaciones() {
  const out = [];
  const p = estadoPastillas();
  if (p.activo) out.push({ id: 'pastillas', tipo: 'diaria', hora: p.hora, titulo: 'Medicamentos', texto: p.texto });
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  proximosPagos(7).forEach(function (x) {
    out.push({ id: 'pago-' + x.desc + x.fecha, tipo: 'fecha', fecha: x.fecha, hora: x.dias === 0 ? '09:00' : '20:00', titulo: x.dias <= 0 ? 'Pago hoy' : 'Pago en ' + x.dias + ' días', texto: 'Pendiente: ' + nombrePago_(x.desc) });
  });
  proximasGuardias(7).filter(function (g) { return g.estado === 'guardia' && g.dias >= 1; }).forEach(function (g) {
    const d = new Date(g.fecha + 'T12:00:00'); d.setDate(d.getDate() - 1);
    out.push({ id: 'guardia-' + g.fecha, tipo: 'fecha', fecha: fmtDate_(d), hora: '20:00', titulo: 'Mañana tienes guardia', texto: 'Prepara lunch y duerme temprano.' });
  });
  readTab(TABS.EVE).forEach(function (e) {
    const d = new Date(e.fecha); const dias = Math.round((d - hoy) / 864e5);
    const av = Number(e.aviso) || 0;
    if (av && dias - av >= 0 && dias - av <= 7) {
      const f = new Date(d); f.setDate(f.getDate() - av);
      out.push({ id: 'evento-' + e.id, tipo: 'fecha', fecha: fmtDate_(f), hora: '09:00', titulo: 'En ' + av + ' días: ' + e.desc, texto: '' });
    }
  });
  return out;
}

/** Datos del widget de la pantalla de inicio (sin montos ni saldos). */
function widget() {
  const hoy = new Date(); const man = new Date(); man.setDate(man.getDate() + 1);
  let eventos = [];
  try {
    eventos = agendaDias(hoy, 3).filter(function (e) { return e.todoDia || new Date(e.fin) > new Date(); }).slice(0, 4).map(function (e) {
      const dia = e.fecha === fmtDate_(hoy) ? 'Hoy' : e.fecha === fmtDate_(man) ? 'Mañana' : Utilities.formatDate(new Date(e.fecha + 'T12:00:00'), tz_(), 'EEE d');
      return { titulo: sinMontos_(e.titulo), cuando: dia + (e.hora ? ' ' + e.hora : '') };
    });
  } catch (e) {}
  const plan = planDia(); let ahora = '';
  if (plan && plan.fecha === fmtDate_(hoy)) {
    const m = hoy.getHours() * 60 + hoy.getMinutes();
    const b = plan.bloques.find(function (x) { const a = x.inicio.split(':'), f = x.fin.split(':'); return a[0] * 60 + +a[1] <= m && m < f[0] * 60 + +f[1]; });
    if (b) ahora = b.titulo + ' · hasta ' + b.fin;
  }
  let pend = 0; try { pend = listarTareas().filter(function (t) { return t.hoy || t.vencida; }).length; } catch (e) {}
  const g = estadoGuardia(hoy);
  return { guardia: g ? { guardia: 'Guardia', posguardia: 'Posguardia', libre: 'Libre' }[g] : '', eventos: eventos, ahora: ahora, pendientesHoy: pend, hora: Utilities.formatDate(hoy, tz_(), 'HH:mm') };
}
