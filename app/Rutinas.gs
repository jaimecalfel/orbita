/**
 * Rutinas.gs — Pastillas 22:00, rutinas recurrentes e ideas de comida.
 * Todo se guarda en el Sheet de Drive (T8 salud, T10 estado).
 */



// ================= Pastillas =================
/** Crea (una vez) el recordatorio diario 22:00 en Google Calendar. */
function syncPastillas() {
  if (getState('pastillas_cal')) return { ok: true, texto: 'Recordatorio de pastillas ya existe' };
  const hoy = new Date(); const ini = new Date(fmtDate_(hoy) + 'T' + PASTILLAS.hora + ':00');
  const fin = new Date(ini.getTime() + 10 * 60000);
  const serie = cal_().createEventSeries('💊 ' + PASTILLAS.texto, ini, fin, CalendarApp.newRecurrence().addDailyRule());
  serie.removeAllReminders(); serie.addPopupReminder(0);
  setState('pastillas_cal', serie.getId());
  return { ok: true, texto: 'Recordatorio diario de pastillas a las 22:00' };
}

function tomarPastillas() {
  appendRow(TABS.SAL, { fecha: new Date(), tipo: 5, v1: 1, v2: '', nota: '' });
  return { ok: true, texto: 'Pastillas registradas ✓' };
}

function estadoPastillas() {
  const tomas = {}; readTab(TABS.SAL).forEach(function (r) { if (Number(r.tipo) === 5) tomas[fmtDate_(r.fecha)] = 1; });
  let racha = 0; const d = new Date();
  if (!tomas[fmtDate_(d)]) d.setDate(d.getDate() - 1);
  while (tomas[fmtDate_(d)]) { racha++; d.setDate(d.getDate() - 1); }
  return { hora: PASTILLAS.hora, texto: PASTILLAS.texto, tomadaHoy: !!tomas[fmtDate_(new Date())], racha: racha };
}

// ================= Rutinas =================
function rutinas() {
  const movs = readTab(TABS.MOV);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  return RUTINAS.map(function (r) {
    let ultima = getState('rut_' + r.id) ? new Date(String(getState('rut_' + r.id)) + 'T12:00:00') : null;
    movs.forEach(function (m) {
      const nota = String(m.nota || '').toLowerCase();
      const match = r.k.length ? r.k.some(function (k) { return nota.indexOf(k) >= 0; }) : Number(m.cat) === r.cat;
      if (match && Number(m.estado) === 1) { const f = new Date(m.fecha); if (!ultima || f > ultima) ultima = f; }
    });
    const desde = ultima ? Math.floor((hoy - new Date(fmtDate_(ultima) + 'T00:00:00')) / 864e5) : null;
    const faltan = desde === null ? 0 : r.cada - desde;
    return { id: r.id, nombre: r.nombre, cada: r.cada, ultima: ultima ? fmtDate_(ultima) : '', desde: desde, faltan: faltan };
  }).sort(function (a, b) { return a.faltan - b.faltan; });
}

function hacerRutina(id) {
  setState('rut_' + id, fmtDate_(new Date()));
  const r = RUTINAS.find(function (x) { return x.id === id; });
  return { ok: true, texto: (r ? r.nombre : 'Rutina') + ' hecha ✓' };
}


function ideasComida() {
  const h = Number(Utilities.formatDate(new Date(), tz_(), 'H'));
  const tiempo = h < 11 ? 'desayuno' : h < 17 ? 'comida' : 'cena';
  const g = estadoGuardia(new Date());
  let lista = COMIDAS[tiempo].slice();
  if (g === 'guardia') lista.sort(function (a, b) { return (b.portatil ? 1 : 0) - (a.portatil ? 1 : 0); });
  return {
    tiempo: tiempo, nota: g === 'guardia' ? 'Estás de guardia: prioriza opciones para llevar.' : g === 'posguardia' ? 'Posguardia: algo rápido y ligero para descansar.' : 'Meta: proteína alta, porciones sostenibles.',
    opciones: lista
  };
}
