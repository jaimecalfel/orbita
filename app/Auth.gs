/**
 * Auth.gs — API para el frente en GitHub Pages con "Iniciar sesión con Google".
 *
 * El frente usa Google Identity Services (FedCM) y manda el ID token de Google en cada llamada.
 * Aquí se verifica: firma/vigencia (tokeninfo de Google), audiencia = tu OAuth Client ID,
 * correo verificado y que sea EXACTAMENTE tu correo. Cualquier otra cuenta recibe 403.
 *
 * Script Properties requeridas:
 *   GOOGLE_CLIENT_ID  → el Client ID web (termina en .apps.googleusercontent.com)
 *   OWNER_EMAIL       → tu correo de Google (solo vive aquí, nunca en GitHub)
 */

function doPost(e) {
  let out;
  if (esWebhookSalud_(e)) {
    try { out = recibirHealthConnect_(e); } catch (err) { out = { ok: false, error: String(err.message || err) }; }
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  }
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.deviceToken) {   // app Android en segundo plano
      const disp = verificarDispositivo_(body.deviceToken);
      if (!disp) throw new Error('AUTH: dispositivo no registrado');
      if (disp.admin) {   // Claude Code en tu PC: acceso a toda la API
        out = { ok: true, data: api(body.fn, body.args || []) };
        return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
      }
      const fns = { hcIngest: function (p) { return recibirPayloadSalud_(p || {}); }, notificaciones: notificaciones, widget: widget, tomarPastillas: tomarPastillas, notifBanco: notifBanco };
      // La app Android abre las pantallas por aquí (Android guarda el permiso; la página nunca lo ve),
      // así no hay que iniciar sesión de Google en cada apertura. Lo de administración sigue fuera.
      const SOLO_ADMIN = { leerPestana: 1, escribirFila: 1, registrarDispositivo: 1 };
      if (fns[body.fn]) out = { ok: true, data: fns[body.fn].apply(null, body.args || []) };
      else if (!SOLO_ADMIN[body.fn]) out = { ok: true, data: api(body.fn, body.args || []) };
      else throw new Error('Función no permitida');
      return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
    }
    const who = verificarIdToken_(body.idToken);
    // Leer/escribir pestañas completas es solo para la llave de administración de la PC.
    if (body.fn === 'leerPestana' || body.fn === 'escribirFila') throw new Error('Función no permitida');
    out = { ok: true, data: api(body.fn, body.args || []), email: who.email };
  } catch (err) {
    out = { ok: false, error: String(err.message || err), auth: /^AUTH/.test(String(err.message)) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function verificarIdToken_(token) {
  if (!token) throw new Error('AUTH: inicia sesión con Google');
  const P = props_();
  const clientId = P.getProperty('GOOGLE_CLIENT_ID') || PERFIL.clientId;
  const owner = String(P.getProperty('OWNER_EMAIL') || '').toLowerCase();
  if (!clientId || !owner) throw new Error('AUTH: faltan GOOGLE_CLIENT_ID u OWNER_EMAIL en Script Properties');

  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('AUTH: sesión inválida o vencida');
  const t = JSON.parse(r.getContentText());
  const exp = Number(t.exp) * 1000;
  if (t.aud !== clientId) throw new Error('AUTH: token de otra aplicación');
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(t.iss) < 0) throw new Error('AUTH: emisor inválido');
  if (String(t.email_verified) !== 'true') throw new Error('AUTH: correo no verificado');
  if (String(t.email).toLowerCase() !== owner) throw new Error('AUTH: esta cuenta no tiene acceso');
  if (!exp || exp < Date.now()) throw new Error('AUTH: sesión vencida');

  const who = { email: t.email, nombre: t.given_name || t.name || '' };
  const ttl = Math.max(1, Math.min(3000, Math.floor((exp - Date.now()) / 1000) - 60));
  cache.put(key, JSON.stringify(who), ttl);
  return who;
}
