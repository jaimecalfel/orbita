/**
 * auth.js — "Iniciar sesión con Google" usando Google Identity Services con FedCM
 * (el método actual recomendado por Google; sin contraseñas ni llaves en la app).
 *
 * - Muestra el botón oficial de Google y One Tap.
 * - Guarda el ID token (dura ~1 h) y lo renueva solo, sin pedirte nada, gracias a auto_select.
 * - El servidor (Apps Script) verifica el token y que el correo sea el tuyo.
 */
// Respuestas del código nativo de la app Android (window.AndroidApp)
window.__androidCbs = window.__androidCbs || {};
window.__androidCb = window.__androidCb || function (id, valor, error) { const f = window.__androidCbs[id]; delete window.__androidCbs[id]; if (f) f(valor, error); };
window.__androidLlamar = window.__androidLlamar || function (fn) { const args = [].slice.call(arguments, 1); return new Promise(function (res, rej) { const id = 'cb' + Date.now() + Math.random().toString(36).slice(2); window.__androidCbs[id] = function (v, e) { e ? rej(new Error(e)) : res(v); }; window.AndroidApp[fn].apply(window.AndroidApp, args.concat([id])); }); };

// Dentro de la app Android: el inicio de sesión lo hace Android (Credential Manager), sin botón web.
if (window.AndroidApp) {
  window.AUTH = {
    ready: function (cb) { cb(); },
    // Una sola petición de token a la vez (varias en paralelo hacían que Android cancelara las demás
    // y las secciones quedaban en blanco) y se reutiliza mientras no venza.
    token: (function () {
      let tok = null, exp = 0, pend = null;
      const dec = function (t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };
      return function () {
        if (tok && exp - Date.now() > 120000) return Promise.resolve(tok);
        if (pend) return pend;
        pend = Promise.race([window.__androidLlamar('pedirToken'),
          new Promise(function (_, rej) { setTimeout(function () { rej(new Error('Google no respondió al iniciar sesión. Revisa tu conexión y toca Reintentar.')); }, 25000); })])
          .then(function (t) { tok = t; exp = (dec(t).exp || 0) * 1000; pend = null; return t; }, function (e) { pend = null; throw e; });
        return pend;
      };
    })(),
    reset: function (msg) { if (msg) console.warn(msg); },
    signOut: function () { window.AndroidApp.cerrarSesion(); }
  };
} else
window.AUTH = (function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const KEY = 'gis_session';
  let tok = null, exp = 0, readyCbs = [], waiters = [], booted = false;

  function decode(t) {
    try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; }
  }
  function valid() { return tok && exp - Date.now() > 120000; }
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) { tok = s.t; exp = s.e; } } catch (e) {}

  // ----- Pantalla de inicio de sesión -----
  function overlay(msg) {
    let o = document.getElementById('authOverlay');
    if (!o) {
      o = document.createElement('div');
      o.id = 'authOverlay';
      o.innerHTML = '<div class="auth-card glass"><div class="orb" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg></div>' +
        '<h1>Tu asistente</h1><p class="muted">Inicia sesión con tu cuenta de Google para ver tu agenda, tus finanzas y tu salud.</p>' +
        '<div id="gBtn"></div><p class="auth-msg" id="authMsg" role="status"></p>' +
        '<p class="muted small">Tus datos viven en tu Google Drive. Esta página no guarda ninguna información personal.</p></div>';
      document.body.appendChild(o);
    }
    o.hidden = false;
    document.getElementById('authMsg').textContent = msg || '';
    if (window.google && google.accounts && google.accounts.id) {
      google.accounts.id.renderButton(document.getElementById('gBtn'), { type: 'standard', theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'es-419', width: 280 });
    }
  }
  function hide() { const o = document.getElementById('authOverlay'); if (o) o.hidden = true; }

  function onCredential(resp) {
    tok = resp.credential; const p = decode(tok); exp = (p.exp || 0) * 1000;
    try { localStorage.setItem(KEY, JSON.stringify({ t: tok, e: exp })); } catch (e) {}
    hide();
    waiters.splice(0).forEach(function (w) { w(tok); });
    if (!booted) { booted = true; readyCbs.splice(0).forEach(function (cb) { cb(); }); }
  }

  function initGis() {
    if (!CFG.GOOGLE_CLIENT_ID) { overlay('Falta GOOGLE_CLIENT_ID en config.js'); return; }
    google.accounts.id.initialize({
      client_id: CFG.GOOGLE_CLIENT_ID,
      callback: onCredential,
      auto_select: true,              // renueva la sesión sola si ya diste permiso
      use_fedcm_for_prompt: true,     // FedCM: el estándar actual del navegador
      use_fedcm_for_button: true,
      cancel_on_tap_outside: false,
      itp_support: true,
      context: 'signin',
      ux_mode: 'popup'
    });
    if (valid()) { if (!booted) { booted = true; readyCbs.splice(0).forEach(function (cb) { cb(); }); } return; }
    if (tok) { // sesión previa: renovar en silencio, sin tapar la app; el botón solo si Google no responde
      google.accounts.id.prompt();
      setTimeout(function () { if (!valid()) overlay('Tu sesión venció. Toca el botón para continuar.'); }, 4000);
      return;
    }
    overlay();
    google.accounts.id.prompt();
  }

  function whenGis(fn) {
    if (window.google && google.accounts && google.accounts.id) return fn();
    let n = 0; const t = setInterval(function () {
      if (window.google && google.accounts && google.accounts.id) { clearInterval(t); fn(); }
      else if (++n > 100) { clearInterval(t); overlay('No pude cargar el inicio de sesión de Google. Revisa tu conexión.'); }
    }, 100);
  }

  // Espera a que la página exista antes de dibujar el botón de Google
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { whenGis(initGis); });
  else whenGis(initGis);

  return {
    // Si ya habías iniciado sesión antes (aunque el token haya vencido), la app arranca al instante con lo
    // guardado y el token se renueva en silencio con la primera llamada; antes esperaba a Google (la pausa).
    ready: function (cb) { if (booted || valid() || tok) { booted = true; cb(); } else readyCbs.push(cb); },
    token: function () {
      if (valid()) return Promise.resolve(tok);
      return new Promise(function (res) {
        waiters.push(res);
        whenGis(function () {
          google.accounts.id.prompt();                               // renovación silenciosa
          setTimeout(function () { if (!valid()) overlay('Tu sesión venció. Toca el botón para continuar.'); }, 2500);
        });
      });
    },
    reset: function (msg) { tok = null; exp = 0; try { localStorage.removeItem(KEY); } catch (e) {} overlay(msg); },
    signOut: function () {
      try { localStorage.removeItem(KEY); Object.keys(localStorage).filter(function (k) { return k.indexOf('cache:') === 0; }).forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
      if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
      location.reload();
    }
  };
})();
