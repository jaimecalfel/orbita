/**
 * ConfigDict.gs — Diccionario código ↔ significado.
 * El Sheet SOLO guarda códigos y números. Los textos viven aquí.
 */

// Pestañas (nombres neutros en el Sheet)
const TABS = {
  MOV: 'T1',      // Movimientos
  CTA: 'T2',      // Cuentas / deudas
  PAG: 'T3',      // Pagos programados
  PRE: 'T4',      // Presupuesto / apartados
  MET: 'T5',      // Metas
  EVE: 'T6',      // Eventos
  SUP: 'T7',      // Súper / despensa
  SAL: 'T8',      // Salud
  PEN: 'T9',      // Pendientes
  EST: 'T10',     // Estado del agente
  BIT: 'T11',     // Bitácora del agente
  IDE: 'T12',     // Ideas / propuestas proactivas
  COM: 'T13'      // Comidas
};

// Ideas T12: tipo y estado
const TIPO_IDEA = { 1: 'Idea', 2: 'Nueva meta', 3: 'Alerta', 4: 'Ahorro', 5: 'Salud', 6: 'Familia' };
const ESTADO_IDEA = { 1: 'Nueva', 2: 'Aceptada', 3: 'Descartada' };

// Columnas por pestaña (encabezados c1..cn en el Sheet)
const COLS = {
  T1: ['id', 'fecha', 'tipo', 'cat', 'cta', 'monto', 'origen', 'estado', 'nota'],
  T2: ['id', 'tipo', 'saldo', 'linea', 'tasa', 'corte', 'limite', 'minimo', 'u4', 'nombre'],
  T3: ['id', 'cta', 'monto', 'frec', 'prox', 'desc'],
  T4: ['id', 'clase', 'cat', 'limite', 'acum'],
  T5: ['id', 'prio', 'cta', 'objetivo', 'estado', 'desc'],
  T6: ['id', 'fecha', 'tipo', 'desc', 'monto', 'aviso', 'calId'],
  T7: ['id', 'tienda', 'prod', 'cant', 'precio', 'hecho', 'seccion'],
  T8: ['id', 'fecha', 'tipo', 'v1', 'v2', 'nota', 'hcid'],
  T9: ['id', 'fecha', 'desc', 'hecho'],
  T10: ['clave', 'valor'],
  T11: ['fecha', 'accion', 'tokensIn', 'tokensOut', 'detalle'],
  T12: ['id', 'fecha', 'tipo', 'titulo', 'detalle', 'accion', 'estado', 'fuente'],
  T13: ['id', 'fecha', 'tiempo', 'desc', 'kcal', 'prot', 'origen']
};

const TIPO_MOV = { 1: 'Ingreso', 2: 'Gasto', 3: 'Pago deuda', 4: 'Transferencia' };
const ORIGEN = { 1: 'Manual', 2: 'Correo', 3: 'Chat', 4: 'Notificación', 5: 'SMS' };
const ESTADO_MOV = { 1: 'Confirmado', 2: 'Por confirmar' };


// Tipos de cuenta en T2
const TIPO_CTA = { 1: 'Débito', 2: 'Tarjeta de crédito', 3: 'Crédito nómina', 4: 'Plan de pagos', 5: 'MSI' };

// Tipos de evento T6
const TIPO_EVE = { 1: 'Pago', 2: 'Cumpleaños', 3: 'Vacaciones', 4: 'Rotación', 5: 'Viaje', 6: 'Carro', 7: 'Otro', 8: 'Corte' };

// Clase de presupuesto T4
const CLASE_PRE = { 1: 'Presupuesto mensual', 2: 'Apartado', 3: 'Ingreso fijo (acum = día del mes)', 4: 'Ingreso único (acum = fecha)' };

// Salud T8
const TIPO_SAL = { 1: 'Peso (kg)', 2: 'TA (sis/dia)', 3: 'Agua (ml)', 4: 'Sueño (h)', 5: 'Pastillas tomadas', 6: 'Pasos', 7: 'Ejercicio (min)', 8: 'FC reposo', 9: 'Kcal activas', 10: 'SpO2', 11: 'FC promedio' };

// Estado de metas T5
const ESTADO_MET = { 1: 'Activa', 2: 'En pausa', 3: 'Cumplida' };


function dict() {
  return { TIPO_MOV, ORIGEN, ESTADO_MOV, CATS, TIPO_CTA, TIPO_EVE, CLASE_PRE, TIPO_SAL, ESTADO_MET, CTAS, TIPO_IDEA };
}

function catName(c) { return (CATS[c] && CATS[c].n) || 'Otro'; }
function ctaName(c) { return !c ? 'Sin cuenta' : CTAS[c] || ('Cuenta ' + c); }

/** Adivina la categoría desde texto libre. */
function guessCat(text) {
  const t = String(text || '').toLowerCase();
  for (const code in CATS) {
    if (CATS[code].k.some(function (k) { return t.indexOf(k) >= 0; })) return Number(code);
  }
  return 99;
}

const SECCIONES = { 1: 'Lácteos', 2: 'Carnes y salchichonería', 3: 'Frutas y congelados', 4: 'Panadería y tortillas', 5: 'Despensa', 6: 'Bebidas', 7: 'Higiene y limpieza', 8: 'Suplementos' };
const TIEMPO_COM = { 1: 'Desayuno', 2: 'Comida', 3: 'Cena', 4: 'Colación' };
