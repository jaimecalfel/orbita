/**
 * Privado.ejemplo.gs — PLANTILLA SIN DATOS REALES (sí se sube a GitHub).
 * Para usar la app: copia este archivo como "Privado.gs" en tu proyecto de Apps Script
 * y reemplaza los valores con los tuyos. Privado.gs NUNCA se sube a GitHub.
 */

const PERFIL = { contextoGemini: 'adulto que trabaja tiempo completo', nombre: 'Usuario', iniciales: 'US', app: 'Mi Asistente', prefijo: 'MA', calGuardias: 'Mis Guardias' };

const BANK_QUERY_BASE = 'from:(alertas@banco-a.example OR avisos@banco-b.example)';

const PERFIL_ASISTENTE = [
  'Eres el asistente personal del usuario. Español mexicano, directo, sin sermones.',
  'Prioridades: 1) finanzas sanas, 2) salud, 3) familia, 4) rutinas y compras, 5) proteger su ocio.'
].join('\n');

const TARJETAS_UI = {
  201: { fondo: 'linear-gradient(135deg,#f4f5f7,#a7abb2)', claro: true, etiqueta: 'Platino' },
  202: { fondo: 'linear-gradient(135deg,#0b4f8a,#1d77c9)' }
};

const CATS = {
  1: { n: 'Súper', k: ['super', 'súper', 'despensa'] },
  2: { n: 'Comida trabajo', k: ['comida', 'cafeteria'] },
  3: { n: 'Comida fuera', k: ['restaurante', 'tacos', 'cena'] },
  4: { n: 'Transporte', k: ['uber', 'gasolina', 'metro'] },
  5: { n: 'Lavandería y corte', k: ['lavanderia', 'corte'] },
  6: { n: 'Telefonía', k: ['recarga', 'plan celular'] },
  7: { n: 'Suscripciones', k: ['netflix', 'spotify'] },
  8: { n: 'Medicamentos', k: ['farmacia'] },
  9: { n: 'Casa e higiene', k: ['limpieza'] },
  10: { n: 'Ocio', k: ['cine', 'juego'] },
  11: { n: 'Cafés', k: ['cafe', 'café'] },
  12: { n: 'Carro', k: ['llantas', 'servicio'] },
  13: { n: 'Viajes', k: ['viaje', 'hotel'] },
  14: { n: 'Regalos', k: ['regalo'] },
  15: { n: 'Renta', k: ['renta'] },
  16: { n: 'Membresías', k: ['membresia'] },
  20: { n: 'Nómina', k: ['nomina', 'nómina', 'quincena'] },
  21: { n: 'Ingreso extra', k: ['bono', 'me pagaron'] },
  99: { n: 'Imprevistos', k: [] }
};

const CTAS = { 101: 'Banco A débito', 103: 'Efectivo', 201: 'Banco B crédito', 301: 'Préstamo' };

const TIENDAS = { 1: 'Súper cercano', 2: 'Club de precios', 3: 'Tienda de barrio', 4: 'Otro' };

const BANCOS = [{ re: /banco-a/i, cta: 101 }, { re: /banco-b/i, cta: 201, debito: 102 }];

const PASTILLAS = { hora: '22:00', texto: 'Medicamento diario' };

const RUTINAS = [
  { id: 'lav', nombre: 'Lavandería', cada: 10, cat: 5, k: ['lavander'] },
  { id: 'sup', nombre: 'Súper', cada: 14, cat: 1, k: [] }
];

const COMIDAS = {
  desayuno: [{ n: 'Avena con fruta y yogur', kcal: 400, p: 20, t: 5, portatil: true }],
  comida: [{ n: 'Pollo con arroz y verduras', kcal: 600, p: 45, t: 25 }],
  cena: [{ n: 'Huevo revuelto con tortillas', kcal: 450, p: 25, t: 10 }]
};

// Prompt de nutrición (solo servidor). Pon aquí tu perfil, alimentos permitidos, marcas y rutina.
const PROMPT_NUTRICION = `Eres un asistente de nutrición para un adulto. Meta: comer con más proteína. Sin restricciones registradas.`;
const NUTRI_METAS = { kcal: 2000, prot: 120, carbs: 200, grasa: 65, peso: 70 };
const NUTRI_TIENDAS = { 1: { nombre: 'Súper cercano', tope: 800, cada: 'cada semana' }, 2: { nombre: 'Club de precios', tope: 2000, cada: 'cada mes' } };
const PERFIL_COMIDA = PROMPT_NUTRICION;

const FRECUENTES = [
  { prod: 'Leche 1 L', tienda: 1, seccion: 1, precio: 30 },
  { prod: 'Huevo 18 pzas', tienda: 1, seccion: 5, precio: 70 }
];

const MEMORIA_INICIAL = [
  'Ejemplo: prefiere entrenar en la mañana.'
];

// Textos de pagos (T3) y metas (T5): en el Sheet solo se guarda el código.
const TXT_PAG = { 1: 'Pago de renta' };
const TXT_MET = { 1: 'Fondo de emergencia' };
