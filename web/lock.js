/**
 * lock.js — Bloqueo con huella (Android) o Windows Hello (PC) usando WebAuthn.
 * - Se activa en cada dispositivo desde "Más → Bloqueo con huella".
 * - Al abrir la app (y al volver tras 5 min en segundo plano) pide la huella / rostro / PIN del equipo.
 * - La huella nunca sale del dispositivo: el navegador solo confirma "es el dueño".
 * Es una capa local extra: el acceso a tus datos sigue protegido por tu sesión de Google.
 */
// Dentro de la app Android la huella la pide Android antes de mostrar la app.
if (window.AndroidApp) {
  window.LOCK = {
    activo: function () { return window.AndroidApp.bloqueoActivo(); },
    soportado: function () { return Promise.resolve(window.AndroidApp.huellaDisponible()); },
    gate: function () { return Promise.resolve(); },
    confirmar: function () { return window.__androidLlamar('verificar'); },
    activar: function () { return window.__androidLlamar('cambiarBloqueo', true); },
    desactivar: function () { return window.__androidLlamar('cambiarBloqueo', false); }
  };
} else
window.LOCK = (function () {
  'use strict';
  const KEY = 'lock:cred', AWAY = 5 * 60 * 1000;
  let hiddenAt = 0, unlocked = false;
  const b64 = function (buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  const rnd = function (n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
  const cred = function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } };

  function soportado() {
    if (!window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
    return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
  }

  function pantalla(msg) {
    let o = document.getElementById('lockOverlay');
    if (!o) {
      o = document.createElement('div'); o.id = 'lockOverlay';
      o.innerHTML = '<div class="auth-card glass"><div class="orb" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 11v3M8 7a6 6 0 0 1 10 4v2M6 12a6 6 0 0 1 .5-2.5M9 20a10 10 0 0 0 1-5v-3a2 2 0 0 1 4 0v1M17 17v1a9 9 0 0 1-.5 3"/></svg></div>' +
        '<h1>App bloqueada</h1><p class="muted">Usa tu huella, rostro o PIN del dispositivo.</p>' +
        '<button class="btn pri" id="lockBtn" style="width:auto;padding:0 28px">Desbloquear</button><p class="auth-msg" id="lockMsg" role="status"></p></div>';
      document.body.appendChild(o);
      o.querySelector('#lockBtn').addEventListener('click', function () { verificar(); });
    }
    o.hidden = false; document.getElementById('lockMsg').textContent = msg || '';
  }
  let resolver = null;
  function verificar() {
    const id = cred(); if (!id) { listo(); return; }
    navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64(id), transports: ['internal', 'hybrid'] }], userVerification: 'required', timeout: 60000, rpId: location.hostname } })
      .then(function () { listo(); })
      .catch(function () { pantalla('No se pudo verificar. Toca “Desbloquear” para intentar de nuevo.'); });
  }
  function listo() { unlocked = true; const o = document.getElementById('lockOverlay'); if (o) o.hidden = true; if (resolver) { const r = resolver; resolver = null; r(); } }

  document.addEventListener('visibilitychange', function () {
    if (!cred()) return;
    if (document.hidden) hiddenAt = Date.now();
    else if (unlocked && hiddenAt && Date.now() - hiddenAt > AWAY) { unlocked = false; pantalla(); verificar(); }
  });

  return {
    activo: function () { return !!cred(); },
    /** Pide huella / Windows Hello en el momento (para entrar a Dinero). */
    confirmar: function () {
      const id = cred(); if (!id) return Promise.resolve();
      return navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000, rpId: location.hostname } });
    },
    soportado: soportado,
    /** Se llama al abrir: resuelve cuando el usuario se verificó (o si el bloqueo no está activo). */
    gate: function () {
      if (!cred()) { unlocked = true; return Promise.resolve(); }
      return new Promise(function (res) { resolver = res; pantalla(); verificar(); });
    },
    activar: function () {
      return soportado().then(function (ok) {
        if (!ok) throw new Error('Este dispositivo no tiene huella, rostro o Windows Hello disponible.');
        return navigator.credentials.create({ publicKey: {
          rp: { name: document.title || 'Mi Asistente', id: location.hostname },
          user: { id: rnd(16), name: 'dueño', displayName: 'Dueño de la app' },
          challenge: rnd(32),
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
          timeout: 60000, attestation: 'none'
        } });
      }).then(function (c) { localStorage.setItem(KEY, b64(c.rawId)); unlocked = true; });
    },
    desactivar: function () {
      // pide la huella antes de quitar el bloqueo
      const id = cred(); if (!id) return Promise.resolve();
      return navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', rpId: location.hostname } })
        .then(function () { localStorage.removeItem(KEY); });
    }
  };
})();
