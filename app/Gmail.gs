/**
 * Gmail.gs — Fase 2: lee alertas bancarias y crea movimientos "por confirmar".
 * Regex primero; si no alcanza, Haiku extrae los campos. Etiqueta "<prefijo>/procesado".
 * Búsqueda configurable en Script Property BANK_QUERY.
 */


function label_() {
  return GmailApp.getUserLabelByName(PERFIL.prefijo + '/procesado') || GmailApp.createLabel(PERFIL.prefijo + '/procesado');
}

function leerCorreosBancarios() {
  const q = props_().getProperty('BANK_QUERY') ||
    BANK_QUERY_BASE + ' newer_than:3d -label:' + PERFIL.prefijo + '/procesado';
  const threads = GmailApp.search(q, 0, 25);
  const lab = label_();
  let creados = 0;
  threads.forEach(function (th) {
    th.getMessages().forEach(function (msg) {
      const id = msg.getId();
      if (readTab(TABS.MOV).some(function (x) { return String(x.nota).indexOf('[m:' + id.slice(-6) + ']') >= 0; })) return;
      const txt = (msg.getSubject() + '\n' + msg.getPlainBody()).replace(/\s+/g, ' ').slice(0, 3000);
      const p = parseAlerta_(txt, msg.getFrom()) || parseConIA_(txt);
      if (!p || !p.monto) return;
      appendRow(TABS.MOV, {
        fecha: msg.getDate(), tipo: p.tipo || 2, cat: guessCat(p.comercio), cta: p.cta || ctaDeRemitente_(msg.getFrom()),
        monto: p.monto, origen: 2, estado: 2, nota: (p.comercio || 'Cargo bancario') + ' [m:' + id.slice(-6) + ']'
      });
      creados++;
    });
    th.addLabel(lab);
  });
  if (creados) logAgent('gmail', 0, 0, creados + ' movimientos por confirmar');
  return { ok: true, texto: creados + ' movimientos nuevos por confirmar' };
}

function ctaDeRemitente_(from) {
  const b = BANCOS.find(function (x) { return x.re.test(from); });
  return b ? b.cta : 101;
}

/** Parser genérico de alertas en español. */
function parseAlerta_(t, from) {
  const mm = t.match(/\$\s?([\d,]+\.\d{2})/) || t.match(/MXN\s?([\d,]+\.\d{2})/i);
  if (!mm) return null;
  const monto = Number(mm[1].replace(/,/g, ''));
  let tipo = 2;
  if (/dep[oó]sito|abono|recibiste|transferencia recibida|n[oó]mina/i.test(t)) tipo = 1;
  if (/pago a (tu )?tarjeta|pago recibido a tu tarjeta/i.test(t)) tipo = 3;
  const com = (t.match(/(?:en|comercio:?|establecimiento:?)\s+([A-Z0-9*][A-Z0-9 *.&'-]{2,40})/) || [])[1];
  const u4 = (t.match(/(?:terminaci[oó]n|con terminaci[oó]n|\*{2,})\s?(\d{4})/i) || [])[1];
  let cta = ctaDeRemitente_(from);
  if (u4) {
    const c = readTab(TABS.CTA).find(function (x) { return String(x.u4) === u4; });
    if (c) cta = Number(c.id);
  }
  return { monto: monto, tipo: tipo, comercio: com ? com.trim() : '', cta: cta };
}

function parseConIA_(t) {
  try {
    if (ia_('correos') === 'gemini') {
      const jg = jsonDe_(gemini_('Extrae de esta alerta bancaria mexicana un JSON {"monto":number,"tipo":1|2|3,"comercio":string}. tipo 1 ingreso, 2 gasto, 3 pago de tarjeta. Si no es un movimiento, responde {}. Solo JSON.\n' + t.slice(0, 1500), { etiqueta: 'correo', temperatura: 0 }).text, {}) || {};
      return jg.monto ? jg : null;
    }
    const r = anthropicAdapter_({
      model: props_().getProperty('AI_MODEL') || 'claude-haiku-5-5', effort: 'low', tools: [],
      system: [{ type: 'text', text: 'Extrae de una alerta bancaria mexicana un JSON {"monto":number,"tipo":1|2|3,"comercio":string}. tipo 1 ingreso, 2 gasto, 3 pago de tarjeta. Si no es un movimiento, responde {}. Solo JSON.' }],
      messages: [{ role: 'user', content: t.slice(0, 1500) }]
    });
    logAgent('gmail-ia', r.usage.in, r.usage.out, '');
    const j = JSON.parse((r.text.match(/\{[\s\S]*\}/) || ['{}'])[0]);
    return j.monto ? j : null;
  } catch (e) { return null; }
}

/** Resumen de asuntos recientes (no bancarios) para que el asistente proponga ideas. */
function correosRecientes_(n) {
  try {
    return GmailApp.search('newer_than:2d -category:promotions -category:social', 0, n || 12).map(function (th) {
      return th.getFirstMessageSubject();
    });
  } catch (e) { return []; }
}
