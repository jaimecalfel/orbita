/**
 * config.js — Configuración pública (NO lleva datos personales).
 * - GOOGLE_CLIENT_ID: ID de cliente OAuth "Aplicación web" de Google Cloud (es público por diseño).
 * - API_URL: URL de tu implementación de Apps Script (termina en /exec). Sin una sesión de Google
 *   de TU cuenta, esa URL responde "sin acceso".
 */
window.APP_CONFIG = {
  GOOGLE_CLIENT_ID: '',
  API_URL: 'https://script.google.com/macros/s/AKfycbwC1OFAXTCQD1_6w405xNlFv9vhlBixJde8fNPBvC21_0Xe8kki7XTyjc7phS5iEB-A/exec'
};
